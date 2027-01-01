import { Form, Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { recordSearch, shouldRecordSearch } from "~/modules/analytics/search-log";
import { BRAND_NAME } from "~/lib/brand";
import {
  buildSearchHref,
  parseSearchFilters,
  type SearchLinkParams,
  type SortKey,
} from "~/modules/search/query";
import { effectiveSort, searchProducts } from "~/modules/search/service";
import { hiddenStoreIds } from "~/modules/enquiries/hidden-stores";
import { getUserForSession, parseSessionCookie } from "~/modules/auth/session";
import type { PublicProductSummary } from "~/modules/storefront/service";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import { listCategoriesWithCounts } from "~/modules/storefront/service";
import { allConditionOptions, groupBySlug, groupCategories } from "~/modules/listings/kinds";
import { EmptyState } from "~/ui/components/EmptyState";
import { ChatCard } from "~/ui/components/ChatCard";
import { SaveSearchButton } from "~/ui/components/SaveSearchButton";
import { readFlag } from "~/modules/platform/flags";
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
  distance: "Nearest first",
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
  "box-border min-w-0 max-w-full rounded-full border border-line bg-card px-4 py-2.5 text-sm text-ink outline-none " +
  "transition-colors focus:border-green-deep focus-visible:outline-2";

const selectField = `${field} appearance-none pr-9`;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env, ctx } = context.get(cloudflareContext);
  const db = getDb(env);
  const filters = parseSearchFilters(new URL(request.url).searchParams);
  // The buyer's own hidden stores (#22). Read only for a signed-in visitor:
  // an anonymous search has nothing to hide from.
  const sessionToken = parseSessionCookie(request.headers.get("Cookie"));
  const sessionUser = sessionToken ? await getUserForSession(db, sessionToken) : null;
  const hiddenIds = await hiddenStoreIds(db, sessionUser?.id ?? null);

  const [results, categories, cities, dealsOn] = await Promise.all([
    searchProducts(db, filters, hiddenIds),
    listCategoriesWithCounts(db),
    listCitiesWithProducts(db),
    readFlag(db, "deals_shelf"),
  ]);

  // The search-zero log, written after the response on the platform's clock.
  // `waitUntil` is what makes a fire-and-forget write safe in a Worker: the
  // request is allowed to finish without waiting for D1, and the write is not
  // cancelled when it does. Logging can never slow or break the results page.
  if (shouldRecordSearch({ term: filters.q, page: filters.page })) {
    ctx.waitUntil(recordSearch(db, { term: filters.q, resultCount: results.total }));
  }

  return {
    // The sanitised FTS5 expression is server-side only — the browser gets the
    // primitives it needs to render the form and the pagination links.
    filters: {
      q: filters.q,
      category: filters.category,
      group: filters.group,
      city: filters.city,
      inStockOnly: filters.inStockOnly,
      minPriceMinor: filters.minPriceMinor,
      maxPriceMinor: filters.maxPriceMinor,
      condition: filters.condition,
      payOnDeliveryOnly: filters.payOnDeliveryOnly,
      // The control is hidden when the switch is off, but the *value* is still
      // passed through so a saved link keeps its filter rather than silently
      // widening when an operator flips the shelf off and back on.
      dealsOnly: filters.dealsOnly && dealsOn,
      dealsControl: dealsOn,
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
    : filters.group
      ? `Browse ${groupBySlug(filters.group).name} | ${BRAND_NAME}`
      : `Browse the market | ${BRAND_NAME}`;

  return [
    { title },
    {
      name: "description",
      content: results.hasQuery
        ? `${results.total} ${results.total === 1 ? "listing" : "listings"} matching “${filters.q}” from WhatsApp sellers around the world.`
        : `Search products, vehicles, property, services and jobs from WhatsApp sellers around the world by category, city, price and availability.`,
    },
    robots,
  ];
};

/**
 * The filter form, rendered twice: once inside the mobile `<details>` and once
 * in the desktop rail. Two copies of the markup would drift, so it is one
 * component — and there are no `id` attributes inside it, so having both in the
 * DOM at once cannot produce duplicate ids for a label to point at.
 */
function FilterForm() {
  const { filters, categories, cities } = useLoaderData<LoaderData>();
  // Every condition any listing kind offers, deduplicated by value. A search
  // spans kinds, so the picker cannot be one kind's list — a buyer filtering
  // "used" wants the used phones and the tokunbo cars together.
  const conditionOptions = allConditionOptions();
  // "Has any filter" is the only thing this form needs to know about the chip
  // list, and deriving it here avoids dragging the page's href builders in.
  const hasAnyFilter = Boolean(
    filters.q ||
    filters.category ||
    filters.group ||
    filters.city ||
    filters.inStockOnly ||
    filters.minPriceMinor !== null ||
    filters.maxPriceMinor !== null ||
    filters.condition !== null ||
    filters.payOnDeliveryOnly,
  );

  return (
    <Form
      method="get"
      action="/search"
      className="grid grid-cols-1 gap-4 rounded-card border border-line bg-card p-4 shadow-card sm:grid-cols-2 sm:p-5 lg:grid-cols-1"
    >
      <h2 className="flex items-center gap-2 font-display text-base font-extrabold sm:col-span-2 lg:col-span-1">
        <SlidersIcon className="size-4 text-green" />
        Filters
      </h2>

      <div className="relative sm:col-span-2 lg:col-span-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="search"
          name="q"
          defaultValue={filters.q}
          placeholder="Search products and services…"
          aria-label="Search products"
          className={cx(field, "w-full pl-10")}
        />
      </div>

      {filters.group ? <input type="hidden" name="group" value={filters.group} /> : null}
      <div className="relative">
        <select
          name="category"
          defaultValue={filters.category ?? ""}
          aria-label="Category"
          className={cx(selectField, "w-full")}
        >
          <option value="">
            {filters.group ? `All of ${groupBySlug(filters.group).name}` : "All categories"}
          </option>
          {/* Grouped the way the market is: Shop, Vehicles, Property,
                Services, Digital, Jobs — a plain <optgroup>, so the
                picker works before JavaScript and in every browser. */}
          {groupCategories(
            filters.group ? categories.filter((c) => c.groupSlug === filters.group) : categories,
          ).map(({ group, categories: members }) => (
            <optgroup key={group.slug} label={group.name}>
              {members.map((category) => (
                <option key={category.id} value={category.slug}>
                  {category.name} ({category.productCount})
                </option>
              ))}
            </optgroup>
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
          name="condition"
          defaultValue={filters.condition ?? ""}
          aria-label="Condition"
          className={cx(selectField, "w-full")}
        >
          <option value="">Any condition</option>
          {conditionOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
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

      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-2">
        <input
          type="checkbox"
          name="in_stock"
          value="1"
          defaultChecked={filters.inStockOnly}
          className="size-4 accent-green-deep"
        />
        Available only
      </label>

      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-2">
        <input
          type="checkbox"
          name="pay_on_delivery"
          value="1"
          defaultChecked={filters.payOnDeliveryOnly}
          className="size-4 accent-green-deep"
        />
        Pay on delivery
      </label>

      {filters.dealsControl ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-2">
          <input
            type="checkbox"
            name="deals"
            value="1"
            defaultChecked={filters.dealsOnly}
            className="size-4 accent-green-deep"
          />
          On sale
        </label>
      ) : null}

      <div className="flex min-w-0 items-center gap-2 text-sm text-ink-muted">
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
        className="press min-h-11 w-full rounded-full bg-ink py-2.5 text-sm font-bold text-paper transition-colors hover:bg-ink-2 sm:col-span-2 lg:col-span-1"
      >
        Search
      </button>

      {hasAnyFilter ? (
        <RouterLink
          to="/search"
          className="block text-center text-xs font-semibold text-green underline-offset-4 hover:underline sm:col-span-2 lg:col-span-1"
        >
          Clear all filters
        </RouterLink>
      ) : null}
    </Form>
  );
}

export default function SearchPage() {
  const { filters, results, categories, cities } = useLoaderData<LoaderData>();

  const linkParams: SearchLinkParams = {
    q: filters.q || null,
    category: filters.category,
    group: filters.group,
    city: filters.city,
    inStockOnly: filters.inStockOnly,
    minPriceMinor: filters.minPriceMinor,
    maxPriceMinor: filters.maxPriceMinor,
    condition: filters.condition,
    payOnDeliveryOnly: filters.payOnDeliveryOnly,
    dealsOnly: filters.dealsOnly,
    sort: filters.sort,
  };
  const without = (patch: SearchLinkParams) => buildSearchHref({ ...linkParams, ...patch });

  // The current search as a parameter string, for the save button. Built from
  // the same link params the chips use, so what the buyer saves is exactly what
  // they are looking at.
  const searchParams = new URLSearchParams(buildSearchHref(linkParams).split("?")[1] ?? "");

  const activeChips = [
    filters.q
      ? { key: "q", label: `“${filters.q}” ✕`, href: without({ q: null, sort: null }) }
      : null,
    filters.group
      ? {
          key: "group",
          label: `${groupBySlug(filters.group).name} ✕`,
          href: without({ group: null }),
        }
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
    filters.condition
      ? {
          key: "condition",
          // The label, not the stored slug: a chip reading "used_good ✕" is a
          // database value leaking into the interface.
          label: `${
            allConditionOptions().find((option) => option.value === filters.condition)?.label ??
            filters.condition
          } ✕`,
          href: without({ condition: null }),
        }
      : null,
    filters.inStockOnly
      ? { key: "stock", label: "Available ✕", href: without({ inStockOnly: false }) }
      : null,
    filters.payOnDeliveryOnly
      ? {
          key: "pay_on_delivery",
          label: "Pay on delivery ✕",
          href: without({ payOnDeliveryOnly: false }),
        }
      : null,
    filters.dealsOnly
      ? { key: "deals", label: "On sale ✕", href: without({ dealsOnly: false }) }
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
    "press grid size-9 place-items-center rounded-full border border-line bg-card text-sm font-semibold text-ink transition-colors hover:border-ink/30";

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader initialQuery={filters.q} hideSearch />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 text-ink py-8 sm:px-6"
      >
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[16rem_minmax(0,1fr)]">
          {/* ── Filters ────────────────────────────────────────
            A plain GET form: filtering works with JavaScript disabled, and the
            URL stays shareable — which is the entire point of a marketplace
            people discover through WhatsApp links. */}
          {/*
          Phones see the goods first, not the form.

          This used to be an always-open card stacked above the results, so a
          shopper arriving from a WhatsApp link scrolled past six controls
          before reaching a single item — on a page whose whole job is showing
          items. Below `lg` the rail is now a collapsed `<details>`; on a
          desktop it is unchanged.

          `<details>` rather than a scripted sheet on purpose: it opens with
          JavaScript disabled, the form inside it still submits, and it needs
          no focus trap to be correct. The results column carries `order-first`
          so the *visual* order flips while tab and heading order stay as
          written.
        */}
          <aside id="search-filters" className="order-last scroll-mt-24 lg:order-none">
            {/*
            ONE form, not two.

            An earlier version of this change rendered `FilterForm` twice —
            once inside the mobile `<details>`, once in the desktop rail — with
            a `hidden` wrapper on each. That duplicates every control in the
            accessibility tree: two search boxes with the same accessible name,
            two category selects, and a browser test that quite correctly
            refused to guess which "Search products" it was meant to fill. It
            also put the hidden copy in the tab order on some browsers.

            So: one `<details>` that is *forced open* from `lg` up. `display:
            contents` on the wrapper keeps `<summary>` from adding a box to the
            desktop layout, and the summary itself is `lg:hidden`. `open={true}`
            is the server-rendered value; `onToggle` is deliberately absent, so
            a person's choice on mobile is never overridden — on a desktop the
            summary is invisible and unreachable anyway.
          */}
            <details open className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 rounded-card border border-line bg-card px-4 py-3.5 text-sm font-bold shadow-card [&::-webkit-details-marker]:hidden lg:hidden">
                <SlidersIcon className="size-4 shrink-0 text-green" />
                Filters &amp; sort
                <ChevronDownIcon className="ml-auto size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-3 lg:mt-0">
                <FilterForm />
              </div>
            </details>
          </aside>

          {/* ── Results ──────────────────────────────────────── */}
          <div className="order-first min-w-0 lg:order-none">
            <div className="rounded-card border border-line bg-green-soft p-4 sm:p-6">
              <p className="mb-2 text-xs font-bold tracking-[0.14em] text-green uppercase">
                Explore the marketplace
              </p>
              <h1 className="font-market-display text-3xl font-normal tracking-tight break-words sm:text-4xl">
                {results.hasQuery
                  ? `Results for “${filters.q}”`
                  : filters.group
                    ? groupBySlug(filters.group).name
                    : "Browse the market"}
              </h1>
              <p className="tabular mt-2 text-sm text-ink-2">
                {results.total} {results.total === 1 ? "listing" : "listings"}
                {filters.city ? ` in ${filters.city}` : ""}
                {filters.inStockOnly ? " in stock" : ""}
                {" · "}
                {SORT_LABELS[filters.sort]}
              </p>
              <a
                href="#search-filters"
                className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-card px-4 text-sm font-semibold text-green lg:hidden"
              >
                <SlidersIcon className="size-4" aria-hidden="true" /> Jump to search filters
              </a>

              {/* Save the search as the buyer is looking at it. The params are
                  the URL's own, so every filter they set is included — and a
                  buyer who found nothing can come back to it later. */}
              <SaveSearchButton search={searchParams.toString()} />
            </div>

            {activeChips.length > 0 ? (
              <div className="mt-4">
                {/* Filter state is shown three ways at once — the sidebar
                  controls, these chips, and the result count — because a short
                  shelf with no visible reason reads as a broken page. Each chip
                  is its own removal link, so undoing one filter never costs a
                  trip back to the form. */}
                <div className="flex flex-wrap gap-2">
                  {activeChips.map((chip) => (
                    <RouterLink
                      key={chip.key}
                      to={chip.href}
                      className="press inline-flex items-center gap-1.5 rounded-full bg-green-soft px-3 py-1.5 text-xs font-bold text-green underline-offset-2 transition-colors hover:bg-green hover:text-paper"
                    >
                      {chip.label.replace(" ✕", "")}
                      <CloseIcon className="size-3" aria-hidden="true" />
                      <span className="sr-only">— remove this filter</span>
                    </RouterLink>
                  ))}
                  <RouterLink
                    to="/search"
                    className="press inline-flex items-center rounded-full border border-line px-3 py-1.5 text-xs font-bold text-ink-2 transition-colors hover:border-clay-deep hover:text-clay-deep"
                  >
                    Clear all
                  </RouterLink>
                </div>
                <p className="mt-2 text-xs text-ink-muted">
                  Active filters travel in the URL — copy the address bar to send this exact shelf
                  to somebody on WhatsApp.
                </p>
              </div>
            ) : null}

            {results.items.length === 0 ? (
              <div className="mt-8">
                <EmptyState
                  title="Nothing matched"
                  description={
                    activeChips.length > 0
                      ? "Try removing a filter, or search for something broader."
                      : "Nothing has been published yet. Check back soon."
                  }
                  icon={<SearchIcon className="size-7" />}
                  /* Real destinations, from data the loader already fetched —
                   no extra query, and every one of them is guaranteed to have
                   stock behind it. The city filter is dropped from the
                   category links on purpose: a shopper who found nothing in
                   Kano is better served seeing the category nationally than
                   the same empty page in another city. */
                  suggestions={[
                    ...(filters.q
                      ? [{ label: "Clear the search word", to: without({ q: null }) }]
                      : []),
                    ...categories
                      .filter((c) => c.productCount > 0)
                      .slice(0, 4)
                      .map((c) => ({
                        label: c.name,
                        to: `/category/${c.slug}`,
                        meta: String(c.productCount),
                      })),
                    ...cities.slice(0, 3).map((c) => ({
                      label: c.city,
                      to: `/city/${c.slug}`,
                      meta: String(c.productCount),
                    })),
                  ].slice(0, 6)}
                  action={
                    activeChips.length > 0 ? (
                      <RouterLink
                        to="/search"
                        className="press rounded-full border border-line bg-card px-5 py-2.5 text-sm font-bold text-ink hover:border-ink/30"
                      >
                        Clear all filters
                      </RouterLink>
                    ) : (
                      <RouterLink
                        to="/"
                        className="press inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-2"
                      >
                        Browse the marketplace
                      </RouterLink>
                    )
                  }
                />
              </div>
            ) : (
              <>
                {/* Sponsored rows above the organic results (#38). They are
                  fetched separately and rendered here rather than merged into
                  `results.items`, because a sponsored row is not a search result
                  and the label has to travel with it. */}
                {results.sponsored.length > 0 ? (
                  <div className="mt-6">
                    {/* The label is not configurable and not styled away. An
                        unlabelled paid placement is the same offence as an
                        invented claim, from the other direction: the buyer
                        believes the ranking is editorial when it was bought. */}
                    <p className="mb-2 text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
                      Sponsored
                    </p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
                      {results.sponsored.map((row, index) => (
                        <SponsoredCard key={row.id} row={row} index={index} />
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
                  {results.items.map((product, index) => (
                    <ChatCard key={product.id} product={product} index={index} />
                  ))}
                </div>

                {/* Not quite it? A thin shelf is the classic silent dead end:
                  three results, no explanation, no way onward. Offer the
                  loosen-a-filter path inline instead of waiting for zero. */}
                {results.items.length <= 4 && activeChips.length > 0 ? (
                  <div className="mt-6 flex flex-wrap items-center gap-4 rounded-card border border-dashed border-line bg-paper/60 px-5 py-4">
                    {/* `basis-64`: when the text cannot keep a readable measure
                      beside the button, the button drops below it instead of
                      squeezing the sentence into a column. */}
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="font-display text-base font-extrabold">Not quite it?</p>
                      <p className="mt-1 text-sm text-ink-2">
                        Loosen a filter above, or walk the whole market — every listing links
                        straight to a seller&apos;s WhatsApp.
                      </p>
                    </div>
                    <RouterLink
                      to="/search"
                      className="press shrink-0 rounded-full border border-line bg-card px-4 py-2 text-sm font-bold text-ink transition-colors hover:border-green/45 hover:text-green"
                    >
                      Clear all filters
                    </RouterLink>
                    <RouterLink
                      to="/"
                      className="press shrink-0 rounded-full bg-ink px-4 py-2 text-sm font-bold text-paper transition-colors hover:bg-ink-2"
                    >
                      Browse the marketplace
                    </RouterLink>
                  </div>
                ) : null}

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
      <SiteFooter flush />
    </div>
  );
}

/**
 * A sponsored listing, rendered through the same card as everything else.
 *
 * Reusing `ChatCard` rather than hand-building a card is the point: a sponsored
 * row must look like the results around it, and a second card implementation
 * would drift the first time the price or the condition is rendered. The label
 * rides in a wrapper, so it cannot be styled away.
 */
function SponsoredCard({
  row,
  index,
}: {
  row: {
    id: string;
    slug: string;
    name: string;
    priceMinor: number;
    currency: string;
    imageKey: string | null;
    storeTitle: string;
    bidMinor: number;
  };
  index: number;
}) {
  // The summary the card expects, filled from the campaign row. The fields the
  // card renders but a campaign does not carry take their ordinary defaults:
  // a sponsored listing is an ordinary listing with a paid position, and the
  // card must not claim anything the campaign does not know.
  const summary: PublicProductSummary = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    priceMinor: row.priceMinor,
    currency: row.currency,
    priceType: "fixed",
    pricePeriod: null,
    stockStatus: "in_stock",
    stockQuantity: null,
    compareAtPriceMinor: null,
    condition: null,
    publishedAt: null,
    moq: null,
    wholesalePriceMinor: null,
    listingType: "goods",
    storeSlug: "",
    storeTitle: row.storeTitle,
    storeCity: null,
    storeState: null,
    storeCountry: "NG",
    image: row.imageKey,
    topSlot: false,
  };
  return (
    <div className="flex flex-col">
      <span className="mb-1 inline-flex w-fit items-center rounded-full bg-amber px-2 py-0.5 text-[10px] font-bold tracking-[0.06em] text-amber-ink uppercase">
        Sponsored
      </span>
      <ChatCard product={summary} index={index} />
    </div>
  );
}
