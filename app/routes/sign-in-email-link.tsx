import { useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { BRAND_NAME } from "~/lib/brand";
import { CompanyLine } from "~/ui/components/CompanyLine";
import {
  EMAIL_FOR_SIGN_IN_KEY,
  completeEmailLinkSignIn,
  firebaseWebConfig,
} from "../lib/firebase-client";
import { useEffect, useRef, useState } from "react";

/**
 * `/sign-in-email-link`
 *
 * Where Firebase's web sign-in link lands when the click did not come from
 * an Android device. (On Android the same email is addressed to the app,
 * which intercepts `/__/auth/links` before a browser ever sees it.)
 *
 * Two rules from the Firebase docs are enforced here and must not be "tidied
 * away" later:
 *
 *  1. The address the link was sent to is read from `localStorage`, never from
 *     a query parameter. Firebase's own guidance: "Do not pass the user's
 *     email in the redirect URL parameters and re-use it as this may enable
 *     session injections."
 *  2. If no address is stored (different browser, cleared data), the user is
 *     asked for it. Firebase compares it against the one the link was sent to
 *     and fails the attempt on a mismatch, so asking is safe and guessing is
 *     not.
 */
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const config = firebaseWebConfig(env as unknown as Record<string, string | undefined>);
  return { config };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction = () => [
  { title: `Sign in | ${BRAND_NAME}` },
  { name: "robots", content: "noindex, nofollow" },
];

type Phase =
  | { kind: "checking" }
  | { kind: "ask-email" }
  | { kind: "working" }
  | { kind: "done" }
  | { kind: "not-a-link" }
  | { kind: "unconfigured" }
  | { kind: "error"; message: string };

export default function SignInEmailLink() {
  const { config } = useLoaderData() as LoaderData;
  const [params] = useSearchParams();
  // Derived, not assigned in the effect: without a web config there is
  // nothing to check, so start there instead of rendering a spinner first.
  const [phase, setPhase] = useState<Phase>(() =>
    config ? { kind: "checking" } : { kind: "unconfigured" },
  );
  const [email, setEmail] = useState("");
  const started = useRef(false);

  // The full link Firebase sent, including its `oobCode` query.
  //
  // This was previously reconstructed as
  // `https://${authDomain}/sign-in-email-link`, which is a different URL: the
  // `oobCode` lives in the query string of the page we were *redirected to*,
  // not on the auth domain. `signInWithEmailLink` needs the real one — it reads
  // the code out of it — so the reconstructed value could never succeed.
  //
  // Read from the browser only. `useSearchParams` would be the idiomatic hook,
  // but this value must not change after mount (Firebase's link is single-use),
  // and it must not be part of what the effect depends on.
  const href = useRef<string>("");
  if (!href.current && typeof window !== "undefined") {
    href.current = window.location.href;
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    if (!config) return;

    void (async () => {
      const remembered = localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY);
      if (!remembered) {
        // Asking costs nothing and is safe: Firebase compares the answer
        // against the address the link was minted for and rejects a mismatch.
        setPhase({ kind: "ask-email" });
        return;
      }
      setPhase({ kind: "working" });
      await complete(remembered);
    })();

    async function complete(address: string) {
      if (!config) return;
      // `completeEmailLinkSignIn` owns initialisation and the whole SDK
      // sequence. Calling `getAuth()` here directly is what produced
      // "No Firebase App '[DEFAULT]' has been created" for every emailed link:
      // nothing on this page had run `initializeApp`.
      const result = await completeEmailLinkSignIn(config, address, href.current);
      if (!result.ok) {
        if (result.code === "NEEDS_EMAIL") {
          setPhase({ kind: "ask-email" });
          return;
        }
        setPhase({
          kind: result.code === "NOT_A_LINK" ? "not-a-link" : "error",
          message: result.message,
        } as never);
        return;
      }
      await exchange(result.idToken);
    }
  }, [config, href]);

  /**
   * Hand the Firebase token to our server, which is what actually issues a Bizz
   * session. Firebase's token alone would leave this page signed in to Firebase
   * and nobody else.
   */
  async function exchange(idToken: string) {
    try {
      const response = await fetch("/api/v1/mobile/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setPhase({
          kind: "error",
          message: body?.error?.message ?? "Could not complete sign-in.",
        });
        return;
      }
      localStorage.removeItem(EMAIL_FOR_SIGN_IN_KEY);
      setPhase({ kind: "done" });
      // Go where the sign-in is *for*. Stopping on a screen that says "you are
      // signed in" with a link to click makes the person do the last step of a
      // flow they already finished — and if they close the tab instead, it
      // looks like nothing happened. The hard navigation (not a client-side
      // transition) guarantees every loader, including the dashboard's, reads
      // the new HttpOnly cookie rather than reusing cached route data.
      //
      // A short beat first, so the confirmation is not a flash of text that
      // never gets read: `prefers-reduced-motion` users skip it entirely.
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      window.setTimeout(() => window.location.assign("/dashboard"), reduced ? 0 : 1200);
    } catch {
      setPhase({ kind: "error", message: "Network problem. Check your connection and retry." });
    }
  }

  async function submitAddress(event: React.FormEvent) {
    event.preventDefault();
    if (!config || !email.includes("@")) return;
    setPhase({ kind: "working" });
    const result = await completeEmailLinkSignIn(config, email, href.current);
    if (!result.ok) {
      setPhase({
        kind: "error",
        message:
          result.code === "NEEDS_EMAIL"
            ? "That address does not match the one this link was sent to."
            : result.message,
      });
      return;
    }
    await exchange(result.idToken);
  }

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center gap-5 px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>

      {phase.kind === "checking" && (
        <p className="text-neutral-600" role="status">
          Checking your link…
        </p>
      )}

      {phase.kind === "unconfigured" && (
        <p className="text-neutral-700">
          Sign-in links are handled inside the Bizz app. Open the app and use the “Email link”
          option there.
        </p>
      )}

      {phase.kind === "not-a-link" && (
        <p className="text-neutral-700">
          This page expects a sign-in link. Open the app to sign in, or request a new link from
          there.
        </p>
      )}

      {phase.kind === "working" && (
        <p className="text-neutral-600" role="status">
          Signing you in…
        </p>
      )}

      {phase.kind === "ask-email" && (
        <form onSubmit={submitAddress} className="flex flex-col gap-4">
          <p className="text-neutral-700">
            This link was sent to an email address. Type it to confirm — the link only works for the
            address it was sent to.
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">Email address</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-xl border border-neutral-300 px-4 py-3"
            />
          </label>
          <button
            type="submit"
            className="rounded-full bg-emerald-600 px-6 py-3 font-semibold text-white"
          >
            Continue
          </button>
        </form>
      )}

      {phase.kind === "done" && (
        <>
          <p className="text-neutral-700">You are signed in. Taking you to your dashboard…</p>
          {/* Still a real link, not only a timer: if the redirect is blocked,
              interrupted, or simply slower than the person, this is the way
              out, and it works with JavaScript disabled. */}
          <a className="font-medium underline" href="/dashboard">
            Go now
          </a>
        </>
      )}

      {phase.kind === "error" && (
        <p className="text-red-700" role="alert">
          {phase.message}
        </p>
      )}

      <p className="text-xs text-neutral-500">
        {params.get("mode") === "signIn" ? "" : ""}
        The same account works here and in the Bizz app.
      </p>

      <CompanyLine tone="light" className="mt-4" />
    </main>
  );
}
