import { formatMoney } from "~/lib/domain/money";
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
 * Prices are the number a shopper is actually reading, so they get the display
 * face, the WhatsApp-dark green, and tabular figures — a price that changes width
 * when a total goes from ₦9,000 to ₦10,000 makes a grid jitter.
 */
export function PriceTag({
  amountMinor,
  currency,
  size = "md",
  className,
}: {
  amountMinor: number;
  currency: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "tabular font-display font-extrabold tracking-tight text-wa-dark",
        SIZES[size],
        className,
      )}
    >
      {formatMoney(amountMinor, currency)}
    </span>
  );
}
