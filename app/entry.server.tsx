import { CacheProvider } from "@emotion/react";
import createCache from "@emotion/cache";
import createEmotionServer from "@emotion/server/create-instance";
import { renderToReadableStream } from "react-dom/server";
import type { EntryContext, RouterContextProvider } from "react-router";
import { ServerRouter } from "react-router";

/**
 * How long React Router waits for deferred loader data before rejecting it.
 * The render is aborted shortly after, so a hung loader can never hold a
 * request open forever.
 */
export const streamTimeout = 5_000;

/**
 * Custom SSR entry so emotion/MUI styles are present in the server-rendered
 * HTML (no flash of unstyled content on slow connections).
 *
 * This must stay a *streaming* render that waits for `allReady`. React Router's
 * `<ServerRouter>` emits the hydration payload (the turbo-stream
 * `streamController.enqueue(...)` / `close()` scripts) from inside `<Suspense>`
 * boundaries. `renderToString` does not wait for suspended content: it emits the
 * fallback, so those scripts never reach the browser, `HydratedRouter` suspends
 * forever on the undecoded stream and React never hydrates — every click
 * handler (MUI selects, "Sign out", forms) is dead on arrival.
 *
 * Waiting for `allReady` and then buffering the full document keeps the old
 * behaviour (one complete HTML string, critical emotion CSS injected into
 * <head>) while including every chunk React Router needs to hydrate.
 */
export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: RouterContextProvider,
): Promise<Response> {
  const cache = createCache({ key: "css" });
  const emotionServer = createEmotionServer(cache);

  let statusCode = responseStatusCode;
  let shellRendered = false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), streamTimeout + 1_000);
  const onClientAbort = () => controller.abort();
  request.signal.addEventListener("abort", onClientAbort, { once: true });

  try {
    const stream = await renderToReadableStream(
      <CacheProvider value={cache}>
        <ServerRouter context={routerContext} url={request.url} />
      </CacheProvider>,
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
    const html = await new Response(stream).text();

    const chunks = emotionServer.extractCriticalToChunks(html);
    const styles = emotionServer.constructStyleTagsFromChunks(chunks);
    const markup = html.includes("</head>") ? html.replace("</head>", `${styles}</head>`) : html;
    // React's stream already emits the doctype for an <html> root; renderToString did not.
    const document = /^<!DOCTYPE html>/i.test(markup) ? markup : `<!DOCTYPE html>${markup}`;

    responseHeaders.set("Content-Type", "text/html; charset=utf-8");

    return new Response(document, {
      status: statusCode,
      headers: responseHeaders,
    });
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", onClientAbort);
  }
}
