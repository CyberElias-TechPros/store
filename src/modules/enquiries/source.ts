const SOURCES = [
  "search",
  "category",
  "city",
  "store",
  "home",
  "android",
  "product",
  "external",
  "unknown",
] as const;
export type EnquirySource = (typeof SOURCES)[number];
export function parseEnquirySource(input: string | undefined): EnquirySource | undefined {
  return SOURCES.find((value) => value === input);
}

/** Only store the surface category, never referring paths or query strings. */
export function classifyEnquirySource(referer: string | null, origin: string): EnquirySource {
  if (!referer) return "unknown";
  try {
    const url = new URL(referer);
    if (!/^https?:$/.test(url.protocol)) return "unknown";
    if (url.origin !== origin) return "external";
    const surface = url.pathname.replace(/\.data$/, "").split("/")[1] || "home";
    return parseEnquirySource(surface) ?? "unknown";
  } catch {
    return "unknown";
  }
}
