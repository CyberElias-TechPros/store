import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { parseSearchFilters } from "~/modules/search/query";
import { searchProducts } from "~/modules/search/service";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import {
  getMarketplaceStats,
  listCategoriesWithCounts,
  listCities,
  listPublishedProducts,
} from "~/modules/storefront/service";
import { variantUrl } from "~/modules/products/images";
import { formatMoney } from "~/lib/domain/money";
import { cx } from "~/ui/cx";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { SearchForm, SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import {
  ArrowRightIcon,
  CheckIcon,
  GridIcon,
  MapPinIcon,
  SearchIcon,
  StoreIcon,
  WhatsAppIcon,
} from "~/ui/components/icons";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const city = url.searchParams.get("city") ?? "";

  // A query on the homepage runs through the same FTS5 engine as /search. Two
  // search boxes that rank differently is one search box too many: /?q= stays a
  // supported URL, it just no longer means something else.
  const filters = parseSearchFilters(url.searchParams);

  const [categoryRows, cityRows, cityPages, browseRows, searchPage, stats] = await Promise.all([
    listCategoriesWithCounts(db),
    listCities(db),
    listCitiesWithProducts(db),
    filters.fts
      ? Promise.resolve(null)
      : listPublishedProducts(db, { city: filters.city, limit: 24 }),
    filters.fts ? searchProducts(db, filters) : Promise.resolve(null),
    // Totals are the unfiltered truth about the marketplace; the hero shows them
    // even while a shopper is looking at a filtered grid.
    getMarketplaceStats(db),
  ]);

  const products = searchPage ? searchPage.items : (browseRows ?? []);

  return {
    categories: categoryRows,
    cities: cityRows,
    cityPages,
    products,
    // What the grid shows is capped at 24; what actually matched can be more.
    resultTotal: searchPage ? searchPage.total : products.length,
    // Browse nav reuses rows this loader already fetches: zero extra queries.
    navigation: {
      categories: categoryRows
        .filter((c) => c.productCount > 0)
        .map(({ slug, name }) => ({ slug, name })),
      cities: cityPages,
    },
    stats,
    q,
    city,
    origin: url.origin,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const count = loaderData?.resultTotal ?? 0;
  const q = loaderData?.q ?? "";
  const city = loaderData?.city ?? "";
  const filtered = Boolean(q || city);
  const title = filtered
    ? `${q ? `“${q}”` : "Products"}${city ? ` in ${city}` : ""} — ${BRAND_NAME}`
    : `${BRAND_NAME} — permanent online shops for WhatsApp sellers`;

  const description = filtered
    ? `${count} ${count === 1 ? "product" : "products"} found on ${BRAND_NAME}. Message sellers directly on WhatsApp.`
    : `Discover products from WhatsApp vendors with permanent online stores. Post once, sell continuously.`;

  return [
    ...siteMeta({ origin: loaderData?.origin ?? "" }),
    { title },
    { name: "description", content: description },
    // Search/filter combinations are infinite — canonicalise them to the homepage
    // and keep them out of the index.
    { tagName: "link", rel: "canonical", href: `${loaderData?.origin ?? ""}/` },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: `${loaderData?.origin ?? ""}/` },
    ...(filtered ? [{ name: "robots", content: "noindex,follow" }] : []),
    // Site-level structured data lives on the homepage only (convention):
    // who runs this place, and what the site is. Verified with the
    // schema-markup skill's validator (scripts/schema_validator.py).
    ...(!filtered
      ? [
          {
            "script:ld+json": {
              "@context": "https://schema.org",
              "@type": "Organization",
              name: BRAND_NAME,
              url: `${loaderData?.origin ?? ""}/`,
              logo: `${loaderData?.origin ?? ""}/favicon-512.png`,
              description: "A permanent, searchable online store for WhatsApp vendors in Nigeria.",
              // Real, published address (policy pages print it). sameAs and
              // foundingDate stay out: no social profiles exist yet, and a
              // invented date would be a lie in structured data.
              contactPoint: {
                "@type": "ContactPoint",
                contactType: "customer support",
                email: SUPPORT_EMAIL,
                availableLanguage: "en",
              },
            },
          },
          {
            "script:ld+json": {
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: BRAND_NAME,
              url: `${loaderData?.origin ?? ""}/`,
              inLanguage: "en-NG",
              description: "A permanent, searchable online store for WhatsApp vendors in Nigeria.",
              publisher: { "@type": "Organization", name: BRAND_NAME },
            },
          },
        ]
      : []),
  ];
};

/** The comparison every vendor has to be shown once, in numbers they recognise. */
const STATUS_VS_STORE = [
  ["Lifespan of a post", "24 hours", "Permanent"],
  ["Who can see it", "Saved contacts only", "Anyone on the internet"],
  ["Daily effort", "Repost everything", "Nothing, or one new item"],
  ["Found on Google", "No", "Yes"],
  ["Searchable by buyers", "No", "Yes"],
  ["One link for your bio", "No", "Yes"],
] as const;

const VENDOR_STEPS = [
  {
    title: "Open your store with your WhatsApp number",
    body: "No app to install, no card details, no developer. Business name, number, city — done in under a minute.",
  },
  {
    title: "List each item once",
    body: "Photo, name, price. It stays live until you change it, and it gets a web address that Google can find.",
  },
  {
    title: "Share one link, answer on WhatsApp",
    body: "One link in your bio or Status replaces twenty images. Buyers tap and land in your chat with the item and price already typed.",
  },
];

const BUYER_STEPS = [
  {
    title: "Search or browse the market",
    body: "Filter by category, city or price. Everything listed is published by a real vendor with a real WhatsApp number.",
  },
  {
    title: "Tap Order on WhatsApp",
    body: "The message is already written with the item and the price, so you skip the awkward “is this still available?”.",
  },
  {
    title: "Agree payment and delivery in chat",
    body: "Transfer, cash on delivery, pickup — however you and the vendor already do it. We never hold your money.",
  },
];

export default function Home() {
  const { categories, cities, cityPages, products, resultTotal, stats, q, city, navigation } =
    useLoaderData<LoaderData>();
  const filtered = Boolean(q || city);
  const hero = products[0];

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader hideSearch initialQuery={q} browse={navigation} />

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* ── Hero ─────────────────────────────────────────────── */}
        <section className="relative overflow-hidden border-b border-line bg-ink text-paper">
          <div className="grain-light absolute inset-0 opacity-50" aria-hidden="true" />
          <div
            className="glow-wa absolute -top-40 -right-40 size-[32rem] rounded-full opacity-25 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:py-20">
            <div className="fade-up">
              <p className="inline-flex items-center gap-2 rounded-full border border-wa/30 bg-wa/10 px-3 py-1.5 text-xs font-semibold tracking-[0.14em] text-wa uppercase">
                <WhatsAppIcon className="size-3.5" />
                Built for WhatsApp vendors
              </p>

              <h1 className="mt-6 font-display text-5xl leading-[0.95] font-extrabold tracking-tight sm:text-6xl lg:text-7xl">
                Post once.
                <span className="block text-wa">Sell on WhatsApp forever.</span>
              </h1>

              <p className="mt-6 max-w-xl text-lg leading-relaxed text-paper/75">
                Status disappears in 24 hours and only your saved contacts ever see it. {BRAND_NAME}{" "}
                gives every vendor a permanent, searchable catalogue that strangers can find — and
                checkout is still the WhatsApp chat you already know.
              </p>

              <div className="mt-8 max-w-2xl">
                <SearchForm
                  size="large"
                  cities={cities}
                  initialQuery={q}
                  initialCity={city}
                  autoFocus
                />
              </div>

              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-6 border-t border-paper/10 pt-6">
                {[
                  { label: "Items listed", value: stats.publishedProducts },
                  { label: "Stores open", value: stats.publishedStores },
                  { label: "WhatsApp orders started", value: stats.waClicks },
                ].map((entry) => (
                  <div key={entry.label}>
                    <dt className="text-xs tracking-[0.1em] text-paper/55 uppercase">
                      {entry.label}
                    </dt>
                    <dd className="tabular mt-1 font-display text-3xl font-extrabold text-wa">
                      {entry.value.toLocaleString("en-NG")}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Phone mockup: the real first listing, so the picture is never a
                promise the marketplace cannot keep. */}
            {hero ? (
              <div className="relative mx-auto w-full max-w-sm lg:max-w-none">
                <div
                  className="absolute -inset-6 rounded-[3rem] bg-linear-to-br from-wa/20 via-transparent to-clay/20 blur-2xl"
                  aria-hidden="true"
                />
                <div className="relative rounded-[2.4rem] border border-paper/15 bg-ink-soft p-3 shadow-lift">
                  <div className="rounded-[1.9rem] bg-paper p-3 text-ink">
                    <div className="flex items-center justify-between px-2 pt-1 pb-3">
                      <span className="text-[11px] font-semibold text-ink-muted">9:41</span>
                      <span className="size-1.5 rounded-full bg-ink/20" />
                      <span className="text-[11px] font-semibold text-ink-muted">4G</span>
                    </div>

                    <div className="overflow-hidden rounded-2xl bg-white shadow-card">
                      <div className="relative aspect-4/3 bg-paper-dim">
                        {hero.image ? (
                          <img
                            src={variantUrl(hero.image, "thumb")}
                            alt={hero.name}
                            width={320}
                            height={240}
                            fetchPriority="high"
                            className="size-full object-cover"
                          />
                        ) : null}
                        <span className="absolute top-3 left-3 rounded-full bg-ink px-2 py-1 text-[10px] font-bold text-wa">
                          {BRAND_NAME.toLowerCase()}/store/{hero.storeSlug}
                        </span>
                      </div>

                      <div className="space-y-2.5 p-3.5">
                        <div>
                          <p className="flex items-center gap-1 text-[10px] font-semibold tracking-[0.12em] text-ink-muted uppercase">
                            <MapPinIcon className="size-3" />
                            {hero.storeTitle}
                            {hero.storeCity ? ` · ${hero.storeCity}` : ""}
                          </p>
                          <p className="mt-1 line-clamp-2 font-display text-base leading-snug font-bold">
                            {hero.name}
                          </p>
                        </div>
                        <p className="tabular font-display text-xl font-extrabold text-wa-dark">
                          {formatMoney(hero.priceMinor, hero.currency)}
                        </p>
                        <span className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-wa px-4 py-2.5 text-sm font-bold text-ink">
                          <WhatsAppIcon className="size-4" />
                          Order on WhatsApp
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {categories.slice(0, 3).map((category) => (
                        <span
                          key={category.id}
                          className="truncate rounded-xl bg-paper-dim px-2 py-2 text-center text-[11px] font-semibold text-ink-muted"
                        >
                          {category.name}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <span className="absolute -left-4 top-16 hidden rotate-[-6deg] rounded-xl bg-paper px-3 py-2 text-xs font-bold text-ink shadow-lift sm:block">
                  Found on Google
                </span>
                <span className="absolute -right-3 bottom-24 hidden rotate-[5deg] rounded-xl bg-wa px-3 py-2 text-xs font-bold text-ink shadow-lift sm:block">
                  1 tap to order
                </span>
              </div>
            ) : null}
          </div>
        </section>

        {/* ── Marketplace ──────────────────────────────────────── */}
        <section id="marketplace" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-14 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-extrabold sm:text-4xl">
                {filtered ? (
                  <>
                    {resultTotal} {resultTotal === 1 ? "result" : "results"}
                    {city ? ` in ${city}` : ""}
                    {q ? ` for “${q}”` : ""}
                  </>
                ) : (
                  "Fresh finds"
                )}
              </h2>
              <p className="mt-2 text-sm text-ink-muted">
                Every listing links straight to the seller&apos;s WhatsApp — no account, no app, no
                cart.
              </p>
            </div>
            <RouterLink
              to="/search"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-wa-dark underline-offset-4 hover:underline"
            >
              <SearchIcon className="size-4" />
              Search with filters
            </RouterLink>
          </div>

          {categories.length > 0 ? (
            <div className="no-scrollbar mt-6 flex gap-2 overflow-x-auto pb-1">
              {categories.map((category) => (
                <RouterLink
                  key={category.id}
                  to={`/category/${category.slug}`}
                  className="shrink-0 rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink-soft transition-colors hover:border-ink/25 hover:text-ink"
                >
                  {category.name}
                  {category.productCount > 0 ? (
                    <span className="tabular ml-1.5 text-xs text-ink-muted">
                      {category.productCount}
                    </span>
                  ) : null}
                </RouterLink>
              ))}
            </div>
          ) : null}

          {cityPages.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1 text-xs font-semibold tracking-[0.1em] text-ink-muted uppercase">
                <MapPinIcon className="size-3.5" />
                By city
              </span>
              {cityPages.slice(0, 12).map((place) => (
                <RouterLink
                  key={place.slug}
                  to={`/city/${place.slug}`}
                  className="rounded-full bg-paper-dim px-3 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-line"
                >
                  {place.city}
                  <span className="tabular ml-1 text-ink-muted">{place.productCount}</span>
                </RouterLink>
              ))}
            </div>
          ) : null}

          {products.length === 0 ? (
            <div className="mt-10">
              <EmptyState
                title={filtered ? "No matches" : "No products yet"}
                description={
                  filtered
                    ? "Try a different word, or clear the city filter. Vendors add new stock every day."
                    : "Be the first — publish a product in under 30 seconds."
                }
                icon={<SearchIcon className="size-7" />}
                action={
                  filtered ? (
                    <RouterLink
                      to="/"
                      className="press inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper"
                    >
                      Clear filters
                    </RouterLink>
                  ) : (
                    <RouterLink
                      to="/login"
                      className="press inline-flex items-center gap-2 rounded-full bg-wa px-5 py-2.5 text-sm font-bold text-ink"
                    >
                      <StoreIcon className="size-4" />
                      Open your store
                    </RouterLink>
                  )
                }
              />
            </div>
          ) : (
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>

        {/* ── Status vs a catalogue ────────────────────────────── */}
        <section className="border-y border-line bg-paper-dim/50">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-wa-dark uppercase">
                Why a catalogue beats a Status
              </p>
              <h2 className="mt-3 font-display text-3xl font-extrabold sm:text-4xl">
                Status is a leaky bucket. A catalogue is a shop.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-ink-muted">
                Most vendors repost the same twenty items every day, pay for the data to do it, and
                still only reach people who already saved their number. One permanent page inverts
                that: an hour of work once, indexed by Google, visible to anyone searching.
              </p>
              <RouterLink
                to="/login"
                className="press mt-6 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-semibold text-paper"
              >
                <StoreIcon className="size-4 text-wa" />
                Open your store — free
              </RouterLink>
            </div>

            <div className="overflow-x-auto rounded-3xl border border-line bg-white shadow-card">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <caption className="sr-only">
                  WhatsApp Status compared with a {BRAND_NAME} catalogue
                </caption>
                <thead className="bg-paper text-xs tracking-[0.1em] text-ink-muted uppercase">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-semibold">
                      <span className="sr-only">Comparison</span>
                    </th>
                    <th scope="col" className="px-5 py-3 font-semibold">
                      WhatsApp Status
                    </th>
                    <th scope="col" className="bg-wa/10 px-5 py-3 font-semibold text-wa-dark">
                      {BRAND_NAME}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {STATUS_VS_STORE.map(([label, status, store]) => (
                    <tr key={label} className="border-t border-line/70">
                      <th scope="row" className="px-5 py-3.5 text-left font-semibold">
                        {label}
                      </th>
                      <td className="px-5 py-3.5 text-ink-muted">{status}</td>
                      <td className="bg-wa/5 px-5 py-3.5 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckIcon className="size-4 shrink-0 text-wa-dark" />
                          {store}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* ── How it works ─────────────────────────────────────── */}
        <section className="border-b border-line bg-white">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-wa-dark uppercase">
                <StoreIcon className="size-4" />
                For vendors
              </p>
              <h2 className="mt-3 font-display text-2xl font-extrabold sm:text-3xl">
                Three steps, no capital
              </h2>
              <ol className="mt-6 space-y-5">
                {VENDOR_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink font-display text-sm font-bold text-wa">
                      {index + 1}
                    </span>
                    <div>
                      <p className="font-semibold">{step.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-ink-muted">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div>
              <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-wa-dark uppercase">
                <GridIcon className="size-4" />
                For buyers
              </p>
              <h2 className="mt-3 font-display text-2xl font-extrabold sm:text-3xl">
                No account, no app
              </h2>
              <ol className="mt-6 space-y-5">
                {BUYER_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full border border-wa-deep/30 bg-wa/10 font-display text-sm font-bold text-wa-dark">
                      {index + 1}
                    </span>
                    <div>
                      <p className="font-semibold">{step.title}</p>
                      <p className="mt-1 text-sm leading-relaxed text-ink-muted">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* ── Vendor call to action ────────────────────────────── */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl bg-ink px-6 py-10 text-paper sm:px-10 sm:py-12">
            <div className="grain-light absolute inset-0 opacity-40" aria-hidden="true" />
            <div
              className="glow-wa absolute -right-24 -bottom-24 size-72 rounded-full opacity-20 blur-3xl"
              aria-hidden="true"
            />
            <div className="relative flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-2xl font-extrabold sm:text-3xl">
                  Already selling on WhatsApp?
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-paper/70">
                  Give your catalogue one permanent link for your bio and your Status. Free during
                  launch — no listing fee, no commission, we never touch the payment.
                </p>
              </div>
              <RouterLink
                to="/login"
                className={cx(
                  "press inline-flex shrink-0 items-center gap-2 rounded-full bg-wa px-6 py-3.5",
                  "text-sm font-bold text-ink shadow-card transition-colors hover:bg-wa/85",
                )}
              >
                Create your store
                <ArrowRightIcon className="size-4" />
              </RouterLink>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter browse={navigation} />
    </div>
  );
}
