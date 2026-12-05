import { formatListingPrice, type PricePeriod, type PriceType } from "~/modules/listings/kinds";
import { cx } from "~/ui/cx";

const SIZES = {
  sm: "text-sm",
  md: "text-lg",
  lg: "text-2xl",
  xl: "text-3xl sm:text-4xl",
} as const;

/**
 * Price display in integer minor units (plan D10).
 *
 * Prices are the number a person is actually reading, so they get the display
 * face, the brand green and tabular figures — a price that changes width when a
 * total goes from ₦9,000 to ₦10,000 makes a grid jitter.
 *
 * This is the *management* price: a row in a dashboard, where the number is data.
 * On a photograph the price is the amber `sticker` utility instead, because there
 * it is the thing being sold and has to survive a busy background. Two treatments,
 * one rule: money is never the chat green.
 */
export function PriceTag({
  amountMinor,
  currency,
  priceType = "fixed",
  pricePeriod = null,
  size = "md",
  className,
}: {
  amountMinor: number;
  currency: string;
  /** "from" and "negotiable" change the words around the number. */
  priceType?: PriceType | null;
  /** A rent or a salary names its period: "₦150,000/month". */
  pricePeriod?: PricePeriod | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "tabular font-display font-extrabold tracking-tight text-green",
        SIZES[size],
        className,
      )}
    >
      {formatListingPrice({ priceMinor: amountMinor, currency, priceType, pricePeriod })}
    </span>
  );
}
