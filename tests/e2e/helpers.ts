import { expect, request as playwrightRequest } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";
import { MIN_DESCRIPTION_LENGTH } from "../../src/modules/products/completeness";

/**
 * Shared fixture: sign a vendor in through the real dev API and give them a
 * storefront with published products.
 *
 * Both specs seed through HTTP rather than SQL so they exercise the same
 * validation, slug deduplication and publish semantics a real vendor hits.
 * Every name is suffixed with the run id, so repeated runs never collide with
 * each other's rows.
 */

export const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:5173";

export type Envelope<T> = {
  success: boolean;
  data: T;
  error?: { code: string; message: string };
};

export type SeededProduct = {
  id: string;
  slug: string;
  name: string;
  priceMinor: number;
};

export type SeededStorefront = {
  vendor: APIRequestContext;
  run: number;
  storeName: string;
  storeSlug: string;
  city: string;
  whatsappE164: string;
  categoryId: string;
  products: SeededProduct[];
};

export type SeedProductInput = {
  /** Base name; the run id is appended so it is unique. */
  name: string;
  priceMinor: number;
  stockStatus?: "in_stock" | "out_of_stock";
  status?: "draft" | "published";
  description?: string;
};

export async function requestDevSignInLink(client: APIRequestContext, email: string) {
  const linkBody = await client
    .post("/api/v1/auth/magic-link", { data: { email } })
    .then((r) => r.json() as Promise<Envelope<{ devLink?: string }>>);
  const devLink = linkBody.data.devLink;
  if (!devLink) {
    throw new Error(
      "No devLink returned — magic links only expose it outside production. Run these tests against a dev server.",
    );
  }
  const link = new URL(devLink);
  expect(link.origin).toBe(new URL(BASE_URL).origin);
  expect(link.pathname).toBe("/verify/app");
  return link;
}

export async function confirmDevSignIn(client: APIRequestContext, link: URL) {
  const confirmed = await client.post(link.pathname, {
    headers: { Origin: link.origin },
    form: { token: link.searchParams.get("token") ?? "" },
    maxRedirects: 0,
  });
  expect(confirmed.status()).toBe(303);
  expect(confirmed.headers()["set-cookie"]).toContain("store_session=");
}

export async function seedStorefront(opts: {
  products: SeedProductInput[];
  storeName?: string;
  city?: string;
  whatsappE164?: string;
}): Promise<SeededStorefront> {
  const vendor = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const run = Date.now();

  const link = await requestDevSignInLink(vendor, `e2e-${run}@example.com`);
  await confirmDevSignIn(vendor, link);

  const categories = await vendor
    .get("/api/v1/categories")
    .then(
      (r) => r.json() as Promise<Envelope<{ categories: Array<{ id: string; slug: string }> }>>,
    );
  const categoryId = categories.data.categories[0]?.id;
  if (!categoryId) throw new Error("No categories seeded — run npm run db:seed:local");

  const storeName = `${opts.storeName ?? "E2E Store"} ${run}`;
  const storeSlug = `e2e-store-${run}`;
  const city = opts.city ?? "Lagos";
  const whatsappE164 = opts.whatsappE164 ?? "+2348012345678";

  // The clickwrap is an authorisation boundary: a store cannot be minted
  // without it, so the seed states assent the way the form does.
  const storeResponse = await vendor.post("/api/v1/stores", {
    data: {
      businessName: storeName,
      slug: storeSlug,
      whatsappE164,
      city,
      categoryId,
      rulesAccepted: true,
    },
  });
  expect(storeResponse.ok(), await storeResponse.text()).toBeTruthy();

  const products: SeededProduct[] = [];
  for (const input of opts.products) {
    const name = `${input.name} ${run}`;
    const body = await vendor
      .post("/api/v1/products", {
        data: {
          name,
          priceMinor: input.priceMinor,
          categoryId,
          stockStatus: input.stockStatus ?? "in_stock",
          status: input.status ?? "published",
          /*
           * A published listing needs a description of at least
           * MIN_DESCRIPTION_LENGTH characters (the publish gate from PR #34).
           * A test that passes its own wording keeps it, but only if it is
           * actually long enough — "Handwoven cotton, fits a laptop" is 31
           * characters and was rejected, which is a property of the *fixture*
           * rather than of the thing under test. Short wording is topped up
           * instead of replaced so the assertion still reads naturally.
           */
          description: (() => {
            const filler = `${name} — a seeded fixture listing.`;
            const given = (input.description ?? "").trim();
            if (!given) return filler;
            return given.length >= MIN_DESCRIPTION_LENGTH ? given : `${given} ${filler}`;
          })(),
        },
      })
      .then((r) => r.json() as Promise<Envelope<{ product: { id: string; slug: string } }>>);
    expect(body.success, `${name}: ${JSON.stringify(body.error)}`).toBeTruthy();
    products.push({
      id: body.data.product.id,
      slug: body.data.product.slug,
      name,
      priceMinor: input.priceMinor,
    });
  }

  return { vendor, run, storeName, storeSlug, city, whatsappE164, categoryId, products };
}

/** The app promo opens on a timer, even in the middle of a browser journey. */
export async function dismissDownloadPromo(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Download Bizz Android App" });
  await page.addLocatorHandler(dialog, async () => {
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  });
}
