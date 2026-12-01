import { variantUrl } from "~/modules/products/images";
import type { PublicProductSummary } from "~/modules/storefront/service";
import { cx } from "~/ui/cx";
import { ImageIcon, MapPinIcon } from "./icons";
import { PriceTag } from "./PriceTag";

/**
 * Product tile used by every public grid (plan §5: one card style).
 *
 * The whole card is one link — `a[href="/product/:slug"]` is what the e2e spec
 * grabs, and a shopper tapping the photo or the price should not get a different
 * result from tapping the title. The image box keeps a 4:3 ratio whether or not a
 * photo exists, so a grid of mixed listings never shifts as images arrive (CLS).
 */
export function ProductCard({ product }: { product: PublicProductSummary }) {
  const out = product.stockStatus === "out_of_stock";

  return (
    <a
      href={`/product/${product.slug}`}
      className="card-hover group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-card"
    >
      <div className="relative aspect-4/3 bg-paper-dim">
        {product.image ? (
          <img
            src={variantUrl(product.image, "thumb")}
            alt={product.name}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : (
          <span className="grid size-full place-items-center text-ink-muted/40">
            <ImageIcon className="size-9" />
          </span>
        )}

        {out ? (
          <span className="absolute top-3 left-3 rounded-full bg-ink/85 px-2.5 py-1 text-[11px] font-bold tracking-wide text-paper uppercase">
            Out of stock
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-4">
        {/* `group` on the anchor makes the whole card one hover target: lifting
            the card and greening the title have to read as one event, or the
            lift looks like a layout glitch. */}
        <h3 className="line-clamp-2 font-display text-base leading-snug font-bold text-ink transition-colors group-hover:text-wa-dark">
          {product.name}
        </h3>
        <PriceTag amountMinor={product.priceMinor} currency={product.currency} size="md" />
        <p className="mt-auto flex items-center gap-1 truncate pt-1 text-xs text-ink-muted">
          <MapPinIcon className="size-3.5 shrink-0" />
          <span className="truncate">
            {product.storeTitle}
            {product.storeCity ? ` · ${product.storeCity}` : ""}
          </span>
        </p>
      </div>
    </a>
  );
}

/**
 * Store tile for the "shops worth following" rows.
 *
 * Separate from ProductCard on purpose: a shop is a person a buyer might come
 * back to, so it leads with the name and the city and shows how much stock is
 * live rather than a price.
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
        "card-hover group flex items-center gap-4 rounded-2xl border border-line bg-white p-4 shadow-card",
        className,
      )}
    >
      <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-ink font-display text-lg font-extrabold text-wa">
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
        <span className="block truncate font-display text-base font-bold text-ink transition-colors group-hover:text-wa-dark">
          {store.title}
        </span>
        {store.tagline ? (
          <span className="mt-0.5 block truncate text-xs text-ink-muted">{store.tagline}</span>
        ) : null}
        <span className="mt-1 flex items-center gap-1 text-xs font-medium text-wa-dark">
          <MapPinIcon className="size-3.5" />
          {store.city ?? "Nigeria"}
          {typeof store.productCount === "number" ? (
            <span className="tabular text-ink-muted">
              {" "}
              · {store.productCount} {store.productCount === 1 ? "item" : "items"}
            </span>
          ) : null}
        </span>
      </span>
    </a>
  );
}
