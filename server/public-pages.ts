/** Pages whose HTML is the same for every visitor. Anything not listed is not cached. */
const PUBLIC_PAGES = [
  /^\/$/,
  /^\/(?:search|guides|requests|how-it-works|download)$/,
  /^\/(?:buyer-safety|merchant-rules|privacy|prohibited-items|terms)$/,
  /^\/(?:product|store|category|city|guides)\/[^/]+$/,
  /^\/verify\/(?!app$)[^/]+$/,
  // The Android app's public reads. A signed-in app sends `Authorization`,
  // which the CDN never caches.
  /^\/api\/v1\/mobile\/(?:bootstrap|products)$/,
  /^\/api\/v1\/mobile\/(?:products|stores|cities)\/[^/]+$/,
  /^\/api\/v1\/categories$/,
];

/** `/product/x.data` and `/_.data` are the same page as `/product/x` and `/`. */
export function pagePath(pathname: string): string {
  const path = pathname.replace(/\/_\.data$/, "/").replace(/\.data$/, "");
  return path.length > 1 ? path.replace(/\/$/, "") : path;
}

export function isPublicPage(path: string): boolean {
  return PUBLIC_PAGES.some((pattern) => pattern.test(path));
}
