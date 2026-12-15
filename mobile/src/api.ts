/**
 * The one place the Expo app talks to bizz.name.ng.
 *
 * The server module `src/modules/mobile/serialize.ts` is the source of truth for
 * every shape below; these types mirror it field for field, and unknown keys are
 * ignored (a new server field can never break an older binary). That contract is
 * checked on the web side by `tests/unit/mobile-api.test.ts`, so the risk this
 * file carries is naming drift — not behaviour drift.
 *
 * Two rules worth stating because they are easy to break:
 *
 *   1. **Nothing is computed here that the server already decided.** Price labels,
 *      availability ("Only 3 left"), CTA wording ("Chat to apply") and the
 *      tracked WhatsApp URL all arrive ready to render. Re-formatting money in
 *      the client is how an app ends up disagreeing with the page it links to.
 *   2. **The bearer token only ever goes to our own origin.** The base URL is
 *      fixed at build time (`EXPO_PUBLIC_API_URL`, defaulting to production) and
 *      is never taken from a deep link.
 */

import Constants from "expo-constants";

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ??
  "https://bizz.name.ng";

export type ImageUrls = { thumb: string | null; medium: string | null; large: string | null };
export type StoreRef = {
  slug: string;
  title: string;
  city: string | null;
  state: string | null;
  country: string | null;
  isVerified: boolean;
};
export type ProductCard = {
  id: string;
  promoted: boolean;
  slug: string;
  name: string;
  priceMinor: number;
  currency: string;
  priceLabel: string;
  stockStatus: string;
  stockQuantity: number | null;
  compareAtPriceLabel: string | null;
  percentOff: number | null;
  listingType: string;
  availabilityLabel: string | null;
  ctaLabel: string | null;
  image: ImageUrls;
  store: StoreRef;
};
export type CategoryGroupRef = { slug: string; name: string };
export type Category = {
  id: string;
  slug: string;
  name: string;
  productCount: number;
  kind: string;
  group: CategoryGroupRef | null;
};
export type City = { slug: string; city: string; productCount: number; storeCount: number };
export type MarketplaceStats = {
  publishedProducts: number;
  publishedStores: number;
  waClicks: number;
};
export type Bootstrap = {
  brand: { name: string; domain: string };
  supportEmail: string | null;
  categories: Category[];
  groups: CategoryGroupRef[];
  cities: City[];
  stats: MarketplaceStats;
};
export type ProductPage = {
  items: ProductCard[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  hasQuery: boolean;
};
export type VariantOption = { name: string; value: string };
export type ProductVariant = {
  id: string;
  handle: string | null;
  sku: string | null;
  options: VariantOption[];
  priceMinor: number;
  priceLabel: string;
  available: boolean;
  image: ImageUrls | null;
};
export type ProductDetailRow = { key: string; label: string; value: string };
export type DeliverySummary = { headline: string; areas: string | null; scope: string | null };
export type StoreDetail = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  currency: string;
  whatsappE164: string;
  logoUrl: string | null;
  viewCount: number;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  delivery: DeliverySummary | null;
  createdAt: string;
  productCount: number;
  webUrl: string;
  isVerified: boolean;
};
export type ProductDetail = {
  id: string;
  slug: string;
  name: string;
  priceMinor: number;
  currency: string;
  priceLabel: string;
  priceType: string | null;
  stockStatus: string;
  stockQuantity: number | null;
  compareAtPriceLabel: string | null;
  percentOff: number | null;
  listingType: string;
  availabilityLabel: string | null;
  ctaLabel: string | null;
  image: ImageUrls;
  description: string | null;
  variants: ProductVariant[];
  details: ProductDetailRow[];
  category: { slug: string; name: string | null } | null;
  images: ImageUrls[];
  viewCount: number;
  publishedAt: string | null;
  store: StoreDetail;
  webUrl: string;
  whatsapp: { url: string | null; tracked: boolean };
};
export type ProductDetailResponse = { product: ProductDetail; related: ProductCard[] };
export type StoreCard = {
  slug: string;
  title: string;
  city: string | null;
  logoUrl: string | null;
  productCount: number;
  webUrl: string | null;
  isVerified: boolean;
};
export type StoreResponse = { store: StoreDetail; products: ProductCard[] };
export type CityResponse = { city: City; stores: StoreCard[]; products: ProductCard[] };

export type AuthUser = { id: string; email: string; role: string };
export type SessionResponse = { sessionToken: string; expiresAt: string; user: AuthUser };
export type MagicLinkResponse = {
  sent: boolean;
  verifyPath: string | null;
  devLink: string | null;
};
export type NextMove = {
  id: string;
  slug: string;
  name: string;
  kind: string;
  detail: string;
  action: string;
};
export type RecentEnquiry = {
  id: string;
  productName: string | null;
  productSlug: string | null;
  referrerHost: string | null;
  createdAt: string;
};
export type VendorTotals = {
  productCount: number;
  publishedCount: number;
  viewCount: number;
  waClicks: number;
  nextMoves: NextMove[];
  recentEnquiries: RecentEnquiry[];
};
export type VendorStore = {
  id: string;
  slug: string;
  title: string;
  status: string;
  currency: string;
  whatsappE164: string;
  city: string | null;
  state: string | null;
  createdAt: string;
  isVerified: boolean;
};
export type MeResponse = {
  user: AuthUser;
  stores: VendorStore[];
  totals: VendorTotals;
};
export type VendorProduct = {
  id: string;
  name: string;
  slug: string;
  priceMinor: number;
  currency: string;
  categoryId: string | null;
  description: string | null;
  stockStatus: string;
  stockQuantity: number | null;
  compareAtPriceMinor: number | null;
  status: string;
  viewCount: number;
  waClicks: number;
  createdAt: string;
  images: string[];
};
/**
 * `POST /api/v1/products/:id/seo-draft`.
 *
 * `generatedFor.updatedAt` is the row version the draft was written against. Send
 * it back as `expectedUpdatedAt` when applying the draft: if the listing changed
 * on another device the server answers `409 STALE_PRODUCT` instead of silently
 * reverting the newer edit.
 */
export type SeoDraft = { title: string | null; description: string | null; questions: string[] };
export type SeoDraftResponse = {
  draft: SeoDraft;
  generatedFor?: { updatedAt: string };
};

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

type Envelope<T> =
  { success: true; data: T } | { success: false; error?: { code?: string; message?: string } };

async function request<T>(
  path: string,
  init: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, ...rest } = init;
  const url = `${API_BASE_URL}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers: {
        Accept: "application/json",
        ...(rest.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers as Record<string, string> | undefined),
      },
    });
  } catch {
    // A phone in a lift is the normal case, not the exceptional one.
    throw new ApiError(
      "You appear to be offline. Check your connection and try again.",
      "NETWORK",
      0,
    );
  }

  const body = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!response.ok || !body || body.success === false) {
    const error = body && body.success === false ? body.error : undefined;
    throw new ApiError(
      error?.message ?? "Something went wrong. Try again in a moment.",
      error?.code ?? "ERROR",
      response.status,
    );
  }
  return body.data;
}

type Query = Record<string, string | number | boolean | null | undefined>;

function query(params: Query): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const api = {
  bootstrap: () => request<Bootstrap>("/api/v1/mobile/bootstrap"),
  products: (params: Query) => request<ProductPage>(`/api/v1/mobile/products${query(params)}`),
  product: (slug: string) =>
    request<ProductDetailResponse>(`/api/v1/mobile/products/${encodeURIComponent(slug)}`),
  store: (slug: string) =>
    request<StoreResponse>(`/api/v1/mobile/stores/${encodeURIComponent(slug)}`),
  city: (slug: string) =>
    request<CityResponse>(`/api/v1/mobile/cities/${encodeURIComponent(slug)}`),

  /** Fire-and-forget: a failed view count must never block a product opening. */
  viewed: (productId: string) =>
    request<unknown>(`/api/v1/mobile/products/${encodeURIComponent(productId)}/view`, {
      method: "POST",
    }).catch(() => undefined),

  requestMagicLink: (email: string) =>
    request<MagicLinkResponse>("/api/v1/mobile/auth/magic-link", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  exchangeMagicLink: (token: string) =>
    request<SessionResponse>("/api/v1/mobile/auth/exchange", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  me: (token: string) => request<MeResponse>("/api/v1/mobile/auth/me", { token }),
  logout: (token: string) =>
    request<unknown>("/api/v1/mobile/auth/logout", { method: "POST", token }).catch(
      () => undefined,
    ),

  myProducts: async (token: string) =>
    (await request<{ products: VendorProduct[] }>("/api/v1/products/mine", { token })).products,
  myProduct: (token: string, id: string) =>
    request<{ product: VendorProduct; appealStatus: string | null }>(
      `/api/v1/products/${encodeURIComponent(id)}`,
      { token },
    ),
  seoDraft: (token: string, id: string) =>
    request<SeoDraftResponse>(`/api/v1/products/${encodeURIComponent(id)}/seo-draft`, {
      method: "POST",
      token,
      body: JSON.stringify({ includePhotos: false, includeVisualSearch: false }),
    }),
  patchProduct: (
    token: string,
    id: string,
    patch: {
      name?: string;
      description?: string | null;
      expectedUpdatedAt?: string;
    },
  ) =>
    request<unknown>(`/api/v1/products/${encodeURIComponent(id)}`, {
      method: "PATCH",
      token,
      body: JSON.stringify(patch),
    }),

  report: (input: {
    targetType: "product" | "store";
    targetId: string;
    reason: string;
    note?: string;
    name?: string;
    contact?: string;
  }) =>
    request<unknown>("/api/v1/mobile/reports", {
      method: "POST",
      body: JSON.stringify(input),
    }),
};

export const REPORT_REASONS = [
  ["prohibited", "Prohibited item"],
  ["scam", "Looks like a scam"],
  ["misleading", "Misleading photo or price"],
  ["counterfeit", "Counterfeit goods"],
  ["wrong_category", "Wrong category"],
  ["other", "Something else"],
] as const;
