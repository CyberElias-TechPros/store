# Generic prompt: move a stalled Vercel project to Cloudflare Workers

A reusable prompt for an agent session. Fill in the `{{PLACEHOLDERS}}` at the top,
paste the rest. It encodes the pattern that worked for `bizz.name.ng`, including
the load budget that decides whether the free plan holds.

The single most important fact, which most migrations get wrong: **Cloudflare's
free plan allows a request 10 ms of CPU, and waiting for the database is not
CPU.** Almost every load decision follows from that. Optimising database latency
is the wrong instinct; the CPU is spent *drawing* pages and *assembling* SQL.

---

## The prompt

```
You are migrating {{PROJECT_NAME}} from Vercel to Cloudflare Workers. Production
is {{DOMAIN}}. The Worker will be named {{WORKER_NAME}}. The database is
{{DATABASE}} and media is {{MEDIA_STORE}}.

## The binding constraint

Cloudflare's free plan gives each request 10 ms of CPU. Waiting on the database
is not CPU. Exceed it occasionally and it is tolerated; exceed it constantly and
visitors get Error 1102. Treat 10 ms as a hard budget per request, and treat the
free plan's request and bandwidth limits as secondary.

Because the CPU is spent drawing and assembling, not waiting, the load work is
mostly in the code, not in the infrastructure. Do these, and do not undo them:

1. Build each query once per database and reuse it. Assembling SQL text costs
   more CPU than anything else in a public page's loader, and the text is the
   same every time. Values that change go in as placeholders. Name the cache key
   after whatever decides which conditions are present.

2. Batch a page's database calls into one round trip. A page asks about ten
   things at once; each separate request costs CPU to build and read as well as
   a connection. Scope the batch to one visitor (AsyncLocalStorage or
   equivalent) — a Worker may not finish one request's work from another.

3. Reuse the drawn HTML of a public page while the data behind it is identical.
   Still read the data on every visit, and skip only the drawing. Key the reuse
   on the data itself, so a hidden record, a new price or an extra review
   changes the key and the old HTML can no longer be found. That is why nothing
   needs purging. It only holds if a page draws nothing but its loader data —
   put the build and the day in the key, and keep counters and random values out
   of any public loader's data, or no two visits will ever match and the cache
   silently does nothing.

4. Draw practice pages while the Worker starts. The first page a Worker draws
   costs about ten times the next one, because V8 compiles each function on
   first call, and Cloudflare starts a new Worker after any quiet spell. Startup
   has its own one-second allowance. Nothing in the warm-up may reach a real
   database or a real visitor.

5. Place the Worker beside the database, not beside the users. If the database
   is in one region, set the Worker's placement to that region.

6. Serve static assets from the edge and keep heavy UI libraries out of public
   pages. A component library that only the dashboard needs should not be in the
   bundle a public page draws.

7. Do NOT add a "Cache Everything" page rule. A cached page would keep showing a
   record the owner has just hidden, and view counts would stop. The whole point
   of keying on the data is that correctness comes from the data, not from a TTL.

## Deliverables

1. `wrangler.production.toml` — the production Worker, separate from any staging
   config. Include: the production database and media bindings, `[placement]`
   set to the database's region, `[observability] enabled = true`, crons moved
   over from Vercel, and `workers_dev = true` so a release can be checked before
   the domain points at it. Do NOT list the custom domain as a route in this
   file — the route is added once in the Cloudflare dashboard, because listing it
   makes every deploy need a token with zone access.

2. `workers/app.ts` — the Worker entry point, if the project does not already
   have one.

3. `.github/workflows/production-worker.yml` — deploys on push to `main` and by
   hand. The deploy job's condition must be:

       github.ref == 'refs/heads/main' &&
       (github.event_name == 'workflow_dispatch' || vars.PRODUCTION_ON_CLOUDFLARE == 'true')

   A variable, not a secret, and off by default: it is a switch the owner flips
   once the domain is moved, and until then merges must not deploy to production.
   The workflow must apply pending migrations before deploying (a failed
   migration stops the deploy and the previous version keeps serving), pass the
   release SHA as a var, and after deploying hit the Worker's own `workers.dev`
   address and print the result as an annotation.

4. A public `/healthz` endpoint returning status, mode and the deployed
   revision, plus a private health route for the operator. The revision is what
   makes "which release is live" answerable instead of guessed — without it you
   cannot tell a stale deploy from a broken one.

5. `scripts/bench-worker.mjs` — measures per-page CPU on demo data, so the budget
   is checked before the domain moves rather than after visitors complain.

6. `docs/cloudflare-production.md` — the runbook: the load table, the set-up
   steps, the domain move, the rollback, and what differs from Vercel.

## Migration sequence

Do these in order. Do not move the domain until step 4 passes.

1. Copy every secret from the service that issued it. Vercel cannot show a saved
   secret again, so each one must be re-obtained. List, for each secret, what
   breaks without it — so a missing one is a known gap rather than a surprise.
   Include database URL and token, media bucket name, the token signing key
   (changing it breaks already-shared links), email, OAuth, bot protection,
   payments, and push notifications.

2. Deploy by hand to the `workers.dev` address. Open a page, sign in, open the
   dashboard. This is the live database, so changes made here are real.

3. Check the CPU metrics: Workers & Pages → {{WORKER_NAME}} → Metrics → CPU time.
   "Exceeded CPU limit" must stay at zero. Move the domain only if it does.

4. Move the domain in the Cloudflare dashboard (Workers Routes), not in the
   config file. Delete any route to an old edge Worker that the app now handles
   itself. Leave DNS alone.

5. Verify `https://{{DOMAIN}}/healthz`: status ok, and revision equals the
   commit you deployed. Confirm the response has no `x-vercel-id` header.

6. Set the repository variable `PRODUCTION_ON_CLOUDFLARE` to `true`. Every merge
   to `main` now deploys, as it did on Vercel.

7. On Vercel, disable the cron jobs, or the nightly job runs twice. Then set
   `workers_dev = false` in the production config so the site has one address.

## Rollback

Delete the domain route: traffic returns to whatever DNS points at. Data is
unaffected, because both hosts use the same database and the same media store —
nothing was copied. For one bad release, use the Cloudflare dashboard's
Deployments → Rollback instead.

## Verify before you call it done

- `npm run build:worker && node scripts/bench-worker.mjs` — every public page
  under 10 ms, and the first page after a quiet spell under it too.
- A request that changes data is reflected on the next visit, with no purge.
- A record hidden by its owner disappears from a public page immediately.
- The deployed revision in `/healthz` matches the commit.
- The Vercel cron is disabled and the nightly job runs once.

## Traps that silently undo the load work

- A counter or random value in a public loader's data: the page-reuse key never
  matches, and every visit draws again with no error to show for it.
- A page that draws something other than its loader data: the reuse serves
  someone else's view. Put it in the key or exclude the page.
- Adding a CDN "Cache Everything" rule on top: hidden records stay visible.
- Moving a heavy dependency into a public page's import graph.
- Listing the custom domain in the Worker config: every deploy then needs zone
  access, and deploys start failing for a reason unrelated to the code.
- Leaving the Vercel cron enabled: two nightly jobs, one database.
```

---

## Using it on the next stalled project

The prompt assumes the project already has a Worker entry point or can get one.
For a project that has never run on Cloudflare, expect the first session to be
mostly the adapter layer — a `workers/app.ts` that serves the same framework,
and a database driver that works on Workers (no TCP, so HTTP-based).

Two things worth deciding before you start, because they change the work:

- **Is the database reachable over HTTP?** Workers cannot open a TCP connection.
  If the database only speaks TCP, it needs an HTTP driver or a proxy, and that
  is the largest single piece of work in the migration.
- **Is the media store bindable?** An R2 binding replaces access keys and is
  free at the edge; a non-R2 store needs signed URLs instead.

The load numbers in this repo's runbook are one machine's numbers. Cloudflare's
own metrics are the truth — check them before moving the domain, not after.
