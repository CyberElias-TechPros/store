# Production media offload

Vercel redirects `/media/logos/*` and `/media/products/*` on `bizz.name.ng` to
`https://media.bizz.name.ng/logos/*` and `/products/*` before the React Router
function runs. The 307 redirect keeps existing web, Android and indexed URLs
working; the browser still contacts Vercel for the redirect, but image bytes are
served by the media host. Redirects are temporary to make rollback possible.
Other hosts, including hosted previews and local development, keep using the
existing `/media/*` handler and their own storage.

## Before release

- In Cloudflare, connect `media.bizz.name.ng` to the **same production R2
  bucket** used by Vercel. DNS resolution alone does not prove it is connected.
  Public access exposes all objects in that bucket, not only the two redirected
  prefixes: audit existing contents and do not use the bucket for private data.
- Verify a known existing logo and product variant directly on the media host
  return the expected bytes and content type. Check cache policy and Cloudflare
  custom-domain settings. R2 object metadata is not guaranteed to have the same
  one-year Cache-Control header as the old function; configure an appropriate
  cache policy and a purge procedure for deletion/moderation before caching.
- Confirm the R2 host's CORS and Cross-Origin-Resource-Policy headers permit
  image use by the site and Android as needed. Check that the images load after
  redirects with the site's CSP, including in a real browser and the Android app.
- Deploy only after these checks pass. After deployment, verify a production
  `/media/products/<known-key>` and `/media/logos/<known-key>` return a 307
  pointing to the expected HTTPS URL and that following each redirect returns
  the correct image. Compare `/media/*` function invocations before and after.
  An edge redirect is not a direct asset URL: it still incurs the first request
  to Vercel and an extra browser round trip.
- To roll back, remove the redirects in `vercel.json` and redeploy. Existing
  `/media/*` URLs and the function handler remain in place. No objects or
  database keys are moved by this change.
