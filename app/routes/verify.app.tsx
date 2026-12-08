import { Link as RouterLink, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { AuthFrame, authAction } from "~/ui/components/AuthFrame";

import { APP_VERIFY_PATH } from "~/modules/auth/magic-link";
import { verifyMagicLinkSchema } from "~/modules/auth/schema";
import { cloudflareContext } from "../cloudflare";
import { finishBrowserMagicLink } from "../lib/magic-link.server";

/**
 * Bizz sign-in link. Android can claim this URL directly. Otherwise the GET
 * shows both options without spending the token on an inbox preview or scanner.
 */
export const meta: MetaFunction = () => [
  { title: `Sign in — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/** Must match `applicationId` in android/app/build.gradle.kts. */
export const APP_PACKAGE = "ng.name.bizz";

export function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const parsed = verifyMagicLinkSchema.safeParse({ token: url.searchParams.get("token") });
  const token = parsed.success ? parsed.data.token : null;
  // Only link to the installed app from the domain it actually claims. A
  // preview build can use another database; don't hand its token to production.
  const appLink =
    token && url.origin === `https://${BRAND_DOMAIN}`
      ? `intent://${BRAND_DOMAIN}${APP_VERIFY_PATH}?token=${encodeURIComponent(token)}#Intent;scheme=https;package=${APP_PACKAGE};end`
      : null;
  return { token, appLink };
}

export async function action({ request, context }: ActionFunctionArgs) {
  // Require the explicit same-origin browser confirmation, not a POST from
  // another site trying to sign a visitor into someone else's account.
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    return new Response("Open the sign-in link again to continue.", { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  const parsed = verifyMagicLinkSchema.safeParse({ token: form?.get("token") });
  const { env } = context.get(cloudflareContext);
  return finishBrowserMagicLink(request, env, parsed.success ? parsed.data.token : null, 303);
}

export default function VerifyApp() {
  const { token, appLink } = useLoaderData<typeof loader>();

  return (
    <AuthFrame title={`Sign in to ${BRAND_NAME}`}>
      {token ? (
        <>
          <p className="text-ink-2">
            Continue in your browser or open Bizz on Android. You don&apos;t need to enter your
            email again.
          </p>
          {appLink ? (
            <a className={authAction} href={appLink}>
              Open the {BRAND_NAME} app
            </a>
          ) : null}
          <form method="post" action={APP_VERIFY_PATH}>
            <input type="hidden" name="token" value={token} />
            <button className={authAction} type="submit">
              Continue on the web
            </button>
          </form>
        </>
      ) : (
        <p className="text-ink-2">
          This sign-in link is incomplete or has already been used. Request a new one from the app
          or from the{" "}
          <RouterLink to="/login" reloadDocument className="font-bold text-green underline">
            sign-in page
          </RouterLink>
          .
        </p>
      )}
    </AuthFrame>
  );
}
