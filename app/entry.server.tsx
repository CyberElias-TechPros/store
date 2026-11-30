import { CacheProvider } from "@emotion/react";
import createCache from "@emotion/cache";
import createEmotionServer from "@emotion/server/create-instance";
import { renderToString } from "react-dom/server";
import type { EntryContext, RouterContextProvider } from "react-router";
import { ServerRouter } from "react-router";

/**
 * Custom SSR entry so emotion/MUI styles are present in the server-rendered
 * HTML (no flash of unstyled content on slow connections).
 */
export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: RouterContextProvider,
): Response {
  const cache = createCache({ key: "css" });
  const emotionServer = createEmotionServer(cache);

  const html = renderToString(
    <CacheProvider value={cache}>
      <ServerRouter context={routerContext} url={request.url} />
    </CacheProvider>,
  );

  const chunks = emotionServer.extractCriticalToChunks(html);
  const styles = emotionServer.constructStyleTagsFromChunks(chunks);
  const markup = html.includes("</head>") ? html.replace("</head>", `${styles}</head>`) : html;

  responseHeaders.set("Content-Type", "text/html; charset=utf-8");

  return new Response(`<!DOCTYPE html>${markup}`, {
    status: responseStatusCode,
    headers: responseHeaders,
  });
}
