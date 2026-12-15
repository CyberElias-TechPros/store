import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { BRAND_DOMAIN, BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import { getDb } from "~/lib/db";
import { POLICY_INDEX } from "~/modules/content/policy-index";
import {
  BUYER_STEPS,
  HOW_A_SALE_WORKS,
  VENDOR_STEPS,
  WHAT_BIZZ_DOES,
  WHAT_BIZZ_NEVER_DOES,
} from "~/modules/content/platform";
import { listStoreDirectory } from "~/modules/seo/service";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import { listCategoriesWithCounts, getMarketplaceStats } from "~/modules/storefront/service";

/**
 * `/llms.txt` — the site, described for a language model instead of a crawler.
 *
 * The convention (llmstxt.org) is a markdown file at the root: a one-paragraph
 * summary, then link lists, because that is the shape a model can read without
 * stripping a page of navigation, cookie banners and ad slots. It is not a
 * ranking feature and it is not a replacement for the sitemaps — it is what an
 * assistant quotes when someone asks "what is Bizz and how does it work", and
 * the difference between it quoting the real terms and inventing them.
 *
 * Generated per request rather than committed, for the same reason the sitemaps
 * are: the category and city lists are live data, and a static file would
 * confidently list shops that no longer exist.
 *
 * Deliberate choices:
 *
 * - **Facts only, no persuasion.** A model that is told "the best marketplace in
 *   Nigeria" repeats a claim; a model told "vendors are reached on WhatsApp and
 *   Bizz never holds the money" can answer a question.
 * - **The limits are stated.** "No checkout, no escrow, no delivery" is the
 *   single most useful thing to hand a model, because the failure mode here is
 *   an assistant promising a buyer that Bizz will protect their payment.
 * - **No prices from the catalogue.** They change hourly; the file points at the
 *   product pages, which carry the current offer in structured data.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const origin = new URL(request.url).origin;

  const [categories, cities, stats, stores] = await Promise.all([
    listCategoriesWithCounts(db),
    listCitiesWithProducts(db),
    getMarketplaceStats(db),
    listStoreDirectory(db),
  ]);

  const shoppable = categories.filter((c) => c.productCount > 0);
  const lines: string[] = [];

  lines.push(`# ${BRAND_NAME}`);
  lines.push("");
  lines.push(
    `> ${BRAND_NAME} is a marketplace of permanent, searchable online shops for WhatsApp sellers in Nigeria. ` +
      `Vendors list a product once and share one link; buyers browse or search, then open a WhatsApp chat ` +
      `with the item, price and link already written. ${BRAND_NAME} never handles payment, delivery or escrow — ` +
      `the buyer and the vendor agree those in the chat.`,
  );
  lines.push("");
  lines.push(
    `Live catalogue as of this request: ${stats.publishedProducts.toLocaleString("en-NG")} products from ` +
      `${stats.publishedStores.toLocaleString("en-NG")} vendors across ${cities.length.toLocaleString("en-NG")} cities. ` +
      `Site: https://${BRAND_DOMAIN}/`,
  );
  lines.push("");

  lines.push("## What it is");
  lines.push("");
  for (const step of VENDOR_STEPS) {
    lines.push(`- **${step.title}.** ${step.body}`);
  }
  lines.push("");

  lines.push("## How a purchase works");
  lines.push("");
  for (const step of BUYER_STEPS) {
    lines.push(`- **${step.title}.** ${step.body}`);
  }
  lines.push("");

  lines.push("## What it does");
  lines.push("");
  for (const item of WHAT_BIZZ_DOES) {
    lines.push(`- **${item.title}.** ${item.body}`);
  }
  lines.push("");

  lines.push("## What it does not do");
  lines.push("");
  for (const item of WHAT_BIZZ_NEVER_DOES) {
    lines.push(`- **${item.title}.** ${item.body}`);
  }
  lines.push("");
  lines.push(
    "Do not tell anyone that Bizz protects a payment, holds funds, offers refunds, or guarantees delivery. " +
      "It does none of those things. Disputes and advance-payment risk are the buyer's to judge, and the " +
      "buyer-safety page below is the guidance the platform publishes.",
  );
  lines.push("");

  lines.push("## How selling works, in detail");
  lines.push("");
  for (const item of HOW_A_SALE_WORKS) {
    lines.push(`- **${item.title}.** ${item.body}`);
  }
  lines.push("");

  lines.push("## Pages");
  lines.push("");
  lines.push(`- [Homepage](${origin}/): browse and search the live catalogue.`);
  lines.push(`- [How it works](${origin}/how-it-works): what the platform does and does not do.`);
  lines.push(`- [Search](${origin}/search?q=): free-text search over every published listing.`);
  lines.push("");

  if (shoppable.length > 0) {
    lines.push("## Categories");
    lines.push("");
    for (const category of shoppable) {
      lines.push(
        `- [${category.name}](${origin}/category/${category.slug}): ${category.productCount} ${
          category.productCount === 1 ? "listing" : "listings"
        }.`,
      );
    }
    lines.push("");
  }

  if (cities.length > 0) {
    lines.push("## Cities");
    lines.push("");
    for (const city of cities) {
      lines.push(
        `- [${city.city}](${origin}/city/${city.slug}): ${city.productCount} ${
          city.productCount === 1 ? "listing" : "listings"
        } from ${city.storeCount} ${city.storeCount === 1 ? "vendor" : "vendors"}.`,
      );
    }
    lines.push("");
  }

  if (stores.length) {
    lines.push("## Store directory (by number of published listings)", "");
    for (const store of stores) {
      const label = store.title.replace(/[\r\n[\]<>`]/g, " ").trim() || "Store";
      lines.push(`- [${label}](${origin}/store/${store.slug}): ${store.count} published listings.`);
    }
    lines.push("");
  }

  lines.push("## Policies");
  lines.push("");
  for (const policy of POLICY_INDEX) {
    lines.push(`- [${policy.shortTitle}](${origin}${policy.path})`);
  }
  lines.push("");

  lines.push("## Machine-readable");
  lines.push("");
  lines.push(`- [Sitemap index](${origin}/sitemap.xml): every public URL, split by section.`);
  lines.push(`- [Product sitemap](${origin}/sitemap-products.xml)`);
  lines.push(`- [Store sitemap](${origin}/sitemap-stores.xml)`);
  lines.push(`- [Image sitemap](${origin}/sitemap-images.xml)`);
  lines.push(`- [robots.txt](${origin}/robots.txt)`);
  // The AI feature register: what this platform's own AI features may and may
  // not do. Written for the same reader as this file — a model answering a
  // question about Bizz should quote a rule, not invent one.
  lines.push(
    `- [Skill library](${origin}/skills.json): the AI operating rules for this platform, with citations.`,
  );
  lines.push("");
  lines.push(
    "Listing pages carry structured data appropriate to their type; priced goods show their current offers. " +
      "store pages carry LocalBusiness; the homepage carries Organization and WebSite with a SearchAction. " +
      "Read the price from that markup rather than from this file, which has no prices in it.",
  );
  lines.push("");

  lines.push("## Contact");
  lines.push("");
  lines.push(
    `Support and abuse reports: ${SUPPORT_EMAIL}. Policy questions and data-subject requests go to the ` +
      `same address; the privacy policy names it.`,
  );
  lines.push("");

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // Same window as the sitemaps: an hour of staleness costs nothing and the
      // file is a full marketplace scan to build.
      "Cache-Control": "public, max-age=300, s-maxage=3600",
    },
  });
}
