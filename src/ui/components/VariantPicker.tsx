import { useMemo, useState } from "react";
import { formatMoney } from "~/lib/domain/money";
import {
  effectivePriceMinor,
  effectiveStock,
  matchVariant,
  searchForSelection,
  variantSlug,
  valuesByAxis,
  type VariantOption,
} from "~/modules/products/variants";
import { cx } from "~/ui/cx";

export type StorefrontVariant = {
  id: string;
  sku: string | null;
  options: VariantOption[];
  priceMinor: number | null;
  stockStatus: "in_stock" | "out_of_stock";
  imageKey: string | null;
};

type Selection = Record<string, string>;

/**
 * Default the pickers to a choice a buyer can actually act on.
 *
 * Opening a product page with nothing selected and a dead "choose an option"
 * button is the worst version of this screen: the shopper has to work out which
 * of the dropdowns is blocking them. So we preselect the first variation that is
 * in stock, falling back to the first one when everything is sold out — sold out
 * is information, and hiding it behind an unselected state is not.
 */
function variantLabel(variant: StorefrontVariant | null): string | null {
  if (!variant || variant.options.length === 0) return null;
  return variant.options.map((option) => option.value).join(", ");
}

function variantHandle(variant: StorefrontVariant | null): string | null {
  if (!variant) return null;
  return variantSlug(variant);
}

function defaultSelection(variants: StorefrontVariant[]): Selection {
  const preferred = variants.find((variant) => variant.stockStatus === "in_stock") ?? variants[0];
  if (!preferred) return {};
  const selection: Selection = {};
  for (const option of preferred.options) selection[option.name] = option.value;
  return selection;
}

/**
 * Option pickers for a product that varies.
 *
 * Renders nothing at all when the product has no variations, so the simple
 * product page is byte-for-byte what it was before this feature existed.
 *
 * Each axis is a roving row of buttons rather than a `<select>`: on a phone,
 * size and colour are the two choices a shopper makes with a thumb, and a native
 * select hides the alternatives behind a tap. The `aria-pressed` state is what
 * makes a row of buttons a single-select control for a screen reader.
 */
export function VariantPicker({
  variants,
  productPriceMinor,
  currency,
  productImageKey,
  initialVariantId = null,
  onChange,
}: {
  variants: StorefrontVariant[];
  productPriceMinor: number;
  currency: string;
  productImageKey: string | null;
  /** From `?variant=` / `?opt_*=` — a shared link's chosen combination. */
  initialVariantId?: string | null;
  /** Told which variant and price to show; the page owns the gallery state. */
  onChange: (state: {
    variant: StorefrontVariant | null;
    priceMinor: number;
    priceLabel: string;
    inStock: boolean;
    imageKey: string | null;
    /** "M, Red" — goes into the WhatsApp message so the vendor knows which one. */
    label: string | null;
    /**
     * The SKU (or generated slug) — what `?variant=` accepts. Kept separate from
     * `label` because the label is for a human to read and the handle is for the
     * server to resolve; deriving one from the other is how a "Size: XL" ends up
     * in a URL.
     */
    handle: string | null;
  }) => void;
}) {
  const [selection, setSelection] = useState<Selection>(() => {
    // A link wins over the default: the shopper's friend chose a combination and
    // said so in the message.
    const linked = initialVariantId
      ? variants.find((variant) => variant.id === initialVariantId)
      : undefined;
    if (!linked) return defaultSelection(variants);
    const fromLink: Selection = {};
    for (const option of linked.options) fromLink[option.name] = option.value;
    return fromLink;
  });

  // No mount effect: the loader already resolved a deep link's price, label and
  // handle and the page seeds its state from that, so firing `onChange` on mount
  // would only re-send what the server already rendered. The picker reports
  // changes; the initial value is the server's job.
  const axes = useMemo(() => valuesByAxis(variants), [variants]);
  function choose(axis: string, value: string) {
    const next = { ...selection, [axis]: value };
    const variant = matchVariant(variants, next);
    setSelection(next);
    // Keep the address bar in step with the picker, so copying it mid-browse
    // shares the combination rather than the default. `replaceState`, not
    // `pushState`: a shopper flipping between sizes should not build a history
    // they have to back out of.
    if (typeof window !== "undefined") {
      const query = searchForSelection(next, new URLSearchParams(window.location.search));
      window.history.replaceState(null, "", `${window.location.pathname}${query}`);
    }
    const nextPrice = effectivePriceMinor(productPriceMinor, variant);
    onChange({
      variant,
      priceMinor: nextPrice,
      priceLabel: formatMoney(nextPrice, currency),
      inStock: effectiveStock("in_stock", variant) === "in_stock",
      imageKey: variant?.imageKey ?? productImageKey,
      label: variantLabel(variant),
      handle: variantHandle(variant),
    });
  }

  if (variants.length === 0) return null;

  return (
    <div className="mt-5 space-y-4">
      {axes.map((axis) => (
        <div key={axis.name}>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <span className="text-xs font-bold tracking-wide text-ink-2 uppercase">
              {axis.name}
            </span>
            <span className="text-xs font-semibold text-ink-muted">{selection[axis.name]}</span>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={axis.name}>
            {axis.values.map((value) => {
              const pressed = selection[axis.name] === value;
              // A value is disabled only if no combination containing it is in
              // stock. Dimming a choice that exists in some other combination
              // would be a lie.
              const anyInStock = variants.some(
                (variant) =>
                  variant.stockStatus === "in_stock" &&
                  variant.options.some(
                    (option) =>
                      option.name.toLowerCase() === axis.name.toLowerCase() &&
                      option.value.toLowerCase() === value.toLowerCase(),
                  ),
              );
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => choose(axis.name, value)}
                  aria-pressed={pressed}
                  className={cx(
                    "min-w-11 rounded-full border px-4 py-2 text-sm font-bold transition-colors",
                    pressed
                      ? "border-green-deep bg-green-deep text-on-primary"
                      : "border-line bg-card text-ink hover:border-green/45",
                    !anyInStock && !pressed && "opacity-55",
                  )}
                >
                  {value}
                  {!anyInStock ? <span className="sr-only"> (sold out)</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
