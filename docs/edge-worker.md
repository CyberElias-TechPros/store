# The edge Worker: view counts and WhatsApp taps

`workers/edge/` is a small Cloudflare Worker (`bizz-edge`) on the **free** plan. Cloudflare
already sits in front of `bizz.name.ng`; the Worker takes over two paths there and leaves the
rest to Vercel.

| Path | What the Worker does | What still reaches Vercel |
| --- | --- | --- |
| `POST /api/v1/visits` | Counts the view, says whether this browser may review | Nothing |
| `GET /go/whatsapp/*` | Opens the chat, counts the enquiry, sets the review cookie | One background call per **new** enquiry, to alert the seller. Repeat taps and link previews: nothing |

The alert stays on Vercel because the email and push credentials live there. The buyer does not
wait for it.

It runs the site's own code (`src/modules/storefront/visits.ts`,
`src/modules/enquiries/open-chat.ts`), so change behaviour there, not in the Worker. **After
changing either, or anything they import, run the workflow again**: merging to `main` updates
Vercel only.

## If something goes wrong

A missing secret, a slow or unreachable database, a link it cannot verify: the Worker passes the
request to Vercel, which answers as it did before. Look for `edge_fallback` and
`announce_failed` in the Worker's logs.

Two limits it cannot step aside from by itself:

- **100,000 requests a day.** Past the limit, a route set to **Fail open** sends requests straight
  to Vercel; otherwise visitors see an error. Both routes must have it (step 4 below).
- **10 ms of CPU per request.** Going over shows the visitor error 1102. Measured in Cloudflare's
  local runtime, including the test harness's own 1–3 ms: a view is about 2 ms (4–6 on a fresh
  instance) and a tap about 5 ms (10–16 on a fresh instance). Cloudflare tolerates an occasional
  overrun. Watch *Exceeded CPU limit* on the Worker's Metrics page for the first days; if taps
  show up there, remove the `/go/whatsapp/*` route and keep the view counts.

## Setting it up

`bizz.name.ng` must be an active site in the Cloudflare account that will own the Worker, with
its DNS record proxied (orange cloud).

1. Deploy the site first. The Worker needs `POST /api/v1/enquiries/announce` to exist.
2. In Cloudflare: My Profile → API Tokens → Create Token → **Edit Cloudflare Workers**. Limit it to
   that account and to the zone `bizz.name.ng`.
3. In GitHub: Settings → Secrets and variables → Actions, add:

   | Secret | Value |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | The token from step 2 |
   | `TOKEN_SIGNING_KEY` | The same value Vercel has. Without it only view counts move |
   | `CLOUDFLARE_ACCOUNT_ID` | Only if the token can see more than one account |
   | `TURSO_EDGE_TOKEN` | Optional, recommended: see below |

   `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are already there for the migration workflow.
4. Actions → **Edge Worker** → Run workflow, on `main`. The first run uploads the Worker, then
   fails its check because nothing is routed to it yet. In Cloudflare, open `bizz.name.ng` →
   Workers Routes and add two routes to `bizz-edge`, both with request limit failure mode
   **Fail open**:
   - `https://bizz.name.ng/api/v1/visits`
   - `https://bizz.name.ng/go/whatsapp/*`
5. Run the workflow again. It deploys and checks the live site. If Cloudflare refuses, its reason
   is shown under *Annotations* on the run page.

The routes are not in `workers/edge/wrangler.toml` on purpose. If they were, every
deployment would replace them, and Wrangler has no setting for Fail open.

If Vercel will not show the signing key, make a new random one and set it in both places, redeploy
Vercel, then run the workflow. WhatsApp links people saved before that stop working.

### A database token that can do less

Without `TURSO_EDGE_TOKEN` the Worker gets the full database token. This one cannot delete
anything or read bookings, receipts or payments:

```bash
turso db tokens create <database> \
  -p products:data_read,data_update -p stores:data_read,data_update \
  -p enquiries:data_read,data_add -p product_images:data_read \
  -p product_variants:data_read -p product_reviews:data_read \
  -p users:data_read -p user_sessions:data_read
```

It has not been tried against the production database. If it is too narrow, requests fall back to
Vercel and the logs say why.

## Checking it

```bash
node scripts/check-edge.mjs    # changes no counts
```

Every answer from the Worker carries `X-Bizz-Edge: 1`.

## Taking it away

Delete the two routes in Cloudflare. Both paths go back to Vercel; nothing else changes. To delete
the Worker as well, run the workflow with `remove` afterwards.

## Rules for changing it

- **Never write anything a cached page shows.** The Worker cannot purge Vercel's cache.
  `tests/unit/edge-worker.test.ts` fails if it does.
- Keep Hono and React out, and do slow first-time work while the Worker loads, which is not billed
  to a request.
