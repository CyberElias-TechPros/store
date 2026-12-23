import { eq } from "drizzle-orm";
import { Fragment } from "react";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { categories } from "~/lib/db/schema";
import { groupCategories, kindCopy, toListingKind } from "~/modules/listings/kinds";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { listCities, listPublishedProducts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ChatCard, StoreCard } from "~/ui/components/ChatCard";
import { SearchForm, SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { cx } from "~/ui/cx";
import { ArrowRightIcon, CloseIcon, SearchIcon, TagIcon } from "~/ui/components/icons";

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const city = url.searchParams.get("city") ?? "";

  const [rows, products, cityRows, navigation] = await Promise.all([
    db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
        kind: categories.kind,
        groupSlug: categories.groupSlug,
        groupName: categories.groupName,
      })
      .from(categories)
      .where(eq(categories.slug, slug))
      .limit(1),
    listPublishedProducts(db, {
      categorySlug: slug,
      q: q || null,
      city: city || null,
      limit: 48,
    }),
    listCities(db),
    listNavigation(db),
  ]);
  const row = rows[0];
  if (!row) throw new Response("Category not found", { status: 404, statusText: "Not Found" });
  const category = { ...row, kind: toListingKind(row.kind) };

  return {
    category,
    products,
    cities: cityRows,
    q,
    city,
    navigation,
    canonical: `${url.origin}/category/${slug}`,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData)
    return [
      { title: `Category not found — ${BRAND_NAME}` },
      { name: "robots", content: "noindex" },
    ];
  const { category, products, canonical, q, city } = loaderData;
  const origin = new URL(canonical).origin;
  const copy = kindCopy(category.kind);
  // "Cars for sale", but "Houses & Flats for Rent" and "Office & Professional
  // Jobs" — only goods and vehicles are sold. The country is the seller's own
  // data, not a platform promise, so the title stays global.
  const forSale = category.kind === "goods" || category.kind === "vehicle";
  const title = `${category.name}${forSale ? " for sale" : ""} | ${BRAND_NAME}`;
  const description = `Browse ${products.length} ${
    products.length === 1 ? copy.noun : copy.plural
  } under ${category.name} on ${BRAND_NAME}. Every listing opens a WhatsApp chat with the person behind it — no middleman.`;

  return [
    ...siteMeta({ origin }),
    { title },
    ...(q || city || products.length === 0 ? [{ name: "robots", content: "noindex,follow" }] : []),
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    {
      "script:ld+json": breadcrumbJsonLd([
        ["Home", `${origin}/`],
        [category.name, canonical],
      ]),
    },
  ];
};

/** The rail's sections, with the page's own section lifted to the top. */
function sectionedRail<T extends { slug: string; name: string; groupSlug?: string | null }>(
  categories: readonly T[],
  ownGroupSlug: string,
) {
  const sections = groupCategories(categories);
  return [
    ...sections.filter((section) => section.group.slug === ownGroupSlug),
    ...sections.filter((section) => section.group.slug !== ownGroupSlug),
  ];
}

export default function CategoryPage() {
  const { category, products, cities, q, city, navigation } = useLoaderData<LoaderData>();
  const copy = kindCopy(category.kind);
  const basePath = `/category/${category.slug}`;
  // Clicking a filter chip removes that filter (plain links — works without JS).
  const dropQueryHref = city ? `${basePath}?city=${encodeURIComponent(city)}` : basePath;
  const dropCityHref = q ? `${basePath}?q=${encodeURIComponent(q)}` : basePath;

  /** Who sells in this category, counted from the products already in memory. */
  const sellers = Array.from(
    products.reduce((map, product) => {
      const existing = map.get(product.storeSlug);
      if (existing) existing.count += 1;
      else
        map.set(product.storeSlug, {
          slug: product.storeSlug,
          title: product.storeTitle,
          city: product.storeCity,
          count: 1,
        });
      return map;
    }, new Map<string, { slug: string; title: string; city: string | null; count: number }>()),
  )
    .map(([, seller]) => seller)
    .sort((a, b) => b.count - a.count);

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader hideSearch browse={navigation} />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 text-ink py-8 sm:px-6"
      >
        <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: category.name }]} />
        <div className="rounded-card border border-line bg-green-soft p-5 sm:p-8">
          <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-green uppercase">
            <TagIcon className="size-4" />
            {category.groupName}
          </p>
          <h1 className="mt-3 font-market-display text-3xl font-normal tracking-tight sm:text-4xl">
            {category.name}
          </h1>
          <p className="tabular mt-2 text-sm text-ink-2">
            {`${products.length} ${products.length === 1 ? copy.noun : copy.plural} listed${
              city ? ` in ${city}` : ""
            }${q ? ` matching “${q}”` : ""}`}
          </p>

          <div className="mt-6 max-w-3xl">
            <SearchForm action={basePath} initialQuery={q} initialCity={city} cities={cities} />
          </div>
        </div>

        {q || city ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {q ? (
              <RouterLink
                to={dropQueryHref}
                className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-dim px-3 py-1.5 text-xs font-semibold text-ink-2 hover:border-ink/25"
              >
                Remove “{q}”
                <CloseIcon className="size-3" />
              </RouterLink>
            ) : null}
            {city ? (
              <RouterLink
                to={dropCityHref}
                className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-dim px-3 py-1.5 text-xs font-semibold text-ink-2 hover:border-ink/25"
              >
                Remove {city}
                <CloseIcon className="size-3" />
              </RouterLink>
            ) : null}
          </div>
        ) : null}

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
          {/* The rail: every category with something on it, with the live count.
            Sideways navigation used to live only in the header and the footer;
            on a shelf it belongs next to the shelf, and the count tells a
            shopper whether the next aisle is worth the tap. Categories with
            nothing published never appear — `listNavigation` shares the
            category sitemap's inner join, so the rail and the sitemap cannot
            disagree. */}
          <aside className="min-w-0 lg:sticky lg:top-28 lg:self-start">
            {/* `aria-label="Browse categories"` is pinned by launch-bash §18 as
              the proof that a category page is not a dead end. The rail is
              grouped the way the market is, with the shopper's own section
              first so the nearest aisles are the first ones offered. */}
            <nav aria-label="Browse categories">
              {sectionedRail(navigation?.categories ?? [], category.groupSlug).map(
                ({ group, categories: members }) => (
                  <div key={group.slug} className="mt-4 first:mt-0">
                    <p className="text-xs font-extrabold tracking-[0.14em] text-ink-muted uppercase">
                      {group.name}
                    </p>
                    <ul className="no-scrollbar mt-2 flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
                      {members.map((c) => {
                        const on = c.slug === category.slug;
                        return (
                          <li key={c.slug} className="shrink-0 lg:shrink">
                            <RouterLink
                              to={`/category/${c.slug}`}
                              aria-current={on ? "page" : undefined}
                              className={cx(
                                "flex items-baseline justify-between gap-2 rounded-xl border px-3 py-2 text-sm font-semibold underline-offset-4 transition-colors lg:w-full",
                                on
                                  ? "border-green bg-green-soft text-green"
                                  : "border-line bg-card text-ink-2 hover:border-green/45 hover:text-green",
                              )}
                            >
                              <span className="truncate">{c.name}</span>
                              <span
                                className={cx(
                                  "tabular text-xs font-bold",
                                  on ? "text-green" : "text-ink-muted",
                                )}
                              >
                                {c.productCount}
                              </span>
                            </RouterLink>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ),
              )}
            </nav>

            {sellers.length > 0 ? (
              <div className="mt-6 hidden lg:block">
                <p className="text-xs font-extrabold tracking-[0.14em] text-ink-muted uppercase">
                  Sellers in {category.name}
                </p>
                <ul className="mt-3 space-y-2">
                  {sellers.map((seller) => (
                    <li key={seller.slug}>
                      <RouterLink
                        to={`/store/${seller.slug}`}
                        className="tabular flex items-baseline justify-between gap-2 rounded-xl bg-card px-3 py-2 text-sm font-semibold text-ink-2 underline-offset-4 transition-colors hover:text-green hover:underline"
                      >
                        <span className="truncate">{seller.title}</span>
                        <span className="text-xs text-ink-muted">{seller.count}</span>
                      </RouterLink>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <RouterLink
              to="/"
              className="mt-6 hidden items-center gap-1.5 text-sm font-bold text-green underline-offset-4 hover:underline lg:flex"
            >
              Browse the whole market
              <ArrowRightIcon className="size-3.5" aria-hidden="true" />
            </RouterLink>
          </aside>

          <div className="min-w-0">
            {products.length === 0 ? (
              <div>
                <EmptyState
                  title="Nothing here yet"
                  description={
                    q || city
                      ? "Try removing the search or city filter."
                      : `No ${category.name.toLowerCase()} products have been published yet.`
                  }
                  icon={<SearchIcon className="size-7" />}
                  action={
                    <RouterLink
                      to="/"
                      className="press inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-2"
                    >
                      Browse everything on {BRAND_NAME}
                    </RouterLink>
                  }
                />
              </div>
            ) : (
              /* The shelf mixes product tiles with a labelled seller card: on a
             category page a buyer often wants the shop rather than the item,
             and a tile that looks like a product but links to a store is a
             tile that lies. One seller card per three products, so the grid
             stays mostly goods. */
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
                {products.map((product, index) => {
                  const seller =
                    index % 3 === 2 && sellers.length > 0
                      ? sellers[(index / 3 - 1) % sellers.length]
                      : null;
                  return (
                    <Fragment key={product.id}>
                      <ChatCard product={product} index={index} />
                      {seller ? (
                        <StoreCard
                          store={{
                            slug: seller.slug,
                            title: seller.title,
                            city: seller.city,
                            productCount: seller.count,
                          }}
                        />
                      ) : null}
                    </Fragment>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>
      <SiteFooter browse={navigation} flush />
    </div>
  );
}
