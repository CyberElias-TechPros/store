import { Form, Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import {
  buildSearchHref,
  parseSearchFilters,
  type SearchLinkParams,
  type SortKey,
} from "~/modules/search/query";
import { effectiveSort, searchProducts } from "~/modules/search/service";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import { listCategoriesWithCounts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { cx } from "~/ui/cx";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  CloseIcon,
  SearchIcon,
  SlidersIcon,
} from "~/ui/components/icons";

const SORT_LABELS: Record<SortKey, string> = {
  relevance: "Best match",
  newest: "Newest first",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
};

/**
 * Field classes for the filter form.
 *
 * One definition rather than six: these inputs sit next to each other, so a
 * mismatch in height or radius is immediately visible. `appearance-none` on the
 * selects plus a hand-drawn chevron keeps them pill-shaped — the native control
 * would punch a rectangular arrow through the rounded corner.
 */
const field =
  "min-w-0 rounded-full border border-line bg-white px-4 py-2.5 text-sm text-ink outline-none " +
  "transition-colors focus:border-wa-deep";

const selectField = `${field} appearance-none pr-9`;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const filters = parseSearchFilters(new URL(request.url).searchParams);

  const [results, categories, cities] = await Promise.all([
    searchProducts(db, filters),
    listCategoriesWithCounts(db),
    listCitiesWithProducts(db),
  ]);

  return {
    // The sanitised FTS5 expression is server-side only — the browser gets the
    // primitives it needs to render the form and the pagination links.
    filters: {
      q: filters.q,
      category: filters.category,
      city: filters.city,
      inStockOnly: filters.inStockOnly,
      minPriceMinor: filters.minPriceMinor,
      maxPriceMinor: filters.maxPriceMinor,
      sort: effectiveSort(filters),
      page: filters.page,
    },
    results,
    categories,
    cities,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  // Search results are infinite, near-duplicate combinations of the catalogue.
  // Indexing them would compete with the product pages they list, so they are
  // followed but never indexed.
  const robots = { name: "robots", content: "noindex,follow" };
  if (!loaderData) return [{ title: `Search — ${BRAND_NAME}` }, robots];

  const { filters, results } = loaderData;
  // `hasQuery`, not `filters.q`: a query with nothing tokenisable ("!!!") runs
  // no text match at all and lists the catalogue, so calling it results for
  // that string would describe a page the shopper is not looking at.
  const title = results.hasQuery
    ? `${filters.q} — ${results.total} ${results.total === 1 ? "result" : "results"} | ${BRAND_NAME}`
    : `Browse products | ${BRAND_NAME}`;

  return [
    { title },
    {
      name: "description",
      content: results.hasQuery
        ? `${results.total} ${results.total === 1 ? "product" : "products"} matching “${filters.q}” from WhatsApp sellers across Nigeria.`
        : `Search products from verified WhatsApp sellers across Nigeria by category, city, price and availability.`,
    },
    robots,
  ];
};

export default function SearchPage() {
  const { filters, results, categories, cities } = useLoaderData<LoaderData>();

  const linkParams: SearchLinkParams = {
    q: filters.q || null,
    category: filters.category,
    city: filters.city,
    inStockOnly: filters.inStockOnly,
    minPriceMinor: filters.minPriceMinor,
    maxPriceMinor: filters.maxPriceMinor,
    sort: filters.sort,
  };
  const without = (patch: SearchLinkParams) => buildSearchHref({ ...linkParams, ...patch });

  const activeChips = [
    filters.q
      ? { key: "q", label: `“${filters.q}” ✕`, href: without({ q: null, sort: null }) }
      : null,
    filters.category
      ? {
          key: "category",
          label: `${categories.find((c) => c.slug === filters.category)?.name ?? filters.category} ✕`,
          href: without({ category: null }),
        }
      : null,
    filters.city
      ? { key: "city", label: `${filters.city} ✕`, href: without({ city: null }) }
      : null,
    filters.inStockOnly
      ? { key: "stock", label: "In stock ✕", href: without({ inStockOnly: false }) }
      : null,
    filters.minPriceMinor != null
      ? {
          key: "min",
          label: `From ₦${filters.minPriceMinor / 100} ✕`,
          href: without({ minPriceMinor: null }),
        }
      : null,
    filters.maxPriceMinor != null
      ? {
          key: "max",
          label: `Up to ₦${filters.maxPriceMinor / 100} ✕`,
          href: without({ maxPriceMinor: null }),
        }
      : null,
  ].filter((chip): chip is { key: string; label: string; href: string } => chip !== null);

  /**
   * Page window: the first two, the last two, and the current page with its
   * neighbours, with an ellipsis wherever the run breaks.
   *
   * A catalogue with 500 products is ~21 pages; rendering every page number
   * would overflow the row on a phone, and a bare "next" gives nobody a sense of
   * how much is left. Gaps are never adjacent, because a gap is only inserted
   * when the previous entry is not the number before this one.
   */
  const pageNumbers: Array<number | "gap"> = [];
  for (let page = 1; page <= results.pageCount; page += 1) {
    const nearEdge = page <= 2 || page > results.pageCount - 2;
    const nearCurrent = Math.abs(page - results.page) <= 1;
    if (!nearEdge && !nearCurrent) continue;
    const previous = pageNumbers[pageNumbers.length - 1];
    if (previous !== undefined && previous !== page - 1) pageNumbers.push("gap");
    pageNumbers.push(page);
  }

  const pagerLink =
    "press grid size-9 place-items-center rounded-full border border-line bg-white text-sm font-semibold text-ink transition-colors hover:border-ink/30";

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader initialQuery={filters.q} hideSearch />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
      >
        <div className="grid gap-8 lg:grid-cols-[16rem_1fr]">
          {/* ── Filters ────────────────────────────────────────
              A plain GET form: filtering works with JavaScript disabled, and the
              URL stays shareable — which is the entire point of a marketplace
              people discover through WhatsApp links. */}
          <aside>
            <Form
              method="get"
              action="/search"
              className="space-y-4 rounded-2xl border border-line bg-white p-5 shadow-card"
            >
              <h2 className="flex items-center gap-2 font-display text-base font-extrabold">
                <SlidersIcon className="size-4 text-wa-dark" />
                Filters
              </h2>

              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  name="q"
                  defaultValue={filters.q}
                  placeholder="Search handbags, phones, shoes…"
                  aria-label="Search products"
                  className={cx(field, "w-full pl-10")}
                />
              </div>

              <div className="relative">
                <select
                  name="category"
                  defaultValue={filters.category ?? ""}
                  aria-label="Category"
                  className={cx(selectField, "w-full")}
                >
                  <option value="">All categories</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.slug}>
                      {category.name} ({category.productCount})
                    </option>
                  ))}
                </select>
                <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-muted" />
              </div>

              <div className="relative">
                <select
                  name="city"
                  defaultValue={filters.city ?? ""}
                  aria-label="City"
                  className={cx(selectField, "w-full")}
                >
                  <option value="">All cities</option>
                  {cities.map((city) => (
                    <option key={city.slug} value={city.city}>
                      {city.city} ({city.productCount})
                    </option>
                  ))}
                </select>
                <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-muted" />
              </div>

              <div className="relative">
                <select
                  name="sort"
                  defaultValue={filters.sort}
                  aria-label="Sort by"
                  className={cx(selectField, "w-full")}
                >
                  {(Object.keys(SORT_LABELS) as SortKey[]).map((sort) => (
                    <option key={sort} value={sort}>
                      {SORT_LABELS[sort]}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-muted" />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-soft">
                <input
                  type="checkbox"
                  name="in_stock"
                  value="1"
                  defaultChecked={filters.inStockOnly}
                  className="size-4 accent-[#128c7e]"
                />
                In stock only
              </label>

              <div className="flex items-center gap-2 text-sm text-ink-muted">
                <span aria-hidden="true">₦</span>
                <input
                  type="number"
                  name="min"
                  min={0}
                  step={100}
                  inputMode="numeric"
                  placeholder="Min"
                  aria-label="Minimum price"
                  defaultValue={filters.minPriceMinor != null ? filters.minPriceMinor / 100 : ""}
                  className={cx(field, "w-full px-3")}
                />
                <span aria-hidden="true">–</span>
                <input
                  type="number"
                  name="max"
                  min={0}
                  step={100}
                  inputMode="numeric"
                  placeholder="Max"
                  aria-label="Maximum price"
                  defaultValue={filters.maxPriceMinor != null ? filters.maxPriceMinor / 100 : ""}
                  className={cx(field, "w-full px-3")}
                />
              </div>

              <button
                type="submit"
                className="press w-full rounded-full bg-ink py-2.5 text-sm font-bold text-paper transition-colors hover:bg-ink-soft"
              >
                Search
              </button>

              {activeChips.length > 0 ? (
                <RouterLink
                  to="/search"
                  className="block text-center text-xs font-semibold text-wa-dark underline-offset-4 hover:underline"
                >
                  Clear all filters
                </RouterLink>
              ) : null}
            </Form>
          </aside>

          {/* ── Results ──────────────────────────────────────── */}
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              {results.hasQuery ? `Results for “${filters.q}”` : "Browse products"}
            </h1>
            <p className="tabular mt-2 text-sm text-ink-muted">
              {results.total} {results.total === 1 ? "product" : "products"}
              {filters.city ? ` in ${filters.city}` : ""}
              {filters.inStockOnly ? " in stock" : ""}
              {" · "}
              {SORT_LABELS[filters.sort]}
            </p>

            {activeChips.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {activeChips.map((chip) => (
                  <RouterLink
                    key={chip.key}
                    to={chip.href}
                    className="press inline-flex items-center gap-1.5 rounded-full border border-wa-deep/30 bg-wa/10 px-3 py-1.5 text-xs font-semibold text-wa-dark hover:bg-wa/20"
                  >
                    {chip.label.replace(" ✕", "")}
                    <CloseIcon className="size-3" />
                  </RouterLink>
                ))}
              </div>
            ) : null}

            {results.items.length === 0 ? (
              <div className="mt-8">
                <EmptyState
                  title="Nothing matched"
                  description={
                    activeChips.length > 0
                      ? "Try removing a filter, or search for something broader."
                      : "No products have been published yet. Check back soon."
                  }
                  icon={<SearchIcon className="size-7" />}
                  action={
                    activeChips.length > 0 ? (
                      <RouterLink
                        to="/search"
                        className="press rounded-full border border-line bg-white px-5 py-2.5 text-sm font-semibold text-ink hover:border-ink/30"
                      >
                        Clear all filters
                      </RouterLink>
                    ) : (
                      <RouterLink
                        to="/"
                        className="press inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-soft"
                      >
                        Browse the marketplace
                      </RouterLink>
                    )
                  }
                />
              </div>
            ) : (
              <>
                <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
                  {results.items.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>

                {results.pageCount > 1 ? (
                  <nav aria-label="Pagination" className="mt-10 flex flex-col items-center gap-3">
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      {results.page > 1 ? (
                        <RouterLink
                          to={without({ page: results.page - 1 })}
                          aria-label="Previous page"
                          className={pagerLink}
                        >
                          <ArrowLeftIcon className="size-4" />
                        </RouterLink>
                      ) : null}

                      {pageNumbers.map((entry, index) =>
                        entry === "gap" ? (
                          <span
                            key={`gap-${index}`}
                            className="px-1 text-sm text-ink-muted"
                            aria-hidden="true"
                          >
                            …
                          </span>
                        ) : (
                          <RouterLink
                            key={entry}
                            to={without({ page: entry })}
                            aria-current={entry === results.page ? "page" : undefined}
                            className={cx(
                              pagerLink,
                              entry === results.page &&
                                "border-ink bg-ink text-paper hover:border-ink",
                            )}
                          >
                            <span className="tabular">{entry}</span>
                          </RouterLink>
                        ),
                      )}

                      {results.page < results.pageCount ? (
                        <RouterLink
                          to={without({ page: results.page + 1 })}
                          aria-label="Next page"
                          className={pagerLink}
                        >
                          <ArrowRightIcon className="size-4" />
                        </RouterLink>
                      ) : null}
                    </div>

                    <p className="tabular text-xs text-ink-muted">
                      Page {results.page} of {results.pageCount}
                    </p>
                  </nav>
                ) : null}
              </>
            )}
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
