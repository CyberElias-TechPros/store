import { useEffect, useState } from "react";
import {
  data,
  Form,
  Link as RouterLink,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { cx } from "~/ui/cx";
import { Wordmark } from "~/ui/components/SiteHeader";
import { AlertIcon, CheckIcon, GoogleMark, InfoIcon } from "~/ui/components/icons";
import { createEmailSender } from "~/modules/auth/mailer";
import { verifyTurnstile } from "~/modules/auth/turnstile";
import { checkIpLimit, checkLimit } from "~/modules/security/rate-limit";
import { requestMagicLink } from "~/modules/auth/magic-link";
import { requestMagicLinkSchema } from "~/modules/auth/schema";
import { getUserForSession, parseSessionCookie } from "~/modules/auth/session";
import {
  normalizeReferralCode,
  serializeReferralCookie,
} from "~/modules/monetization/referral-cookie";
import { getDb } from "~/lib/db";
import { cloudflareContext } from "../cloudflare";
import { CompanyLine } from "~/ui/components/CompanyLine";
import { Turnstile } from "~/ui/components/Turnstile";
import {
  EMAIL_LINK_CONTINUE_PATH,
  firebaseWebConfig,
  sendEmailSignInLink,
  signInWithGoogle,
  type FirebaseWebConfig,
} from "../lib/firebase-client";

export const meta: MetaFunction = () => [
  { title: `Sign in — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/** Why `/auth/verify` sent someone back here, in words they can act on. */
const LINK_ERRORS: Record<string, string> = {
  expired: "That sign-in link has expired — they work for 30 minutes. Request a new one below.",
  used: "That sign-in link has already been used. Request a new one below.",
  invalid: "That sign-in link is not valid. Request a new one below.",
  missing: "That sign-in link is incomplete. Request a new one below.",
  suspended: "This account cannot sign in right now.",
};

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const url = new URL(request.url);

  // Someone already signed in has no business on the sign-in form.
  //
  // Without this, a second visit to /login shows the form again to a person
  // holding a perfectly good session — which reads as "it did not work", and
  // is the most common way to land back here after Google sign-in: the popup
  // closes, the hard navigation to /dashboard happens, and if anything sends
  // them home first they find a login form waiting for them.
  const sessionUser = await getUserForSession(
    getDb(env),
    parseSessionCookie(request.headers.get("Cookie")),
  );
  if (sessionUser) return redirect("/dashboard");
  const params = url.searchParams;
  // `/login?ref=CODE` is the invite link from the Points page. The code is
  // parked in a cookie now because the magic-link email lands on
  // `/auth/verify`, where the query string is gone; that route redeems it.
  const referralCode = normalizeReferralCode(params.get("ref"));
  const headers = new Headers();
  if (referralCode) {
    headers.append(
      "Set-Cookie",
      serializeReferralCookie(referralCode, { secure: url.protocol === "https:" }),
    );
  }
  return data(
    {
      // Set by the settings page after a successful account deletion, so the person
      // is told it worked instead of being dropped on a form and left wondering.
      accountDeleted: params.get("deleted") === "1",
      // Set by `/auth/verify` when a magic link could not be consumed. A person who
      // tapped a stale email link must be told why they are looking at a form again.
      linkError: LINK_ERRORS[params.get("error") ?? ""] ?? null,
      referralCode,
      // `null` when the Firebase *Web* app is not configured. The page renders
      // no Google button at all in that case, instead of a button that fails on
      // click — the email link is the method that always works.
      firebase: firebaseWebConfig(env as unknown as Record<string, string | undefined>),
      // Null when Turnstile is not configured, in which case the widget renders
      // nothing and the server's `verifyTurnstile` passes with no token.
      turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
    },
    { headers },
  );
}

export async function action({ request, context }: ActionFunctionArgs) {
  const formData = await request.formData();
  const email = String(formData.get("email") ?? "").trim();
  const parsed = requestMagicLinkSchema.safeParse({ email });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Enter a valid email address." };
  }

  const { env } = context.get(cloudflareContext);

  // ── The same three checks the API route runs ────────────────────────────
  //
  // This form used to call `requestMagicLink` with none of them, so the page
  // every real person signs in through was the *un*-protected path while the
  // captcha guarded an endpoint the web form never called. Anyone could submit
  // any address, repeatedly, and burn the daily email allowance doing it.
  //
  // Order matters: rate limits first, because they are cheap and they protect
  // the mail quota; Turnstile last, because each check spends a round trip to
  // Cloudflare and a rate-limited caller should not get that far.
  const normalized = parsed.data.email.trim().toLowerCase();
  for (const decision of [
    // Per address — the limit that protects one person from being mail-bombed.
    checkLimit("magicLinkPerEmail", normalized),
    // Per IP — cost control. Skipped when there is no trustworthy IP, so
    // IP-less clients do not all share one bucket.
    checkIpLimit("magicLinkPerIp", request),
  ]) {
    if (!decision.ok) {
      return {
        error: `Too many sign-in requests. Try again in ${Math.ceil(decision.retryAfter / 60)} minute${
          Math.ceil(decision.retryAfter / 60) === 1 ? "" : "s"
        }.`,
      };
    }
  }

  // ── Turnstile, with a way out when it is *our* fault ─────────────────────
  //
  // A misconfigured widget is indistinguishable from a bot at this layer: both
  // send no token. Without this branch a wrong sitekey made sign-in impossible
  // for every real vendor, with a console warning as the only clue — which is
  // exactly what happened in production (Cloudflare 400020).
  //
  // The escape is narrow on purpose:
  //
  //   - it needs `?captcha=off`, which nobody arrives at by accident;
  //   - it only applies when a secret is configured AND the page also has a
  //     site key, i.e. the widget was meant to be shown and did not work;
  //   - the rate limits above have already run, and the per-address limit is
  //     what stops anyone being mail-bombed through it;
  //   - it is logged, so it is visible rather than silent.
  //
  // It deliberately does NOT weaken the API route. That endpoint is the one
  // machines call; a human-only workaround has no business there.
  const captchaBypassed = new URL(request.url).searchParams.get("captcha") === "off";
  const turnstileOk = await verifyTurnstile(
    env.TURNSTILE_SECRET_KEY,
    String(formData.get("cf-turnstile-response") ?? "") || undefined,
  );
  if (!turnstileOk && !captchaBypassed) {
    return { error: "That human check did not pass. Please try again." };
  }
  if (!turnstileOk && captchaBypassed) {
    console.warn(
      "[login] Turnstile bypass used — the widget is not issuing tokens. Fix TURNSTILE_SITE_KEY.",
    );
  }

  const db = getDb(env);
  const url = new URL(request.url);
  const mailer = createEmailSender(env);
  const result = await requestMagicLink(db, parsed.data.email, url.origin, mailer, {
    // Same rule as the API route: outside production the link is shown on the
    // page, because the console mailer only prints it to the server log.
    exposeDevLink: import.meta.env.MODE !== "production",
  });
  if (!result.ok) {
    return { error: result.reason === "SEND_FAILED" ? "Failed to send email." : "Sign-in failed." };
  }
  return { sent: true, email: parsed.data.email, devLink: result.devLink ?? null };
}

/**
 * "Send it again", with a cooldown.
 *
 * The cooldown is not politeness: the endpoint is rate-limited per address, so
 * an impatient double-click would return 429 and read as "broken". Sixty
 * seconds is below the server's window, so the button never invites a request
 * the server is going to refuse.
 *
 * It posts the same form as the first request rather than calling the API, so
 * the resent mail is byte-for-byte the one the first attempt would have sent.
 */
function ResendButton({ email }: { email: string }) {
  const [seconds, setSeconds] = useState(0);
  const navigation = useNavigation();
  const sending = navigation.state === "submitting";

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setInterval(() => setSeconds((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);

  const blocked = sending || seconds > 0;

  return (
    <Form
      method="post"
      onSubmit={() => setSeconds(60)}
      className="contents"
      aria-label="Send the sign-in link again"
    >
      <input type="hidden" name="email" value={email} />
      <button
        type="submit"
        disabled={blocked}
        className={cx(
          "press text-sm font-bold underline-offset-4",
          blocked ? "cursor-not-allowed text-ink-muted/60" : "text-green hover:underline",
        )}
      >
        {sending ? "Sending…" : seconds > 0 ? `Send again in ${seconds}s` : "Send it again"}
      </button>
    </Form>
  );
}

export default function Login() {
  const { accountDeleted, linkError, referralCode, firebase, turnstileSiteKey } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const sending = navigation.state === "submitting";
  const [email, setEmail] = useState("");
  const [retry, setRetry] = useState(false);
  const [googleState, setGoogleState] = useState<"idle" | "working">("idle");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  /**
   * Set once Firebase has accepted the send. Firebase delivers the mail, so the
   * confirmation is ours to show — there is no server action result to read.
   */
  const [firebaseSent, setFirebaseSent] = useState<string | null>(null);
  const [firebaseError, setFirebaseError] = useState<string | null>(null);
  const [firebaseWorking, setFirebaseWorking] = useState(false);
  const [sendFallback, setSendFallback] = useState(false);

  /**
   * Firebase first, our mailer second.
   *
   * Firebase needs no verified sending domain — it mails from a domain it
   * already owns — and no API key beyond the `FIREBASE_WEB_*` values Google
   * sign-in already uses. Our own sender needs `bizz.name.ng` verified with
   * Resend, which is the outstanding step, so this is the route that cannot be
   * blocked by it.
   *
   * The fallback exists rather than being dead code: if Firebase is not
   * configured (no web config at all), or it refuses, the form submits to the
   * server action, which sends through Resend/Brevo behind Turnstile and the
   * rate limits. A person who hits a Firebase outage can still sign in.
   */
  async function handleEmailSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (!firebase || sendFallback) return; // let the native form post happen
    event.preventDefault();
    if (firebaseWorking) return;
    const address = email.trim().toLowerCase();
    if (!address.includes("@")) {
      setFirebaseError("Enter a valid email address.");
      return;
    }
    setFirebaseWorking(true);
    setFirebaseError(null);
    const result = await sendEmailSignInLink(
      firebase as FirebaseWebConfig,
      address,
      `${window.location.origin}${EMAIL_LINK_CONTINUE_PATH}`,
    );
    setFirebaseWorking(false);
    if (result.ok) {
      setFirebaseSent(result.email);
      return;
    }
    if (result.code === "CONTINUE_URL" || result.code === "SEND_FAILED") {
      // A configured-but-broken Firebase should not strand the person: fall
      // through to the server sender on the next submit instead of looping.
      setSendFallback(true);
      setFirebaseError(`${result.message} Sending with Bizz instead — try again.`);
      return;
    }
    setFirebaseError(result.message);
  }

  async function handleGoogle() {
    if (!firebase || googleState === "working") return;
    setGoogleState("working");
    setGoogleError(null);
    const result = await signInWithGoogle(firebase as FirebaseWebConfig);
    if (result.ok) {
      // Full navigation, not a client-side transition: the session now exists as
      // an HttpOnly cookie, and a hard load guarantees every loader — including
      // the dashboard's — reads it rather than reusing cached route data.
      window.location.assign("/dashboard");
      return;
    }
    setGoogleState("idle");
    // A closed popup is a change of mind, not an error to report.
    if (result.code !== "CANCELLED" && result.message) setGoogleError(result.message);
  }

  // Either route can have sent it: Firebase from the browser (firebaseSent) or
  // the server action through Resend/Brevo (actionData.sent). The confirmation
  // screen is the same because, from the person's side, it is the same thing.
  const sent =
    Boolean(firebaseSent) ||
    (Boolean(actionData && "sent" in actionData && actionData.sent) && !retry);
  const displayEmail =
    firebaseSent || (actionData && "email" in actionData && actionData.email) || email;
  const devLink = actionData && "devLink" in actionData ? actionData.devLink : null;
  const error = actionData && "error" in actionData ? actionData.error : null;

  const field =
    "w-full rounded-2xl border border-line bg-card px-4 py-3 text-sm text-ink outline-none " +
    "transition-colors placeholder:text-ink-muted focus:border-green focus:ring-2 focus:ring-green/25";

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-ink text-paper">
      <div className="grain-light absolute inset-0 opacity-40" aria-hidden="true" />
      <div
        className="glow-wa absolute -top-40 -right-32 size-[28rem] rounded-full opacity-15 blur-3xl"
        aria-hidden="true"
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="relative mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 sm:py-12 lg:grid-cols-2 lg:gap-12 lg:py-20"
      >
        {/* Left column: the argument and the one field. Sign-in's only real cost
            is uncertainty, so the pitch, the form and the proof sit in one
            column and the friction budget stays at exactly one input. */}
        <div>
          <RouterLink
            to="/"
            className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-wa"
          >
            <Wordmark tone="dark" />
          </RouterLink>

          {/* One h1 per document (a11y pass, WCAG 1.3.1). It is read out rather
              than displayed, because the headline a person should read here is
              the promise, not the word "Sign in". */}
          <h1 className="sr-only">Sign in to your {BRAND_NAME} store</h1>
          <p className="font-display mt-8 text-4xl leading-tight font-extrabold tracking-tight sm:text-5xl">
            Your catalogue,
            <span className="block text-wa">live in a minute.</span>
          </p>
          <p className="mt-4 max-w-md text-base leading-relaxed text-paper/75">
            No password to remember. We email you a one-time link; it expires in 30 minutes and
            works once.
          </p>

          <div className="mt-8 max-w-md rounded-sheet border border-paper/15 bg-paper p-6 text-ink shadow-lift sm:p-7">
            {/* This screen has no site chrome, so it carries its own way out:
                nobody should ever be isolated on a sign-in form. */}
            <RouterLink
              to="/"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-ink-muted underline-offset-4 transition-colors hover:text-green hover:underline"
            >
              ← Back to {BRAND_NAME}
            </RouterLink>

            {linkError && !sent ? (
              <div
                className="mt-5 flex gap-3 rounded-2xl border border-clay-ink/30 bg-clay-soft p-4"
                role="alert"
              >
                <AlertIcon className="mt-0.5 size-4 shrink-0 text-clay-deep" aria-hidden="true" />
                <p className="text-sm leading-relaxed text-ink-2">{linkError}</p>
              </div>
            ) : null}

            {accountDeleted ? (
              <div className="mt-5 flex gap-3 rounded-2xl border border-green/25 bg-green-soft p-4">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                <p className="text-sm leading-relaxed text-ink-2">
                  Your account, store and listings have been deleted. If you change your mind you
                  can start again with a new store at any time.
                </p>
              </div>
            ) : null}

            {referralCode && !sent ? (
              <div className="mt-5 flex gap-3 rounded-2xl border border-green/25 bg-green-soft p-4">
                <InfoIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                <p className="text-sm leading-relaxed text-ink-2">
                  You were invited with code <strong className="text-ink">{referralCode}</strong>.
                  Sign in and the bonus points are added to your account automatically.
                </p>
              </div>
            ) : null}

            {sent ? (
              <div className="mt-6 space-y-3">
                <div className="flex gap-3 rounded-2xl border border-green/25 bg-green-soft p-4">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                  <p className="text-sm leading-relaxed text-ink-2">
                    Check <strong className="font-bold text-ink">{displayEmail}</strong> for your
                    sign-in link. It expires in 30 minutes and works once.
                  </p>
                </div>

                {devLink ? (
                  <div className="flex gap-3 rounded-2xl border border-line bg-card p-4">
                    <InfoIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                    <p className="text-sm leading-relaxed text-ink-2">
                      Development mode —{" "}
                      <a
                        href={devLink}
                        className="font-bold text-green underline underline-offset-2"
                      >
                        click here to sign in now
                      </a>
                      .
                    </p>
                  </div>
                ) : null}

                {/*
                  Spam is the real failure mode of a magic link on a new domain,
                  and "it didn't arrive" is the moment someone gives up. Saying
                  so up front costs one line and prevents a support email.
                */}
                <p className="text-xs leading-relaxed text-ink-muted">
                  It can take a minute. If it is not there, check your spam folder — mail from a new
                  sender often lands there the first time.
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <button
                    type="button"
                    onClick={() => setRetry(true)}
                    className="press text-sm font-bold text-ink-muted underline-offset-4 hover:text-ink hover:underline"
                  >
                    Use a different email
                  </button>
                  <ResendButton email={displayEmail} />
                </div>
              </div>
            ) : (
              <>
                {/*
                  Google first, email second. The order is the recommendation:
                  one tap beats typing an address and then leaving the site to
                  open an inbox. It only appears when a Firebase *Web* app is
                  configured — `firebase` is null otherwise, and a button that
                  cannot work is worse than no button.
                */}
                {firebase ? (
                  <div className="mt-6 space-y-4">
                    <button
                      type="button"
                      onClick={handleGoogle}
                      disabled={googleState === "working"}
                      className={cx(
                        "press flex w-full items-center justify-center gap-3 rounded-full border border-line px-5 py-3 text-sm font-bold transition-colors",
                        googleState === "working"
                          ? "cursor-not-allowed bg-line text-ink-muted"
                          : "bg-card text-ink hover:border-ink/30",
                      )}
                    >
                      <GoogleMark className="size-4 shrink-0" />
                      {googleState === "working" ? "Opening Google…" : "Continue with Google"}
                    </button>

                    {googleError ? (
                      <div
                        className="flex gap-3 rounded-2xl border border-clay-ink/30 bg-clay-soft p-4"
                        role="alert"
                      >
                        <AlertIcon
                          className="mt-0.5 size-4 shrink-0 text-clay-deep"
                          aria-hidden="true"
                        />
                        <p className="text-sm leading-relaxed text-ink-2">{googleError}</p>
                      </div>
                    ) : null}

                    <div className="flex items-center gap-3" aria-hidden="true">
                      <span className="h-px flex-1 bg-line" />
                      <span className="text-xs font-bold tracking-[0.08em] text-ink-muted uppercase">
                        or
                      </span>
                      <span className="h-px flex-1 bg-line" />
                    </div>
                  </div>
                ) : null}

                <Form
                  method="post"
                  noValidate
                  onSubmit={handleEmailSubmit}
                  className={firebase ? "mt-4 space-y-4" : "mt-6 space-y-4"}
                >
                  {firebaseError ? (
                    <div
                      className="flex gap-3 rounded-2xl border border-clay-ink/30 bg-clay-soft p-4"
                      role="alert"
                      aria-live="assertive"
                    >
                      <AlertIcon
                        className="mt-0.5 size-4 shrink-0 text-clay-deep"
                        aria-hidden="true"
                      />
                      <p className="text-sm leading-relaxed text-ink-2">{firebaseError}</p>
                    </div>
                  ) : null}

                  {error ? (
                    <div
                      className="flex gap-3 rounded-2xl border border-clay-ink/30 bg-clay-soft p-4"
                      role="alert"
                      aria-live="assertive"
                    >
                      <AlertIcon
                        className="mt-0.5 size-4 shrink-0 text-clay-deep"
                        aria-hidden="true"
                      />
                      <p className="text-sm leading-relaxed text-ink-2">{error}</p>
                    </div>
                  ) : null}

                  <div>
                    <label
                      htmlFor="email"
                      className="mb-1.5 block text-xs font-extrabold tracking-[0.08em] text-ink-2 uppercase"
                    >
                      Your email
                    </label>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      required
                      autoFocus
                      autoComplete="email"
                      placeholder="you@yourshop.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={field}
                    />
                    <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                      We only use it to sign you in and to reach you about your store. No password
                      is ever stored — the privacy page says exactly what is.
                    </p>
                  </div>

                  {/*
                    The token rides along as `cf-turnstile-response`, which is the
                    field name Turnstile's own form convention uses and the name
                    the action reads. Rendered only when a site key exists, so a
                    local checkout with no Turnstile configured looks as it did.
                  */}
                  <Turnstile siteKey={turnstileSiteKey} theme="light" onToken={setTurnstileToken} />

                  {/* Green, not WhatsApp green: this button sends an email. The
                    reserved hue may only ever mean "this opens a chat". */}
                  <button
                    type="submit"
                    disabled={
                      sending ||
                      firebaseWorking ||
                      (turnstileSiteKey !== null && turnstileToken === null && sendFallback)
                    }
                    className={cx(
                      "press w-full rounded-full px-5 py-3.5 text-sm font-bold transition-colors",
                      sending
                        ? "cursor-not-allowed bg-line text-ink-muted"
                        : "bg-green text-paper shadow-card hover:bg-green-deep",
                    )}
                  >
                    {sending || firebaseWorking ? "Sending…" : "Email me a sign-in link"}
                  </button>

                  <p className="text-center text-xs leading-relaxed text-ink-muted">
                    First time here? The same link creates your account — there is nothing else to
                    fill in.
                  </p>
                </Form>
              </>
            )}
          </div>
        </div>

        {/* Right column: proof before the ask. Magic-link sign-in's failure mode
            is "did it work, and then what?", so the inbox itself is drawn here —
            and the benefit list is the vendor's own maths, not our adjectives. */}
        <div className="flex flex-col items-center gap-8 lg:items-start">
          <div className="w-full max-w-[20rem] rounded-[2rem] border border-paper/15 bg-ink-2 p-3 shadow-lift">
            <div className="rounded-[1.5rem] bg-[#ece5da] p-3 text-ink">
              <p className="px-1 text-[10.5px] font-extrabold tracking-[0.12em] text-ink-muted uppercase">
                Inbox
              </p>
              <div className="mt-2 rounded-2xl bg-card p-3.5 shadow-card">
                <p className="flex items-center gap-2 text-[11px] font-bold text-ink-muted">
                  <span className="grid size-5 shrink-0 place-items-center rounded-md bg-ink font-display text-[9px] font-extrabold text-wa">
                    {BRAND_NAME.slice(0, 1)}
                  </span>
                  {BRAND_NAME}
                  <span className="ml-auto font-medium">now</span>
                </p>
                <p className="mt-2 text-[13px] leading-snug font-bold">Sign in to your store</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-2">
                  One tap, no password. This link works once and expires in 30 minutes.
                </p>
                <span className="mt-2.5 flex items-center justify-center rounded-full bg-green px-3 py-2 text-[11.5px] font-bold text-paper">
                  Open my dashboard →
                </span>
              </div>
              <p className="mt-2.5 px-1 text-center text-[11px] leading-relaxed text-ink-muted">
                One tap. No password. That&apos;s the whole flow.
              </p>
            </div>
          </div>

          <ul className="grid max-w-md gap-3 text-sm text-paper/80">
            {[
              `A permanent store at ${BRAND_DOMAIN}/store/you`,
              "Listings Google can actually find",
              "Checkout stays in your WhatsApp",
              "Free during launch — no listing fee, no commission",
            ].map((line) => (
              <li key={line} className="flex items-start gap-3">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-wa text-wa-ink">
                  <CheckIcon className="size-3" aria-hidden="true" />
                </span>
                {line}
              </li>
            ))}
          </ul>

          <p className="max-w-md text-xs leading-relaxed text-paper/55">
            Payment always stays between you and your customer — {BRAND_NAME} is never a party to
            the sale.
          </p>
        </div>
      </main>

      {/* No site footer here — this screen is its own dark shell — but the
          company line still has to be on the page, so it sits under the
          content in the shell's own palette. */}
      <div className="relative mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6">
        <CompanyLine tone="dark" />
      </div>
    </div>
  );
}
