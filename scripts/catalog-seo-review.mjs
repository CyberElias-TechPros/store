// Node 22.18+; public reads only. Redirect stdout to a .jsonl file.
import {
  buildListingDraftPrompt,
  isPlaceholderListingTitle,
} from "../src/modules/seo/listing-draft.ts";
import { listingIssues } from "../src/modules/products/completeness.ts";

const origin = new URL(process.argv[2] ?? "https://bizz.name.ng").origin;
const concurrency = 3;

async function request(path) {
  const response = await fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
    headers: { "User-Agent": "BizzCatalogReview/1.0" },
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

function photoLinks(product) {
  return (product.images ?? []).flatMap((image) => {
    try {
      const url = new URL(image.medium, origin);
      return image.medium && /^https?:$/.test(url.protocol) && !url.username && !url.password
        ? [url.href]
        : [];
    } catch {
      return [];
    }
  });
}

async function review(slug) {
  const response = await request(`/api/v1/mobile/products/${slug}`);
  const { data } = await response.json();
  const product = data?.product;
  if (product?.slug !== slug || typeof product.name !== "string") {
    throw new Error(`Unexpected product response: ${slug}`);
  }
  const photoUrls = photoLinks(product);
  const details = Object.fromEntries(
    (product.details ?? []).map(({ label, value }) => [label, value]),
  );
  const availableOptions = [
    ...new Set(
      (product.variants ?? [])
        .filter((variant) => variant.available)
        .flatMap((variant) =>
          (variant.options ?? []).map(({ name, value }) => `${name}: ${value}`),
        ),
    ),
  ];
  if (availableOptions.length)
    details["Available options (not every combination)"] = availableOptions.join("; ");
  const evidence = {
    title: product.name,
    description: product.description ?? null,
    kind: product.listingType,
    category: product.category?.name ?? null,
    location: [product.store?.city, product.store?.state].filter(Boolean).join(", ") || null,
    details,
    photoUrls,
  };
  const checks = listingIssues({ name: evidence.title, description: evidence.description });
  if (!checks.includes("generic-name") && isPlaceholderListingTitle(evidence.title)) {
    checks.push("generic-name");
  }
  if (!photoUrls.length) checks.push("missing-photo");
  if (!evidence.category) checks.push("missing-category");
  return {
    url: `${origin}/product/${slug}`,
    checks,
    evidence,
    prompt: buildListingDraftPrompt(evidence),
  };
}

const xml = await (await request("/sitemap-products.xml")).text();
if (!/<urlset\b/.test(xml)) throw new Error("Expected a product sitemap, not an HTML page.");
const slugs = [
  ...new Set(
    [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].flatMap(([, loc]) => {
      const url = new URL(loc);
      const slug = /^\/product\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
      return slug && url.origin === origin ? [slug] : [];
    }),
  ),
];
const rows = [];
let failed = 0;
for (let i = 0; i < slugs.length; i += concurrency) {
  const results = await Promise.allSettled(slugs.slice(i, i + concurrency).map(review));
  for (const result of results) {
    if (result.status === "fulfilled") rows.push(result.value);
    else {
      failed++;
      console.error(result.reason);
    }
  }
}
rows.sort((a, b) => b.checks.length - a.checks.length || a.url.localeCompare(b.url));
for (const row of rows) console.log(JSON.stringify(row));
console.error(
  `Exported ${rows.length}/${slugs.length} sitemap listings; ${failed} failed. No listings changed.`,
);
if (failed) process.exitCode = 1;
