import { useState } from "react";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { cx } from "~/ui/cx";
import { useToast } from "~/ui/components/Toast";
import { AlertIcon, CheckIcon, InfoIcon, StoreIcon, WhatsAppIcon } from "~/ui/components/icons";

export const meta: MetaFunction = () => [
  { title: `Sign in — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request }: LoaderFunctionArgs) {
  // Set by the settings page after a successful account deletion, so the person
  // is told it worked instead of being dropped on a form and left wondering.
  return { accountDeleted: new URL(request.url).searchParams.get("deleted") === "1" };
}

type Config = { turnstileSiteKey: string | null; devLinks: boolean };

export default function Login() {
  const { accountDeleted } = useLoaderData<typeof loader>();
  const { show } = useToast();
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function requestLink(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const configRes = await fetch("/api/v1/auth/config");
      const config = (await configRes.json()) as { success: true; data: Config };
      const payload: Record<string, unknown> = { email };
      // Turnstile widget wiring arrives when the site key is configured (M5).
      if (config.data.turnstileSiteKey && window.turnstile) {
        payload.turnstileToken = window.turnstile.getResponse();
      }
      const res = await fetch("/api/v1/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as
        | { success: true; data: { devLink?: string } }
        | { success: false; error: { message: string } };
      if (!body.success) {
        setError(body.error.message ?? "Could not send the link.");
        return;
      }
      setSent(true);
      setDevLink(body.data.devLink ?? null);
      show("Sign-in link sent");
    } catch {
      setError("Network error — try again.");
    } finally {
      setSending(false);
    }
  }

  const field =
    "w-full rounded-2xl border border-line bg-white px-4 py-3 text-sm text-ink outline-none " +
    "transition-colors placeholder:text-ink-muted/70 focus:border-wa-deep";

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-ink text-paper">
      <div className="grain-light absolute inset-0 opacity-40" aria-hidden="true" />
      <div
        className="glow-wa absolute -top-40 -right-32 size-[28rem] rounded-full opacity-20 blur-3xl"
        aria-hidden="true"
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="relative mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:py-20"
      >
        {/* The left column is the argument, not decoration: a vendor deciding
            whether to hand over an email address should see what they get. */}
        <div className="hidden lg:block">
          <RouterLink to="/" className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-wa text-ink">
              <WhatsAppIcon className="size-4.5" />
            </span>
            <span className="font-display text-xl font-extrabold tracking-tight">
              {BRAND_NAME}
              <span className="text-wa">.</span>
            </span>
          </RouterLink>
          <h2 className="mt-8 font-display text-4xl leading-tight font-extrabold tracking-tight">
            Your catalogue,
            <span className="block text-wa">live in a minute.</span>
          </h2>
          <ul className="mt-8 space-y-3 text-sm text-paper/75">
            {[
              "Post each item once — no 24-hour reposting",
              "One permanent link for your WhatsApp bio and Status",
              "Buyers tap to order and land in your chat",
            ].map((line) => (
              <li key={line} className="flex items-start gap-3">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-wa/15 text-wa">
                  <CheckIcon className="size-3" />
                </span>
                {line}
              </li>
            ))}
          </ul>
          <p className="mt-8 text-xs text-paper/50">
            Free during launch. No listing fee, no commission — payment stays between you and your
            customer.
          </p>
        </div>

        <div className="mx-auto w-full max-w-md">
          <div className="rounded-3xl border border-line bg-paper p-6 text-ink shadow-lift sm:p-8">
            {/* This screen has no site chrome, so it carries its own way out:
                nobody should ever be isolated on a sign-in form. */}
            <RouterLink
              to="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted underline-offset-4 transition-colors hover:text-wa-dark hover:underline"
            >
              ← Back to {BRAND_NAME}
            </RouterLink>
            <span className="mt-3 grid size-11 place-items-center rounded-2xl bg-ink text-wa lg:hidden">
              <StoreIcon className="size-5" />
            </span>
            <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight lg:mt-0">
              Sign in
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              We&apos;ll email you a one-time link — no password to remember.
            </p>

            {accountDeleted ? (
              <div className="mt-5 flex gap-3 rounded-2xl border border-wa-deep/25 bg-wa/10 p-4">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-wa-dark" />
                <p className="text-sm leading-relaxed text-ink-soft">
                  Your account, store and listings have been deleted. If you change your mind you
                  can start again with a new store at any time.
                </p>
              </div>
            ) : null}

            {sent ? (
              <div className="mt-6 space-y-3">
                <div className="flex gap-3 rounded-2xl border border-wa-deep/25 bg-wa/10 p-4">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-wa-dark" />
                  <p className="text-sm leading-relaxed text-ink-soft">
                    Check <strong className="font-semibold text-ink">{email}</strong> for your
                    sign-in link. It expires in 30 minutes and works once.
                  </p>
                </div>

                {devLink ? (
                  <div className="flex gap-3 rounded-2xl border border-line bg-white p-4">
                    <InfoIcon className="mt-0.5 size-4 shrink-0 text-wa-dark" />
                    <p className="text-sm leading-relaxed text-ink-soft">
                      Development mode —{" "}
                      <a
                        href={devLink}
                        className="font-semibold text-wa-dark underline underline-offset-2"
                      >
                        click here to sign in now
                      </a>
                      .
                    </p>
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() => setSent(false)}
                  className="press text-sm font-semibold text-ink-muted underline-offset-4 hover:text-ink hover:underline"
                >
                  Use a different email
                </button>
              </div>
            ) : (
              <form onSubmit={requestLink} noValidate className="mt-6 space-y-4">
                {error ? (
                  <div
                    className="flex gap-3 rounded-2xl border border-clay/30 bg-clay/10 p-4"
                    role="alert"
                    aria-live="assertive"
                  >
                    <AlertIcon className="mt-0.5 size-4 shrink-0 text-clay" />
                    <p className="text-sm leading-relaxed text-ink-soft">{error}</p>
                  </div>
                ) : null}

                <div>
                  <label
                    htmlFor="email"
                    className="mb-1.5 block text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase"
                  >
                    Email address
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    autoFocus
                    autoComplete="email"
                    placeholder="you@yourshop.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={field}
                  />
                </div>

                <button
                  type="submit"
                  disabled={sending || email.trim().length < 3}
                  className={cx(
                    "press w-full rounded-full px-5 py-3.5 text-sm font-bold transition-colors",
                    sending || email.trim().length < 3
                      ? "cursor-not-allowed bg-line text-ink-muted"
                      : "bg-wa text-ink shadow-card hover:bg-wa/85",
                  )}
                >
                  {sending ? "Sending…" : "Email me a sign-in link"}
                </button>

                <p className="text-center text-xs text-ink-muted">
                  No account yet? Just enter your email — we create your store when you first sign
                  in.
                </p>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

declare global {
  interface Window {
    turnstile?: { getResponse: () => string | undefined };
  }
}
