import { z } from "zod";
import { formatMoney } from "~/lib/domain/money";

export const BASKET_LIMIT = 12;
export const BASKET_QUANTITY_LIMIT = 99;

export type BasketItem = {
  slug: string;
  variant: string | null;
  title: string;
  query: string;
  quantity: number;
};

export const basketKey = ({ slug, variant }: Pick<BasketItem, "slug" | "variant">) =>
  JSON.stringify([slug, variant]);

export const basketRequestSchema = z
  .array(
    z.object({
      slug: z.string().min(1).max(200),
      variant: z.string().min(1).max(250).nullable(),
      quantity: z.number().int().min(1).max(BASKET_QUANTITY_LIMIT),
    }),
  )
  .min(1)
  .max(BASKET_LIMIT)
  .refine((rows) => new Set(rows.map(basketKey)).size === rows.length, "Remove duplicate items.");

export function addBasketItem(
  rows: BasketItem[],
  item: Omit<BasketItem, "quantity">,
): BasketItem[] {
  const key = basketKey(item);
  const prior = rows.find((row) => basketKey(row) === key);
  if (!prior) return rows.length >= BASKET_LIMIT ? rows : [...rows, { ...item, quantity: 1 }];
  if (prior.quantity >= BASKET_QUANTITY_LIMIT) return rows;
  return rows.map((row) =>
    basketKey(row) === key ? { ...item, quantity: prior.quantity + 1 } : row,
  );
}

export function basketMessage(
  rows: (BasketItem & { url: string; priceMinor: number; currency: string })[],
  storeUrl: string,
) {
  const currencies = new Set(rows.map((row) => row.currency));
  const total = rows.reduce((sum, row) => sum + row.priceMinor * row.quantity, 0);
  const first = rows[0];
  const subtotal =
    first && currencies.size === 1 && Number.isSafeInteger(total)
      ? `Estimated subtotal: ${formatMoney(total, first.currency)} (before delivery)`
      : null;
  return [
    "Hello! I'd like to ask about these items from your Bizz store:",
    ...rows.flatMap((row, index) => [
      `${index + 1}. ${row.title} × ${row.quantity} — ${formatMoney(row.priceMinor, row.currency)} each`,
      row.url,
    ]),
    ...(subtotal ? [subtotal] : []),
    "Please confirm stock, current prices and delivery.",
    storeUrl,
  ].join("\n");
}
