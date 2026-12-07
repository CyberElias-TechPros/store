import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Box, Button, Card, CardContent, Stack, Typography } from "@mui/material";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { Wordmark } from "~/ui/components/SiteHeader";
import { CompanyLine } from "~/ui/components/CompanyLine";

/**
 * Landing page for the *app* magic link (`/verify/app?token=…`).
 *
 * The email Bizz sends when you sign in from the Android app points here. On a
 * phone with the app installed this URL is an App Link the app claims
 * (`autoVerify` in its manifest + `/.well-known/assetlinks.json`), so the tap
 * opens the app directly and this page is never seen. It is the fallback for
 * every other case — app not installed, link opened on a desktop, or App Link
 * verification still pending — and offers two ways forward over the same
 * one-time token: open the app explicitly (an `intent://` URL, which works
 * even before domain verification lands) or finish in the browser, exactly as
 * the web's `/auth/verify` would. Whichever consumes the token first wins.
 */

export const meta: MetaFunction = () => [
  { title: `Sign in — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/** Must match `applicationId` in android/app/build.gradle.kts. */
export const APP_PACKAGE = "ng.name.bizz";

export async function loader({ request }: LoaderFunctionArgs) {
  const token = new URL(request.url).searchParams.get("token");
  // Same bounds as `verifyMagicLinkSchema`; a malformed token gets the same
  // "request a new link" page as an expired one, so nothing is leaked here.
  const valid = token !== null && token.length >= 10 && token.length <= 512;
  return { token: valid ? token : null, appPackage: APP_PACKAGE, domain: BRAND_DOMAIN };
}

export default function VerifyApp() {
  const { token, appPackage, domain } = useLoaderData<typeof loader>();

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
                    You requested this link from the {BRAND_NAME} app. Open it on your phone to
                    finish signing in, or continue here in the browser.
                  </Typography>
                  <Button
                    variant="contained"
                    size="large"
                    fullWidth
                    href={`intent://${domain}/verify/app?token=${encodeURIComponent(token)}#Intent;scheme=https;package=${appPackage};end`}
                  >
                    Open the {BRAND_NAME} app
                  </Button>
                  <Button
                    variant="outlined"
                    size="large"
                    fullWidth
                    component={RouterLink}
                    to={`/auth/verify?token=${encodeURIComponent(token)}`}
                  >
                    Continue on the web
                  </Button>
                  <Typography variant="body2" color="text.secondary">
                    Don&apos;t have the app? Install {BRAND_NAME} from Google Play, then request a
                    new link from the app.
                  </Typography>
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
