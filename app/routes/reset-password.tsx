import { useEffect, useRef, useState } from "react";
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { BRAND_NAME } from "~/lib/brand";
import { CompanyLine } from "~/ui/components/CompanyLine";
import { completeOob, firebaseWebConfig } from "../lib/firebase-client";

/**
 * `/reset-password?oobCode=…&mode=resetPassword`
 *
 * Where Firebase's "reset your password" email lands. Firebase owns the email
 * and the code; this page only collects the new password and hands it back.
 *
 * The code is read here rather than in the loader because it is single-use —
 * a loader re-runs on client navigations, and a GET that spends it would let a
 * link-preview bot in the mailbox burn the reset before the user clicked it.
 */
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  // Only the *presence* of config crosses the wire; the values stay server-side
  // and are re-read in the browser below via the same env-injected globals the
  // rest of the site uses.
  return {
    configured: firebaseWebConfig(env as unknown as Record<string, string | undefined>) !== null,
    config: firebaseWebConfig(env as unknown as Record<string, string | undefined>),
    brand: BRAND_NAME,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction = () => [
  { title: `Reset your password | ${BRAND_NAME}` },
  // The only page on the site that must never be indexed: the URL carries a
  // credential.
  { name: "robots", content: "noindex, nofollow" },
];

type Phase =
  | { kind: "working" }
  | { kind: "form"; email: string | null }
  | { kind: "done" }
  | { kind: "bad-code"; expired: boolean }
  | { kind: "unconfigured" }
  | { kind: "error"; message: string };

export default function ResetPassword() {
  const { config } = useLoaderData() as LoaderData;
  const [params] = useSearchParams();
  const oobCode = params.get("oobCode");
  const mode = params.get("mode") ?? "resetPassword";

  // Derived on first render — see the note in verify-email.tsx.
  const [phase, setPhase] = useState<Phase>(() => {
    if (!config) return { kind: "unconfigured" };
    if (!oobCode) return { kind: "bad-code", expired: false };
    return { kind: "working" };
  });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const checked = useRef(false);

  useEffect(() => {
    if (checked.current) return;
    checked.current = true;

    if (!config || !oobCode) return;
    if (mode !== "resetPassword") {
      // Someone pasted a verify link onto the reset page; send them to the
      // right one instead of confusing them with an "invalid code" message.
      window.location.replace(`/verify-email${window.location.search}`);
      return;
    }

    void (async () => {
      const { checkOobCode } = await import("../lib/firebase-client");
      const result = await checkOobCode(config, "resetPassword", oobCode);
      setPhase(
        result.state === "ready"
          ? { kind: "form", email: result.email }
          : { kind: "bad-code", expired: result.state === "expired" },
      );
    })();
  }, [config, oobCode, mode]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!config || !oobCode || password.length < 6 || password !== confirm) return;
    setSubmitting(true);
    try {
      await completeOob(config, "resetPassword", oobCode, password);
      setPhase({ kind: "done" });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? "";
      setPhase(
        code.includes("expired") || code.includes("invalid")
          ? { kind: "bad-code", expired: code.includes("expired") }
          : { kind: "error", message: "Could not update your password. Try again." },
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center gap-5 px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>

      {phase.kind === "working" && (
        <p className="text-neutral-600" role="status">
          Checking your link…
        </p>
      )}

      {phase.kind === "unconfigured" && (
        <>
          <p className="text-neutral-700">
            Password reset is not switched on for this site yet. Until it is, use the sign-in link
            option in the app or on the web — no password needed.
          </p>
          <Link className="font-medium underline" to="/login" reloadDocument>
            Back to sign in
          </Link>
        </>
      )}

      {phase.kind === "bad-code" && (
        <>
          <p className="text-neutral-700">
            {phase.expired
              ? "This reset link has expired. Links are valid for one hour."
              : "This reset link is not valid. It may already have been used."}
          </p>
          <p className="text-neutral-700">
            Request a new one from the sign-in screen — open the app and tap “Forgot password?”.
          </p>
          <Link className="font-medium underline" to="/login" reloadDocument>
            Back to sign in
          </Link>
        </>
      )}

      {phase.kind === "form" && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {phase.email && (
            <p className="text-neutral-700">
              Setting a new password for <strong>{phase.email}</strong>.
            </p>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">New password</span>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-xl border border-neutral-300 px-4 py-3"
            />
            <span className="text-xs text-neutral-500">At least 6 characters.</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">Confirm password</span>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="rounded-xl border border-neutral-300 px-4 py-3"
            />
            {confirm.length > 0 && confirm !== password && (
              <span className="text-xs text-red-600">The two passwords do not match.</span>
            )}
          </label>
          <button
            type="submit"
            disabled={submitting || password.length < 6 || password !== confirm}
            className="rounded-full bg-emerald-600 px-6 py-3 font-semibold text-white disabled:opacity-50"
          >
            {submitting ? "Saving…" : "Save new password"}
          </button>
        </form>
      )}

      {phase.kind === "done" && (
        <>
          <p className="text-neutral-700">
            Your password has been changed. Open the app and sign in with your new password.
          </p>
          <Link className="font-medium underline" to="/login" reloadDocument>
            Back to sign in
          </Link>
        </>
      )}

      {phase.kind === "error" && (
        <p className="text-red-700" role="alert">
          {phase.message}
        </p>
      )}

      <CompanyLine tone="light" className="mt-4" />
    </main>
  );
}
