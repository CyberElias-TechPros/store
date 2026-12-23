import { renderToReadableStream } from "react-dom/server";
import type { EntryContext, RouterContextProvider } from "react-router";
import { ServerRouter } from "react-router";
import { drawnPageKey, findDrawnPage, keepDrawnPage } from "../server/drawn-pages";
import { cloudflareContext } from "./cloudflare";

/**
 * How long React Router waits for deferred loader data before rejecting it.
 * The render is aborted shortly after, so a hung loader can never hold a
 * request open forever.
 */
export const streamTimeout = 5_000;

/**
 * Waits for `allReady`, then sends one complete document. React Router emits the
 * hydration payload from inside `<Suspense>` boundaries, so `renderToString`
 * would leave it out and nothing on the page would ever become clickable.
 *
 * No component library's styles are collected here. Public pages use Tailwind
 * alone, and the dashboard, which uses MUI, draws itself in the browser.
 */
export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  loadContext: RouterContextProvider,
): Promise<Response> {
  responseHeaders.set("Content-Type", "text/html; charset=utf-8");

  const key = await drawnPageKey(request, responseStatusCode, routerContext);
  const page = key && (await findDrawnPage(key));
  if (page) return new Response(page, { status: responseStatusCode, headers: responseHeaders });

  let statusCode = responseStatusCode;
  let shellRendered = false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), streamTimeout + 1_000);
  const onClientAbort = () => controller.abort();
  request.signal.addEventListener("abort", onClientAbort, { once: true });

  try {
    const stream = await renderToReadableStream(
      <ServerRouter context={routerContext} url={request.url} />,
      {
        signal: controller.signal,
        onError(error: unknown) {
          statusCode = 500;
          // Errors before the shell is ready reject renderToReadableStream and
          // are handled by React Router; only log the ones it never sees.
          if (shellRendered) console.error(error);
        },
      },
    );
    shellRendered = true;

    await stream.allReady;
    const document = new Uint8Array(await new Response(stream).arrayBuffer());

    if (key && statusCode === 200) {
      loadContext.get(cloudflareContext).ctx.waitUntil(keepDrawnPage(key, document));
    }

    return new Response(document, {
      status: statusCode,
      headers: responseHeaders,
    });
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", onClientAbort);
  }
}
