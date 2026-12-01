import { eq } from "drizzle-orm";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { categories } from "~/lib/db/schema";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { listCities, listPublishedProducts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { SearchForm, SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { CloseIcon, SearchIcon, TagIcon } from "~/ui/components/icons";

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";

  const rows = await db
    .select({ id: categories.id, slug: categories.slug, name: categories.name })
    .from(categories)
    .where(eq(categories.slug, slug))
    .limit(1);
  const category = rows[0];
  if (!category) throw new Response("Category not found", { status: 404, statusText: "Not Found" });

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const city = url.searchParams.get("city") ?? "";

  const [products, cityRows] = await Promise.all([
    listPublishedProducts(db, {
      categorySlug: slug,
      q: q || null,
      city: city || null,
      limit: 48,
    }),
    listCities(db),
  ]);

  return {
    category,
    products,
    cities: cityRows,
    q,
    city,
    navigation: await listNavigation(db),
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
  const { category, products, canonical } = loaderData;
  const origin = new URL(canonical).origin;
  const title = `${category.name} for sale in Nigeria | ${BRAND_NAME}`;
  const description = `Browse ${products.length} ${category.name.toLowerCase()} ${
    products.length === 1 ? "product" : "products"
  } from verified WhatsApp sellers on ${BRAND_NAME}. Message any seller directly on WhatsApp.`;

  return [
    ...siteMeta({ origin }),
    { title },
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

export default function CategoryPage() {
  const { category, products, cities, q, city, navigation } = useLoaderData<LoaderData>();
  const basePath = `/category/${category.slug}`;
  // Clicking a filter chip removes that filter (plain links — works without JS).
  const dropQueryHref = city ? `${basePath}?city=${encodeURIComponent(city)}` : basePath;
  const dropCityHref = q ? `${basePath}?q=${encodeURIComponent(q)}` : basePath;

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader initialQuery={q} browse={navigation} />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
      >
        <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: category.name }]} />
        <div className="rounded-3xl border border-line bg-white p-6 shadow-card sm:p-8">
          <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-wa-dark uppercase">
            <TagIcon className="size-4" />
            Category
          </p>
          <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
            {category.name}
          </h1>
          <p className="tabular mt-2 text-sm text-ink-muted">
            {products.length} {products.length === 1 ? "product" : "products"} available
            {city ? ` in ${city}` : ""}
            {q ? ` matching “${q}”` : ""}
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
                className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-dim px-3 py-1.5 text-xs font-semibold text-ink-soft hover:border-ink/25"
              >
                Remove “{q}”
                <CloseIcon className="size-3" />
              </RouterLink>
            ) : null}
            {city ? (
              <RouterLink
                to={dropCityHref}
                className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-dim px-3 py-1.5 text-xs font-semibold text-ink-soft hover:border-ink/25"
              >
                Remove {city}
                <CloseIcon className="size-3" />
              </RouterLink>
            ) : null}
          </div>
        ) : null}

        {products.length === 0 ? (
          <div className="mt-8">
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
                  className="press inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-soft"
                >
                  Browse everything on {BRAND_NAME}
                </RouterLink>
              }
            />
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </main>

      <SiteFooter browse={navigation} />
    </div>
  );
}
