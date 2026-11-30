import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";

const KEY_RE = /^(logos|products)\/[0-9a-f-]+(?:-(?:thumb|medium|large))?\.[a-z0-9]+$/;

/** Public R2 asset delivery (/media/<key>) with long-lived caching. */
export async function loader({ params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const key = params["*"] ?? "";
  if (!KEY_RE.test(key)) {
    return new Response("Not found", { status: 404 });
  }
  const object = await env.MEDIA.get(key);
  if (!object) return new Response("Not found", { status: 404 });

  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
