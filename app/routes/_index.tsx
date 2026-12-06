import { useState } from "react";
import { Link as RouterLink, useLoaderData, useLocation } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import { BUYER_STEPS, STATUS_VS_STORE, VENDOR_STEPS } from "~/modules/content/platform";
import { siteMeta } from "~/modules/seo/meta";
import { parseSearchFilters } from "~/modules/search/query";
import { searchProducts } from "~/modules/search/service";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import {
  getMarketplaceStats,
  listCategoriesWithCounts,
  listCities,
  listPublishedProductsPage,
} from "~/modules/storefront/service";
import { CATEGORY_GROUPS, kindCopy } from "~/modules/listings/kinds";
import { buildSearchHref } from "~/modules/search/query";
import { cx } from "~/ui/cx";
import { EmptyState } from "~/ui/components/EmptyState";
import { ChatCard } from "~/ui/components/ChatCard";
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

  const [categoryRows, cityRows, cityPages, browsePage, searchPage, stats] = await Promise.all([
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
          page: requestedPage,
          pageSize: 24,
        }),
    filters.fts ? searchProducts(db, filters) : Promise.resolve(null),
    // Totals are the unfiltered truth about the marketplace; the hero shows them
    // even while a shopper is looking at a filtered grid.
    getMarketplaceStats(db),
  ]);

  const products = searchPage ? searchPage.items : (browsePage?.items ?? []);

  return {
    categories: categoryRows,
    cities: cityRows,
    cityPages,
    products,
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
    stats,
    q,
    city,
    origin: url.origin,
  };
}

type ShelfProduct = LoaderData["products"][number];

/**
 * The shelf, with a way to see the rest of it.
 *
 * Previously the homepage rendered `products` and stopped. The loader fetched
 * 24 rows and there was no page parameter, so everything from the 25th listing
 * onward existed on the site but could not be reached from the front door —
 * a marketplace that looks deceptively small. It also meant `/` and `/search`
 * disagreed about how much stock there is.
 *
 * Paging is a `?page=N` link, so it works with JavaScript still downloading,
 * for a crawler, and on a connection where the bundle never arrives. When
 * JavaScript *is* there, the click appends instead: the shelf already on screen
 * stays, the new rows land under it, and the scroll position does not move.
 * Paging a browse surface by replacing the page is a search-results idiom —
 * a shopper scrolling a market expects to keep what they have seen.
 *
 * `startIndex` keeps the first-row treatment honest across pages: the first
 * four cards of page 1 are the ones above the fold, and after that nothing is
 * above the fold, so nothing after them needs eager loading.
 */
function ProductShelf({
  products,
  page,
}: {
  products: ShelfProduct[];
  page: LoaderData["browsePage"];
}) {
  const location = useLocation();
  const [appended, setAppended] = useState<{ items: ShelfProduct[]; page: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // A new filter (or a browser Back) must not leave the last query's appended
  // rows bolted onto this one's shelf. Reset during render rather than in an
  // effect: an effect runs after the paint, so one frame would show page 1's
  // header above page 2's grid — and React's lint rule is right that a
  // setState in an effect cascades a second render for no benefit.
  const key = location.search;
  const [appendedFor, setAppendedFor] = useState(key);
  if (appendedFor !== key) {
    setAppendedFor(key);
    setAppended(null);
    setFailed(false);
  }

  if (!page) {
    // Search results: the FTS pager on /search owns that job, and the homepage
    // only ever shows its first page.
    return (
      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
        {products.map((product, index) => (
          <ChatCard key={product.id} product={product} index={index} />
        ))}
      </div>
    );
  }

  const items = [...products, ...(appended?.items ?? [])];
  const shownPage = appended?.page ?? page.page;
  const hasMore = shownPage < page.pageCount;
  // Every page link is built from the same query, so the shelf keeps whatever
  // filters put the shopper here. Page 1 drops the parameter rather than
  // leaving a `?page=1` behind, so the way back to the front of the shelf is
  // the plain URL.
  const hrefFor = (target: number) => {
    const params = new URLSearchParams(location.search);
    if (target <= 1) params.delete("page");
    else params.set("page", String(target));
    const query = params.toString();
    return query ? `?${query}` : location.pathname;
  };
  const nextHref = hrefFor(shownPage + 1);

  async function showMore() {
    setLoading(true);
    setFailed(false);
    try {
      const next = shownPage + 1;
      const url = new URL(window.location.href);
      url.searchParams.set("page", String(next));
      // The loader is the same function that renders the page, so this returns
      // only the new rows — no bespoke endpoint, no second source of truth.
      const res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { products?: ShelfProduct[] };
      setAppended((prev) => ({
        items: [...(prev?.items ?? []), ...(data.products ?? [])],
        page: next,
      }));
    } catch {
      // The link still works: say so rather than silently doing nothing.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
        {items.map((product, index) => (
          <ChatCard key={product.id} product={product} index={index} />
        ))}
        {loading ? <ShelfSkeleton count={4} /> : null}
      </div>

      <div className="mt-8 flex flex-col items-center gap-3">
        {hasMore ? (
          <a
            href={nextHref}
            onClick={(event) => {
              // Modifier-clicks keep their meaning: open the next page in a new
              // tab, or download it. Only a plain left click appends.
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              if (!loading) void showMore();
            }}
            className="press inline-flex items-center gap-2 rounded-full border border-line bg-card px-6 py-3 text-sm font-bold text-ink shadow-card transition-colors hover:border-ink/30"
          >
            {loading ? "Loading…" : `Show more listings`}
            <span className="tabular text-xs font-semibold text-ink-muted">
              {items.length} of {page.total}
            </span>
          </a>
        ) : null}

        <ShelfFooter
          shown={items.length}
          shownPage={shownPage}
          total={page.total}
          pageCount={page.pageCount}
          backHref={hrefFor(1)}
          filtersHref={`/search${location.search}`}
          failedHref={failed ? nextHref : null}
        />
      </div>
    </>
  );
}

/**
 * Where the shelf ends: how much of it is behind you, the way back to its
 * front, and the way out to the real pager.
 *
 * Split out of `ProductShelf` because this is the part that used to be
 * conditional in a way nobody noticed: a page reached from a shared link, a
 * refresh or a crawler has no append state, so page 2 of a 39-item shelf
 * rendered fifteen listings and then simply stopped — no way back, no way on,
 * and no way to reach the other twenty-four. It is plain markup with no hooks,
 * which means the dead-end case can be asserted directly.
 */
export function ShelfFooter({
  shown,
  shownPage,
  total,
  pageCount,
  backHref,
  filtersHref,
  failedHref,
  FiltersLink = ShelfFiltersLink,
}: {
  shown: number;
  shownPage: number;
  total: number;
  pageCount: number;
  backHref: string;
  filtersHref: string;
  /** Set only when an append failed, so the message never lies. */
  failedHref: string | null;
  /** Defaults to the router link; a test swaps in a plain anchor. */
  FiltersLink?: (props: { to: string }) => React.ReactElement;
}) {
  return (
    <>
      {/* On page 1 the grid itself is the answer, so this says nothing. Past it,
          the count and the way back. A separate "that is all" message was here
          and was unreachable: the shelf holds 24 rows a page, so the only state
          that could trigger it was a single page of 24 or fewer. */}
      {shownPage > 1 ? (
        <p className="text-xs font-semibold text-ink-muted">
          Showing {shown} of {total} listings · page {shownPage} of {pageCount}
          {" — "}
          <a href={backHref} className="font-bold text-green underline">
            Back to the top of the shelf
          </a>
        </p>
      ) : null}

      {failedHref ? (
        <p className="max-w-sm text-center text-xs text-ink-2">
          Could not load the next page here.{" "}
          <a href={failedHref} className="font-bold text-green underline">
            Open it directly
          </a>
          .
        </p>
      ) : null}

      {/* Unconditional: the shelf that most needs a way onward is the last one,
          which is exactly where the old condition hid it. */}
      <FiltersLink to={filtersHref} />
    </>
  );
}

/**
 * Sits behind a name so the footer can be rendered outside a router. The
 * assertion that matters is that this link is present at all; a `<Link>` needs
 * router context and would make the dead-end case untestable.
 */
function ShelfFiltersLink({ to }: { to: string }) {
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

/**
 * Grey cards in the shape of the real ones while more stock loads.
 *
 * `ChatCard` fixes its photo box at 4:3 and its text block at two lines, so a
 * skeleton built to the same shape means nothing moves when the data lands.
 * A spinner in the same space would be smaller, cheaper and worse: it says
 * "waiting", where these say "four more listings are on their way".
 */
function ShelfSkeleton({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={`skeleton-${i}`}
          aria-hidden="true"
          className="flex animate-pulse flex-col overflow-hidden rounded-card border border-line bg-card"
        >
          <div className="aspect-4/3 bg-paper-dim" />
          <div className="flex flex-col gap-2 p-3.5">
            <div className="h-3 w-4/5 rounded bg-paper-dim" />
            <div className="h-3 w-2/5 rounded bg-paper-dim" />
          </div>
          <div className="mx-3.5 mb-3.5 h-8 rounded-full bg-paper-dim" />
        </div>
      ))}
    </>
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

/** The comparison every vendor has to be shown once, in numbers they recognise. */
export default function Home() {
  const {
    categories,
    cities,
    cityPages,
    products,
    resultTotal,
    stats,
    q,
    city,
    navigation,
    browsePage,
  } = useLoaderData<LoaderData>();

  // A zero next to real counts reads as broken software; see the stat row below.
  const hasChats = stats.waClicks > 0;
  const filtered = Boolean(q || city);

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

          {/* One column on purpose. The hero has one job — say what this is and
              put a search box under it — and the phone demo that used to sit
              beside it needed a page of context to mean anything, so it moved
              to /how-it-works (page-cro: one job per screen). */}
          <div className="relative mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:py-20">
            <div className="fade-up">
              <p className="tabular inline-flex items-center gap-2 rounded-full border border-wa/40 bg-wa/12 px-3.5 py-1.5 text-xs font-bold text-wa">
                <span
                  className="ring-presence size-1.5 shrink-0 rounded-full bg-wa"
                  aria-hidden="true"
                />
                {stats.publishedProducts.toLocaleString("en-NG")} items live right now
              </p>

              {/* The headline is the pitch in the vendor's own words, not ours:
                  everyone who sells on WhatsApp already knows the 24-hour
                  problem. Five seconds to understand what this is (page-cro). */}
              <h1 className="mt-6 font-display text-[2.6rem] leading-[0.95] font-extrabold tracking-tight min-[400px]:text-5xl sm:text-6xl lg:text-7xl">
                Your Status disappears
                <span className="block">in 24 hours.</span>
                <span className="block text-wa">Your shop shouldn&apos;t.</span>
              </h1>

              <p className="mt-6 max-w-xl text-lg leading-relaxed text-paper/75">
                {BRAND_NAME} gives every WhatsApp vendor a permanent, searchable store. Checkout is
                still the chat you already have.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {/* Amber, not wa-green: this scrolls to the shelves. The
                    reserved green is kept for the one thing it means — the
                    bubble that opens a chat. */}
                <a
                  href="#marketplace"
                  className="press inline-flex items-center gap-2 rounded-full bg-amber px-6 py-3.5 text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85"
                >
                  Browse the market
                  <ArrowRightIcon className="size-4" aria-hidden="true" />
                </a>
                {/* Amber-bordered, never wa-green: this navigates to a sign-in
                    form, and the reserved green may only mean "opens a chat". */}
                <RouterLink
                  to="/login"
                  className="press inline-flex items-center gap-2 rounded-full border border-paper/25 px-6 py-3.5 text-sm font-bold text-paper transition-colors hover:border-amber hover:text-amber"
                >
                  <StoreIcon className="size-4" aria-hidden="true" />
                  Open your store — free
                </RouterLink>
                {/* The third exit is for the person who is not sold yet: the
                    explainer, with the example sale and the boundaries. */}
                <RouterLink
                  to="/how-it-works"
                  className="press inline-flex items-center gap-2 rounded-full px-3 py-3.5 text-sm font-semibold text-paper/75 underline-offset-4 transition-colors hover:text-wa hover:underline"
                >
                  How it works
                  <ArrowRightIcon className="size-4" aria-hidden="true" />
                </RouterLink>
              </div>

              <div className="mt-8 max-w-2xl">
                <SearchForm
                  size="large"
                  cities={cities}
                  initialQuery={q}
                  initialCity={city}
                  autoFocus
                />
              </div>

              {/* Real counters, never marketing numbers: a shopper who catches
                  one invented figure stops believing all of them. */}
              <dl
                className={cx(
                  "mt-10 grid max-w-lg grid-cols-1 gap-5 border-t border-paper/15 pt-6",
                  "min-[400px]:gap-6",
                  // Two columns until there is a third number worth showing, so
                  // the row never has a hole in it.
                  hasChats ? "min-[400px]:grid-cols-3" : "min-[400px]:grid-cols-2",
                )}
              >
                {[
                  { label: "Items listed", value: stats.publishedProducts.toLocaleString("en-NG") },
                  { label: "Stores open", value: stats.publishedStores.toLocaleString("en-NG") },
                  // Hidden at zero rather than shown as 0. "42 listed, 6 stores
                  // open, 0 chats" reads as broken software; two honest numbers
                  // read as a young market. `enquiries` counts real redirects,
                  // so the moment anyone taps through it appears on its own.
                  ...(hasChats
                    ? [{ label: "Chats started", value: stats.waClicks.toLocaleString("en-NG") }]
                    : []),
                ].map((entry) => (
                  <div key={entry.label}>
                    <dt className="text-xs font-semibold tracking-[0.1em] text-paper/60 uppercase">
                      {entry.label}
                    </dt>
                    <dd className="tabular mt-1 font-display text-2xl font-extrabold text-wa sm:text-3xl">
                      {entry.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* ── The market, by section ───────────────────────────── */}
        {/* Six doors, not forty-eight chips: a shopper decides "car", "flat" or
            "plumber" before they decide a category, and a vendor who sells a
            service needs to see on the first screen that this market is for
            them too. Every tile is real: the counts are live, and a section
            with nothing in it says so and asks for the first listing instead
            of pretending. `aria-label="Browse the market"` is pinned by
            launch-bash §18 as the proof the homepage is not a dead end. */}
        {!filtered ? (
          <nav aria-label="Browse the market" className="mx-auto max-w-7xl px-4 pt-12 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] text-green uppercase">
                  Browse the market
                </p>
                <h2 className="mt-2 font-display text-2xl font-extrabold sm:text-3xl">
                  Things to buy, places to live, people to hire — and work to do.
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
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-green underline-offset-4 hover:underline"
            >
              <SearchIcon className="size-4" />
              Search with filters
            </RouterLink>
          </div>

          {cityPages.length > 0 ? (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1 text-xs font-semibold tracking-[0.1em] text-ink-muted uppercase">
                <MapPinIcon className="size-3.5" />
                By city
              </span>
              {cityPages.slice(0, 12).map((place) => (
                <RouterLink
                  key={place.slug}
                  to={`/city/${place.slug}`}
                  className="rounded-full bg-paper-dim px-3 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:bg-line"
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
            <ProductShelf products={products} page={browsePage} />
          )}
        </section>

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
          <div className="relative overflow-hidden rounded-sheet bg-ink px-5 py-8 text-paper sm:px-10 sm:py-12">
            <div className="grain-light absolute inset-0 opacity-40" aria-hidden="true" />
            <div
              className="glow-wa absolute -right-24 -bottom-24 size-72 rounded-full opacity-20 blur-3xl"
              aria-hidden="true"
            />
            <div className="relative flex flex-col items-start gap-6 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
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

      <SiteFooter browse={navigation} />
    </div>
  );
}
