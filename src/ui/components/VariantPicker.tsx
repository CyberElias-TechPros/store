import { useEffect, useMemo, useRef, useState } from "react";
import { formatMoney } from "~/lib/domain/money";
import {
  effectivePriceMinor,
  effectiveStock,
  axesOf,
  matchVariant,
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
  onChange,
}: {
  variants: StorefrontVariant[];
  productPriceMinor: number;
  currency: string;
  productImageKey: string | null;
  /** Told which variant and price to show; the page owns the gallery state. */
  onChange: (state: {
    variant: StorefrontVariant | null;
    priceMinor: number;
    priceLabel: string;
    inStock: boolean;
    imageKey: string | null;
  }) => void;
}) {
  const [selection, setSelection] = useState<Selection>(() => defaultSelection(variants));

  const axes = useMemo(() => valuesByAxis(variants), [variants]);
  const selectedVariant = useMemo(() => matchVariant(variants, selection), [variants, selection]);
  const announcedInitial = useRef(false);

  // Tell the page what the default selection costs, once, after mount. Without
  // this the page would show the parent price beside a picker already showing
  // "XL — ₦42,000", which is the kind of quiet mismatch that makes a shopper
  // distrust the number.
  useEffect(() => {
    if (announcedInitial.current || !selectedVariant) return;
    announcedInitial.current = true;
    const initialPrice = effectivePriceMinor(productPriceMinor, selectedVariant);
    onChange({
      variant: selectedVariant,
      priceMinor: initialPrice,
      priceLabel: formatMoney(initialPrice, currency),
      inStock: effectiveStock("in_stock", selectedVariant) === "in_stock",
      imageKey: selectedVariant.imageKey ?? productImageKey,
    });
  }, [selectedVariant, productPriceMinor, currency, productImageKey, onChange]);

  // The first axis is always the vendor's first, because `valuesByAxis` preserves
  // the order the variations were authored in. `axesOf` is imported for callers
  // that only need the names; keeping both on one module means they cannot drift.
  void axesOf;

  function choose(axis: string, value: string) {
    const next = { ...selection, [axis]: value };
    const variant = matchVariant(variants, next);
    setSelection(next);
    const nextPrice = effectivePriceMinor(productPriceMinor, variant);
    onChange({
      variant,
      priceMinor: nextPrice,
      priceLabel: formatMoney(nextPrice, currency),
      inStock: effectiveStock("in_stock", variant) === "in_stock",
      imageKey: variant?.imageKey ?? productImageKey,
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
                      ? "border-green-deep bg-green-deep text-white"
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
