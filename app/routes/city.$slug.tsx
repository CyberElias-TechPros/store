import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { buildSearchHref } from "~/modules/search/query";
import {
  findCityBySlug,
  listCitiesWithProducts,
  listStoresInCity,
} from "~/modules/storefront/cities";
import { listPublishedProducts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { ProductCard, StoreCard } from "~/ui/components/ProductCard";
import { SlidersIcon, StoreIcon } from "~/ui/components/icons";

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);

  // Cities are resolved from the live set, so a city with nothing published
  // 404s instead of rendering an empty page Google would call thin content.
  const cities = await listCitiesWithProducts(db);
  const city = findCityBySlug(cities, params.slug ?? "");
  if (!city) throw new Response("City not found", { status: 404, statusText: "Not Found" });

  const [productRows, storeRows] = await Promise.all([
    listPublishedProducts(db, { city: city.city, limit: 48 }),
    listStoresInCity(db, city.city, 24),
  ]);

  const url = new URL(request.url);
  return {
    city,
    products: productRows,
    stores: storeRows,
    navigation: await listNavigation(db),
    canonical: `${url.origin}/city/${city.slug}`,
    searchHref: buildSearchHref({ city: city.city }),
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData)
    return [{ title: `City not found — ${BRAND_NAME}` }, { name: "robots", content: "noindex" }];

  const { city, products, canonical } = loaderData;
  const title = `${city.city} — ${city.productCount} products for sale | ${BRAND_NAME}`;
  const description = `Buy from ${city.storeCount} ${
    city.storeCount === 1 ? "seller" : "sellers"
  } in ${city.city} on ${BRAND_NAME}. Browse ${products.length} ${
    products.length === 1 ? "product" : "products"
  } and message any seller directly on WhatsApp.`;

  const origin = new URL(canonical).origin;
  return [
    ...siteMeta({ origin }),
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: title,
        description,
        url: canonical,
        isPartOf: { "@type": "WebSite", name: BRAND_NAME },
        about: {
          "@type": "Place",
          name: city.city,
          address: { "@type": "PostalAddress", addressCountry: "NG" },
        },
      },
    },
    // Mirrors the visible trail rendered by <Breadcrumbs> on this page.
    {
      "script:ld+json": breadcrumbJsonLd([
        ["Home", `${origin}/`],
        [city.city, canonical],
      ]),
    },
  ];
};

export default function CityPage() {
  const data = useLoaderData<LoaderData>();
  const { city, stores, products, searchHref } = data;

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader browse={data.navigation} />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"
      >
        <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: data.city.city }]} />
        <div className="rounded-3xl border border-line bg-white p-6 shadow-card sm:p-8">
          <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-wa-dark uppercase">
            <StoreIcon className="size-4" />
            City
          </p>
          <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
            {city.city}
          </h1>
          <p className="tabular mt-2 text-sm text-ink-muted">
            {city.productCount} {city.productCount === 1 ? "product" : "products"} from{" "}
            {city.storeCount} {city.storeCount === 1 ? "seller" : "sellers"}
          </p>
        </div>

        {stores.length > 0 ? (
          <section className="mt-10">
            <h2 className="font-display text-xl font-extrabold sm:text-2xl">
              Sellers in {city.city}
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stores.map((store) => (
                <StoreCard key={store.slug} store={{ ...store, city: city.city }} />
              ))}
            </div>
          </section>
        ) : null}

        <section className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-display text-xl font-extrabold sm:text-2xl">
              Products in {city.city}
            </h2>
            {/* The e2e spec finds this hand-off by name, and the href must keep
                the city preselected — it is the whole point of the link. */}
            <RouterLink
              to={searchHref}
              className="press inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-soft"
            >
              <SlidersIcon className="size-4 text-wa" />
              Filter &amp; search
            </RouterLink>
          </div>

          {products.length === 0 ? (
            <div className="mt-6">
              <EmptyState
                title="Nothing listed here yet"
                description={`Sellers in ${city.city} have not published any products yet.`}
                icon={<StoreIcon className="size-7" />}
              />
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>
      </main>

      <SiteFooter browse={data.navigation} />
    </div>
  );
}
