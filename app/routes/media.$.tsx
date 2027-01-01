import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";

/**
 * Objects the upload routes can write:
 *   logos/<uuid>.<ext>                        (store logos, any accepted image type)
 *   products/<uuid>[-thumb|-medium|-large].<ext>   (photos, one per size)
 *   products/<uuid>.<mp4|webm|mov>            (a listing clip, one file)
 *
 * The product extension is not always `webp`: browsers that cannot encode WebP
 * from a canvas (Safari, every browser on iOS) upload JPEG variants, so the
 * pattern has to follow whatever the key actually is rather than assume the
 * format we prefer. The clip extensions are listed separately for the same
 * reason — a vendor's phone produces an MP4 or a MOV, and refusing it because
 * we prefer WebM would refuse the clip they actually recorded.
 */
const KEY_RE =
  /^(logos|products)\/[0-9a-f-]+(?:-(?:thumb|medium|large))?\.(?:webp|jpg|jpeg|png|avif|mp4|webm|mov)$/;

/** Parse a single `Range: bytes=a-b` header. Returns null when it is absent or unusable. */
function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  // An open-ended start (`bytes=-500`) means "the last 500 bytes", which a
  // media player does not send and which would need a second lookup to honour.
  if (rawStart === "") return null;
  const start = Number(rawStart);
  const end = rawEnd === "" ? size - 1 : Math.min(Number(rawEnd), size - 1);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null;
  return { start, end };
}

/**
 * Public R2 asset delivery (/media/<key>) with long-lived caching.
 *
 * Images are served whole. Clips are served with `Range` support, because a
 * `<video controls>` element seeks by asking for a byte range, and an answer
 * that ignores the range forces the player to download the whole file before
 * the first frame moves. R2 does the range work; this route only has to pass
 * the header through and answer `206` with the right `Content-Range`.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const key = params["*"] ?? "";
  if (!KEY_RE.test(key)) {
    return new Response("Not found", { status: 404 });
  }
  const object = await env.MEDIA.get(key);
  if (!object) return new Response("Not found", { status: 404 });

  const contentType = object.httpMetadata?.contentType ?? "application/octet-stream";
  const cacheControl = "public, max-age=31536000, immutable";

  const range = parseRange(request.headers.get("range"), object.size);
  if (range) {
    // Re-read only the requested window. The key is already validated, so this
    // is the same object with a narrower body.
    const ranged = await env.MEDIA.get(key, {
      range: { offset: range.start, length: range.end - range.start + 1 },
    });
    if (!ranged) return new Response("Not found", { status: 404 });
    return new Response(ranged.body, {
      status: 206,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(range.end - range.start + 1),
        "Content-Range": `bytes ${range.start}-${range.end}/${object.size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": cacheControl,
      },
    });
  }

  return new Response(object.body, {
    headers: {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": cacheControl,
    },
  });
}
