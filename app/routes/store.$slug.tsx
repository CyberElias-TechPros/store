import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import {
  buildStatusText,
  buildStoreWhatsAppMessage,
  buildWaMeUrl,
} from "~/modules/enquiries/message";
import { shouldCountView } from "~/modules/storefront/analytics";
import {
  bumpStoreView,
  getPublishedStoreBySlug,
  listPublishedProducts,
} from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { ShareSheet } from "~/ui/components/ShareSheet";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { WhatsAppButton } from "~/ui/components/WhatsAppButton";
import { GridIcon, MapPinIcon, PackageIcon } from "~/ui/components/icons";

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const store = await getPublishedStoreBySlug(db, params.slug ?? "");
  if (!store) throw new Response("Store not found", { status: 404, statusText: "Not Found" });

  const headers = request.headers;
  if (
    shouldCountView({
      userAgent: headers.get("User-Agent"),
      secFetchDest: headers.get("Sec-Fetch-Dest"),
    })
  ) {
    await bumpStoreView(db, store.id);
  }

  const origin = new URL(request.url).origin;
  const canonical = `${origin}/store/${store.slug}`;
  const products = await listPublishedProducts(db, { storeId: store.id, limit: 48 });

  return {
    store,
    products,
    navigation: await listNavigation(db),
    canonical,
    ogImage: store.logoKey ? `${origin}/media/${store.logoKey}` : null,
    storeWaUrl: buildWaMeUrl(
      store.whatsappE164,
      buildStoreWhatsAppMessage({ storeTitle: store.title, storeUrl: canonical }),
    ),
    statusText: buildStatusText({ storeTitle: store.title, storeUrl: canonical }),
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData)
    return [{ title: `Store not found — ${BRAND_NAME}` }, { name: "robots", content: "noindex" }];
  const { store, canonical, ogImage } = loaderData;
  const origin = new URL(canonical).origin;
  const title = `${store.title}${store.city ? ` — ${store.city}` : ""} | ${BRAND_NAME}`;
  const description =
    store.description?.trim().slice(0, 155) ||
    `Shop ${store.title}${store.city ? ` in ${store.city}` : ""} on ${BRAND_NAME}. Message the seller on WhatsApp.`;

  return [
    ...siteMeta({ origin, image: ogImage, imageAlt: store.title }),
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "Store",
        name: store.title,
        description,
        url: canonical,
        ...(ogImage ? { image: ogImage } : {}),
        ...(store.city
          ? {
              address: {
                "@type": "PostalAddress",
                addressLocality: store.city,
                addressCountry: store.country,
              },
            }
          : {}),
      },
    },
    {
      "script:ld+json": breadcrumbJsonLd([
        ["Home", `${origin}/`],
        [store.title, canonical],
      ]),
    },
  ];
};

export default function StorePage() {
  const data = useLoaderData<LoaderData>();
  const { store, products, canonical, statusText, storeWaUrl } = data;
  const initials = store.title
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader browse={data.navigation} />

      {/* A shop front deserves more than a heading on a white page: this is the
          page a vendor puts in their WhatsApp bio, so it has to look like a shop. */}
      <section className="relative overflow-hidden border-b border-line bg-ink text-paper">
        <div className="grain-light absolute inset-0 opacity-40" aria-hidden="true" />
        <div
          className="glow-wa absolute -top-32 -left-24 size-96 rounded-full opacity-20 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            {store.logoKey ? (
              <img
                src={`/media/${store.logoKey}`}
                alt=""
                width={72}
                height={72}
                className="size-20 shrink-0 rounded-2xl border border-paper/15 object-cover shadow-lift"
              />
            ) : (
              <span className="grid size-20 shrink-0 place-items-center rounded-2xl border border-paper/15 bg-ink-soft font-display text-2xl font-extrabold text-wa">
                {initials}
              </span>
            )}

            <div className="min-w-0 flex-1">
              <h1 className="font-display text-3xl leading-tight font-extrabold tracking-tight sm:text-4xl">
                {store.title}
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-paper/70">
                <span className="inline-flex items-center gap-1.5">
                  <MapPinIcon className="size-3.5 text-wa" />
                  {store.city ?? "Nigeria"}
                </span>
                <span className="tabular inline-flex items-center gap-1.5">
                  <PackageIcon className="size-3.5 text-wa" />
                  {products.length} {products.length === 1 ? "product" : "products"}
                </span>
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <ShareSheet url={canonical} statusText={statusText} title={store.title} />
              {storeWaUrl ? (
                <WhatsAppButton href={storeWaUrl}>Chat with {store.title}</WhatsAppButton>
              ) : null}
            </div>
          </div>

          {store.description ? (
            <p className="mt-6 max-w-2xl leading-relaxed whitespace-pre-line text-paper/75">
              {store.description}
            </p>
          ) : null}
        </div>
      </section>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6"
      >
        <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: store.title }]} />
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold sm:text-2xl">
          <GridIcon className="size-5 text-wa-dark" />
          {store.title}&apos;s catalogue
        </h2>

        {products.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              title="No products yet"
              description={`${store.title} hasn't published anything. Check back soon.`}
              icon={<PackageIcon className="size-7" />}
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
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}

        <p className="mt-10 border-t border-line pt-5 text-sm text-ink-muted">
          Shopping around?{" "}
          <RouterLink
            to="/"
            className="font-semibold text-wa-dark underline-offset-4 hover:underline"
          >
            Browse all products
          </RouterLink>
          .
        </p>
      </main>

      <SiteFooter browse={data.navigation} />
    </div>
  );
}
