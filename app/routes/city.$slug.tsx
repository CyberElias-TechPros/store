import { Box, Button, Card, CardContent, Container, Grid, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { buildSearchHref } from "~/modules/search/query";
import {
  findCityBySlug,
  listCitiesWithProducts,
  listStoresInCity,
} from "~/modules/storefront/cities";
import { listPublishedProducts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";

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

  return [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:type", content: "website" },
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
  ];
};

export default function CityPage() {
  const { city, products, stores, searchHref } = useLoaderData<LoaderData>();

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
        <Stack spacing={3}>
          <Box>
            <Typography component="h1" variant="h4" sx={{ fontWeight: 800, letterSpacing: -0.75 }}>
              {city.city}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {city.productCount} {city.productCount === 1 ? "product" : "products"} from{" "}
              {city.storeCount} {city.storeCount === 1 ? "seller" : "sellers"}
            </Typography>
          </Box>

          {stores.length > 0 ? (
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
                Sellers in {city.city}
              </Typography>
              <Grid container spacing={1.5}>
                {stores.map((store) => (
                  <Grid key={store.slug} size={{ xs: 12, sm: 6 }}>
                    <Card
                      component={RouterLink}
                      to={`/store/${store.slug}`}
                      variant="outlined"
                      sx={{
                        display: "block",
                        textDecoration: "none",
                        color: "inherit",
                        transition: "border-color 120ms ease",
                        "&:hover": { borderColor: "primary.main" },
                      }}
                    >
                      <CardContent sx={{ py: 1.5, "&:last-child": { pb: 1.5 } }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                          {store.title}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {store.productCount} {store.productCount === 1 ? "product" : "products"}
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                ))}
              </Grid>
            </Box>
          ) : null}

          <Box>
            <Stack
              direction="row"
              spacing={1}
              sx={{ alignItems: "center", justifyContent: "space-between", mb: 1 }}
            >
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Products in {city.city}
              </Typography>
              <Button component={RouterLink} to={searchHref} size="small">
                Filter &amp; search
              </Button>
            </Stack>

            {products.length === 0 ? (
              <EmptyState
                title="Nothing listed here yet"
                description={`Sellers in ${city.city} have not published any products yet.`}
                icon={<span aria-hidden>📍</span>}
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
          </Box>
        </Stack>
      </Container>

      <SiteFooter />
    </Box>
  );
}
