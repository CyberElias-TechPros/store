import { useState } from "react";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { formatMoney } from "~/lib/domain/money";
import { variantUrl } from "~/modules/products/images";
import {
  buildStatusText,
  buildStoreWhatsAppMessage,
  buildWaMeUrl,
  buildWhatsAppMessage,
} from "~/modules/enquiries/message";
import { mintNonce, mintTrackedLink } from "~/modules/enquiries/token";
import { shouldCountView } from "~/modules/storefront/analytics";
import {
  bumpProductView,
  getPublishedProductBySlug,
  listPublishedProducts,
} from "~/modules/storefront/service";
import { cx } from "~/ui/cx";
import { ProductCard } from "~/ui/components/ProductCard";
import { ShareSheet } from "~/ui/components/ShareSheet";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { WhatsAppButton } from "~/ui/components/WhatsAppButton";
import {
  ArrowRightIcon,
  ChevronRightIcon,
  FlagIcon,
  ImageIcon,
  MapPinIcon,
} from "~/ui/components/icons";

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const product = await getPublishedProductBySlug(db, params.slug ?? "");
  if (!product) throw new Response("Product not found", { status: 404, statusText: "Not Found" });

  const headers = request.headers;
  if (
    shouldCountView({
      userAgent: headers.get("User-Agent"),
      secFetchDest: headers.get("Sec-Fetch-Dest"),
    })
  ) {
    await bumpProductView(db, product.id);
  }

  const origin = new URL(request.url).origin;
  const priceLabel = formatMoney(product.priceMinor, product.currency);
  const productUrl = `${origin}/product/${product.slug}`;

  // Tracked when the signing key is present; a direct wa.me link when it is not.
  // A missing secret degrades attribution, it does not 500 the storefront.
  const link = await mintTrackedLink(env, { productId: product.id, nonce: mintNonce() });
  const waHref = link.tracked
    ? link.href
    : (buildWaMeUrl(
        product.storeWhatsappE164,
        buildWhatsAppMessage({
          productName: product.name,
          priceLabel,
          productUrl,
        }),
      ) ?? `/go/whatsapp/unavailable`);

  const canonical = productUrl;
  const ogImage = product.image ? `${origin}${variantUrl(product.image, "medium")}` : null;
  const storeUrl = `${origin}/store/${product.storeSlug}`;

  const related = await listPublishedProducts(db, {
    storeId: product.storeId,
    excludeProductId: product.id,
    limit: 4,
  });

  return {
    product,
    related,
    priceLabel,
    canonical,
    ogImage,
    waHref,
    origin,
    storeUrl,
    /** False only when TOKEN_SIGNING_KEY is missing in production. */
    clickTracking: link.tracked,
    storeWaUrl: buildWaMeUrl(
      product.storeWhatsappE164,
      buildStoreWhatsAppMessage({ storeTitle: product.storeTitle, storeUrl }),
    ),
    statusText: buildStatusText({ storeTitle: product.name, storeUrl: canonical }),
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData) {
    return [{ title: `Product not found — ${BRAND_NAME}` }, { name: "robots", content: "noindex" }];
  }
  const { product, priceLabel, canonical, ogImage, origin, storeUrl } = loaderData;
  const title = `${product.name} — ${priceLabel} | ${product.storeTitle}`;
  const description =
    product.description?.trim().slice(0, 155) ||
    `${product.name} for ${priceLabel} from ${product.storeTitle}` +
      `${product.storeCity ? ` in ${product.storeCity}` : ""}. Message the seller on WhatsApp.`;

  return [
    ...siteMeta({ origin, type: "product", image: ogImage, imageAlt: product.name }),
    { title },
    { name: "description", content: description },
    // RR8's links() receives no arguments, so the data-dependent canonical goes
    // through meta. The LCP image needs no manual preload: React 19 hoists one
    // automatically from the <img fetchPriority="high"> in the gallery.
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        // The platform's own identifier for the item: factual, and it gives
        // price-comparison crawlers a stable key. No aggregateRating ever —
        // the marketplace has no review system and fabricated ratings are a
        // manual-action risk.
        sku: product.id,
        description,
        ...(ogImage ? { image: ogImage } : {}),
        brand: { "@type": "Brand", name: product.storeTitle },
        // Real data only: the seller is the store this product belongs to.
        // No aggregateRating/reviews — the marketplace has no review system,
        // and fabricating ratings in markup is a manual-action risk.
        seller: { "@type": "Store", name: product.storeTitle, url: storeUrl },
        offers: {
          "@type": "Offer",
          url: canonical,
          price: (product.priceMinor / 100).toFixed(2),
          priceCurrency: product.currency,
          availability:
            product.stockStatus === "in_stock"
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
        },
      },
    },
    {
      "script:ld+json": breadcrumbJsonLd([
        ["Home", `${origin}/`],
        [product.storeTitle, storeUrl],
        [product.name, canonical],
      ]),
    },
  ];
};

export default function ProductPage() {
  const data = useLoaderData<LoaderData>();
  const { product, related, priceLabel, waHref, storeWaUrl, statusText, canonical } = data;
  const [activeIndex, setActiveIndex] = useState(0);
  const images = product.images;
  const activeKey = images[activeIndex] ?? null;
  const inStock = product.stockStatus === "in_stock";

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
      >
        {/* Breadcrumbs: a shopper who landed here from Google needs a way up to
            the shop and the category without using the back button. */}
        <nav aria-label="Breadcrumb" className="mb-5">
          <ol className="flex flex-wrap items-center gap-1 text-sm text-ink-muted">
            <li>
              <RouterLink
                to={`/store/${product.storeSlug}`}
                className="underline-offset-4 hover:text-wa-dark hover:underline"
              >
                {product.storeTitle}
              </RouterLink>
            </li>
            {product.categorySlug ? (
              <>
                <li aria-hidden="true">
                  <ChevronRightIcon className="size-3.5" />
                </li>
                <li>
                  <RouterLink
                    to={`/category/${product.categorySlug}`}
                    className="underline-offset-4 hover:text-wa-dark hover:underline"
                  >
                    {product.categoryName}
                  </RouterLink>
                </li>
              </>
            ) : null}
            <li aria-hidden="true">
              <ChevronRightIcon className="size-3.5" />
            </li>
            <li aria-current="page" className="truncate font-medium text-ink">
              {product.name}
            </li>
          </ol>
        </nav>

        <div className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
          {/* ── Gallery ──────────────────────────────────────── */}
          <div>
            <div className="grid aspect-4/3 place-items-center overflow-hidden rounded-3xl border border-line bg-white shadow-card">
              {activeKey ? (
                <img
                  // The first image is the LCP element: eager + high priority.
                  src={variantUrl(activeKey, "medium")}
                  alt={product.name}
                  width={800}
                  height={600}
                  loading="eager"
                  fetchPriority={activeIndex === 0 ? "high" : "auto"}
                  decoding="async"
                  className="size-full object-contain"
                />
              ) : (
                <span className="grid place-items-center text-ink-muted/35" aria-hidden="true">
                  <ImageIcon className="size-16" />
                </span>
              )}
            </div>

            {images.length > 1 ? (
              <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
                {images.map((key, index) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveIndex(index)}
                    aria-label={`View photo ${index + 1}`}
                    aria-current={index === activeIndex}
                    className={cx(
                      "size-16 shrink-0 overflow-hidden rounded-xl border-2 transition-colors",
                      index === activeIndex ? "border-wa-deep" : "border-line hover:border-ink/25",
                    )}
                  >
                    <img
                      src={variantUrl(key, "thumb")}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* ── Buy box ──────────────────────────────────────── */}
          <div>
            <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight text-ink sm:text-4xl">
              {product.name}
            </h1>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <p className="tabular font-display text-3xl font-extrabold text-wa-dark sm:text-4xl">
                {priceLabel}
              </p>
              <span
                className={cx(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold",
                  inStock ? "bg-wa/15 text-wa-dark" : "border border-line bg-white text-ink-muted",
                )}
              >
                <span
                  className={cx(
                    "size-1.5 rounded-full",
                    inStock ? "bg-wa-deep" : "bg-ink-muted/50",
                  )}
                  aria-hidden="true"
                />
                {inStock ? "In stock" : "Out of stock"}
              </span>
            </div>

            <div className="mt-6">
              <WhatsAppButton href={waHref} fullWidth>
                Order on WhatsApp
              </WhatsAppButton>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">
              Opens a chat with {product.storeTitle}, prefilled with this product. You agree payment
              and delivery there — {BRAND_NAME} never handles the money.
            </p>

            <div className="mt-4">
              <ShareSheet url={canonical} statusText={statusText} title={product.name} />
            </div>

            {/* The seller card is the trust element on this page: a named shop in
                a named city, not an anonymous listing. */}
            <div className="mt-7 rounded-2xl border border-line bg-white p-5 shadow-card">
              <div className="flex items-center gap-3">
                {product.storeLogoKey ? (
                  <img
                    src={`/media/${product.storeLogoKey}`}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-12 shrink-0 rounded-xl object-cover"
                  />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-ink font-display text-base font-extrabold text-wa">
                    {product.storeTitle.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-base font-bold text-ink">
                    {product.storeTitle}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted">
                    <MapPinIcon className="size-3.5" />
                    {product.storeCity ?? "Nigeria"}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <RouterLink
                  to={`/store/${product.storeSlug}`}
                  className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-ink/25"
                >
                  Visit store
                  <ArrowRightIcon className="size-3.5" />
                </RouterLink>
                {storeWaUrl ? (
                  <a
                    href={storeWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="press inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper transition-colors hover:bg-ink-soft"
                  >
                    Message store
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {product.description ? (
          <section className="mt-12 border-t border-line pt-8">
            <h2 className="font-display text-xl font-extrabold">Details</h2>
            <p className="mt-3 max-w-3xl leading-relaxed whitespace-pre-line text-ink-soft">
              {product.description}
            </p>
          </section>
        ) : null}

        {related.length > 0 ? (
          <section className="mt-12 border-t border-line pt-8">
            <div className="flex items-end justify-between gap-4">
              <h2 className="font-display text-xl font-extrabold sm:text-2xl">
                More from {product.storeTitle}
              </h2>
              <RouterLink
                to={`/store/${product.storeSlug}`}
                className="shrink-0 text-sm font-semibold text-wa-dark underline-offset-4 hover:underline"
              >
                See all
              </RouterLink>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {related.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        ) : null}

        <p className="mt-10 flex items-center gap-1.5 border-t border-line pt-5 text-xs text-ink-muted">
          <FlagIcon className="size-3.5 shrink-0" />
          Something wrong with this listing?{" "}
          <RouterLink
            to={`/report/${product.slug}`}
            className="font-semibold underline-offset-4 hover:text-clay-deep hover:underline"
          >
            Report it
          </RouterLink>{" "}
          and a person will review it.
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}
