import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Divider,
  Grid,
  Stack,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { formatMoney } from "~/lib/domain/money";
import { variantUrl } from "~/modules/products/images";
import {
  buildStatusText,
  buildStoreWhatsAppMessage,
  buildWaMeUrl,
} from "~/modules/enquiries/message";
import { getSigningKey, mintNonce, signEnquiryToken } from "~/modules/enquiries/token";
import { shouldCountView } from "~/modules/storefront/analytics";
import {
  bumpProductView,
  getPublishedProductBySlug,
  listPublishedProducts,
} from "~/modules/storefront/service";
import { ProductCard } from "~/ui/components/ProductCard";
import { ShareSheet } from "~/ui/components/ShareSheet";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { WhatsAppButton } from "~/ui/components/WhatsAppButton";

export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const product = await getPublishedProductBySlug(db, params.slug ?? "");
  if (!product) throw new Response("Product not found", { status: 404, statusText: "Not Found" });

  const headers = request.headers;
  if (
    shouldCountView({
      userAgent: headers.get("User-Agent"),
      secFetchDest: headers.get("Sec-Fetch-Dest"),
    })
  ) {
    await bumpProductView(db, product.id);
  }

  const origin = new URL(request.url).origin;
  const waToken = await signEnquiryToken(
    { productId: product.id, nonce: mintNonce() },
    getSigningKey(env),
  );

  const canonical = `${origin}/product/${product.slug}`;
  const ogImage = product.image ? `${origin}${variantUrl(product.image, "medium")}` : null;
  const storeUrl = `${origin}/store/${product.storeSlug}`;

  const related = await listPublishedProducts(db, {
    storeId: product.storeId,
    excludeProductId: product.id,
    limit: 4,
  });

  return {
    product,
    related,
    priceLabel: formatMoney(product.priceMinor, product.currency),
    canonical,
    ogImage,
    waHref: `/go/whatsapp/${waToken}`,
    storeWaUrl: buildWaMeUrl(
      product.storeWhatsappE164,
      buildStoreWhatsAppMessage({ storeTitle: product.storeTitle, storeUrl }),
    ),
    statusText: buildStatusText({ storeTitle: product.name, storeUrl: canonical }),
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData) {
    return [{ title: `Product not found — ${BRAND_NAME}` }, { name: "robots", content: "noindex" }];
  }
  const { product, priceLabel, canonical, ogImage } = loaderData;
  const title = `${product.name} — ${priceLabel} | ${product.storeTitle}`;
  const description =
    product.description?.trim().slice(0, 155) ||
    `${product.name} for ${priceLabel} from ${product.storeTitle}` +
      `${product.storeCity ? ` in ${product.storeCity}` : ""}. Message the seller on WhatsApp.`;

  return [
    { title },
    { name: "description", content: description },
    // RR8's links() receives no arguments, so the data-dependent canonical goes
    // through meta. The LCP image needs no manual preload: React 19 hoists one
    // automatically from the <img fetchPriority="high"> in the gallery.
    { tagName: "link", rel: "canonical", href: canonical },
    { property: "og:type", content: "product" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: canonical },
    ...(ogImage ? [{ property: "og:image", content: ogImage }] : []),
    { name: "twitter:card", content: ogImage ? "summary_large_image" : "summary" },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        description,
        ...(ogImage ? { image: ogImage } : {}),
        brand: { "@type": "Brand", name: product.storeTitle },
        offers: {
          "@type": "Offer",
          url: canonical,
          price: (product.priceMinor / 100).toFixed(2),
          priceCurrency: product.currency,
          availability:
            product.stockStatus === "in_stock"
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
        },
      },
    },
  ];
};

export default function ProductPage() {
  const data = useLoaderData<LoaderData>();
  const { product, related, priceLabel, waHref, storeWaUrl, statusText, canonical } = data;
  const [activeIndex, setActiveIndex] = useState(0);
  const images = product.images;
  const activeKey = images[activeIndex] ?? null;
  const inStock = product.stockStatus === "in_stock";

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
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1, mb: 2 }}
        >
          <Typography
            component={RouterLink}
            to={`/store/${product.storeSlug}`}
            variant="body2"
            sx={{ color: "text.secondary" }}
          >
            {product.storeTitle}
          </Typography>
          {product.categorySlug ? (
            <>
              <Typography variant="body2" color="text.disabled">
                ›
              </Typography>
              <Typography
                component={RouterLink}
                to={`/category/${product.categorySlug}`}
                variant="body2"
                sx={{ color: "text.secondary" }}
              >
                {product.categoryName}
              </Typography>
            </>
          ) : null}
        </Stack>

        <Grid container spacing={3}>
          {/* Gallery */}
          <Grid size={{ xs: 12, md: 7 }}>
            <Box
              sx={{
                bgcolor: "grey.100",
                borderRadius: 2,
                overflow: "hidden",
                aspectRatio: "4 / 3",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {activeKey ? (
                <Box
                  component="img"
                  // The first image is the LCP element: eager + high priority.
                  src={variantUrl(activeKey, "medium")}
                  alt={product.name}
                  width={800}
                  height={600}
                  loading="eager"
                  fetchPriority={activeIndex === 0 ? "high" : "auto"}
                  decoding="async"
                  sx={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
                />
              ) : (
                <Typography variant="h2" sx={{ color: "text.disabled" }} aria-hidden>
                  📷
                </Typography>
              )}
            </Box>

            {images.length > 1 ? (
              <Stack direction="row" spacing={1} sx={{ mt: 1.5, overflowX: "auto", pb: 0.5 }}>
                {images.map((key, index) => (
                  <Button
                    key={key}
                    onClick={() => setActiveIndex(index)}
                    sx={{
                      p: 0,
                      minWidth: 64,
                      borderRadius: 1.5,
                      overflow: "hidden",
                      border: 2,
                      borderColor: index === activeIndex ? "primary.main" : "divider",
                    }}
                    aria-label={`View photo ${index + 1}`}
                    aria-current={index === activeIndex}
                  >
                    <Box
                      component="img"
                      src={variantUrl(key, "thumb")}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      sx={{ width: 64, height: 64, objectFit: "cover", display: "block" }}
                    />
                  </Button>
                ))}
              </Stack>
            ) : null}
          </Grid>

          {/* Buy box */}
          <Grid size={{ xs: 12, md: 5 }}>
            <Stack spacing={2}>
              <Typography
                component="h1"
                variant="h4"
                sx={{ fontWeight: 800, letterSpacing: -0.75 }}
              >
                {product.name}
              </Typography>

              <Stack
                direction="row"
                spacing={1.5}
                sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}
              >
                <Typography
                  variant="h5"
                  sx={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}
                >
                  {priceLabel}
                </Typography>
                <Chip
                  size="small"
                  label={inStock ? "In stock" : "Out of stock"}
                  color={inStock ? "success" : "default"}
                  variant={inStock ? "filled" : "outlined"}
                />
              </Stack>

              <WhatsAppButton href={waHref} fullWidth>
                Order on WhatsApp
              </WhatsAppButton>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ mt: -1, display: "block" }}
              >
                Opens a chat with {product.storeTitle}, prefilled with this product.
              </Typography>

              <ShareSheet url={canonical} statusText={statusText} title={product.name} />

              <Divider />

              <Card variant="outlined">
                <CardContent>
                  <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
                    {product.storeLogoKey ? (
                      <Box
                        component="img"
                        src={`/media/${product.storeLogoKey}`}
                        alt=""
                        loading="lazy"
                        sx={{ width: 48, height: 48, borderRadius: 2, objectFit: "cover" }}
                      />
                    ) : null}
                    <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                      <Typography sx={{ fontWeight: 700 }} noWrap>
                        {product.storeTitle}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {product.storeCity ?? "Nigeria"}
                      </Typography>
                    </Box>
                  </Stack>
                  <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                    <Button
                      component={RouterLink}
                      to={`/store/${product.storeSlug}`}
                      variant="outlined"
                      size="small"
                    >
                      Visit store
                    </Button>
                    {storeWaUrl ? (
                      <Button
                        href={storeWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        size="small"
                      >
                        Message store
                      </Button>
                    ) : null}
                  </Stack>
                </CardContent>
              </Card>
            </Stack>
          </Grid>
        </Grid>

        {product.description ? (
          <>
            <Divider sx={{ my: 4 }} />
            <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
              Details
            </Typography>
            <Typography sx={{ whiteSpace: "pre-line", color: "text.secondary" }}>
              {product.description}
            </Typography>
          </>
        ) : null}

        {related.length > 0 ? (
          <>
            <Divider sx={{ my: 4 }} />
            <Typography variant="h6" sx={{ fontWeight: 700, mb: 2 }}>
              More from {product.storeTitle}
            </Typography>
            <Grid container spacing={2}>
              {related.map((item) => (
                <Grid key={item.id} size={{ xs: 6, sm: 3 }}>
                  <ProductCard product={item} />
                </Grid>
              ))}
            </Grid>
          </>
        ) : null}
      </Container>

      <SiteFooter />
    </Box>
  );
}
