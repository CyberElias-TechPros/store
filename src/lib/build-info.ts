/**
 * Which commit is answering requests.
 *
 * `/healthz` said `{"status":"ok"}` for a release that had been rolled back and
 * for the one that replaced it, which is exactly the question an on-call person
 * asks first: *is the thing I am looking at the thing I just shipped?* Vercel
 * and Render expose the SHA they built, and the production Worker's workflow
 * passes it as `RELEASE_SHA`, so report seven characters of it. Anywhere else —
 * staging, a preview, a laptop — the field is simply absent rather than a guess.
 */
export function deployedRevision(env: { RELEASE_SHA?: string } = {}): string | null {
  const sha = (
    env.RELEASE_SHA ??
    process.env.VERCEL_GIT_COMMIT_SHA ??
    process.env.RENDER_GIT_COMMIT
  )?.trim();
  return sha && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : null;
}
