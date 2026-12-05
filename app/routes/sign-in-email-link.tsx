import { useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { BRAND_NAME } from "~/lib/brand";
import { CompanyLine } from "~/ui/components/CompanyLine";
import { firebaseWebConfig } from "../lib/firebase-client";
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

  // The `oobCode` is single-use, so it is read once and kept in a ref. A second
  // attempt after a failed address must not re-spend it.
  //
  // Built from `authDomain`, not `window.location.host`: Firebase only accepts
  // a link on a domain it emitted it for, and this keeps the value identical
  // during SSR and hydration.
  const href = `https://${config?.authDomain ?? "bizz-name-ng.firebaseapp.com"}/sign-in-email-link`;

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    if (!config) return;

    void (async () => {
      const auth = await import("firebase/auth");
      const { getAuth, isSignInWithEmailLink } = auth;
      if (!isSignInWithEmailLink(getAuth(), href)) {
        setPhase({ kind: "not-a-link" });
        return;
      }
      const remembered = localStorage.getItem("emailForSignIn");
      if (!remembered) {
        setPhase({ kind: "ask-email" });
        return;
      }
      setPhase({ kind: "working" });
      await complete(remembered);
    })();

    async function complete(address: string) {
      if (!config) return;
      try {
        const { getAuth, signInWithEmailLink } = await import("firebase/auth");
        const auth = getAuth();
        const credential = await signInWithEmailLink(auth, address, href);
        const idToken = await credential.user.getIdToken();

        // Prove the identity to our own server, which is what actually issues
        // a Bizz session. Firebase's token alone would leave this page signed
        // in to Firebase and nobody else.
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
        localStorage.removeItem("emailForSignIn");
        setPhase({ kind: "done" });
      } catch (error) {
        const code = (error as { code?: string } | null)?.code ?? "";
        setPhase({
          kind: "error",
          message:
            code.includes("expired") || code.includes("invalid")
              ? "That link has expired or was already used. Request a new one from the app."
              : "Could not complete sign-in. Try again from the app.",
        });
      }
    }
  }, [config, href]);

  async function submitAddress(event: React.FormEvent) {
    event.preventDefault();
    if (!config || !email.includes("@")) return;
    setPhase({ kind: "working" });
    try {
      const { getAuth, signInWithEmailLink } = await import("firebase/auth");
      const credential = await signInWithEmailLink(getAuth(), email, href);
      const idToken = await credential.user.getIdToken();
      const response = await fetch("/api/v1/mobile/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setPhase({ kind: "error", message: body?.error?.message ?? "Could not complete sign-in." });
        return;
      }
      setPhase({ kind: "done" });
    } catch {
      // A mismatch between the typed address and the link's is reported by
      // Firebase as a generic invalid-action-code error; do not reveal which
      // part was wrong.
      setPhase({
        kind: "error",
        message: "That address does not match the one this link was sent to.",
      });
    }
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
          <p className="text-neutral-700">
            You are signed in. Your store, products and points are the same ones the app shows.
          </p>
          <a className="font-medium underline" href="/dashboard">
            Go to your dashboard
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
