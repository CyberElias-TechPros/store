import { variantUrl } from "~/modules/products/images";
import type { PublicProductSummary } from "~/modules/storefront/service";
import { availabilityLabel, kindCopy, listingPriceParts } from "~/modules/listings/kinds";
import { canEnquire, saleDisplay, stockBadge } from "~/modules/products/stock";
import { formatMoney } from "~/lib/domain/money";
import { cx } from "~/ui/cx";
import { ImageIcon, MapPinIcon } from "./icons";

/**
 * The chat-card: one listing, as the market sees it.
 *
 * Market OS puts the price on the photograph as an amber sticker and ends the
 * card with a chat bubble, because that is the shape of the transaction — a
 * buyer looks at a photo, reads a price, and opens a conversation. The card is
 * therefore not a "product tile with a price row"; it is a preview of a chat
 * that has not happened yet.
 *
 * Interaction contract (both halves are load-bearing):
 *
 *   1. The whole card is one link — `a[href="/product/:slug"]`. The e2e spec
 *      grabs that selector, and a shopper tapping the photo must not get a
 *      different result from tapping the title. The anchor wraps the photo and
 *      the text and is stretched over the rest of the card with an `::after`
 *      pseudo-element, so the card's wrapper can stay a plain box.
 *   2. The bubble is a *sibling* of that anchor, never a child: HTML forbids an
 *      `<a>` inside an `<a>`, and the browser's parser enforces it by closing
 *      the outer one early — the server-rendered bubble would land outside the
 *      card as its own grid cell, and React would then throw the whole page
 *      away and re-render it on the client (a hydration error, a visible jump,
 *      and a broken shelf for anyone whose JavaScript is still downloading).
 *      It carries `tabIndex={-1}` and `aria-hidden`, so it reads as "this card
 *      opens a chat" without adding a second keyboard stop or a second
 *      accessible name for the same destination. A card grid where every item
 *      needs two tabs to pass is a keyboard trap in everything but name.
 *
 * The image box keeps a 4:3 ratio whether or not a photo exists, so a grid of
 * mixed listings never shifts as images arrive (CLS).
 *
 * The same card shows a handbag, a car, a flat, a plumber and a vacancy. What
 * changes is only the words — "₦150,000/month" instead of "₦35,000", "Taken"
 * instead of "Sold out", "Chat to apply" instead of "Chat to buy" — and every
 * one of those comes from `kindCopy`, so the card itself knows nothing about
 * kinds.
 */
export function ChatCard({
  product,
  /** Position in the grid, 0-based. The first few cards are usually above the
   *  fold and one of them is the Largest Contentful Paint, so they load eagerly
   *  at high priority; everything after them stays lazy. Without this every
   *  product photo on the page was deferred by a rule meant for off-screen
   *  images — including whatever the browser was about to paint as the biggest
   *  thing on the screen. */
  index,
  /** Tracked chat link for this listing (`/go/whatsapp/<token>`), minted by the
   *  page's loader when it can. Without it the bubble stays decorative and the
   *  card link is the only way in — which is still one tap to the product page. */
  waHref,
  /** Sold-out listings stay on the shelf with a different bubble: for a vendor,
   *  an empty shelf is still a lead ("ask about restock"). */
  restockLabel,
}: {
  product: PublicProductSummary;
  index?: number;
  waHref?: string | null;
  restockLabel?: string;
}) {
  // One rule, in `canEnquire`, rather than a comparison retyped per template.
  // The card and the product page must agree about whether this is an order or
  // a question: a card that reads "Sold out" above a bubble that opens an order
  // is the exact contradiction the tracked message was written to avoid, and it
  // happens the moment `stock_quantity` reaches 0 while the flag still says
  // in-stock. `restockOnly` is that case, and it is the bubble's label.
  const { restockOnly: out } = canEnquire({
    stockStatus: product.stockStatus,
    stockQuantity: product.stockQuantity,
  });
  // Four covers a 2-column phone grid (two rows) and the first desktop row.
  const aboveFold = typeof index === "number" && index < 4;
  const copy = kindCopy(product.listingType);
  const price = listingPriceParts(product);
  // A genuine sale only: `saleDisplay` refuses a "was" price that is not
  // strictly higher, so a stale row can never render a fake discount.
  const sale = saleDisplay(product);
  // The count, when it is low enough to matter — and nothing at all when the
  // vendor is not counting, because invented urgency is a dark pattern.
  const stock = stockBadge(
    { stockStatus: product.stockStatus, stockQuantity: product.stockQuantity },
    { availableLabel: copy.availableLabel, unavailableLabel: copy.unavailableLabel },
  );

  return (
    <div
      className={cx(
        "card-hover group relative flex h-full min-w-0 flex-col overflow-hidden rounded-card border border-line bg-card shadow-card",
        // The link's own focus ring would be clipped by `overflow-hidden`, so
        // the wrapper draws it around the whole card instead.
        "has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-green",
      )}
    >
      <a
        href={`/product/${product.slug}`}
        className="flex min-w-0 flex-1 flex-col focus-visible:outline-none after:absolute after:inset-0 after:content-['']"
      >
        <div className="relative aspect-4/3 bg-paper-dim">
          {product.image ? (
            // `srcset` because one 320w file cannot serve a 2-column grid on a
            // 3x phone and a 4-column grid on a desktop. The phone needs ~510
            // device pixels for a ~170 CSS-px card and was upscaling the 320w
            // thumb — soft images on the screens most people use. `sizes`
            // describes the slot, not the file.
            <img
              src={variantUrl(product.image, "thumb")}
              srcSet={[
                `${variantUrl(product.image, "thumb")} 320w`,
                `${variantUrl(product.image, "medium")} 800w`,
              ].join(", ")}
              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
              alt={product.name}
              loading={aboveFold ? "eager" : "lazy"}
              fetchPriority={aboveFold ? "high" : "auto"}
              decoding="async"
              className={cx("size-full object-cover", out && "opacity-60 saturate-50")}
            />
          ) : (
            <span className="grid size-full place-items-center text-ink-muted/45">
              <ImageIcon className="size-9" />
            </span>
          )}

          {/* The sticker. Amber is money and nothing else in this system, so a
            shopper learns once that the yellow thing on a photo is the price. */}
          <span
            className={cx(
              "sticker tabular absolute right-3 bottom-3 px-2.5 py-1 font-display text-sm font-extrabold",
              // Sold out: recessed surface, but the caption still has to be read.
              // `ink-muted` on `paper-dim` is 4.32:1 — under AA — so the sold-out
              // state uses `ink-2` (6.16:1). Fading a card out must not fade the
              // words explaining why.
              out && "bg-paper-dim text-ink-2 shadow-none",
            )}
          >
            <PriceStickerText parts={price} />
            {sale.wasMinor !== null ? (
              // The old price has to be legible enough to be checkable, or the
              // discount is just a claim. Same sticker, thinner ink.
              <span className="ml-1.5 align-middle text-[11px] font-semibold text-ink/55 line-through">
                {formatMoney(sale.wasMinor, product.currency)}
              </span>
            ) : null}
          </span>

          {sale.percentOff !== null ? (
            <span className="absolute top-3 left-3 rounded-full bg-clay px-2.5 py-1 text-[11px] font-bold tracking-wide text-paper uppercase">
              <span className="tabular">-{sale.percentOff}%</span>
            </span>
          ) : stock.tone === "low" ? (
            // Only shown when there is no sale badge competing for the corner,
            // and only for a listing the vendor actually counted.
            <span className="absolute top-3 left-3 rounded-full bg-ink/85 px-2.5 py-1 text-[11px] font-bold tracking-wide text-paper">
              {stock.label}
            </span>
          ) : null}

          {out ? (
            <span className="absolute top-3 left-3 rounded-full bg-ink/85 px-2.5 py-1 text-[11px] font-bold tracking-wide text-paper uppercase">
              {availabilityLabel(product.listingType, false)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col gap-1.5 p-3.5">
          {/* `group` on the anchor makes the whole card one hover target: lifting
            the card and greening the title have to read as one event, or the
            lift looks like a layout glitch. */}
          {product.promoted ? (
            <span className="text-xs font-semibold text-ink-muted">Promoted</span>
          ) : null}
          <h3 className="line-clamp-2 text-[14.5px] leading-snug font-bold text-ink transition-colors group-hover:text-green">
            {product.name}
          </h3>
          <p className="flex items-center gap-1 truncate text-xs text-ink-muted">
            <MapPinIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {product.storeTitle}
              {product.storeCity ? ` · ${product.storeCity}` : ""}
            </span>
          </p>
        </div>
      </a>

      <BubbleCta
        out={out}
        href={waHref}
        label={out ? (restockLabel ?? copy.unavailableCta) : copy.shortCta}
      />
    </div>
  );
}

/**
 * The price as the sticker lays it out: the amount at full size, "From" and
 * "/month" smaller beside it, and "negotiable" as a quiet second line. One
 * component for the market card and the vendor's dashboard preview so the two
 * can never disagree about what a listing costs.
 */
export function PriceStickerText({ parts }: { parts: ReturnType<typeof listingPriceParts> }) {
  if (!parts.amount) return <>Negotiable</>;
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span>
        {parts.prefix ? <span className="mr-1 text-[0.72em] font-bold">{parts.prefix}</span> : null}
        {parts.amount}
        {parts.suffix ? <span className="text-[0.72em] font-bold">{parts.suffix}</span> : null}
      </span>
      {parts.negotiable ? (
        <span className="text-[0.62em] font-bold tracking-wide uppercase opacity-80">
          negotiable
        </span>
      ) : null}
    </span>
  );
}

/**
 * The bubble-shaped call to action.
 *
 * Rendered as a decorative second anchor (see the contract above). WhatsApp
 * green is the system's reserved hue — it may only mean "this opens a chat" —
 * and the card does exactly that, one tap later. `rounded-br-sm` is the
 * bubble's tail: the shape carries the meaning before the label is read.
 */
export function BubbleCta({
  out,
  label,
  href,
}: {
  out?: boolean;
  label: string;
  /** Tracked chat link for this listing. When the page cannot mint one the
   *  bubble stays decorative and the card's own anchor is the way in. */
  href?: string | null;
}) {
  const classes = cx(
    "mx-3.5 mb-3.5 flex items-center justify-center gap-2 rounded-full rounded-br-sm px-3 py-2 text-[13px] font-bold",
    out
      ? "border border-line bg-paper text-ink-2"
      : "bg-wa text-wa-ink transition-opacity group-hover:opacity-90",
  );
  const dot = (
    <span
      className={cx("size-2 shrink-0 rounded-full", out ? "bg-ink-muted/60" : "bg-wa-ink/70")}
      aria-hidden="true"
    />
  );

  // When a tracked chat link exists the bubble is that link — a sibling of the
  // card's anchor, raised above the anchor's stretched hit area so a tap on the
  // bubble opens the chat and a tap anywhere else opens the product. `tabIndex`
  // `-1` + `aria-hidden` keep it out of the tab order and out of the
  // accessibility tree: one destination, one stop, and the card grid stays
  // navigable in a sane number of keypresses.
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-hidden="true"
      tabIndex={-1}
      className={cx("relative z-10", classes)}
    >
      {dot}
      {label}
    </a>
  ) : (
    <span aria-hidden="true" tabIndex={-1} className={classes}>
      {dot}
      {label}
    </span>
  );
}

/**
 * Store tile for the "shops worth following" rows and the city page.
 *
 * Separate from ChatCard on purpose: a shop is a person a buyer might come back
 * to, so it leads with the name, the city and how much stock is live rather than
 * a price. It still ends in a bubble, because the next step is still a chat.
 */
export function StoreCard({
  store,
  className,
}: {
  store: {
    slug: string;
    title: string;
    city?: string | null;
    tagline?: string | null;
    productCount?: number;
    logoKey?: string | null;
    /** Factual line about how the shop is reached. Never invent a reply time:
     *  the database does not record one, and "replies in minutes" that is not
     *  measured is a promise the marketplace cannot keep. */
    contactLine?: string;
  };
  className?: string;
}) {
  const initials = store.title
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <a
      href={`/store/${store.slug}`}
      className={cx(
        "card-hover group flex min-w-0 flex-col rounded-card border border-line bg-card p-3.5 shadow-card sm:p-4",
        className,
      )}
    >
      <span className="flex items-center gap-3 sm:gap-3.5">
        <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-ink font-display text-base font-extrabold text-wa sm:size-14 sm:text-lg">
          {store.logoKey ? (
            /* Logos are a single uploaded object, not the three-variant product
               pipeline, so they are addressed directly — `variantUrl` here would
               ask R2 for a `-thumb.webp` that was never written. */
            <img
              src={`/media/${store.logoKey}`}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
            />
          ) : (
            initials
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-base font-bold text-ink transition-colors group-hover:text-green">
            {store.title}
          </span>
          {store.tagline ? (
            <span className="mt-0.5 line-clamp-1 block text-xs text-ink-2">{store.tagline}</span>
          ) : null}
          <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1 text-xs font-semibold text-ink-muted">
            <MapPinIcon className="size-3.5 shrink-0" aria-hidden="true" />
            {store.city ?? "Nigeria"}
            {typeof store.productCount === "number" ? (
              <span className="tabular">
                {" "}
                · {store.productCount} live {store.productCount === 1 ? "item" : "items"}
              </span>
            ) : null}
          </span>
        </span>
      </span>

      <span className="mt-3.5 flex items-center justify-center gap-2 rounded-full rounded-br-sm bg-wa px-3 py-2 text-[13px] font-bold text-wa-ink">
        <span className="size-2 shrink-0 rounded-full bg-wa-ink/70" />
        {store.contactLine ?? "Chat with this shop"}
      </span>
    </a>
  );
}
