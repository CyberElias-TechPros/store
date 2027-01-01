import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import { BUYER_STEPS, STATUS_VS_STORE, VENDOR_STEPS } from "~/modules/content/platform";
import { siteMeta } from "~/modules/seo/meta";
import { parseSearchFilters } from "~/modules/search/query";
import { searchProducts } from "~/modules/search/service";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import { listDeliveryProviders } from "~/modules/logistics/delivery-directory";
import { readFlag } from "~/modules/platform/flags";
import {
  countPublishedProducts,
  getMarketplaceStats,
  listCategoriesWithCounts,
  listCities,
  listPublishedProductsPage,
} from "~/modules/storefront/service";
import { CATEGORY_GROUPS, kindCopy } from "~/modules/listings/kinds";
import { buildSearchHref } from "~/modules/search/query";
import { cx } from "~/ui/cx";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductShelf } from "~/ui/components/ProductShelf";
import { SearchForm, SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import {
  ArrowRightIcon,
  CheckIcon,
  GridIcon,
  MapPinIcon,
  SearchIcon,
  StoreIcon,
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

  // `?page=` is the homepage's own paging parameter. It is deliberately not
  // `filters.page`: that one belongs to the FTS result set, and a browse shelf
  // and a search result page are different things that must not share a cursor.
  const requestedPage = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);

  const [
    categoryRows,
    cityRows,
    cityPages,
    browsePage,
    searchPage,
    stats,
    dealsCount,
    deliveryProvidersCount,
  ] = await Promise.all([
    listCategoriesWithCounts(db),
    listCities(db),
    listCitiesWithProducts(db),
    // Was `limit: 24` with no way to ask for page 2, so listing 25 onwards was
    // unreachable from the front door. Now the shelf reports its own total and
    // the page tells the shopper how deep they are.
    filters.fts
      ? Promise.resolve(null)
      : listPublishedProductsPage(db, {
          city: filters.city,
          promotion: "featured",
          page: requestedPage,
          pageSize: 24,
        }),
    filters.fts ? searchProducts(db, filters) : Promise.resolve(null),
    // Totals are the unfiltered truth about the marketplace; the hero shows them
    // even while a shopper is looking at a filtered grid.
    getMarketplaceStats(db),
    // How many listings state a previous price. The Deals strip shows this
    // only when it is non-zero: a "Deals" tile with nothing behind it is a
    // dead end on the first screen of the marketplace.
    countPublishedProducts(db, { dealsOnly: true }),
    // How many delivery providers are listed at all. The strip shows this
    // only when non-zero, and only when the admin has switched the directory
    // on: a tile linking to a directory with nothing in it is a dead end.
    readFlag(db, "delivery_directory").then(async (on) =>
      on ? (await listDeliveryProviders(db)).length : 0,
    ),
  ]);

  const products = searchPage ? searchPage.items : (browsePage?.items ?? []);

  return {
    categories: categoryRows,
    cities: cityRows,
    cityPages,
    products,
    dealsCount,
    deliveryProvidersCount,
    // Browse: the counted page's own numbers. Search: the FTS engine's.
    resultTotal: searchPage ? searchPage.total : (browsePage?.total ?? products.length),
    browsePage: searchPage
      ? null
      : {
          page: browsePage?.page ?? 1,
          pageCount: browsePage?.pageCount ?? 1,
          total: browsePage?.total ?? products.length,
        },
    // Browse nav reuses rows this loader already fetches: zero extra queries.
    navigation: {
      categories: categoryRows
        .filter((c) => c.productCount > 0)
        .map(({ slug, name, kind, groupSlug, groupName, productCount }) => ({
          slug,
          name,
          kind,
          groupSlug,
          groupName,
          productCount,
        })),
      cities: cityPages,
    },
    // Not `waClicks`: the page does not show it, and it changes all day.
    stats: {
      publishedProducts: stats.publishedProducts,
      publishedStores: stats.publishedStores,
    },
    q,
    city,
    origin: url.origin,
  };
}

/** The homepage's way out of the shelf, kept here because it is the only
 *  surface that has somewhere wider to point. */
function FiltersLink({ to }: { to: string }) {
  return (
    <RouterLink
      to={to}
      className="inline-flex items-center gap-1.5 text-xs font-bold text-green hover:underline"
    >
      Browse everything with filters
      <ArrowRightIcon className="size-3.5" />
    </RouterLink>
  );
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
              description: "A permanent, searchable online store for WhatsApp vendors.",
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
              inLanguage: "en",
              description:
                "Direct-to-vendor global commerce network — search products and connect directly with local vendors via WhatsApp.",
              publisher: { "@type": "Organization", name: BRAND_NAME },
              potentialAction: {
                "@type": "SearchAction",
                target: {
                  "@type": "EntryPoint",
                  urlTemplate: `${loaderData?.origin ?? ""}/search?q={search_term_string}`,
                },
                "query-input": "required name=search_term_string",
              },
            },
          },
          // The visible grid, described as the ordered list it is. Google reads
          // ItemList for carousel and "more results" treatment, and an assistant
          // reads it as "these are the products on the page" without parsing
          // markup. Capped at the 10 ItemList positions that are actually
          // rendered above the fold on a phone; a 24-item list inflated with
          // entries the visitor never sees is padding, not data.
          ...(!filtered && (loaderData?.products?.length ?? 0) > 0
            ? [
                {
                  "script:ld+json": {
                    "@context": "https://schema.org",
                    "@type": "ItemList",
                    name: `Latest products on ${BRAND_NAME}`,
                    numberOfItems: loaderData!.products.length,
                    itemListElement: loaderData!.products.slice(0, 10).map((item, index) => ({
                      "@type": "ListItem",
                      position: index + 1,
                      name: item.name,
                      url: `${loaderData?.origin ?? ""}/product/${item.slug}`,
                    })),
                  },
                },
              ]
            : []),
        ]
      : []),
  ];
};

/** Buyer-first discovery; seller education remains below the marketplace. */
export default function Home() {
  const {
    categories,
    cities,
    cityPages,
    products,
    dealsCount,
    deliveryProvidersCount,
    resultTotal,
    stats,
    q,
    city,
    navigation,
    browsePage,
  } = useLoaderData<LoaderData>();

  const filtered = Boolean(q || city);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader hideSearch initialQuery={q} browse={navigation} />

      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <section className="border-b border-line bg-card" aria-label="Search the marketplace">
          <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
            <SearchForm
              key={JSON.stringify([q, city])}
              cities={cities}
              initialQuery={q}
              initialCity={city}
            />
          </div>
        </section>

        <nav aria-label="Market sections" className="border-b border-line bg-card">
          <ul className="mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto px-4 py-2 sm:px-6">
            <li>
              <RouterLink
                to="/"
                aria-current={filtered ? undefined : "page"}
                className="inline-flex min-h-11 items-center rounded-full bg-ink px-4 text-sm font-bold whitespace-nowrap text-paper"
              >
                All listings
              </RouterLink>
            </li>
            {CATEGORY_GROUPS.map((group) => (
              <li key={group.slug}>
                <RouterLink
                  to={buildSearchHref({ group: group.slug, q, city })}
                  className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold whitespace-nowrap text-ink-2 hover:bg-paper-dim"
                >
                  {group.name}
                </RouterLink>
              </li>
            ))}
          </ul>
        </nav>

        {!filtered ? (
          <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 sm:pt-7">
            <section
              className="rounded-card border border-line bg-green-soft px-5 py-6 sm:px-8 sm:py-8 lg:px-10"
              aria-labelledby="market-intro"
            >
              <p className="text-xs font-bold tracking-[0.14em] text-green uppercase">
                The WhatsApp marketplace
              </p>
              <h1
                id="market-intro"
                className="mt-2 max-w-3xl font-market-display text-3xl leading-tight font-normal tracking-tight sm:text-4xl lg:text-5xl"
              >
                Discover local sellers
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-2 sm:text-base">
                Find goods, services and more from independent storefronts. Start the conversation
                directly on WhatsApp.
              </p>
              <p className="tabular mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-green sm:text-sm">
                <span>
                  {stats.publishedProducts.toLocaleString("en-NG")}
                  {" items live right now"}
                </span>
                <span>{stats.publishedStores.toLocaleString("en-NG")} storefronts</span>
              </p>
            </section>
          </div>
        ) : null}

        {/* ── Marketplace ──────────────────────────────────────── */}
        <section
          id="marketplace"
          className="mx-auto max-w-7xl scroll-mt-24 px-4 py-7 sm:px-6 sm:py-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              {filtered ? (
                <h1 className="font-display text-2xl font-extrabold sm:text-3xl">
                  {resultTotal} {resultTotal === 1 ? "result" : "results"}
                  {city ? ` in ${city}` : ""}
                  {q ? ` for “${q}”` : ""}
                </h1>
              ) : (
                <h2 className="font-display text-2xl font-extrabold sm:text-3xl">Fresh finds</h2>
              )}
              <p className="mt-1 text-sm text-ink-muted">
                Explore listings and contact sellers directly.
              </p>
            </div>
            <RouterLink
              to={buildSearchHref({ q, city })}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-green underline-offset-4 hover:underline"
            >
              <SearchIcon className="size-4" />
              Search with filters
            </RouterLink>
          </div>

          {products.length === 0 ? (
            <div className="mt-10">
              <EmptyState
                title={filtered ? "No matches" : "Nothing listed yet"}
                description={
                  filtered
                    ? "Try a different word, or clear the city filter. Vendors add new stock every day."
                    : "Be the first — publish a listing in under 30 seconds."
                }
                icon={<SearchIcon className="size-7" />}
                /* The homepage already loaded categories and city pages to
                   build its navigation, so suggestions here cost no queries —
                   and they are the difference between "nothing matched" and
                   "here is where the stock actually is". */
                suggestions={
                  filtered
                    ? [
                        ...(q
                          ? [
                              {
                                label: "Clear the search word",
                                to: city ? `/?city=${encodeURIComponent(city)}` : "/",
                              },
                            ]
                          : []),
                        ...categories
                          .filter((c) => c.productCount > 0)
                          .slice(0, 4)
                          .map((c) => ({
                            label: c.name,
                            to: `/category/${c.slug}`,
                            meta: String(c.productCount),
                          })),
                        ...cityPages.slice(0, 3).map((c) => ({
                          label: c.city,
                          to: `/city/${c.slug}`,
                          meta: String(c.productCount),
                        })),
                      ].slice(0, 6)
                    : undefined
                }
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
                      reloadDocument
                      className="press inline-flex items-center gap-2 rounded-full bg-amber px-5 py-2.5 text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85"
                    >
                      <StoreIcon className="size-4" />
                      Open your store
                    </RouterLink>
                  )
                }
              />
            </div>
          ) : (
            /* Two tiles abreast on a phone, like every other shelf on the
               site: a single column of 4:3 photographs shows three listings
               per screen and reads as a feed, not a market. */
            <ProductShelf
              products={products}
              page={browsePage}
              routeId="routes/_index"
              endNote={() => <FiltersLink to="/search" />}
            />
          )}
        </section>

        {cityPages.length > 0 ? (
          <section
            aria-labelledby="city-markets"
            className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 sm:pb-12"
          >
            <h2 id="city-markets" className="font-display text-2xl font-extrabold sm:text-3xl">
              Local city markets
            </h2>
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {cityPages.slice(0, 12).map((place) => (
                <li key={place.slug}>
                  <RouterLink
                    to={`/city/${place.slug}`}
                    className="flex h-full min-w-0 items-center gap-2 rounded-card border border-line bg-card p-3 text-ink hover:border-green sm:gap-3 sm:p-4"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-green-soft text-green">
                      <MapPinIcon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold break-words">{place.city}</span>
                      <span className="tabular block text-xs text-ink-muted">
                        {place.productCount} {place.productCount === 1 ? "listing" : "listings"}
                      </span>
                    </span>
                  </RouterLink>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* ── Deals ─────────────────────────────────────────────── */}
        {/* Only when there is something on offer. A "Deals" tile with nothing
            behind it is a dead end on the first screen of the marketplace, and
            a vendor who cuts a price otherwise reaches one buyer: whoever
            happened to open that listing. */}
        {/* Only when the flag is on and there is at least one provider. A tile
            linking to a directory with nothing in it is a dead end, and a
            partner block with no partner configured should render nothing
            rather than a dead link. */}
        {deliveryProvidersCount > 0 && !filtered ? (
          <section
            aria-labelledby="delivery-heading"
            className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 sm:pb-10"
          >
            <RouterLink
              to="/delivery"
              className="card-hover flex items-center justify-between gap-4 rounded-card border border-line bg-card p-5 shadow-card sm:p-6"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold tracking-[0.14em] text-green uppercase">
                  Getting it to you
                </p>
                <h2
                  id="delivery-heading"
                  className="mt-2 font-display text-2xl font-extrabold sm:text-3xl"
                >
                  {deliveryProvidersCount.toLocaleString("en-NG")}{" "}
                  {deliveryProvidersCount === 1 ? "courier delivers" : "couriers deliver"} for
                  vendors here
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  Contact them directly. Bizz does not take a fee, hold your money, or book the
                  delivery.
                </p>
              </div>
              <ArrowRightIcon className="size-6 shrink-0 text-green-deep" />
            </RouterLink>
          </section>
        ) : null}

        {dealsCount > 0 && !filtered ? (
          <section
            aria-labelledby="deals-heading"
            className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 sm:pb-10"
          >
            <RouterLink
              to="/deals"
              className="card-hover flex items-center justify-between gap-4 rounded-card border border-line bg-card p-5 shadow-card sm:p-6"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold tracking-[0.14em] text-green uppercase">
                  On sale now
                </p>
                <h2
                  id="deals-heading"
                  className="mt-2 font-display text-2xl font-extrabold sm:text-3xl"
                >
                  {dealsCount.toLocaleString("en-NG")}{" "}
                  {dealsCount === 1 ? "listing has" : "listings have"} a previous price
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  Vendors who cut a price. Every one states what it was before.
                </p>
              </div>
              <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center rounded-full bg-green-soft text-green"
              >
                <ArrowRightIcon className="size-4" />
              </span>
            </RouterLink>
          </section>
        ) : null}

        {/* ── The market, by section ───────────────────────────── */}
        {/* Six doors, not forty-eight chips: a shopper decides "car", "flat" or
            "plumber" before they decide a category, and a vendor who sells a
            service needs to see on the first screen that this market is for
            them too. Every tile is real: the counts are live, and a section
            with nothing in it says so and asks for the first listing instead
            of pretending. `aria-label="Browse the market"` is pinned by
            launch-bash §18 as the proof the homepage is not a dead end. */}
        {!filtered ? (
          <nav
            aria-label="Browse the market"
            className="mx-auto max-w-7xl px-4 pb-10 sm:px-6 sm:pb-14"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] text-green uppercase">
                  Browse the market
                </p>
                <h2 className="mt-2 font-display text-2xl font-extrabold sm:text-3xl">
                  Explore market sections
                </h2>
              </div>
            </div>
            <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
              {CATEGORY_GROUPS.map((group) => {
                const members = categories
                  .filter((c) => c.groupSlug === group.slug && c.productCount > 0)
                  .sort((a, b) => b.productCount - a.productCount);
                const total = members.reduce((sum, c) => sum + c.productCount, 0);
                const kinds = new Set(members.map((c) => c.kind));
                const noun = kinds.size === 1 ? kindCopy([...kinds][0]).plural : "listings";
                return (
                  <li key={group.slug} className="min-w-0">
                    <div className="card-hover flex h-full flex-col rounded-card border border-line bg-card p-5 shadow-card">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-display text-lg font-extrabold text-ink">
                          {total > 0 ? (
                            <RouterLink
                              to={buildSearchHref({ group: group.slug })}
                              className="underline-offset-4 transition-colors hover:text-green hover:underline"
                            >
                              {group.name}
                            </RouterLink>
                          ) : (
                            group.name
                          )}
                        </h3>
                        {/* `data-count` is read by scripts/design-tokens.py (rail-total):
                            the six section totals must add up to the hero's
                            "N items live right now". */}
                        <span
                          data-count={total}
                          className="tabular shrink-0 rounded-full bg-paper-dim px-2.5 py-1 text-xs font-bold text-ink-2"
                        >
                          {total > 0 ? `${total.toLocaleString("en-NG")} ${noun}` : "new"}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{group.blurb}</p>
                      {members.length > 0 ? (
                        <ul className="mt-3 flex flex-wrap gap-1.5">
                          {members.slice(0, 5).map((c) => (
                            <li key={c.id}>
                              <RouterLink
                                to={`/category/${c.slug}`}
                                className="inline-flex items-baseline gap-1 rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-semibold text-ink-2 transition-colors hover:border-green/45 hover:text-green"
                              >
                                {c.name}
                                <span className="tabular text-[11px] text-ink-muted">
                                  {c.productCount}
                                </span>
                              </RouterLink>
                            </li>
                          ))}
                          {members.length > 5 ? (
                            <li>
                              <RouterLink
                                to={buildSearchHref({ group: group.slug })}
                                className="inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold text-green underline-offset-4 hover:underline"
                              >
                                +{members.length - 5} more
                              </RouterLink>
                            </li>
                          ) : null}
                        </ul>
                      ) : (
                        <p className="mt-3 text-xs text-ink-muted">
                          Nothing listed here yet.{" "}
                          <RouterLink
                            to="/login"
                            reloadDocument
                            className="font-bold text-green underline-offset-4 hover:underline"
                          >
                            List yours free
                          </RouterLink>{" "}
                          — it takes thirty seconds.
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}

        {/* ── Status vs a catalogue ────────────────────────────── */}
        <section className="border-y border-line bg-paper-dim/50">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-green uppercase">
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
              {/* Amber, the same hue as the header's "Open your store": the
                  vendor CTA has one colour across the page, and it is not the
                  chat green. */}
              <RouterLink
                to="/login"
                reloadDocument
                className="press mt-6 inline-flex items-center gap-2 rounded-full bg-amber px-5 py-3 text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85"
              >
                <StoreIcon className="size-4" aria-hidden="true" />
                Open your store — free
              </RouterLink>
            </div>

            <div className="min-w-0 overflow-x-auto rounded-card border border-line bg-card shadow-card">
              <table className="w-full min-w-[20rem] text-left text-[13px] sm:min-w-[34rem] sm:text-sm">
                <caption className="sr-only">
                  WhatsApp Status compared with a {BRAND_NAME} catalogue
                </caption>
                <thead className="bg-paper text-xs tracking-[0.1em] text-ink-muted uppercase">
                  <tr>
                    <th scope="col" className="px-3 py-3 font-semibold sm:px-5">
                      <span className="sr-only">Comparison</span>
                    </th>
                    <th scope="col" className="px-3 py-3 font-semibold sm:px-5">
                      WhatsApp Status
                    </th>
                    <th
                      scope="col"
                      className="bg-green-soft px-3 py-3 font-extrabold text-green sm:px-5"
                    >
                      {BRAND_NAME}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {STATUS_VS_STORE.map(([label, status, store]) => (
                    <tr key={label} className="border-t border-line/70">
                      <th scope="row" className="px-3 py-3.5 text-left font-semibold sm:px-5">
                        {label}
                      </th>
                      <td className="px-3 py-3.5 text-ink-muted sm:px-5">{status}</td>
                      <td className="bg-green-soft/50 px-3 py-3.5 font-medium sm:px-5">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckIcon className="size-4 shrink-0 text-green" />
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
        <section className="border-b border-line bg-card">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-green uppercase">
                <StoreIcon className="size-4" />
                For vendors
              </p>
              <h2 className="mt-3 font-display text-2xl font-extrabold sm:text-3xl">
                Three steps, no capital
              </h2>
              <ol className="mt-6 space-y-5">
                {VENDOR_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink font-display text-sm font-bold text-paper">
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
              <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-green uppercase">
                <GridIcon className="size-4" />
                For buyers
              </p>
              <h2 className="mt-3 font-display text-2xl font-extrabold sm:text-3xl">
                No account, no app
              </h2>
              <ol className="mt-6 space-y-5">
                {BUYER_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full border border-green/30 bg-green-soft font-display text-sm font-bold text-green">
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

          {/* Three steps each is a summary; the mechanism, the boundaries and
              the example sale live on their own page. */}
          <div className="border-t border-line">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-6 sm:px-6">
              <p className="text-sm text-ink-muted">
                What happens when a buyer taps the button, what {BRAND_NAME} never touches, and the
                questions sellers ask first.
              </p>
              <RouterLink
                to="/how-it-works"
                className="press inline-flex items-center gap-2 rounded-full border border-line bg-paper px-5 py-2.5 text-sm font-semibold text-ink-2 transition-colors hover:border-green/45 hover:text-green"
              >
                Read how it works
                <ArrowRightIcon className="size-4" aria-hidden="true" />
              </RouterLink>
            </div>
          </div>
        </section>

        {/* ── Vendor call to action ────────────────────────────── */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
          <div className="rounded-sheet border border-line bg-green-soft px-5 py-8 text-ink sm:px-10 sm:py-12">
            <div className="relative flex flex-col items-start gap-6 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-extrabold sm:text-3xl">
                  Already selling on WhatsApp?
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2">
                  Give your catalogue one permanent link for your bio and your Status. Free during
                  launch — no listing fee, no commission, we never touch the payment.
                </p>
              </div>
              <RouterLink
                to="/login"
                reloadDocument
                className={cx(
                  "press inline-flex shrink-0 items-center gap-2 rounded-full bg-amber px-6 py-3.5",
                  "text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85",
                )}
              >
                Create your store
                <ArrowRightIcon className="size-4" />
              </RouterLink>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter browse={navigation} flush />
    </div>
  );
}
