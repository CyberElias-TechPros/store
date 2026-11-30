/**
 * View/click counting filters (pure — unit tested).
 *
 * Counters are the merchant's only analytics in v1, so they must not be
 * inflated by crawlers, link previews or the router's own data prefetches.
 */

/** Crawlers, chat-app link previews and HTTP clients. */
const BOT_UA =
  /bot\b|crawler|spider|slurp|baiduspider|yandex|duckduckgo|facebookexternalhit|whatsapp\/|telegrambot|discordbot|slackbot|preview|proxy|monitor|curl\/|wget|python-requests|httpclient|okhttp|headless|lighthouse|pagespeed|pingdom|uptime|scan/i;

export function isBot(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false; // unknown UA is treated as human
  return BOT_UA.test(userAgent);
}

export type CountViewInput = {
  userAgent?: string | null;
  /** `Sec-Fetch-Dest`: "document" for real navigations, "empty" for fetch(). */
  secFetchDest?: string | null;
};

/**
 * Count a product/store view only for genuine document navigations.
 * React Router's client-side data loads and prefetches send
 * `Sec-Fetch-Dest: empty`, which must not count as a view.
 */
export function shouldCountView({ userAgent, secFetchDest }: CountViewInput): boolean {
  if (isBot(userAgent)) return false;
  if (secFetchDest === "empty") return false;
  return secFetchDest === "document" || secFetchDest == null;
}

/** Hostname of the referring page, or null (direct visit / unparseable). */
export function referrerHost(referer: string | null | undefined): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).hostname || null;
  } catch {
    return null;
  }
}
