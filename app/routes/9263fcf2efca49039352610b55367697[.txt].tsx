import { INDEXNOW_KEY } from "~/modules/seo/indexnow";

export function loader() {
  return new Response(INDEXNOW_KEY, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
