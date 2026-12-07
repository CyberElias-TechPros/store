import { Link as RouterLink, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { Box, Button, Card, CardContent, Stack, Typography } from "@mui/material";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { Wordmark } from "~/ui/components/SiteHeader";
import { CompanyLine } from "~/ui/components/CompanyLine";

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
    <Box sx={{ minHeight: "100dvh", display: "grid", placeItems: "center", p: 2 }}>
      {/* A standalone page still has to say whose it is and offer a way back:
          the same wordmark-over-card arrangement as the sign-in page. */}
      <Stack spacing={3} sx={{ width: "100%", maxWidth: 440, alignItems: "center" }}>
        <RouterLink to="/" aria-label={`${BRAND_NAME} home`} style={{ display: "inline-flex" }}>
          <Wordmark tone="light" />
        </RouterLink>
        <Card sx={{ width: "100%" }}>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h5" component="h1">
                Sign in to {BRAND_NAME}
              </Typography>

              {token ? (
                <>
                  <Typography variant="body1" color="text.secondary">
                    Finish signing in to {BRAND_NAME}. You don&apos;t need to enter your email
                    again.
                  </Typography>
                  {appLink && (
                    <Button variant="contained" size="large" fullWidth href={appLink}>
                      Open the {BRAND_NAME} app
                    </Button>
                  )}
                  <form method="post" action={APP_VERIFY_PATH}>
                    <input type="hidden" name="token" value={token} />
                    <Button type="submit" variant="outlined" size="large" fullWidth>
                      Continue on the web
                    </Button>
                  </form>
                </>
              ) : (
                <Typography variant="body1" color="text.secondary">
                  This sign-in link is incomplete or has already been used. Request a new one from
                  the app or from the{" "}
                  <RouterLink to="/login" reloadDocument style={{ fontWeight: 600 }}>
                    sign-in page
                  </RouterLink>
                  .
                </Typography>
              )}
            </Stack>
          </CardContent>
        </Card>
      </Stack>

      {/* The app hands users here from an email link, so this page can be the
          first thing someone sees of the platform — and it is the page most
          likely to be open when a user asks "who runs this?". */}
      <CompanyLine tone="dark" className="px-4 pb-8" />
    </Box>
  );
}
