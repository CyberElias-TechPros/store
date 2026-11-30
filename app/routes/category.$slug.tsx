import { Box, Chip, Container, Grid, Stack, Typography } from "@mui/material";
import { eq } from "drizzle-orm";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { categories } from "~/lib/db/schema";
import { BRAND_NAME } from "~/lib/brand";
import { listCities, listPublishedProducts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { SearchForm, SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";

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
  const title = `${category.name} for sale in Nigeria | ${BRAND_NAME}`;
  const description = `Browse ${products.length} ${category.name.toLowerCase()} ${
    products.length === 1 ? "product" : "products"
  } from verified WhatsApp sellers on ${BRAND_NAME}. Message any seller directly on WhatsApp.`;

  return [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:type", content: "website" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
  ];
};

export default function CategoryPage() {
  const { category, products, cities, q, city } = useLoaderData<LoaderData>();
  const basePath = `/category/${category.slug}`;
  // Clicking a filter chip removes that filter (plain links — works without JS).
  const dropQueryHref = city ? `${basePath}?city=${encodeURIComponent(city)}` : basePath;
  const dropCityHref = q ? `${basePath}?q=${encodeURIComponent(q)}` : basePath;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.default",
      }}
    >
      <SiteHeader initialQuery={q} />

      <Container maxWidth="md" component="main" sx={{ flexGrow: 1, py: 3 }}>
        <Stack spacing={3}>
          <Box>
            <Typography component="h1" variant="h4" sx={{ fontWeight: 800, letterSpacing: -0.75 }}>
              {category.name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {products.length} {products.length === 1 ? "product" : "products"} available
              {city ? ` in ${city}` : ""}
              {q ? ` matching “${q}”` : ""}
            </Typography>
          </Box>

          <SearchForm action={basePath} initialQuery={q} initialCity={city} cities={cities} />

          {products.length === 0 ? (
            <EmptyState
              title="Nothing here yet"
              description={
                q || city
                  ? "Try removing the search or city filter."
                  : `No ${category.name.toLowerCase()} products have been published yet.`
              }
              icon={<span aria-hidden>🔍</span>}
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

          {q || city ? (
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
              {q ? (
                <Chip
                  component={RouterLink}
                  to={dropQueryHref}
                  clickable
                  variant="outlined"
                  label={`Remove “${q}” ✕`}
                />
              ) : null}
              {city ? (
                <Chip
                  component={RouterLink}
                  to={dropCityHref}
                  clickable
                  variant="outlined"
                  label={`Remove ${city} ✕`}
                />
              ) : null}
            </Stack>
          ) : null}
        </Stack>
      </Container>

      <SiteFooter />
    </Box>
  );
}
