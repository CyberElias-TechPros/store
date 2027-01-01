import { EnquiryBasketPanel } from "~/ui/components/EnquiryBasket";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { readFlag } from "~/modules/platform/flags";
import { getStoreRating, listRecentPublishedReviews } from "~/modules/reviews/service";
import { getStoreTrust, trustBadges } from "~/modules/trust/service";
import { StarRating } from "~/ui/components/StarRating";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { formatLocation } from "~/lib/location/countries";
import { formatListingPrice } from "~/modules/listings/kinds";
import {
  buildRestockMessage,
  buildStatusText,
  buildStoreWhatsAppMessage,
  buildWaMeUrl,
  buildWhatsAppMessage,
} from "~/modules/enquiries/message";
import { mintTrackedLink, SHARED_NONCE } from "~/modules/enquiries/token";
import { getPublishedStoreBySlug, listPublishedProductsPage } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { SHELF_PAGE_SIZE, ProductShelf } from "~/ui/components/ProductShelf";

/**
 * How many listings one page of this shop holds.
 *
 * `SHELF_PAGE_SIZE` in production, always. The override exists so a browser
 * test can fill two pages without pushing 25 listings through the Starter
 * plan's 15-product cap — which would be testing the plan limit rather than
 * the shelf. It is bounded and only honoured outside a production build, so a
 * query string can never be used to make a page hold the whole catalogue.
 */
function shelfPageSize(url: URL): number {
  if (process.env.NODE_ENV === "production") return SHELF_PAGE_SIZE;
  const asked = Number.parseInt(url.searchParams.get("pageSize") ?? "", 10);
  return Number.isFinite(asked) && asked >= 1 && asked <= 24 ? asked : SHELF_PAGE_SIZE;
}
import { deliverySummary, payOnDeliveryLabel } from "~/modules/stores/delivery";
import { returnsSummary } from "~/modules/stores/returns";
import { directStoreChannelLinks } from "~/modules/channels/links";
import { useVisit } from "~/ui/page-visit";
import { ContactSheet } from "~/ui/components/ContactSheet";
import { ShareSheet } from "~/ui/components/ShareSheet";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { PaymentNotice } from "~/ui/components/SafetyNotice";
import { WhatsAppButton } from "~/ui/components/WhatsAppButton";
import {
  ChatIcon,
  PhoneIcon,
  ClockIcon,
  WalletIcon,
  GridIcon,
  MapPinIcon,
  PackageIcon,
  TruckIcon,
} from "~/ui/components/icons";

/** Same for every visitor, because the CDN keeps the result (`server/public-cache.ts`). */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  // Two trips to the database: these, then everything that needs the store's id.
  const [found, navigation] = await Promise.all([
    getPublishedStoreBySlug(db, params.slug ?? ""),
    listNavigation(db),
  ]);
  if (!found) throw new Response("Store not found", { status: 404, statusText: "Not Found" });
  // As on the product page: a count of visits here would defeat `drawn-pages.ts`.
  const { viewCount: _views, ...store } = found;

  const origin = new URL(request.url).origin;
  const canonical = `${origin}/store/${store.slug}`;

  // A shop is not capped. This used to ask for 48 rows and render them, which
  // meant a vendor's 49th listing existed, was indexed, and could not be
  // reached from the page whose whole job is holding that vendor's stock. The
  // homepage already had a pager for exactly this reason; the store page now
  // uses the same component and the same `?page=` grammar.
  const url = new URL(request.url);
  const requestedPage = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);

  // The shop's own trust signals, read together: an average across every
  // published review it has ever received, and the most recent ones. A store
  // page that shows only its products asks a buyer to judge a seller by
  // photography.
  const [listingPage, storeRating, recentReviews, trust] = await Promise.all([
    listPublishedProductsPage(db, {
      storeId: store.id,
      page: requestedPage,
      pageSize: shelfPageSize(url),
    }),
    getStoreRating(db, store.id),
    listRecentPublishedReviews(db, store.id, 6),
    getStoreTrust(db, store.id),
  ]);
  const products = listingPage.items;
  // The storefront shows the evidence a buyer can act on, not a score: tenure,
  // verification, reply speed and the report record. The full record lives at
  // `/verify/:slug`, which is the link a vendor can put in a bio.
  const badges = trust ? trustBadges(trust) : [];

  // Every card on this page ends in a chat bubble, so every card gets its own
  // tracked link. That is not decoration: a buyer who taps "Chat to buy" on a
  // shelf is enquiring about *that* item, and counting it against the store
  // instead would leave the vendor's per-product numbers blind to the tap that
  // matters most. Minting is an HMAC and a string — no writes until the click.
  // A missing signing key degrades to the card's own link, never to a 500.
  const chatLinks = await Promise.all(
    products.map(async (product) => {
      const productUrl = `${origin}/product/${product.slug}`;
      const priceLabel = formatListingPrice(product);
      const kind = product.listingType;
      const message =
        product.stockStatus === "in_stock"
          ? buildWhatsAppMessage({ productName: product.name, priceLabel, productUrl, kind })
          : buildRestockMessage({ productName: product.name, productUrl, kind });
      const link = await mintTrackedLink(env, {
        productId: product.id,
        nonce: SHARED_NONCE,
        source: "store",
      });
      return {
        id: product.id,
        href: link.tracked ? link.href : (buildWaMeUrl(store.whatsappE164, message) ?? null),
      };
    }),
  );

  return {
    store,
    /** The `store_locator` switch: hours and the map link render only when on. */
    storeLocatorOn: await readFlag(db, "store_locator"),
    products,
    /** Present so the shelf renders its pager; absent means "one page only". */
    browsePage: {
      page: listingPage.page,
      pageCount: listingPage.pageCount,
      total: listingPage.total,
    },
    chatLinks,
    storeRating,
    recentReviews,
    badges,
    /** Month the shop joined, from its own row — the profile grammar a WhatsApp
     *  buyer already recognises ("on Bizz since November 2026"). */
    joinedLabel: store.createdAt.toLocaleDateString("en-NG", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }),
    navigation,
    canonical,
    ogImage: store.logoKey ? `${origin}/media/${store.logoKey}` : null,
    /** The store's declared channels as direct links (the store-level spine is
     *  an untracked wa.me link, so the alternatives are too). */
    channelLinks: directStoreChannelLinks(store.channels),
    storeWaUrl: buildWaMeUrl(
      store.whatsappE164,
      buildStoreWhatsAppMessage({ storeTitle: store.title, storeUrl: canonical }),
    ),
    statusText: buildStatusText({ storeTitle: store.title, storeUrl: canonical }),
    /** The vendor's own number, as a `tel:` link (#26). Null renders nothing. */
    phoneUrl: store.phoneE164 ? `tel:${store.phoneE164}` : null,
    /**
     * How this vendor takes payment (#43). `unknown` renders nothing: a store
     * that has not said is not a store that has said no, and guessing would be
     * inventing a claim about someone's shop.
     */
    paymentText: paymentMethodsText(store.paymentMethods),
  };
}

/** What a payment-method setting says on the page, in the buyer's terms. */
export function paymentMethodsText(
  methods: "unknown" | "cash" | "transfer" | "cash_or_transfer",
): string | null {
  switch (methods) {
    case "cash":
      return "Accepts cash on collection or delivery";
    case "transfer":
      return "Accepts bank transfer";
    case "cash_or_transfer":
      return "Accepts cash or bank transfer";
    case "unknown":
    default:
      return null;
  }
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData)
    return [{ title: `Store not found — ${BRAND_NAME}` }, { name: "robots", content: "noindex" }];
  const { store, canonical, ogImage, products, storeRating } = loaderData;
  const origin = new URL(canonical).origin;
  const title = `${store.title}${store.city ? ` — ${store.city}` : ""} | ${BRAND_NAME}`;
  const description =
    store.description?.trim().slice(0, 155) ||
    `Shop ${store.title}${store.city ? ` in ${store.city}` : ""} on ${BRAND_NAME}. Message the seller on WhatsApp.`;

  return [
    ...siteMeta({ origin, image: ogImage, imageAlt: store.title }),
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "LocalBusiness",
        name: store.title,
        description,
        url: canonical,
        telephone: store.whatsappE164,
        ...(ogImage ? { image: ogImage, logo: ogImage } : {}),
        address: {
          "@type": "PostalAddress",
          ...(store.address ? { streetAddress: store.address } : {}),
          addressLocality: store.city ?? undefined,
          addressRegion: store.state ?? undefined,
          addressCountry: store.country,
          ...(store.postalCode ? { postalCode: store.postalCode } : {}),
        },
        ...(storeRating.count > 0 && storeRating.average !== null
          ? {
              aggregateRating: {
                "@type": "AggregateRating",
                ratingValue: storeRating.average,
                reviewCount: storeRating.count,
              },
            }
          : {}),
        ...(store.deliveryTerms?.trim() || store.paymentTerms?.trim()
          ? {
              additionalProperty: (
                [
                  ["Seller delivery terms", store.deliveryTerms],
                  ["Seller payment terms", store.paymentTerms],
                ] as const
              ).flatMap(([name, value]) =>
                value?.trim() ? [{ "@type": "PropertyValue", name, value: value.trim() }] : [],
              ),
            }
          : {}),
        // Do not publish fabricated hours or imply store checkout.
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "sales",
          telephone: store.whatsappE164,
          availableLanguage: "en",
        },
        // The vendor sells through this platform, not independently of it.
        parentOrganization: { "@type": "Organization", name: BRAND_NAME, url: origin },
      },
    },
    {
      // The listing grid is a collection: Google reads this for the
      // "shop by category" style treatment, and it tells an assistant that the
      // page's items belong to this store rather than the whole marketplace.
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: title,
        description,
        url: canonical,
        isPartOf: { "@type": "WebSite", name: BRAND_NAME, url: origin },
        about: { "@type": "Store", name: store.title, url: canonical },
        ...(products.length > 0
          ? {
              mainEntity: {
                "@type": "ItemList",
                numberOfItems: products.length,
                itemListElement: products.slice(0, 10).map((item, index) => ({
                  "@type": "ListItem",
                  position: index + 1,
                  name: item.name,
                  url: `${origin}/product/${item.slug}`,
                })),
              },
            }
          : {}),
      },
    },
    {
      "script:ld+json": breadcrumbJsonLd([
        ["Home", `${origin}/`],
        [store.title, canonical],
      ]),
    },
  ];
};

export default function StorePage() {
  const data = useLoaderData<LoaderData>();
  const {
    store,
    products,
    browsePage,
    canonical,
    statusText,
    storeWaUrl,
    chatLinks,
    joinedLabel,
    storeRating,
    recentReviews,
    badges,
    channelLinks,
    storeLocatorOn,
    phoneUrl,
    paymentText,
  } = data;
  useVisit("store", store.id);
  // Already `{ id, href }` — the shelf wants the same shape, and the loader's
  // array is what the append request returns too, so both pages of cards are
  // keyed identically.
  const chatLinksById = Object.fromEntries(chatLinks.map((link) => [link.id, link.href]));
  // Null when the vendor has not said how they deliver — most have not, and an
  // empty row saying "Delivery: ask" on every shop is worse than silence.
  const delivery = deliverySummary(store);
  const returns = returnsSummary(store);
  // Pay on delivery, from the vendor's declared answer. Null renders nothing —
  // a shop that never answered is never published as refusing it.
  const payOnDelivery = payOnDeliveryLabel(store.payOnDelivery);
  const initials = store.title
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader browse={data.navigation} />
      {/* A shop front, in the grammar a WhatsApp buyer already knows: avatar,
        name, where they are, how much is live, and one button that opens the
        chat. The banner is paper rather than ink on purpose — the storefront's
        dark furniture is the site's own (header, footer), and a shop page that
        opens with a black slab reads as the platform shouting over the vendor.
        Nothing here claims a reply time: the database does not record one, and
        "replies in minutes" that is not measured is a promise the marketplace
        cannot keep. */}
      <section className="border-b border-line bg-green-soft text-ink">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
          <div className="rounded-card border border-line bg-card p-5 sm:p-7">
            {/* Avatar and name share a row from `sm`; the actions sit under
              them as a wrapping row until `lg`, where a title and a column of
              buttons can both keep their width. */}
            <div className="flex flex-col gap-5 sm:flex-row sm:flex-wrap sm:items-start lg:flex-nowrap">
              {store.logoKey ? (
                <img
                  src={`/media/${store.logoKey}`}
                  alt=""
                  width={80}
                  height={80}
                  className="size-20 shrink-0 rounded-3xl border border-line object-cover"
                />
              ) : (
                <span className="grid size-20 shrink-0 place-items-center rounded-2xl bg-green-soft font-display text-2xl font-extrabold text-green">
                  {initials}
                </span>
              )}

              <div className="min-w-0 flex-1 basis-60">
                <h1 className="font-market-display text-3xl leading-tight font-normal tracking-tight break-words sm:text-4xl">
                  {store.title}
                </h1>
                <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-ink-2">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPinIcon className="size-3.5 text-green" aria-hidden="true" />
                    {formatLocation(store)}
                  </span>
                  <span aria-hidden="true" className="text-line">
                    ·
                  </span>
                  <span>
                    on {BRAND_NAME} since {joinedLabel}
                  </span>
                  <span aria-hidden="true" className="text-line">
                    ·
                  </span>
                  <span className="tabular inline-flex items-center gap-1.5">
                    <PackageIcon className="size-3.5 text-green" aria-hidden="true" />
                    {browsePage.total} live {browsePage.total === 1 ? "listing" : "listings"}
                  </span>
                </p>

                {/* The shop's own rating, not just its listings': a seller whose
                  five items have one review each looks like five unknown
                  products until the reviews are added up. */}
                {storeRating.count > 0 ? (
                  <div className="mt-3">
                    <StarRating
                      rating={storeRating.average}
                      count={storeRating.count}
                      hiddenCount={storeRating.hiddenCount}
                      size={16}
                    />
                  </div>
                ) : null}

                {badges.length > 0 ? (
                  <ul className="mt-3 flex flex-wrap items-center gap-1.5">
                    {badges.map((badge) => (
                      <li
                        key={badge.id}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                          badge.tone === "positive"
                            ? "bg-green-soft text-green"
                            : "bg-paper-dim text-ink-2"
                        }`}
                      >
                        {badge.label}
                      </li>
                    ))}
                    <li>
                      <RouterLink
                        to={`/verify/${store.slug}`}
                        className="rounded-full border border-line px-2.5 py-1 text-[11px] font-bold text-ink-2 hover:border-green/45 hover:text-green"
                      >
                        Trust record →
                      </RouterLink>
                    </li>
                  </ul>
                ) : null}

                {store.description ? (
                  <p className="mt-4 max-w-2xl text-sm leading-relaxed whitespace-pre-line text-ink-2">
                    {store.description}
                  </p>
                ) : null}
              </div>

              <div className="flex w-full min-w-0 flex-col items-stretch gap-2 sm:basis-full sm:flex-row sm:flex-wrap sm:items-center lg:w-auto lg:max-w-sm lg:shrink-0 lg:basis-auto lg:flex-col lg:flex-nowrap lg:items-end">
                {storeWaUrl ? (
                  <WhatsAppButton href={storeWaUrl}>
                    <ChatIcon className="size-4" aria-hidden="true" />
                    Message the store
                  </WhatsAppButton>
                ) : null}
                {/* The store's other declared channels, under the WhatsApp spine:
                  chat links (email/Telegram/phone) are the direct store-level
                  form, presence links (Instagram/Facebook/website) build trust.
                  Empty list renders nothing — the page looks exactly as before. */}
                {/* A `tel:` link, offered only when the vendor has published a
                    number (#26). Their WhatsApp number stays the primary
                    contact; this is for buyers who would rather ring. */}
                {phoneUrl ? (
                  <a
                    href={phoneUrl}
                    className="inline-flex items-center justify-center gap-2 rounded-full border border-line px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-green hover:text-green"
                  >
                    <PhoneIcon className="size-4" aria-hidden="true" />
                    Call the store
                  </a>
                ) : null}
                <ContactSheet links={channelLinks} />
                <ShareSheet
                  kind="store"
                  url={canonical}
                  statusText={statusText}
                  title={store.title}
                />
                {paymentText ? (
                  <p className="text-xs font-semibold tracking-[0.04em] text-ink-2 uppercase">
                    {paymentText}
                  </p>
                ) : null}
                {/* The store's own trade terms, in the merchant's words, at
                  the one place they change a decision: above the button
                  that starts the conversation where money gets discussed.
                  Empty fields render nothing — the warning below covers
                  every store, terms or no terms. */}
                {/* Structured delivery first, then the vendor's own words. The
                  badge answers "do they come here and what does it cost"
                  before the prose does, and the prose is where the caveats
                  live ("except during rains"), so both belong. */}
                {delivery ? (
                  <div className="mt-1 flex w-full flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-green-soft px-3 py-1 text-xs font-bold text-green">
                      <TruckIcon className="size-3.5" aria-hidden="true" />
                      {delivery.headline}
                    </span>
                    {delivery.areas ? (
                      <span className="text-xs font-semibold text-ink-2">{delivery.areas}</span>
                    ) : null}
                  </div>
                ) : null}
                {returns ? (
                  <div className="mt-1 flex w-full flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-paper-dim px-3 py-1 text-xs font-bold text-ink-2">
                      <ClockIcon className="size-3.5" aria-hidden="true" />
                      {returns.headline}
                    </span>
                  </div>
                ) : null}
                {payOnDelivery ? (
                  <div className="mt-1 flex w-full flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-green-soft px-3 py-1 text-xs font-bold text-green">
                      <WalletIcon className="size-3.5" aria-hidden="true" />
                      {payOnDelivery}
                    </span>
                  </div>
                ) : null}
                <EnquiryBasketPanel key={store.id} store={store.slug} />
                {/* Opening hours and a map link, when the vendor declared
                    them. A shop with a physical presence is asked "are you open
                    now?" and "where exactly are you?" before almost anything
                    else, and both used to cost a round trip in the chat.
                    Nothing renders when the vendor has not said — the same rule
                    as every other term here. */}
                {storeLocatorOn && (store.tradingHours || store.mapUrl || store.address) ? (
                  <dl className="mt-1 w-full space-y-1 rounded-2xl border border-line bg-card/70 px-4 py-3 text-xs leading-relaxed">
                    <dt className="font-semibold tracking-[0.08em] text-ink-muted uppercase">
                      Visit this store
                    </dt>
                    {store.address ? (
                      <dd className="text-ink-2">
                        <span className="font-semibold text-ink">Address:</span> {store.address}
                        {store.city ? `, ${store.city}` : ""}
                      </dd>
                    ) : null}
                    {store.tradingHours ? (
                      <dd className="text-ink-2">
                        <span className="font-semibold text-ink">Open:</span> {store.tradingHours}
                      </dd>
                    ) : null}
                    {store.mapUrl ? (
                      <dd>
                        <a
                          href={store.mapUrl}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="font-semibold text-green underline-offset-4 hover:underline"
                        >
                          Open in maps →
                        </a>
                      </dd>
                    ) : null}
                  </dl>
                ) : null}
                {store.deliveryTerms || store.paymentTerms ? (
                  <dl className="mt-1 w-full space-y-1 rounded-2xl border border-line bg-card/70 px-4 py-3 text-xs leading-relaxed">
                    <dt className="font-semibold tracking-[0.08em] text-ink-muted uppercase">
                      How this store trades
                    </dt>
                    {store.deliveryTerms ? (
                      <dd className="text-ink-2">
                        <span className="font-semibold text-ink">Delivery:</span>{" "}
                        {store.deliveryTerms}
                      </dd>
                    ) : null}
                    {store.paymentTerms ? (
                      <dd className="text-ink-2">
                        <span className="font-semibold text-ink">Payment:</span>{" "}
                        {store.paymentTerms}
                      </dd>
                    ) : null}
                  </dl>
                ) : null}
                {/* The hero line this replaces said "we never see the money" in
                  one clause; the notice says what a buyer should DO about it,
                  which is the sentence that prevents the loss. */}
                <PaymentNotice className="mt-1 w-full" />
                {/* A buyer scammed by a shop needs a door into moderation that
                  is not a single listing. Small and quiet on purpose — it is
                  an exit, not a feature. */}
                <RouterLink
                  to={`/report/store/${store.slug}`}
                  className="text-xs font-semibold text-ink-muted underline-offset-4 transition-colors hover:text-clay-deep hover:underline sm:ml-auto lg:ml-0"
                >
                  Report this store
                </RouterLink>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 text-ink py-10 sm:px-6"
      >
        <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: store.title }]} />
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold sm:text-2xl">
          <GridIcon className="size-5 text-green" />
          {store.title}&apos;s catalogue
        </h2>

        {products.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              title="No products yet"
              description={`${store.title} hasn't published anything. Check back soon.`}
              icon={<PackageIcon className="size-7" />}
              action={
                <RouterLink
                  to="/"
                  className="press inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-2"
                >
                  Browse everything on {BRAND_NAME}
                </RouterLink>
              }
            />
          </div>
        ) : (
          <div className="mt-5">
            <ProductShelf
              products={products}
              page={browsePage}
              waHrefs={chatLinksById}
              routeId="routes/store.$slug"
            />
          </div>
        )}

        {/* Recent reviews from across the shop, each linking back to what it is
          about. A store page is where a buyer decides whether to trust the
          seller, so it is the page that must show what other buyers said. */}
        {recentReviews.length > 0 ? (
          <section className="mt-12 border-t border-line pt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-xl font-extrabold tracking-tight">
                What buyers said
              </h2>
              <StarRating
                rating={storeRating.average}
                count={storeRating.count}
                hiddenCount={storeRating.hiddenCount}
                size={15}
              />
            </div>
            <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {recentReviews.map((review) => (
                <li
                  key={review.id}
                  className="rounded-card border border-line bg-card p-4 shadow-card"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <StarRating rating={review.rating} count={1} showCount={false} size={13} />
                    <RouterLink
                      to={`/product/${review.productSlug}`}
                      className="text-xs font-bold text-green underline-offset-4 hover:underline"
                    >
                      {review.productName}
                    </RouterLink>
                  </div>
                  {review.title ? (
                    <p className="mt-2 font-display text-sm font-extrabold text-ink">
                      {review.title}
                    </p>
                  ) : null}
                  {review.body ? (
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{review.body}</p>
                  ) : null}

                  {/* The vendor's answer, indented and quieter than the review:
                    it should read as a reply, not compete with the buyer. */}
                  {review.vendorReply ? (
                    <div className="mt-3 border-l-2 border-green/35 pl-3">
                      <p className="text-[11px] font-bold tracking-wide text-green uppercase">
                        Seller replied
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-ink-2">
                        {review.vendorReply}
                      </p>
                    </div>
                  ) : null}

                  <p className="mt-2 text-xs font-medium text-ink-muted">
                    {review.authorName} ·{" "}
                    <time dateTime={new Date(review.createdAt).toISOString()}>
                      {new Date(review.createdAt).toLocaleDateString("en-NG", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </time>
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="mt-10 border-t border-line pt-5 text-sm text-ink-muted">
          Shopping around?{" "}
          <RouterLink
            to="/"
            className="font-semibold text-green underline-offset-4 hover:underline"
          >
            Browse all products
          </RouterLink>
          .
        </p>
      </main>
      <SiteFooter browse={data.navigation} flush />
    </div>
  );
}
