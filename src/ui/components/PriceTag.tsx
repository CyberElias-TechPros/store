import { Typography } from "@mui/material";
import { formatMoney } from "~/lib/domain/money";

/** Price display in integer minor units (plan D10). */
export function PriceTag({
  amountMinor,
  currency,
  size = "h6",
}: {
  amountMinor: number;
  currency: string;
  size?: "h6" | "subtitle1" | "body1";
}) {
  return (
    <Typography variant={size} sx={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
      {formatMoney(amountMinor, currency)}
    </Typography>
  );
}
