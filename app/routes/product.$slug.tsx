import { EnquiryBasketPanel } from "~/ui/components/EnquiryBasket";
import { useState, useEffect } from "react";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta, speakableJsonLd } from "~/modules/seo/meta";
import { generateProductKeywords } from "~/modules/seo/keywords";
import { listNavigation } from "~/modules/storefront/navigation";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { formatLocation } from "~/lib/location/countries";
import { formatMoney } from "~/lib/domain/money";
import {
  availabilityLabel,
  displayAttributes,
  formatListingPrice,
  kindCopy,
} from "~/modules/listings/kinds";
import { saleDisplay, stockBadge } from "~/modules/products/stock";
import { listingJsonLd, listingMetaDescription } from "~/modules/seo/listing-jsonld";
import { resolveProductIdentity } from "~/modules/seo/product-identity";
import { cataloguePhotoUrl, videoUrl } from "~/modules/products/images";
import { buildStatusText, buildWaMeUrl, buildWhatsAppMessage } from "~/modules/enquiries/message";
import { mintTrackedLink, SHARED_NONCE } from "~/modules/enquiries/token";
import { getRatingSummary, listPublishedReviews } from "~/modules/reviews/service";
import {
  findVariantByHandle,
  matchVariant,
  selectionFromSearch,
  searchForSelection,
  variantSlug,
} from "~/modules/products/variants";
import { StarRating } from "~/ui/components/StarRating";
import { useVisit } from "~/ui/page-visit";
import { ReviewSection } from "~/ui/components/ReviewSection";
import { VariantPicker } from "~/ui/components/VariantPicker";
import {
  countStoreProducts,
  getPublishedProductBySlug,
  listPublishedProducts,
} from "~/modules/storefront/service";
import { listStorefrontVariants } from "~/modules/products/service";
import { cx } from "~/ui/cx";
import { ChatCard } from "~/ui/components/ChatCard";
import { ShareSheet } from "~/ui/components/ShareSheet";
import { EnquiryDetails } from "~/ui/components/EnquiryDetails";
import { BuyerContact } from "~/ui/components/BuyerContact";
import {
  withBuyerContact,
  type BuyerContact as ContactFields,
} from "~/modules/enquiries/contact-format";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { PaymentNotice } from "~/ui/components/SafetyNotice";
import { WhatsAppButton } from "~/ui/components/WhatsAppButton";
import { ContactSheet } from "~/ui/components/ContactSheet";
import { NotifyMeButton } from "~/ui/components/NotifyMeButton";
import { BookingRequestForm } from "~/ui/components/BookingRequestForm";
import {
  ArrowRightIcon,
  ChatIcon,
  CheckIcon,
  ClockIcon,
  WalletIcon,
  ImageIcon,
  PlayIcon,
  MapPinIcon,
  ShieldIcon,
  TruckIcon,
} from "~/ui/components/icons";
import { deliverySummary, payOnDeliveryLabel } from "~/modules/stores/delivery";
import { readSurfaceFlags } from "~/modules/platform/gates";
import {
  depositFor,
  monthlyPayment,
  partnerConfig,
  partnerDisclosure,
} from "~/modules/partners/referrals";
import { returnsSummary } from "~/modules/stores/returns";
import { listStoreChannels } from "~/modules/channels";
import { buildStoreChannelLinks } from "~/modules/channels/links";

/**
 * This loader must return the same thing for every visitor: the CDN keeps the
 * result (`server/public-cache.ts`). Anything about *this* shopper belongs in
 * `useVisit`.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  // Two trips to the database: these, then everything that needs the product's id.
  const [found, navigation] = await Promise.all([
    getPublishedProductBySlug(db, params.slug ?? ""),
    listNavigation(db),
  ]);
  if (!found) throw new Response("Product not found", { status: 404, statusText: "Not Found" });
  // The counters are the vendor's, and one that rises with every visit would stop
  // `server/drawn-pages.ts` ever reusing this page.
  const { viewCount: _views, waClicks: _taps, ...product } = found;

  const origin = new URL(request.url).origin;
  // "₦35,000", "From ₦5,000", "₦150,000/month" or "Negotiable" — the one
  // formatter every surface uses, so the page and the chat message agree.
  const priceLabel = formatListingPrice(product);
  const productUrl = `${origin}/product/${product.slug}`;
  const kind = product.listingType;
  const copy = kindCopy(kind);

  // Tracked when the signing key is present; a direct wa.me link when it is not.
  // A missing secret degrades attribution, it does not 500 the storefront.
  const link = await mintTrackedLink(env, { productId: product.id, nonce: SHARED_NONCE });
  const waHref = link.tracked
    ? link.href
    : (buildWaMeUrl(
        product.storeWhatsappE164,
        buildWhatsAppMessage({
          productName: product.name,
          priceLabel,
          productUrl,
          kind,
        }),
      ) ?? `/go/whatsapp/unavailable`);

  const canonical = productUrl;
  const ogImage = product.image
    ? new URL(cataloguePhotoUrl(product.image, "medium"), origin).href
    : null;
  const storeUrl = `${origin}/store/${product.storeSlug}`;

  // The variation rows carry their image's storage key through a left join so the
  // gallery can swap photos without a second query when a shopper picks a colour.
  // One reader for both clients: `listStorefrontVariants` is what the mobile API
  // uses too, so a size sold out on the website is sold out in the app.
  const [variants, allChannels, related, similar, storeItemCount, ratingSummary, reviews] =
    await Promise.all([
      listStorefrontVariants(db, product.id),
      listStoreChannels(db, product.storeId),
      listPublishedProducts(db, {
        storeId: product.storeId,
        excludeProductId: product.id,
        limit: 4,
      }),
      // Similar listings from *other* shops in the same category. Jiji
      // monetises this slot; here it is first a retention feature — a buyer who
      // opened this listing from a WhatsApp link should have somewhere to go
      // next that is not back to Google.
      //
      // Only when the listing is categorised: "similar" to an uncategorised
      // listing would be every listing, which is not a recommendation.
      product.categorySlug
        ? listPublishedProducts(db, {
            categorySlug: product.categorySlug,
            excludeProductId: product.id,
            limit: 8,
          }).then((rows) => rows.filter((row) => row.storeSlug !== product.storeSlug).slice(0, 4))
        : Promise.resolve([]),
      countStoreProducts(db, product.storeId),
      getRatingSummary(db, product.id),
      listPublishedReviews(db, product.id, 10),
    ]);

  // Partner-gated blocks. Each one needs a partner Bizz does not have yet, so
  // the rule is all-or-nothing: a block renders only when its flag is on *and*
  // its partner is configured. A flag on with no partner renders nothing — a
  // dead link on a public page is worse than an absent one, and AGENTS.md §4
  // forbids publishing a claim the platform cannot back.
  const gates = await readSurfaceFlags(db);
  // The in-platform chat entry point. Off by default: a buyer who does not want
  // to share a number has no other way to ask a question, but the feature needs
  // its moderation paths staffed before an operator turns it on.
  const chatOn = gates.platform_chat;
  const escrow = gates.escrow_referral ? partnerConfig(env, "ESCROW") : null;
  // Inspection and finance are vehicle-only: a ₦15,000 handbag has no
  // inspection report and no instalment plan, and offering one would be an
  // invented claim about a listing that is not a car.
  const isVehicle = kind === "vehicle";
  const inspection = isVehicle && gates.car_inspection ? partnerConfig(env, "INSPECTION") : null;
  const finance =
    isVehicle && gates.car_loan
      ? (() => {
          const config = partnerConfig(env, "FINANCE");
          if (!config) return null;
          const price = product.priceMinor / 100;
          const rate = Number(env.FINANCE_RATE_PERCENT ?? "24");
          const months = Number(env.FINANCE_MONTHS ?? "24");
          const depositPercent = Number(env.FINANCE_DEPOSIT_PERCENT ?? "20");
          return {
            ...config,
            monthly: monthlyPayment({ price, annualRatePercent: rate, months }),
            deposit: depositFor(price, depositPercent),
            months,
            rate,
          };
        })()
      : null;

  // A shared link can name a combination: `?variant=AWD-XL-IND` (SKU or slug) or
  // `?opt_Size=XL&opt_Colour=Indigo`. Resolved here rather than in the component
  // so the server renders that combination — a swap after hydration would show
  // the wrong price for a frame on the page a buyer is most likely to have opened
  // from a chat.
  const search = new URL(request.url).searchParams;
  const requested = selectionFromSearch(search);
  const requestedVariant =
    findVariantByHandle(variants, requested.variant) ??
    (Object.keys(requested.options).length > 0 ? matchVariant(variants, requested.options) : null);

  // The resolved combination's own price and label, computed here rather than in
  // the component: an effect only runs after hydration, so deriving it in React
  // would render the *product's* price in the HTML and swap it a frame later, on
  // the page a buyer most likely opened from a shared link.
  const initialVariant =
    requestedVariant ??
    variants.find((variant) => variant.stockStatus === "in_stock") ??
    variants[0] ??
    null;
  const initialSelection = {
    priceMinor: initialVariant?.priceMinor ?? product.priceMinor,
    priceLabel:
      initialVariant?.priceMinor != null
        ? formatMoney(initialVariant.priceMinor, product.currency)
        : priceLabel,
    inStock:
      product.stockStatus === "in_stock" &&
      (initialVariant?.stockStatus ?? "in_stock") === "in_stock",
    label: initialVariant ? initialVariant.options.map((option) => option.value).join(", ") : null,
    handle: initialVariant ? variantSlug(initialVariant) : null,
  };

  // The store's declared contact channels. Empty = "WhatsApp only", and the
  // page then renders exactly as it did before this feature. The WhatsApp
  // button above is still the primary CTA; these are the alternatives.
  // Each chat channel gets its own tracked link; a missing signing key degrades every link to its
  // direct form rather than taking the page down.
  const channelRows = allChannels.filter((c) => c.active);
  const channelLinks = await buildStoreChannelLinks(channelRows, {
    env,
    productId: product.id,
  });

  // The buyer is told exactly what the chat will open with, because "the message
  // is already written" is the claim that removes the last doubt before the tap.
  // Derived from the template, never typed twice: if the wording changes, this
  // line changes with it.
  const messagePreview =
    buildWhatsAppMessage({ productName: product.name, priceLabel, productUrl, kind })
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)[0] ?? "";

  return {
    product,
    related,
    similar,
    storeItemCount,
    variants,
    /** The combination a shared link asked for, or null for the default. */
    initialVariantId: initialVariant?.id ?? null,
    /** Its price, label and handle — already resolved, so SSR is correct. */
    initialSelection,
    ratingSummary,
    reviews,
    // Each block already carries its own disclosure, so the template has one
    // thing to render per block rather than a value plus a rule to apply to it.
    chatOn,
    escrow: escrow ? { ...escrow, disclosure: partnerDisclosure("escrow") } : null,
    inspection: inspection ? { ...inspection, disclosure: partnerDisclosure("inspection") } : null,
    finance: finance ? { ...finance, disclosure: partnerDisclosure("finance") } : null,
    messagePreview,
    priceLabel,
    /** The kind's words for this page: labels, the button, the truth rows. */
    copy,
    /** The kind's facts, display-ready — "Bedrooms: 3", "Transmission: Automatic". */
    details: displayAttributes(kind, product.attributes),
    canonical,
    ogImage,
    /** Every gallery photo, absolutised — schema.org `Product.image` accepts a
     *  set, and a rich result with one image is a worse carousel than with four. */
    imageUrls: product.images.map((key) => new URL(cataloguePhotoUrl(key, "medium"), origin).href),
    waHref,
    navigation,
    origin,
    storeUrl,
    /** The store's declared contact channels, pre-built into renderable links. */
    channelLinks,
    /** False only when TOKEN_SIGNING_KEY is missing in production. */
    clickTracking: link.tracked,
    statusText: buildStatusText({ storeTitle: product.name, storeUrl: canonical }),
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData) {
    return [{ title: `Product not found — ${BRAND_NAME}` }, { name: "robots", content: "noindex" }];
  }
  const { product, priceLabel, canonical, ogImage, imageUrls, origin, storeUrl } = loaderData;
  // Shipping and returns belong to goods and vehicles; a service or a job has
  // nothing to post and a flat is not freight.
  const shippable = product.listingType === "goods" || product.listingType === "vehicle";
  const { ratingSummary, variants, reviews } = loaderData;
  // Brand and barcode come from the seller's answers and nothing else. The
  // helper is shared with the merchant-readiness report, so the page and the
  // dashboard tell the seller the same story about the same listing.
  const identity = resolveProductIdentity({
    attributes: product.attributes,
    storeTitle: product.storeTitle,
  });

  const city = product.storeCity?.trim() || null;
  const location =
    city && !product.name.toLowerCase().includes(city.toLowerCase()) ? ` in ${city}` : "";
  const title = `${product.name}${location} — ${priceLabel} | ${product.storeTitle}`;
  const description = listingMetaDescription({
    kind: product.listingType,
    name: product.name,
    priceLabel,
    storeTitle: product.storeTitle,
    city,
    description: product.description,
  });

  const productKeywords = generateProductKeywords({
    name: product.name,
    category: product.categoryName,
    city,
    storeTitle: product.storeTitle,
  });

  return [
    ...siteMeta({
      origin,
      type: "product",
      image: ogImage,
      imageAlt: product.name,
      keywords: productKeywords,
    }),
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
      // Product, Vehicle, RealEstateListing, Service or JobPosting — the type
      // follows the kind (src/modules/seo/listing-jsonld.ts). Real data only:
      // the seller is the store, the rating appears once a human has reviewed,
      // and a negotiable listing with no asking price publishes no offer.
      "script:ld+json": listingJsonLd({
        kind: product.listingType,
        name: product.name,
        id: product.id,
        description: product.description?.trim() || description,
        url: canonical,
        images: imageUrls,
        priceMinor: product.priceMinor,
        currency: product.currency,
        priceType: product.priceType,
        pricePeriod: product.pricePeriod,
        compareAtPriceMinor: product.compareAtPriceMinor,
        available: product.stockStatus === "in_stock",
        attributes: product.attributes,
        categoryName: product.categoryName,
        publishedAt: product.publishedAt,
        store: {
          title: product.storeTitle,
          url: storeUrl,
          city: product.storeCity,
          state: product.storeState,
          country: product.storeCountry,
        },
        rating: ratingSummary,
        // Published reviews only — the same rows the page renders below the
        // gallery. Google shows the author and the text, so this list is the
        // moderation queue's output, not a hopeful guess at a rating.
        reviews: reviews.map((review) => ({
          authorName: review.authorName,
          rating: review.rating,
          title: review.title,
          body: review.body,
          createdAt: review.createdAt,
          url: `${canonical}#reviews`,
        })),
        identity,
        // Only what the seller declared. `null` for anything unstated, which is
        // what keeps the markup free of invented delivery prices and return
        // windows — the two warnings the Rich Results Test shows as optional.
        shipping:
          shippable &&
          (product.storeDeliversTo === "nationwide" || product.storeDeliversTo === "local") &&
          product.storeDeliveryFeeMinor !== null
            ? {
                feeMinor: product.storeDeliveryFeeMinor,
                etaDays: product.storeDeliveryEtaDays,
                scope: product.storeDeliversTo,
                country: product.storeCountry,
                region: product.storeState,
              }
            : null,
        returns:
          shippable && product.storeReturnDays !== null
            ? { days: product.storeReturnDays, country: product.storeCountry }
            : null,
        // One `Offer` per variation, which is how Google documents a product
        // whose sizes differ in price or availability.
        variants: variants
          .filter((variant) => variant.options.length > 0)
          .map((variant) => ({
            name: `${product.name} — ${variant.options.map((o: { value: string }) => o.value).join(", ")}`,
            sku: variant.sku ?? variant.id,
            image: variant.imageKey
              ? new URL(cataloguePhotoUrl(variant.imageKey, "medium"), origin).href
              : null,
            priceMinor: variant.priceMinor ?? product.priceMinor,
            available: variant.stockStatus === "in_stock",
          })),
      }),
    },
    {
      // The heading and the description, read aloud: "Barakuda, eight thousand
      // seven hundred naira, in stock, from Overfresh seafoodz in Port-Harcourt."
      // The selectors must match markup that actually exists on the page, or a
      // voice assistant reads nothing — hence h1 + the details paragraph.
      "script:ld+json": speakableJsonLd({
        url: canonical,
        name: product.name,
        cssSelectors: ["h1", "[data-speakable]"],
      }),
    },
    {
      "script:ld+json": breadcrumbJsonLd([
        ["Home", `${origin}/`],
        [product.storeTitle, storeUrl],
        ...(product.categorySlug && product.categoryName
          ? ([[product.categoryName, `${origin}/category/${product.categorySlug}`]] as Array<
              [string, string]
            >)
          : []),
        [product.name, canonical],
      ]),
    },
  ];
};

export default function ProductPage() {
  const data = useLoaderData<LoaderData>();
  return (
    <ProductDetails key={`${data.product.id}:${data.initialVariantId ?? "default"}`} data={data} />
  );
}

function ProductDetails({ data }: { data: LoaderData }) {
  const {
    product,
    related,
    similar,
    waHref,
    statusText,
    canonical,
    messagePreview,
    storeItemCount,
    channelLinks,
    variants,
    initialVariantId,
    initialSelection,
    ratingSummary,
    reviews,
    copy,
    details,
    escrow,
    inspection,
    finance,
    chatOn,
  } = data;
  const reviewEligibility = useVisit("product", product.id);
  // The two things a buyer asks before agreeing a price: how does it get here,
  // and what if I change my mind. Both are the shop's answers, never ours —
  // `deliverySummary` and `returnsSummary` return null when the seller has said
  // nothing, and the rows below simply do not render.
  const shippable = product.listingType === "goods" || product.listingType === "vehicle";
  const delivery = shippable
    ? deliverySummary(
        {
          deliversTo: product.storeDeliversTo,
          deliveryFeeMinor: product.storeDeliveryFeeMinor,
          deliveryEtaDays: product.storeDeliveryEtaDays,
          deliveryAreas: product.storeDeliveryAreas,
        },
        product.currency,
      )
    : null;
  const returns = shippable ? returnsSummary({ returnDays: product.storeReturnDays }) : null;
  // Pay on delivery, from the shop's declared answer. Null renders nothing.
  const payOnDelivery = shippable ? payOnDeliveryLabel(product.storePayOnDelivery) : null;
  /**
   * One swipeable sequence of photos *and* the clip (docs/jiji-feature-gap-analysis.md #9).
   *
   * The spec asked for "a swipeable photo/video sequence per vehicle". The
   * photos already swiped and the clip already played, but as two separate
   * surfaces: a buyer swiping a car got to the end of the strip and the walk
   * round sat underneath it, in a place the thumbnails never pointed at. A
   * sequence the buyer cannot reach by swiping is not a sequence.
   *
   * So the clip becomes the last frame. `videoIndex` is the position it holds,
   * and -1 when the listing has none — a single array with one nullable slot
   * rather than two parallel lists that could disagree about how many frames
   * there are.
   */
  const images = product.images;
  const videoIndex = product.videoKey ? images.length : -1;
  const frameCount = videoIndex >= 0 ? videoIndex + 1 : images.length;
  const [activeIndex, setActiveIndex] = useState(0);
  /**
   * The photo a chosen variant points at, when one is. A variation can carry its
   * own image, and a picker that changes the price without changing the picture
   * is a picker showing the wrong shirt.
   */
  const [variantKey, setVariantKey] = useState<string | null>(null);
  const frameKey = activeIndex >= images.length ? null : (images[activeIndex] ?? null);
  const activeKey = variantKey ?? frameKey;
  const showVideo = activeIndex === videoIndex && videoIndex >= 0 && variantKey === null;

  useEffect(() => {
    // The autoplay walks the photos and stops at the clip. Playing a video on a
    // timer would start a clip the buyer has not chosen, with sound, on a
    // metered connection.
    if (images.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % images.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [images]);

  // What the picker last told us. Until a shopper touches an option — and for
  // every product without variations — these are the product's own values, so
  // the page is identical to what it was before variations existed.
  const [selected, setSelected] = useState<{
    priceMinor: number;
    priceLabel: string;
    inStock: boolean;
    label: string | null;
  }>({
    priceMinor: initialSelection.priceMinor,
    priceLabel: initialSelection.priceLabel,
    inStock: initialSelection.inStock,
    label: initialSelection.label,
  });
  /** What `?variant=` receives — the SKU or slug, never the display label. */
  const [variantHandle, setVariantHandle] = useState<string | null>(initialSelection.handle);

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(initialVariantId);
  const basketVariant = variants.find((variant) => variant.id === selectedVariantId);
  const priceLabel = selected.priceLabel;
  const inStock = product.stockStatus === "in_stock" && selected.inStock;
  // The sale and the count read from the product, not the selected variant:
  // variants carry their own price and stock, and a per-variant "was" price is
  // a feature this page does not have yet. Reading the parent keeps the badge
  // honest about what it is actually describing.
  const sale = saleDisplay(product);
  const stock = stockBadge(
    { stockStatus: product.stockStatus, stockQuantity: product.stockQuantity },
    {
      availableLabel: availabilityLabel(product.listingType, true),
      unavailableLabel: availabilityLabel(product.listingType, false),
    },
  );

  // The tracked link is minted server-side (it carries an HMAC), so the variant
  // rides on it as a query parameter the redirect validates against real rows.
  // Rebuilt here rather than in the loader because the shopper can change their
  // mind after the page has rendered.
  // Quantity and destination ride on the same tracked link, for the same
  // reason `variant` does: the redirect owns the message template, and the
  // values are re-validated there rather than trusted from here.
  const [quantity, setQuantity] = useState<number | null>(null);
  const [deliverTo, setDeliverTo] = useState<string | null>(null);
  const [buyerContact, setBuyerContact] = useState<ContactFields>({
    buyerName: null,
    buyerPhone: null,
    buyerNote: null,
  });
  const extra = [
    variantHandle ? `variant=${encodeURIComponent(variantHandle)}` : null,
    quantity ? `qty=${quantity}` : null,
    deliverTo ? `to=${encodeURIComponent(deliverTo)}` : null,
  ].filter((part): part is string => part !== null);
  const waHrefForSelection = withBuyerContact(
    extra.length ? `${waHref}${waHref.includes("?") ? "&" : "?"}${extra.join("&")}` : waHref,
    buyerContact,
  );
  // The same optional number rides on the other chat channels too, so whichever
  // way the buyer reaches the seller, the lead carries a way to call back.
  const channelLinksForContact = channelLinks.map((link) =>
    link.grouped === "chat" && link.href.startsWith("/go/")
      ? { ...link, href: withBuyerContact(link.href, buyerContact) }
      : link,
  );
  const trackingToken = waHref.startsWith("/go/whatsapp/")
    ? waHref.slice("/go/whatsapp/".length).split("?")[0]!
    : "";

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader browse={data.navigation} />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 text-ink py-8 sm:px-6"
      >
        {/* Breadcrumbs: a shopper who landed here from Google needs a way up to
          the shop and the category without using the back button. The visible
          trail and the BreadcrumbList JSON-LD in meta() list the same items in
          the same order — Google asks for markup that mirrors the page. */}
        <Breadcrumbs
          items={[
            { label: "Home", to: "/" },
            { label: product.storeTitle, to: `/store/${product.storeSlug}` },
            ...(product.categorySlug && product.categoryName
              ? [
                  {
                    label: product.categoryName,
                    to: `/category/${product.categorySlug}`,
                  },
                ]
              : []),
            { label: product.name },
          ]}
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-8">
          {/* ── Gallery ──────────────────────────────────────── */}
          <div className="min-w-0">
            <div className="grid aspect-4/3 place-items-center overflow-hidden rounded-card border border-line bg-paper-dim">
              {showVideo ? (
                <video
                  controls
                  preload="metadata"
                  playsInline
                  src={videoUrl(product.videoKey as string)}
                  className="aspect-video w-full bg-ink/5"
                  aria-label={`Video of ${product.name}`}
                />
              ) : activeKey ? (
                <img
                  // The first image is the LCP element: eager + high priority.
                  src={cataloguePhotoUrl(activeKey, "medium")}
                  alt={product.name}
                  width={800}
                  height={600}
                  loading="eager"
                  fetchPriority={activeIndex === 0 ? "high" : "auto"}
                  decoding="async"
                  className="size-full max-w-full object-contain"
                />
              ) : (
                <span className="grid place-items-center text-ink-muted/35" aria-hidden="true">
                  <ImageIcon className="size-16" />
                </span>
              )}
            </div>

            {frameCount > 1 ? (
              <div className="no-scrollbar mt-3 flex max-w-full gap-2 overflow-x-auto pb-1">
                {images.map((key, index) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setActiveIndex(index);
                      setVariantKey(null);
                    }}
                    aria-label={`View photo ${index + 1}`}
                    aria-current={index === activeIndex}
                    className={cx(
                      "size-16 shrink-0 overflow-hidden rounded-xl border-2 transition-colors",
                      index === activeIndex
                        ? "border-green-deep"
                        : "border-line hover:border-ink/25",
                    )}
                  >
                    <img
                      src={cataloguePhotoUrl(key, "thumb")}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  </button>
                ))}
                {videoIndex >= 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveIndex(videoIndex);
                      setVariantKey(null);
                    }}
                    aria-label="View the video"
                    aria-current={activeIndex === videoIndex}
                    className={cx(
                      "grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border-2 transition-colors",
                      activeIndex === videoIndex
                        ? "border-green-deep"
                        : "border-line hover:border-ink/25",
                    )}
                  >
                    <PlayIcon className="size-5 text-ink-muted" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* A clip, when the vendor uploaded one. It sits below the photos
                rather than replacing them: the photos are what a buyer scans,
                and the clip is what answers the question the photos raised. */}
          </div>

          {/* Listing and seller enquiry panel */}
          <div className="min-w-0 rounded-card border border-line bg-card p-4 sm:p-6">
            {/* `data-speakable` is the selector the JSON-LD references. A
              speakable block pointing at markup that does not exist reads as
              silence — the failure is invisible in a browser and total in a
              voice assistant. */}
            <h1
              data-speakable
              className="font-market-display text-3xl leading-tight font-normal tracking-tight break-words text-ink sm:text-4xl"
            >
              {product.name}
            </h1>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              {/* The price is a sticker, not a row: amber means money and
                nothing else in this system, so the shopper learns it once. */}
              <span className="sticker tabular px-3.5 py-1.5 font-display text-2xl font-extrabold sm:text-3xl">
                {priceLabel}
              </span>
              {/* A genuine sale only: `saleDisplay` refuses a "was" price that
                is not strictly higher, so stale data can never advertise a
                discount that is really an increase. */}
              {sale.wasMinor !== null ? (
                <span className="flex items-baseline gap-2">
                  <span className="tabular text-sm font-semibold text-ink-muted line-through">
                    {formatMoney(sale.wasMinor, product.currency)}
                  </span>
                  <span className="rounded-full bg-clay-soft px-2 py-0.5 text-[11px] font-bold text-clay-ink">
                    <span className="tabular">-{sale.percentOff}%</span>
                  </span>
                </span>
              ) : null}
              <span
                className={cx(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold",
                  inStock
                    ? "bg-green-soft text-green"
                    : "border border-line bg-card text-ink-muted",
                )}
              >
                <span
                  className={cx("size-1.5 rounded-full", inStock ? "bg-green" : "bg-ink-muted/60")}
                  aria-hidden="true"
                />
                {availabilityLabel(product.listingType, inStock)}
              </span>
              {/* "Only 3 left" — and only for a listing the vendor counted. An
                uncounted listing has already said "In stock" above; a second
                badge inventing a number would be worse than silence. */}
              {inStock && stock.tone === "low" ? (
                <span className="inline-flex items-center rounded-full bg-clay-soft px-3 py-1 text-xs font-bold text-clay-ink">
                  {stock.label}
                </span>
              ) : null}
              {/* The average, next to the price, where a shopper compares it.
                Absent until a review is published: a "0.0" badge would make a
                new product look badly rated rather than unrated. */}
              <StarRating rating={ratingSummary.average} count={ratingSummary.count} size={15} />
              {product.categoryName && product.categorySlug ? (
                <RouterLink
                  to={`/category/${product.categorySlug}`}
                  className="inline-flex items-center rounded-full border border-line bg-card px-3 py-1 text-xs font-bold text-ink-2 underline-offset-4 transition-colors hover:border-green/45 hover:text-green"
                >
                  {product.categoryName}
                </RouterLink>
              ) : null}
            </div>

            {/* The kind's facts, where a buyer compares them with the price:
              year and mileage for a car, bedrooms for a flat, the employment
              type for a job. Only rows the vendor filled in. */}
            {details.length > 0 ? (
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-card border border-line bg-card p-4 sm:grid-cols-3">
                {details.map((row) => (
                  <div key={row.key} className="min-w-0">
                    <dt className="text-[11px] font-bold tracking-wide text-ink-muted uppercase">
                      {row.label}
                    </dt>
                    <dd className="mt-0.5 truncate text-sm font-semibold text-ink">{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {/* Variations sit between "what it costs" and "who sells it",
              because choosing a size to see its price is the decision the page
              exists to support. Renders nothing for a simple product. */}
            <VariantPicker
              variants={variants}
              productPriceMinor={product.priceMinor}
              currency={product.currency}
              productImageKey={images[0] ?? null}
              initialVariantId={initialVariantId}
              onChange={(next) => {
                setSelected({
                  priceMinor: next.priceMinor,
                  priceLabel: next.priceLabel,
                  inStock: next.inStock,
                  label: next.label,
                });
                setVariantHandle(next.handle);
                setSelectedVariantId(next.variant?.id ?? null);
                if (next.imageKey) setVariantKey(next.imageKey);
              }}
            />

            {/* Who is selling, before the button: a buyer messages a person, not
              a product. The live item count answers the first question an
              unfamiliar shop gets asked — how much is behind this link? */}
            <div className="mt-6 rounded-card border border-line bg-paper p-4">
              <div className="flex flex-wrap items-center gap-3">
                {product.storeLogoKey ? (
                  <img
                    src={`/media/${product.storeLogoKey}`}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-12 shrink-0 rounded-2xl object-cover"
                  />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-green-soft font-display text-base font-extrabold text-green">
                    {product.storeTitle.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-base font-bold text-ink">
                    {product.storeTitle}
                  </p>
                  <p className="tabular mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
                    <MapPinIcon className="size-3.5" aria-hidden="true" />
                    {formatLocation({
                      city: product.storeCity,
                      state: product.storeState,
                      country: product.storeCountry,
                    })}
                    <span aria-hidden="true">·</span>
                    {storeItemCount} live {storeItemCount === 1 ? "item" : "items"}
                  </p>
                </div>
                <RouterLink
                  to={`/store/${product.storeSlug}`}
                  className="press inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-paper px-3.5 py-2 text-[13px] font-bold text-ink transition-colors hover:border-green/45 hover:text-green"
                >
                  Visit store
                  <ArrowRightIcon className="size-3.5" aria-hidden="true" />
                </RouterLink>
              </div>
            </div>

            {/* One primary action. The e2e contract is the accessible name
              /order on whatsapp/i and a tracked `/go/whatsapp/` href; the
              bubble shape and the reserved wa hue are the styling half of the
              same promise. */}
            <div className="mt-4">
              {/* Optional, collapsed, and additive: the button works untouched
                for the ordinary one-item enquiry. Only a buyer who wants a
                dozen, or delivery somewhere else, opens it — and what they
                type goes into their own message, not into a cart. */}
              <EnquiryDetails
                currency={product.currency}
                onChange={(details) => {
                  setQuantity(details.quantity);
                  setDeliverTo(details.deliverTo);
                }}
              />
              <BuyerContact token={trackingToken} onChange={setBuyerContact} />
              <WhatsAppButton href={waHrefForSelection} fullWidth>
                {/* Sold, taken, filled or fully booked: the honest button is a
                  question, not an order — and the tracked link's message
                  asks that question (src/modules/enquiries/service.ts). */}
                {inStock ? copy.cta : `${copy.unavailableCta} on WhatsApp`}
              </WhatsAppButton>
              {/* The store's other declared channels, if any. Empty list =
                nothing renders = the page looks exactly as before. Each chat
                link was minted in the loader so this tap attributes to the
                vendor the same way the WhatsApp button does. */}
              <ContactSheet links={channelLinksForContact} />
              {/* Ask without sharing a number. Off by default, and it never
                  replaces WhatsApp — it sits beside it, for the buyer who wants
                  to ask before handing anything over. */}
              {chatOn ? (
                <RouterLink
                  to={`/dashboard/messages/${product.id}`}
                  className="press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-line bg-card px-5 py-2.5 text-sm font-semibold text-ink hover:border-green"
                >
                  <ChatIcon className="size-4" aria-hidden="true" />
                  Message without sharing your number
                </RouterLink>
              ) : null}
              {/* The tap hands the buyer to a stranger's chat; the sentence
                under the button is the platform's only chance to say what
                that means for their money. */}
              <EnquiryBasketPanel
                store={product.storeSlug}
                item={
                  product.listingType === "goods" &&
                  product.priceType === "fixed" &&
                  inStock &&
                  (variants.length === 0 || basketVariant)
                    ? {
                        slug: product.slug,
                        variant: basketVariant?.id ?? null,
                        query: basketVariant
                          ? searchForSelection(
                              Object.fromEntries(
                                basketVariant.options.map(({ name, value }) => [name, value]),
                              ),
                            )
                          : "",
                        title: selected.label
                          ? `${product.name} (${selected.label})`
                          : product.name,
                      }
                    : undefined
                }
              />
              <PaymentNotice className="mt-3" />
            </div>

            {/*
              Two additions that sit beside the chat button rather than replacing
              it, because both are for the case the chat button cannot serve:
              nothing to buy right now, or a slot to agree rather than an item.
            */}
            {!inStock ? (
              <NotifyMeButton
                className="mt-3"
                productId={product.id}
                productPath={`/product/${product.slug}`}
              />
            ) : null}
            {product.listingType === "service" ? (
              <div className="mt-3">
                <BookingRequestForm productSlug={product.slug} />
              </div>
            ) : null}
            <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">
              {messagePreview ? (
                <>
                  The chat opens with{" "}
                  <span className="font-semibold text-ink-2">“{messagePreview}”</span> plus this
                  item, its price and its link — you just press send.
                </>
              ) : (
                <>
                  Opens a chat with {product.storeTitle}, prefilled with this {copy.noun}.
                </>
              )}{" "}
              {BRAND_NAME} never handles the money.
            </p>

            {product.moq && product.wholesalePriceMinor ? (
              <p className="mt-3 rounded-card border border-dashed border-line bg-paper px-3 py-2 text-xs text-ink-2">
                <span className="font-extrabold text-ink">Wholesale:</span>{" "}
                {formatListingPrice({
                  priceMinor: product.wholesalePriceMinor,
                  currency: product.currency,
                  priceType: "fixed",
                  pricePeriod: null,
                })}{" "}
                each from {product.moq} units. Ask about a trade order in the chat.
              </p>
            ) : null}

            <div className="mt-4">
              <ShareSheet
                kind="product"
                url={canonical}
                statusText={statusText}
                title={product.name}
              />
            </div>

            {/* The truth rows. Payment and buyer-safety facts belong on the page,
              not behind a policy link: this is the moment a stranger decides
              whether to message a stranger. */}
            <dl className="mt-6 space-y-3.5 rounded-card border border-line bg-card p-4">
              <div className="flex gap-3">
                <TruckIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                <div>
                  <dt className="text-[13px] font-bold text-ink">{copy.terms.title}</dt>
                  <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">{copy.terms.body}</dd>
                </div>
              </div>
              {delivery ? (
                <div className="flex gap-3">
                  <MapPinIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                  <div>
                    <dt className="text-[13px] font-bold text-ink">Delivery</dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">
                      {delivery.headline}
                      {delivery.areas ? ` — ${delivery.areas}` : ""}. The fee is the shop's, paid to
                      the shop.
                    </dd>
                  </div>
                </div>
              ) : null}
              {payOnDelivery ? (
                <div className="flex gap-3">
                  <WalletIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                  <div>
                    <dt className="text-[13px] font-bold text-ink">Payment</dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">{payOnDelivery}.</dd>
                  </div>
                </div>
              ) : null}
              {/* Partner-gated blocks. Each one renders only when its flag is on
                  *and* its partner is configured; the loader has already
                  resolved both, so a null here means "nothing to show" and no
                  conditional in the template is deciding that. */}
              {escrow ? (
                <div className="flex gap-3">
                  <ShieldIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                  <div>
                    <dt className="text-[13px] font-bold text-ink">
                      Pay through {escrow.partnerName}
                    </dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">
                      {escrow.blurb}{" "}
                      <a
                        href={escrow.url}
                        rel="noopener noreferrer nofollow"
                        target="_blank"
                        className="font-semibold text-green underline-offset-2 hover:underline"
                      >
                        Open {escrow.partnerName}
                      </a>
                      . {escrow.disclosure}
                    </dd>
                  </div>
                </div>
              ) : null}
              {inspection ? (
                <div className="flex gap-3">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                  <div>
                    <dt className="text-[13px] font-bold text-ink">
                      Inspection report from {inspection.partnerName}
                    </dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">
                      {inspection.blurb}{" "}
                      <a
                        href={inspection.url}
                        rel="noopener noreferrer nofollow"
                        target="_blank"
                        className="font-semibold text-green underline-offset-2 hover:underline"
                      >
                        See the report
                      </a>
                      . {inspection.disclosure}
                    </dd>
                  </div>
                </div>
              ) : null}
              {finance ? (
                <div className="flex gap-3">
                  <WalletIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                  <div>
                    <dt className="text-[13px] font-bold text-ink">
                      Pay monthly with {finance.partnerName}
                    </dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">
                      {finance.blurb} From about{" "}
                      <strong className="tabular">
                        {formatMoney(Math.round(finance.monthly * 100), product.currency)}
                      </strong>{" "}
                      a month over {finance.months} months at {finance.rate}% a year, with a{" "}
                      <strong className="tabular">
                        {formatMoney(finance.deposit * 100, product.currency)}
                      </strong>{" "}
                      deposit.{" "}
                      <a
                        href={finance.url}
                        rel="noopener noreferrer nofollow"
                        target="_blank"
                        className="font-semibold text-green underline-offset-2 hover:underline"
                      >
                        Check what you qualify for
                      </a>
                      . {finance.disclosure}
                    </dd>
                  </div>
                </div>
              ) : null}
              {returns ? (
                <div className="flex gap-3">
                  <ClockIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                  <div>
                    <dt className="text-[13px] font-bold text-ink">Returns</dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">
                      {returns.headline}. {BRAND_NAME} is not part of it — the money never reached
                      us.
                    </dd>
                  </div>
                </div>
              ) : null}
              <div className="flex gap-3">
                <ShieldIcon className="mt-0.5 size-4 shrink-0 text-green" aria-hidden="true" />
                <div>
                  <dt className="text-[13px] font-bold text-ink">Buyer safety</dt>
                  <dd className="mt-0.5 text-xs leading-relaxed text-ink-2">
                    {BRAND_NAME} never holds your money and takes no commission. {copy.safety}{" "}
                    <RouterLink
                      to={`/report/${product.slug}`}
                      className="font-bold text-clay-deep underline-offset-4 hover:underline"
                    >
                      Report this listing
                    </RouterLink>{" "}
                    if something is off — a person reviews it.
                  </dd>
                </div>
              </div>
            </dl>
          </div>
        </div>

        {product.description ? (
          <section className="mt-12 border-t border-line pt-8">
            <h2 className="font-display text-xl font-extrabold">Details</h2>
            <p className="mt-3 max-w-3xl leading-relaxed whitespace-pre-line text-ink-2">
              {product.description}
            </p>
          </section>
        ) : null}

        <ReviewSection
          productSlug={product.slug}
          summary={ratingSummary}
          reviews={reviews}
          eligibility={reviewEligibility}
        />

        {related.length > 0 ? (
          <section className="mt-12 border-t border-line pt-8">
            <div className="flex items-end justify-between gap-4">
              <h2 className="font-display text-xl font-extrabold sm:text-2xl">
                More from {product.storeTitle}
              </h2>
              <RouterLink
                to={`/store/${product.storeSlug}`}
                className="shrink-0 text-sm font-semibold text-green underline-offset-4 hover:underline"
              >
                See all
              </RouterLink>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {related.map((item) => (
                <ChatCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        ) : null}

        {similar.length > 0 ? (
          <section className="mt-12 border-t border-line pt-8">
            <div className="flex items-end justify-between gap-4">
              <h2 className="font-display text-xl font-extrabold sm:text-2xl">Similar listings</h2>
              <RouterLink
                to={`/search?category=${product.categorySlug}`}
                className="shrink-0 text-sm font-semibold text-green underline-offset-4 hover:underline"
              >
                See all
              </RouterLink>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {similar.map((item) => (
                <ChatCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        ) : null}
      </main>
      <SiteFooter browse={data.navigation} flush />
    </div>
  );
}
