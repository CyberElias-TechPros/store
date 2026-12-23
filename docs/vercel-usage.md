# Vercel usage: what runs where, and why

Production is on Vercel **Hobby**, which includes 4 hours of Active CPU, 360 GB-hours
of memory and 1,000,000 function invocations a month. Going over pauses the site with a
`503 DEPLOYMENT_PAUSED` that does not lift by itself. CPU is the scarce one: waiting for
Turso is free, rendering React is not.

## What was spending it

Measured on the production build in a sandbox (43 seeded products), so treat the ratios as
the finding, not the absolute numbers. Vercel's own usage page is the authority.

| Work | Before | After |
| --- | --- | --- |
| Starting an instance: loading code | 1,695–1,961 ms CPU | 201–236 ms |
| Starting an instance: first page | 325–393 ms | 196–223 ms |
| A product page, instance already warm | 33 ms every time | 24 ms once per change, then no function call |
| A scanner asking for `/wp-login.php` | 3 ms, plus a cold start | about 0, plus the smaller cold start |

A quiet site is mostly cold starts, which is why bundling mattered more than any query.

## How public pages are cached

`server/public-cache.ts` holds the rules and explains each one. In short:

- Vercel's CDN keeps the pages named in `PUBLIC_PAGES`; anything not listed is not cached.
- Any database write that could change a public page **deletes** every cached page before the
  write's own response is sent. A hidden listing is gone when the moderator's click returns.
- If a purge fails, or someone edits Turso directly, pages catch up within an hour
  (`/requests`: five minutes, because requests expire without a write).
- Browsers always revalidate. Searches with a typed `q` are never cached, so the
  search-gap report still counts them.

### The rule for anyone changing a public page

**A public loader must return the same thing to every visitor.** No session, cookie, IP or
random value. What depends on the visitor goes through `POST /api/v1/visits` (view counts,
review eligibility) or is added in the browser (`src/ui/page-visit.tsx` puts the visit's
value on `/go/…` links). `/login`, `/enquiries` and `/dashboard` are private and not cached.

A new table counts as public until it is added to `PRIVATE_TABLES`. That costs extra purges,
never a stale page.

### Checking it in production

```bash
curl -sI https://bizz.name.ng/ | grep -i x-vercel-cache   # MISS, then HIT on the second call
```

Then hide a listing and load its page: it must be a 404 at once. A `cdn_purge_failed` line in
the function logs means purges are not getting through. To turn caching off, set
`PUBLIC_CDN_CACHE=off` on Vercel and redeploy.

Do **not** add a Cloudflare "Cache Everything" rule for HTML. Cloudflare sits in front of
Vercel and our purge does not reach it, so hidden listings would stay up.

## What else is, or could be, off Vercel

| Work | Where it runs | Note |
| --- | --- | --- |
| Product photos and logos | Cloudflare R2, `media.bizz.name.ng` | Vercel still answers the first request with a redirect, without running a function |
| Photo resizing, HEIC, OCR | The seller's browser | Already client-side |
| View counts and WhatsApp taps | Cloudflare Worker, once deployed: [`edge-worker.md`](./edge-worker.md) | Free plan. With it, a visit to a cached product or shop page runs nothing on Vercel |
| Scanner traffic | **Move to a Cloudflare WAF rule** | Free. Block `/wp-*`, `*.php`, `/.env`, `/.git`: they then never reach Vercel |
| Rate limits on sign-in and reports | **Add a Cloudflare rate-limiting rule** | The in-app limit is per instance |
| Dropship sync | GitHub Actions, by way of Vercel or directly to Turso | Paused. Run directly it uses no Vercel CPU, but skips the purge, so pages lag by up to an hour |
| Android enquiry check | Phone, every 6 hours | Was every 15 minutes; push notifications remain the main path |
| Page rendering | Vercel | The Cloudflare free plan allows 10 ms CPU per request and an uncached render needs about 20–30 ms, so moving it means the paid plan |
