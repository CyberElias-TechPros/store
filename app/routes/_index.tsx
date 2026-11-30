import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Grid,
  Stack,
  Typography,
} from "@mui/material";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import {
  listCategoriesWithCounts,
  listCities,
  listPublishedProducts,
} from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { SearchForm, SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const city = url.searchParams.get("city") ?? "";

  const [categoryRows, cityRows, productRows] = await Promise.all([
    listCategoriesWithCounts(db),
    listCities(db),
    listPublishedProducts(db, { q: q || null, city: city || null, limit: 24 }),
  ]);

  return {
    categories: categoryRows,
    cities: cityRows,
    products: productRows,
    q,
    city,
    origin: url.origin,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const count = loaderData?.products.length ?? 0;
  const q = loaderData?.q ?? "";
  const city = loaderData?.city ?? "";
  const filtered = Boolean(q || city);
  const title = filtered
    ? `${q ? `“${q}”` : "Products"}${city ? ` in ${city}` : ""} — ${BRAND_NAME}`
    : `${BRAND_NAME} — permanent online shops for WhatsApp sellers`;

  return [
    { title },
    {
      name: "description",
      content: filtered
        ? `${count} ${count === 1 ? "product" : "products"} found on ${BRAND_NAME}. Message sellers directly on WhatsApp.`
        : `Discover products from WhatsApp vendors with permanent online stores. Post once, sell continuously.`,
    },
    // Search/filter combinations are infinite — canonicalise them to the homepage
    // and keep them out of the index.
    { tagName: "link", rel: "canonical", href: `${loaderData?.origin ?? ""}/` },
    { property: "og:type", content: "website" },
    { property: "og:title", content: title },
    { property: "og:url", content: `${loaderData?.origin ?? ""}/` },
    ...(filtered ? [{ name: "robots", content: "noindex,follow" }] : []),
  ];
};

export default function Home() {
  const { categories, cities, products, q, city } = useLoaderData<LoaderData>();
  const filtered = Boolean(q || city);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.default",
      }}
    >
      <SiteHeader hideSearch initialQuery={q} />

      <Container maxWidth="md" component="main" sx={{ flexGrow: 1 }}>
        <Box sx={{ textAlign: "center", py: { xs: 5, md: 7 } }}>
          <Typography variant="overline" color="text.secondary">
            WhatsApp-first marketplace
          </Typography>
          <Typography
            component="h1"
            variant="h2"
            sx={{
              fontWeight: 800,
              letterSpacing: -1.5,
              mt: 1,
              fontSize: { xs: "2.25rem", md: "3.25rem" },
            }}
          >
            Post once. Sell on WhatsApp forever.
          </Typography>
          <Typography variant="h6" color="text.secondary" sx={{ mt: 2, mb: 4, fontWeight: 400 }}>
            Permanent online stores for WhatsApp vendors — no more reposting your catalogue every 24
            hours.
          </Typography>

          <Box sx={{ maxWidth: 640, mx: "auto", textAlign: "left" }}>
            <SearchForm
              size="large"
              cities={cities}
              initialQuery={q}
              initialCity={city}
              autoFocus
            />
          </Box>
        </Box>

        {categories.length > 0 ? (
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ justifyContent: "center", flexWrap: "wrap", rowGap: 1, pb: 4 }}
          >
            {categories.map((category) => (
              <Chip
                key={category.id}
                component={RouterLink}
                to={`/category/${category.slug}`}
                clickable
                variant="outlined"
                label={
                  category.productCount > 0
                    ? `${category.name} · ${category.productCount}`
                    : category.name
                }
              />
            ))}
          </Stack>
        ) : null}

        <Stack spacing={2} sx={{ pb: 4 }}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            {filtered
              ? `${products.length} ${products.length === 1 ? "result" : "results"}`
              : "Fresh finds"}
            {city ? ` in ${city}` : ""}
            {q ? ` for “${q}”` : ""}
          </Typography>

          {products.length === 0 ? (
            <EmptyState
              title={filtered ? "No matches" : "No products yet"}
              description={
                filtered
                  ? "Try a different word, or clear the city filter."
                  : "Be the first — publish a product in under 30 seconds."
              }
              action={
                filtered ? (
                  <Button component={RouterLink} to="/" variant="contained">
                    Clear filters
                  </Button>
                ) : (
                  <Button component={RouterLink} to="/login" variant="contained">
                    Open your store
                  </Button>
                )
              }
              icon={<span aria-hidden>🔍</span>}
            />
          ) : (
            <Grid container spacing={2}>
              {products.map((product) => (
                <Grid key={product.id} size={{ xs: 6, sm: 4, md: 3 }}>
                  <ProductCard product={product} />
                </Grid>
              ))}
            </Grid>
          )}
        </Stack>

        <Card variant="outlined" sx={{ mb: 4 }}>
          <CardContent>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
              sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
            >
              <Box>
                <Typography sx={{ fontWeight: 700 }}>Selling on WhatsApp already?</Typography>
                <Typography variant="body2" color="text.secondary">
                  Give your catalogue a permanent link for your bio and Status. Free during launch.
                </Typography>
              </Box>
              <Button component={RouterLink} to="/login" variant="contained" sx={{ flexShrink: 0 }}>
                Create your store
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Container>

      <SiteFooter />
    </Box>
  );
}
