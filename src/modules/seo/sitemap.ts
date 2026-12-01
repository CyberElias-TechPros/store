/**
 * Sitemap/robots generation (pure — unit tested).
 *
 * Product names come from vendors and routinely contain `&`, `<` and quotes
 * ("Bags & More", "24" tote"), so XML escaping here is not cosmetic: one raw
 * ampersand makes the whole document a parse error and Google drops every URL
 * in it.
 */

export type SitemapUrl = {
  loc: string;
  /** Rendered as `YYYY-MM-DD`; time-of-day is noise for crawlers. */
  lastmod?: Date | string | number | null;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: number;
};

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch] ?? ch);
}

/**
 * `YYYY-MM-DD` in UTC, or undefined when there is no date to advertise.
 * Accepts epoch milliseconds because raw SQL projections return them.
 */
export function sitemapDay(value: Date | string | number | null | undefined): string | undefined {
  if (value == null || value === "") return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';

/** Absolute https URLs only — a relative `<loc>` is ignored by crawlers. */
function absoluteUrl(origin: string, path: string): string {
  return `${origin.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

export function buildUrlSet(origin: string, urls: SitemapUrl[]): string {
  const body = urls
    .map((url) => {
      const lines = [`    <loc>${escapeXml(absoluteUrl(origin, url.loc))}</loc>`];
      const lastmod = sitemapDay(url.lastmod);
      if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);
      if (url.changefreq) lines.push(`    <changefreq>${url.changefreq}</changefreq>`);
      if (url.priority != null) lines.push(`    <priority>${url.priority.toFixed(1)}</priority>`);
      return `  <url>\n${lines.join("\n")}\n  </url>`;
    })
    .join("\n");

  return `${XML_DECLARATION}\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function buildSitemapIndex(
  origin: string,
  entries: Array<{ loc: string; lastmod?: Date | string | number | null }>,
): string {
  const body = entries
    .map((entry) => {
      const lines = [`    <loc>${escapeXml(absoluteUrl(origin, entry.loc))}</loc>`];
      const lastmod = sitemapDay(entry.lastmod);
      if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);
      return `  <sitemap>\n${lines.join("\n")}\n  </sitemap>`;
    })
    .join("\n");

  return `${XML_DECLARATION}\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

/**
 * robots.txt. `/go/` is blocked deliberately: those URLs mint a fresh token on
 * every render, so crawling them would create an unbounded URL space that also
 * looks like engagement.
 */
export function buildRobotsTxt(origin: string, sitemapPaths: string[]): string {
  const lines = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /dashboard",
    "Disallow: /login",
    "Disallow: /go/",
    "Disallow: /api/",
    "Disallow: /healthz",
    "",
    ...sitemapPaths.map((path) => `Sitemap: ${absoluteUrl(origin, path)}`),
    "",
  ];
  return lines.join("\n");
}
