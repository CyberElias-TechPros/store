import { Box, Container, Grid, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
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
  const title = `${store.title}${store.city ? ` — ${store.city}` : ""} | ${BRAND_NAME}`;
  const description =
    store.description?.trim().slice(0, 155) ||
    `Shop ${store.title}${store.city ? ` in ${store.city}` : ""} on ${BRAND_NAME}. Message the seller on WhatsApp.`;

  return [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:type", content: "website" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    ...(ogImage ? [{ property: "og:image", content: ogImage }] : []),
    { name: "twitter:card", content: ogImage ? "summary_large_image" : "summary" },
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
  ];
};

export default function StorePage() {
  const { store, products, canonical, storeWaUrl, statusText } = useLoaderData<LoaderData>();

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.default",
      }}
    >
      <SiteHeader />

      <Container maxWidth="md" component="main" sx={{ flexGrow: 1, py: 3 }}>
        <Stack spacing={2.5}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={2}
            sx={{ alignItems: { sm: "center" } }}
          >
            {store.logoKey ? (
              <Box
                component="img"
                src={`/media/${store.logoKey}`}
                alt=""
                width={72}
                height={72}
                sx={{
                  width: 72,
                  height: 72,
                  borderRadius: 2.5,
                  objectFit: "cover",
                  bgcolor: "grey.100",
                }}
              />
            ) : null}

            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography
                component="h1"
                variant="h4"
                sx={{ fontWeight: 800, letterSpacing: -0.75 }}
              >
                {store.title}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {store.city ?? "Nigeria"} · {products.length}{" "}
                {products.length === 1 ? "product" : "products"}
              </Typography>
            </Box>

            <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
              <ShareSheet url={canonical} statusText={statusText} title={store.title} />
            </Stack>
          </Stack>

          {store.description ? (
            <Typography sx={{ whiteSpace: "pre-line", color: "text.secondary" }}>
              {store.description}
            </Typography>
          ) : null}

          {storeWaUrl ? (
            <Box sx={{ maxWidth: 420 }}>
              <WhatsAppButton href={storeWaUrl} fullWidth>
                Chat with {store.title}
              </WhatsAppButton>
            </Box>
          ) : null}

          {products.length === 0 ? (
            <EmptyState
              title="No products yet"
              description={`${store.title} hasn't published anything. Check back soon.`}
              icon={<span aria-hidden>🛍️</span>}
            />
          ) : (
            <Grid container spacing={2}>
              {products.map((product) => (
                <Grid key={product.id} size={{ xs: 6, sm: 4 }}>
                  <ProductCard product={product} />
                </Grid>
              ))}
            </Grid>
          )}

          <Typography variant="body2" color="text.secondary" sx={{ pt: 2 }}>
            Shopping around?{" "}
            <Typography
              component={RouterLink}
              to="/"
              variant="body2"
              sx={{ color: "primary.main" }}
            >
              Browse all products
            </Typography>
            .
          </Typography>
        </Stack>
      </Container>

      <SiteFooter />
    </Box>
  );
}
