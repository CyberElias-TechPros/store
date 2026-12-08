import { useEffect, useRef, useState } from "react";
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { BRAND_NAME } from "~/lib/brand";
import { AuthFrame, authAction } from "~/ui/components/AuthFrame";
import { completeOob, firebaseWebConfig } from "../lib/firebase-client";

/**
 * `/verify-email?oobCode=…&mode=verifyEmail`
 *
 * Where Firebase's "verify your email" link lands. The code is spent
 * automatically — unlike a password reset there is nothing to collect first,
 * so the user should not have to press anything.
 *
 * Note this is *not* the same as `/verify/app`, which is our own magic-link
 * hand-off into the app. Firebase's link arrives by email and has no session.
 */
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const config = firebaseWebConfig(env as unknown as Record<string, string | undefined>);
  return { configured: config !== null, config, brand: BRAND_NAME };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction = () => [
  { title: `Verify your email | ${BRAND_NAME}` },
  { name: "robots", content: "noindex, nofollow" },
];

type Phase =
  | { kind: "working" }
  | { kind: "done" }
  | { kind: "bad-code"; expired: boolean }
  | { kind: "unconfigured" }
  | { kind: "error"; message: string };

export default function VerifyEmail() {
  const { config } = useLoaderData() as LoaderData;
  const [params] = useSearchParams();
  const oobCode = params.get("oobCode");
  const mode = params.get("mode") ?? "verifyEmail";
  // The initial phase is derived, not assigned in an effect: every case here
  // is knowable on first render, and setting state inside an effect would cost
  // an extra render pass on the one page a user reaches from their inbox.
  const [phase, setPhase] = useState<Phase>(() => {
    if (!config) return { kind: "unconfigured" };
    if (!oobCode) return { kind: "bad-code", expired: false };
    if (mode !== "verifyEmail") return { kind: "working" };
    return { kind: "working" };
  });
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    if (!config || !oobCode) return;
    if (mode !== "verifyEmail") {
      // A reset link opened on the verify page; hand it to the right route.
      window.location.replace(`/reset-password${window.location.search}`);
      return;
    }

    void (async () => {
      try {
        await completeOob(config, "verifyEmail", oobCode);
        setPhase({ kind: "done" });
      } catch (error) {
        const code = (error as { code?: string } | null)?.code ?? "";
        if (code.includes("expired") || code.includes("invalid")) {
          setPhase({ kind: "bad-code", expired: code.includes("expired") });
        } else {
          setPhase({ kind: "error", message: "Could not verify your email. Try again." });
        }
      }
    })();
  }, [config, oobCode, mode]);

  const deepLink = "bizz://verify";

  return (
    <AuthFrame title="Verify your email">
      {phase.kind === "working" && (
        <p className="text-ink-muted" role="status">
          Verifying…
        </p>
      )}

      {phase.kind === "done" && (
        <>
          <p className="text-ink-2">
            Your email address is confirmed. Go back to the Bizz app and sign in — the same account
            also works here on bizz.name.ng.
          </p>
          <a className={authAction} href={deepLink}>
            Open the Bizz app
          </a>
        </>
      )}

      {phase.kind === "unconfigured" && (
        <p className="text-ink-2">
          This page is not switched on yet. You can still sign in with the email link option, which
          needs no verification step.
        </p>
      )}

      {phase.kind === "bad-code" && (
        <p className="text-ink-2">
          {phase.expired
            ? "This verification link has expired. Open the app and request a new one from the sign-in screen."
            : "This verification link is not valid. It may already have been used."}
        </p>
      )}

      {phase.kind === "error" && (
        <p className="text-clay-deep" role="alert">
          {phase.message}
        </p>
      )}

      <Link className="text-sm font-medium underline" to="/login" reloadDocument>
        Back to sign in
      </Link>
    </AuthFrame>
  );
}
