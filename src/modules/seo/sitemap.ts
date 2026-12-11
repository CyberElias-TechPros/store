/**
 * Sitemap/robots generation (pure — unit tested).
 *
 * Product names come from vendors and routinely contain `&`, `<` and quotes
 * ("Bags & More", "24" tote"), so XML escaping here is not cosmetic: one raw
 * ampersand makes the whole document a parse error and Google drops every URL
 * in it.
 */

/**
 * An image as the sitemaps image extension describes it.
 *
 * `loc` must be the image file itself, not the page that shows it — a crawler
 * that has to guess which `<img>` a title belongs to drops the entry. `title`
 * and `caption` are what Image Search actually displays under the thumbnail, so
 * they are the vendor-written product name and description, not a filename.
 */
export type SitemapImage = {
  loc: string;
  title?: string | null;
  caption?: string | null;
  /** Absolute or root-relative; both are turned into absolute URLs. */
  license?: string | null;
};

export type SitemapUrl = {
  loc: string;
  /** Rendered as `YYYY-MM-DD`; time-of-day is noise for crawlers. */
  lastmod?: Date | string | number | null;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: number;
  /** Emitted inside the `image:image` extension (an image sitemap). */
  images?: SitemapImage[];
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

/**
 * The image extension's own namespace. Declared on `<urlset>` only when at least
 * one entry has images: an unused namespace declaration is harmless but it makes
 * a hand-checked file noisier than it needs to be.
 */
const IMAGE_NAMESPACE = "http://www.google.com/schemas/sitemap-image/1.1";

/**
 * Absolute https URLs only — a relative `<loc>` is ignored by crawlers.
 *
 * An already-absolute URL is passed through untouched. That matters for images
 * specifically: a dropshipped listing stores the supplier's own CDN URL, and
 * prefixing it with our origin (`https://bizz.name.ng/https://supplier/…`)
 * produces a URL that 404s, which is worse than omitting the entry — it teaches
 * the crawler that this sitemap's images are broken.
 */
function absoluteUrl(origin: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = origin.replace(/\/$/, "");
  // Protocol-relative (`//cdn/…`) keeps its host; only the path form needs the
  // leading slash added.
  if (path.startsWith("//")) return `${new URL(origin).protocol}${path}`;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function buildImage(image: SitemapImage, origin: string): string {
  const lines = [`      <image:loc>${escapeXml(absoluteUrl(origin, image.loc))}</image:loc>`];
  // Title and caption are optional in the schema but they are the whole point of
  // the extension for a marketplace: they are what the Image Search result shows.
  if (image.title?.trim()) {
    lines.push(`      <image:title>${escapeXml(image.title.trim())}</image:title>`);
  }
  if (image.caption?.trim()) {
    lines.push(`      <image:caption>${escapeXml(image.caption.trim())}</image:caption>`);
  }
  if (image.license?.trim()) {
    lines.push(
      `      <image:license>${escapeXml(absoluteUrl(origin, image.license))}</image:license>`,
    );
  }
  return `    <image:image>\n${lines.join("\n")}\n    </image:image>`;
}

export function buildUrlSet(origin: string, urls: SitemapUrl[]): string {
  const hasImages = urls.some((url) => url.images && url.images.length > 0);
  const body = urls
    .map((url) => {
      const lines = [`    <loc>${escapeXml(absoluteUrl(origin, url.loc))}</loc>`];
      const lastmod = sitemapDay(url.lastmod);
      if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);
      if (url.changefreq) lines.push(`    <changefreq>${url.changefreq}</changefreq>`);
      if (url.priority != null) lines.push(`    <priority>${url.priority.toFixed(1)}</priority>`);
      for (const image of url.images ?? []) lines.push(buildImage(image, origin));
      return `  <url>\n${lines.join("\n")}\n  </url>`;
    })
    .join("\n");

  const xmlns = hasImages
    ? `xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="${IMAGE_NAMESPACE}"`
    : `xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"`;

  return `${XML_DECLARATION}\n<urlset ${xmlns}>\n${body}\n</urlset>\n`;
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
 * The paths no crawler has business in. `*` gets them, and so does every named
 * AI agent below — the point of naming an agent is to grant it access to the
 * catalogue, not to hand it the moderation queue.
 *
 * The rule for what belongs here: **robots.txt keeps a crawler out of a space
 * that has no business being fetched at all** — an authenticated app, a JSON
 * API, an unbounded URL generator. It is *not* the way to keep a page out of
 * the index. A blocked URL can still appear as a bare link if anything points
 * at it, and Search Console reports it as "Blocked by robots.txt", which reads
 * like a bug rather than a decision.
 *
 * `/login` used to sit in this list. It is now handled the way pages that
 * merely should not rank are handled: the route carries
 * `noindex,nofollow`, and the crawler is allowed to fetch it and see that.
 * Search Console then reports "Excluded by ‘noindex’ tag" — the honest answer —
 * instead of a block that looks like the sitemap is broken. The other auth
 * routes (`/reset-password`, `/sign-in-email-link`, `/verify-email`,
 * `/auth/verify`) carry the same tag.
 */
const PRIVATE_PATHS = ["/dashboard", "/go/", "/api/", "/healthz"];

/**
 * Agents that should be allowed to read the marketplace.
 *
 * A vendor's entire reason for listing here is to be *found*, and an increasing
 * share of "is there anywhere I can buy X" is answered by an assistant rather
 * than a result page. Blocking those agents would hide the catalogue from the
 * surface that is replacing the search box. The distinction that matters is
 * **grounding versus training**: reading a product page to answer a shopper is
 * the same act as a search crawler indexing it; using the catalogue as training
 * data is a different decision, and the deployed robots.txt already settles that
 * one — see TRAINING_ONLY_AGENTS.
 *
 * Named groups repeat the private paths rather than relying on `*`: a crawler
 * that matches a user-agent group uses *only* that group, so an agent named here
 * would otherwise lose every Disallow line and be free to crawl /dashboard.
 */
const SEARCH_AND_ANSWER_AGENTS = [
  "Google-Extended",
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "Perplexity-User",
  "Claude-User",
  "Claude-SearchBot",
  "Applebot-Extended",
  "DuckAssistBot",
  "Amazonbot",
  "cohere-ai",
];

/**
 * Training-only agents, deliberately **not** blocked in this file.
 *
 * The deployed robots.txt is also edited by Cloudflare's managed robots
 * (AI Crawl Control), which prepends its own `Disallow: /` blocks for exactly
 * these agents. Those blocks come *first*, and a crawler obeys the most specific
 * matching group — so nothing written here can loosen Cloudflare's policy, and
 * duplicating it would only make the file contradict itself. This list documents
 * the standing decision: if the Cloudflare toggle is ever turned off, adding
 * these to a disallowed group is the one change needed to keep training out.
 */
export const TRAINING_ONLY_AGENTS = [
  "GPTBot",
  "CCBot",
  "Bytespider",
  "anthropic-ai",
  "ClaudeBot",
  "Meta-ExternalAgent",
  "MistralAI-Training",
] as const;

/**
 * robots.txt.
 *
 * `/go/` is blocked deliberately: those URLs mint a fresh token on every render,
 * so crawling them would create an unbounded URL space that also looks like
 * engagement. `/api/` and `/dashboard` are blocked because nothing there is a
 * page: an API response indexed as content is a duplicate of the page that
 * renders it, only worse. Everything a shopper can land on — home, category,
 * city, store, product, request board, guides, policies — is allowed, and the
 * private paths are repeated in every named group so an agent that matches its
 * own group does not fall back to an empty rule set.
 */
export function buildRobotsTxt(origin: string, sitemapPaths: string[]): string {
  const privateLines = PRIVATE_PATHS.map((path) => `Disallow: ${path}`);
  const group = (agent: string) => [`User-agent: ${agent}`, "Allow: /", ...privateLines, ""];

  const lines = [
    ...group("*"),
    ...group("Googlebot"),
    ...SEARCH_AND_ANSWER_AGENTS.flatMap(group),
    ...sitemapPaths.map((path) => `Sitemap: ${absoluteUrl(origin, path)}`),
    "",
    // Not standard robots.txt, but the convention llms.txt proposes and the
    // place an agent looks first. Harmless to crawlers that ignore it.
    `# LLM summary: ${absoluteUrl(origin, "/llms.txt")}`,
    "",
  ];
  return lines.join("\n");
}
