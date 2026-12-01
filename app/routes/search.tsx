import {
  Box,
  Button,
  Chip,
  Container,
  Grid,
  Pagination,
  PaginationItem,
  Stack,
  Typography,
} from "@mui/material";
import { Form, Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import {
  buildSearchHref,
  parseSearchFilters,
  type SearchLinkParams,
  type SortKey,
} from "~/modules/search/query";
import { effectiveSort, searchProducts } from "~/modules/search/service";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import { listCategoriesWithCounts } from "~/modules/storefront/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { ProductCard } from "~/ui/components/ProductCard";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";

const SORT_LABELS: Record<SortKey, string> = {
  relevance: "Best match",
  newest: "Newest first",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
};

const fieldSx = {
  px: 1.5,
  py: 1,
  borderRadius: 2,
  border: 1,
  borderColor: "divider",
  font: "inherit",
  fontSize: 14,
  bgcolor: "background.paper",
  color: "text.primary",
  minWidth: 0,
} as const;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const filters = parseSearchFilters(new URL(request.url).searchParams);

  const [results, categories, cities] = await Promise.all([
    searchProducts(db, filters),
    listCategoriesWithCounts(db),
    listCitiesWithProducts(db),
  ]);

  return {
    // The sanitised FTS5 expression is server-side only — the browser gets the
    // primitives it needs to render the form and the pagination links.
    filters: {
      q: filters.q,
      category: filters.category,
      city: filters.city,
      inStockOnly: filters.inStockOnly,
      minPriceMinor: filters.minPriceMinor,
      maxPriceMinor: filters.maxPriceMinor,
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
    : `Browse products | ${BRAND_NAME}`;

  return [
    { title },
    {
      name: "description",
      content: results.hasQuery
        ? `${results.total} ${results.total === 1 ? "product" : "products"} matching “${filters.q}” from WhatsApp sellers across Nigeria.`
        : `Search products from verified WhatsApp sellers across Nigeria by category, city, price and availability.`,
    },
    robots,
  ];
};

export default function SearchPage() {
  const { filters, results, categories, cities } = useLoaderData<LoaderData>();

  const linkParams: SearchLinkParams = {
    q: filters.q || null,
    category: filters.category,
    city: filters.city,
    inStockOnly: filters.inStockOnly,
    minPriceMinor: filters.minPriceMinor,
    maxPriceMinor: filters.maxPriceMinor,
    sort: filters.sort,
  };
  const without = (patch: SearchLinkParams) => buildSearchHref({ ...linkParams, ...patch });

  const activeChips = [
    filters.q
      ? { key: "q", label: `“${filters.q}” ✕`, href: without({ q: null, sort: null }) }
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
    filters.inStockOnly
      ? { key: "stock", label: "In stock ✕", href: without({ inStockOnly: false }) }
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

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.default",
      }}
    >
      <SiteHeader initialQuery={filters.q} hideSearch />

      <Container maxWidth="md" component="main" sx={{ flexGrow: 1, py: 3 }}>
        <Stack spacing={3}>
          <Box>
            <Typography component="h1" variant="h4" sx={{ fontWeight: 800, letterSpacing: -0.75 }}>
              {results.hasQuery ? `Results for “${filters.q}”` : "Browse products"}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {results.total} {results.total === 1 ? "product" : "products"}
              {filters.city ? ` in ${filters.city}` : ""}
              {filters.inStockOnly ? " in stock" : ""}
              {" · "}
              {SORT_LABELS[filters.sort]}
            </Typography>
          </Box>

          {/* A plain GET form: filtering works with JavaScript disabled. */}
          <Form method="get" action="/search">
            <Stack spacing={1.5}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                <Box
                  component="input"
                  type="search"
                  name="q"
                  defaultValue={filters.q}
                  placeholder="Search handbags, phones, shoes…"
                  aria-label="Search products"
                  sx={{ ...fieldSx, flexGrow: 1 }}
                />
                <Button type="submit" variant="contained" sx={{ flexShrink: 0 }}>
                  Search
                </Button>
              </Stack>

              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={1}
                sx={{ flexWrap: "wrap", rowGap: 1 }}
              >
                <Box
                  component="select"
                  name="category"
                  defaultValue={filters.category ?? ""}
                  aria-label="Category"
                  sx={fieldSx}
                >
                  <option value="">All categories</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.slug}>
                      {category.name} ({category.productCount})
                    </option>
                  ))}
                </Box>

                <Box
                  component="select"
                  name="city"
                  defaultValue={filters.city ?? ""}
                  aria-label="City"
                  sx={fieldSx}
                >
                  <option value="">All cities</option>
                  {cities.map((city) => (
                    <option key={city.slug} value={city.city}>
                      {city.city} ({city.productCount})
                    </option>
                  ))}
                </Box>

                <Box
                  component="select"
                  name="sort"
                  defaultValue={filters.sort}
                  aria-label="Sort by"
                  sx={fieldSx}
                >
                  {(Object.keys(SORT_LABELS) as SortKey[]).map((sort) => (
                    <option key={sort} value={sort}>
                      {SORT_LABELS[sort]}
                    </option>
                  ))}
                </Box>
              </Stack>

              <Stack
                direction="row"
                spacing={1.5}
                sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}
              >
                <Box
                  component="label"
                  sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: 14 }}
                >
                  <Box
                    component="input"
                    type="checkbox"
                    name="in_stock"
                    value="1"
                    defaultChecked={filters.inStockOnly}
                  />
                  In stock only
                </Box>

                <Box
                  component="label"
                  sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: 14 }}
                >
                  ₦
                  <Box
                    component="input"
                    type="number"
                    name="min"
                    min={0}
                    step={100}
                    inputMode="numeric"
                    placeholder="Min"
                    aria-label="Minimum price"
                    defaultValue={filters.minPriceMinor != null ? filters.minPriceMinor / 100 : ""}
                    sx={{ ...fieldSx, width: 96 }}
                  />
                  –
                  <Box
                    component="input"
                    type="number"
                    name="max"
                    min={0}
                    step={100}
                    inputMode="numeric"
                    placeholder="Max"
                    aria-label="Maximum price"
                    defaultValue={filters.maxPriceMinor != null ? filters.maxPriceMinor / 100 : ""}
                    sx={{ ...fieldSx, width: 96 }}
                  />
                </Box>

                {activeChips.length > 0 ? (
                  <Button component={RouterLink} to="/search" size="small" color="inherit">
                    Clear all
                  </Button>
                ) : null}
              </Stack>
            </Stack>
          </Form>

          {activeChips.length > 0 ? (
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
              {activeChips.map((chip) => (
                <Chip
                  key={chip.key}
                  component={RouterLink}
                  to={chip.href}
                  clickable
                  variant="outlined"
                  label={chip.label}
                />
              ))}
            </Stack>
          ) : null}

          {results.items.length === 0 ? (
            <EmptyState
              title="Nothing matched"
              description={
                activeChips.length > 0
                  ? "Try removing a filter, or search for something broader."
                  : "No products have been published yet. Check back soon."
              }
              icon={<span aria-hidden>🔍</span>}
              action={
                activeChips.length > 0 ? (
                  <Button component={RouterLink} to="/search" variant="outlined">
                    Clear all filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <Grid container spacing={2}>
                {results.items.map((product) => (
                  <Grid key={product.id} size={{ xs: 6, sm: 4 }}>
                    <ProductCard product={product} />
                  </Grid>
                ))}
              </Grid>

              {results.pageCount > 1 ? (
                <Stack spacing={1} sx={{ alignItems: "center" }}>
                  <Pagination
                    count={results.pageCount}
                    page={results.page}
                    color="primary"
                    renderItem={(item) => (
                      <PaginationItem
                        component={RouterLink}
                        to={without({ page: item.page ?? 1 })}
                        {...item}
                      />
                    )}
                  />
                  <Typography variant="caption" color="text.secondary">
                    Page {results.page} of {results.pageCount}
                  </Typography>
                </Stack>
              ) : null}
            </>
          )}
        </Stack>
      </Container>

      <SiteFooter />
    </Box>
  );
}
