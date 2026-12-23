# Running the live site on Render, for $0

**The fallback.** [Cloudflare](./cloudflare-production.md) is the first choice: it does not sleep,
and moving to it needs no DNS change. Use this if pages there exceed the free CPU limit.

The site can run on [Render](https://render.com)'s free plan instead of Vercel, with
Cloudflare's free plan in front, as today. It uses the **same** Turso database and the
**same** R2 bucket, so nothing is copied. No payment card is needed, and without one Render
cannot charge anything.

| | Vercel Hobby | Render free | Cloudflare Workers free |
| --- | --- | --- | --- |
| Limit that matters | 4 h of CPU a month, then paused | 5 GB sent a month, then stopped until the 1st | 10 ms of CPU a page |
| Fits this app | Not in December 2026 | Yes, see below | Measured to fit; not yet proven live |

The code is the same as on Vercel. `server/node.ts` wraps `server/app.ts` and adds what Vercel
provided: static files, compression, the photo redirect and the daily job. `render.yaml` holds
the settings.

## What the free plan means here

Measured on this app with Render's limits (0.1 CPU, 512 MB) and the demo listings:

- **Speed.** A page takes 0.1 to 0.5 s to make, plus the trip to the database. About 5 pages a
  second is the most it can do. A burst beyond that makes it slow, not offline.
- **Traffic.** A page sends about 30 KB, database queries included, so 5 GB is roughly 150,000
  page views. This depends on Cloudflare being **Proxied**: it then serves scripts, fonts and the
  Android download itself. Photos come from R2 and do not count.
- **Sleep.** A free service stops after 15 minutes without a visitor and takes about a minute to
  wake. While asleep it tells search engines to stay away. The server therefore requests its own
  address every 10 minutes. One service running all month uses 744 of the 750 free hours, so
  **do not add a second free service to the same Render workspace.**
- **No guarantee.** Render says free services are not for production and may restart them at any
  time, or suspend one that makes unusually many outside requests (this app's database is one).

## Set-up

1. **Collect four things.**
   - Turso → the production database → its **URL**, and a new **token** for it.
   - `TOKEN_SIGNING_KEY`: the value already given to Vercel and GitHub. If it is lost, make a new
     32-character one; WhatsApp links already shared then stop working, and product links do not.
   - Cloudflare → R2 → the bucket behind `media.bizz.name.ng`: its **name**.
   - Cloudflare → R2 → **Manage API tokens** → create one with *Object Read & Write* on that
     bucket. It shows an **Access Key ID** and a **Secret Access Key** once. The **Account ID** is
     on the R2 page.
2. **Render** → sign up with GitHub, without a card → **New → Blueprint** → choose
   `CyberElias-TechPros/store`. It must show the service `bizz` on the **Free** plan. Fill in the
   values it asks for and deploy. The build applies pending migrations first.
3. **Render → `bizz` → Environment.** Add the optional settings. Vercel cannot show a saved secret
   again, so copy each from the service that issued it:

   | Setting | Without it |
   | --- | --- |
   | `RESEND_API_KEY` or `BREVO_API_KEY`, and `EMAIL_FROM` | Nobody can sign in by email |
   | `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_APP_ID` | No Google sign-in or password reset |
   | `FIREBASE_ADMIN_PRIVATE_KEY`, `FIREBASE_ADMIN_CLIENT_EMAIL` | No push alerts in the Android app |
   | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Forms have no bot check |
   | `PAYSTACK_SECRET_KEY` | Points and plans cannot be paid for |
   | `SUPPORT_EMAIL` | Policy pages show the default address |

   `CRON_SECRET` is not needed: the server runs the daily job itself. The full list is in
   `server/env.ts`.
4. **Check the `onrender.com` address** at the top of that page: `/healthz` says `ok`, a listing
   opens, email sign-in and the dashboard work. This is the live database, so changes are real.
   Google sign-in and Turnstile only work on the real domain.
5. **Render → `bizz` → Settings → Custom Domains** → add `bizz.name.ng`.
6. **Cloudflare → `bizz.name.ng` → DNS.** Note down the current records for `bizz.name.ng` and
   `www`, then replace each with a CNAME to the `onrender.com` address, set to **DNS only**. Leave
   `media` and the email records (MX, TXT) alone. Under SSL/TLS, the mode must be **Full**.
7. **Render** → **Verify**. When the certificate is issued, set both records back to **Proxied**
   in Cloudflare. Delete any `bizz-edge` route under Workers Routes; it is no longer needed.
8. Update section 1 of `AGENTS.md` and "What runs where" in `README.md`.

After that, every merge to `main` deploys. If a build or start fails, the previous release keeps
running.

## Going back to Vercel

Put the noted DNS records back. This works only while Vercel is not paused. The current pause ends
on 22 January 2027 at the earliest, and Vercel may need asking to lift it. Data is unaffected. Vercel's own daily job may stay on: running it twice does
not count anything twice.

## What differs from Vercel

- **Pages are not cached.** `server/public-cache.ts` still sets Vercel's cache headers, which
  nothing here reads. A hidden listing disappears on the next request.
- **Vercel Web Analytics is off**, because its script exists only there.
- **A new setting in `server/env.ts`** must be added under Environment in Render as well.
- **Email must go through Resend or Brevo.** Free services cannot reach mail servers directly.
