import type { ActionFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { checkIpLimit } from "~/modules/security/rate-limit";
import { getDb } from "~/lib/db";
import { basketMessage, basketRequestSchema } from "~/modules/enquiries/basket";
import { buildWaMeUrl } from "~/modules/enquiries/message";
import { listStorefrontVariants } from "~/modules/products/service";
import { searchForSelection } from "~/modules/products/variants";
import { getPublishedProductBySlug, getPublishedStoreBySlug } from "~/modules/storefront/service";

const headers = { "Cache-Control": "no-store" };
const error = (message: string, status: number) => Response.json({ message }, { status, headers });

const MAX_BODY_BYTES = 12_000;
async function readBasket(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let content = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      content += decoder.decode(value, { stream: true });
    }
    return JSON.parse(content + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function action({ request, params, context }: ActionFunctionArgs) {
  if (request.method !== "POST") return error("Use POST to prepare an enquiry.", 405);
  const limit = checkIpLimit("basketPerIp", request);
  if (!limit.ok)
    return Response.json(
      { message: "Too many enquiries. Try again shortly." },
      {
        status: 429,
        headers: { ...headers, "Retry-After": String(limit.retryAfter) },
      },
    );
  if (
    request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !==
    "application/json"
  )
    return error("Send the enquiry list as JSON.", 415);
  const parsed = basketRequestSchema.safeParse(await readBasket(request));
  if (!parsed.success)
    return error("This enquiry list is invalid. Check your items and quantities.", 400);
  const db = getDb(context.get(cloudflareContext).env);
  const store = await getPublishedStoreBySlug(db, params.slug ?? "");
  if (!store) return error("This store is no longer available.", 404);
  const origin = new URL(request.url).origin;
  const requested = new Map<string, number>();
  for (const row of parsed.data)
    requested.set(row.slug, (requested.get(row.slug) ?? 0) + row.quantity);
  const rows = await Promise.all(
    parsed.data.map(async (item) => {
      const product = await getPublishedProductBySlug(db, item.slug);
      if (
        !product ||
        product.storeId !== store.id ||
        product.listingType !== "goods" ||
        product.priceType !== "fixed" ||
        product.stockStatus !== "in_stock" ||
        (product.stockQuantity !== null &&
          product.stockQuantity < (requested.get(item.slug) ?? item.quantity))
      )
        return null;
      const variants = await listStorefrontVariants(db, product.id);
      const variant =
        item.variant === null ? null : variants.find((row) => row.id === item.variant);
      if (
        (variants.length > 0 && !variant) ||
        (item.variant !== null && !variant) ||
        (variant && variant.stockStatus !== "in_stock")
      )
        return null;
      const url = new URL(`/product/${encodeURIComponent(product.slug)}`, origin);
      const query = variant
        ? searchForSelection(
            Object.fromEntries(variant.options.map(({ name, value }) => [name, value])),
          )
        : "";
      url.search = query;
      const option = variant?.options.map((row) => row.value).join(", ");
      return {
        ...item,
        query,
        title: option ? `${product.name} (${option})` : product.name,
        url: url.href,
        priceMinor: variant?.priceMinor ?? product.priceMinor,
        currency: product.currency,
      };
    }),
  );
  if (rows.some((row) => !row)) {
    return error(
      "An item or option is no longer available. Remove it or reopen its listing and choose an available option.",
      409,
    );
  }
  const current = rows.filter((row) => row !== null);
  const storeUrl = new URL(`/store/${encodeURIComponent(store.slug)}`, origin).href;
  const message = basketMessage(current, storeUrl);
  const href = buildWaMeUrl(store.whatsappE164, message);
  if (!href) return error("This seller does not have a valid WhatsApp number.", 409);
  if (href.length > 7500)
    return error("This message is too long. Send fewer items at a time.", 400);
  return Response.json({ href, message }, { headers });
}
