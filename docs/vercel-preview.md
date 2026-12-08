# Local development and deployment

The only hosted release target is [bizz.name.ng](https://bizz.name.ng).
See the [production runbook](./runbook.md#vercel-production-bizznameng) for
publishing from `main`. No separate hosted database, bucket, or set of test
credentials is needed to publish.

## Local checks

- `npm run dev` runs the Worker locally with local D1 and R2. Use `npm run
  db:migrate:local` and `npm run db:seed:local` to prepare fixture data.
- `npm run build:vercel` checks the Vercel production build locally, without
  creating or publishing a deployment. Vercel uses the same build command.
- `npm run build` checks the separate Cloudflare Worker build. Its checked-in
  D1 binding is for local development, not a remote deployment.

If an incidental non-production Vercel build is run manually, it uses seeded,
disposable SQLite and temporary media. It does not use live integrations or
hold real data. Scope live credentials to **Production** in the dashboard as
well: application checks cannot stop other code on a branch from reading them.

## Google sign-in and Arena's Live Preview

Arena runs the local Worker, not the Vercel deployment. Only that local mode
allows Arena to embed its `*.e2b.app` preview. Hosted builds still reject being
framed. The development sign-in link can finish in a separate tab if the iframe
cannot keep the session cookie.

Google sign-in requires a Firebase Web API key and project ID and the Google
provider enabled in Firebase. For local testing, use a test Firebase project
with `FIREBASE_WEB_API_KEY` and `FIREBASE_PROJECT_ID` in `.dev.vars` and authorize
the exact test hostname in Firebase Authentication. An explicit
`FIREBASE_WEB_PROJECT_ID` must match the project whose tokens the server verifies.
