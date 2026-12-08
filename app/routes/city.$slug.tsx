import { Link as RouterLink, redirect, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { buildSearchHref } from "~/modules/search/query";
import {
  findCityPage,
  listAreasWithProducts,
  listCitiesWithProducts,
  listStoresInCity,
} from "~/modules/storefront/cities";
import { listPublishedProducts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { ChatCard, StoreCard } from "~/ui/components/ChatCard";
import { SlidersIcon, StoreIcon } from "~/ui/components/icons";

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);

  // Cities are resolved from the live set, so a city with nothing published
  // 404s instead of rendering an empty page Google would call thin content.
  // A metro page (Lagos) carries its areas (Lekki, Ikeja…); an area has a page
  // of its own only while something is published there.
  const cities = await listCitiesWithProducts(db);
  const slug = params.slug ?? "";
  const portHarcourtAlias = /^(?:porthacourt|portharcourt)-rivers-state$/i.test(slug);
  const page = await findCityPage(db, cities, portHarcourtAlias ? "port-harcourt" : slug);
  if (!page) throw new Response("City not found", { status: 404, statusText: "Not Found" });
  if (portHarcourtAlias) throw redirect(`/city/${page.summary.slug}`, 301);
  const { summary: city, place } = page;

  const [productRows, storeRows, areas] = await Promise.all([
    listPublishedProducts(db, {
      cityId: city.cityId,
      city: city.city,
      promotion: "city_pin",
      limit: 48,
    }),
    listStoresInCity(db, city, 24),
    city.cityId ? listAreasWithProducts(db, city.cityId) : Promise.resolve([]),
  ]);

  const url = new URL(request.url);
  return {
    city,
    place: place
      ? {
          stateName: place.stateName,
          countryCode: place.countryCode,
          metroName: place.metroName,
          metroSlug: place.metroSlug,
          latitude: place.latitude,
          longitude: place.longitude,
        }
      : null,
    areas,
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
          address: {
            "@type": "PostalAddress",
            ...(loaderData.place?.stateName ? { addressRegion: loaderData.place.stateName } : {}),
            addressCountry: loaderData.place?.countryCode ?? "NG",
          },
          ...(loaderData.place?.latitude != null && loaderData.place.longitude != null
            ? {
                geo: {
                  "@type": "GeoCoordinates",
                  latitude: loaderData.place.latitude,
                  longitude: loaderData.place.longitude,
                },
              }
            : {}),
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
  const { city, place, areas, stores, products, searchHref } = data;
  /** "Lagos, Nigeria" / "Lekki, Lagos, Nigeria" — where this place sits. */
  const placeLine = place
    ? [place.metroName, place.stateName !== (place.metroName ?? city.city) ? place.stateName : null]
        .filter(Boolean)
        .join(", ")
    : null;
  /** Other cities with live stock, from the same navigation rows the header
   *  rail renders — no extra query, and the two can never disagree. */
  const otherCities = (data.navigation?.cities ?? [])
    .filter((place) => place.slug !== city.slug)
    .slice(0, 6);
  /** How many of each shop's items are actually in this city. */
  const countInCity = new Map<string, number>();
  for (const product of products) {
    countInCity.set(product.storeSlug, (countInCity.get(product.storeSlug) ?? 0) + 1);
  }

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader browse={data.navigation} />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 text-ink py-8 sm:px-6"
      >
        <Breadcrumbs
          items={[
            { label: "Home", to: "/" },
            ...(place?.metroName && place.metroSlug
              ? [{ label: place.metroName, to: `/city/${place.metroSlug}` }]
              : []),
            { label: data.city.city },
          ]}
        />
        <div className="rounded-card border border-line bg-green-soft p-5 sm:p-8">
          <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.14em] text-green uppercase">
            <StoreIcon className="size-4" aria-hidden="true" />
            {place?.metroName ? "Area" : "City"}
          </p>
          <h1 className="mt-3 font-market-display text-3xl font-normal tracking-tight sm:text-4xl">
            {city.city}
          </h1>
          <p className="tabular mt-2 text-sm text-ink-2">
            {placeLine ? <>{placeLine} · </> : null}
            {city.storeCount} {city.storeCount === 1 ? "seller" : "sellers"} · {city.productCount}{" "}
            live {city.productCount === 1 ? "item" : "items"}
          </p>

          {/* The areas of a metro with something for sale. A buyer in Lekki
            wants Lekki first; the metro page is where they find that out. */}
          {areas.length > 0 ? (
            <p className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
              <span className="text-xs font-extrabold tracking-[0.12em] text-ink-muted uppercase">
                Areas
              </span>
              {areas.map((area) => (
                <RouterLink
                  key={area.slug}
                  to={`/city/${area.slug}`}
                  className="inline-flex items-baseline gap-1.5 rounded-full border border-line bg-paper px-3 py-1 font-semibold text-ink-2 underline-offset-4 transition-colors hover:border-green/45 hover:text-green"
                >
                  {area.name}
                  <span className="tabular text-xs text-ink-muted">{area.productCount}</span>
                </RouterLink>
              ))}
            </p>
          ) : null}

          {/* Sibling markets. A city page is a landing page in its own right
            (local-seo), and landing pages must not be islands: the next
            nearest market is one tap away, and the counts come from the same
            rows the header rail uses. */}
          {otherCities.length > 0 ? (
            <p className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
              <span className="text-xs font-extrabold tracking-[0.12em] text-ink-muted uppercase">
                Other markets
              </span>
              {otherCities.map((place) => (
                <RouterLink
                  key={place.slug}
                  to={`/city/${place.slug}`}
                  className="inline-flex items-baseline gap-1.5 rounded-full border border-line bg-paper px-3 py-1 font-semibold text-ink-2 underline-offset-4 transition-colors hover:border-green/45 hover:text-green"
                >
                  {place.city}
                  <span className="tabular text-xs text-ink-muted">{place.storeCount}</span>
                </RouterLink>
              ))}
            </p>
          ) : null}
        </div>

        {stores.length > 0 ? (
          <section className="mt-10">
            <h2 className="font-display text-xl font-extrabold sm:text-2xl">
              Sellers in {city.city}
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stores.map((store) => (
                <StoreCard
                  key={store.slug}
                  store={{
                    ...store,
                    city: city.city,
                    productCount: countInCity.get(store.slug) ?? 0,
                  }}
                />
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
              className="press inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-paper transition-colors hover:bg-ink-2"
            >
              <SlidersIcon className="size-4 text-amber" aria-hidden="true" />
              Filter &amp; search
            </RouterLink>
          </div>

          {products.length === 0 ? (
            <div className="mt-6">
              <EmptyState
                title="Nothing listed here yet"
                description={`Sellers in ${city.city} have not published any products yet.`}
                icon={<StoreIcon className="size-7" />}
                action={
                  /* No dead ends: a shopper who travelled to a city page with
                   nothing on it still gets the whole market and, if they are
                   the vendor this page was waiting for, the way to fill it. */
                  <>
                    <RouterLink
                      to="/"
                      className="press inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-paper transition-colors hover:bg-ink-2"
                    >
                      Browse the whole market
                    </RouterLink>
                    <RouterLink
                      to="/login"
                      reloadDocument
                      className="press inline-flex items-center gap-2 rounded-full border border-green px-5 py-2.5 text-sm font-bold text-green transition-colors hover:bg-green-soft"
                    >
                      <StoreIcon className="size-4" aria-hidden="true" />
                      Open your store in {city.city}
                    </RouterLink>
                  </>
                }
              />
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {products.map((product, index) => (
                <ChatCard key={product.id} product={product} index={index} />
              ))}
            </div>
          )}
        </section>
      </main>
      <SiteFooter browse={data.navigation} flush />
    </div>
  );
}
