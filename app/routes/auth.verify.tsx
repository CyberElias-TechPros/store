import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { finishBrowserMagicLink } from "../lib/magic-link.server";

/** Legacy web URLs already sent by Bizz still work. */
export function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  return finishBrowserMagicLink(request, env, new URL(request.url).searchParams.get("token"), 302);
}

export default function VerifyPlaceholder() {
  return null;
}
