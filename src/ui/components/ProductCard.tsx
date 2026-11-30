import { Box, Card, CardActionArea, Chip, Stack, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router";
import { variantUrl } from "~/modules/products/images";
import { PriceTag } from "./PriceTag";
import type { PublicProductSummary } from "~/modules/storefront/service";

/** Product tile used by every public grid (plan §5: one card style). */
export function ProductCard({ product }: { product: PublicProductSummary }) {
  const out = product.stockStatus === "out_of_stock";

  return (
    <Card variant="outlined" sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <CardActionArea
        component={RouterLink}
        to={`/product/${product.slug}`}
        sx={{ flexGrow: 1, display: "flex", flexDirection: "column", alignItems: "stretch" }}
      >
        <Box
          sx={{
            position: "relative",
            width: "100%",
            // Reserve the ratio so grids never shift (CLS budget).
            aspectRatio: "4 / 3",
            bgcolor: "grey.100",
          }}
        >
          {product.image ? (
            <Box
              component="img"
              src={variantUrl(product.image, "thumb")}
              alt={product.name}
              loading="lazy"
              decoding="async"
              sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          ) : (
            <Stack
              sx={{
                width: "100%",
                height: "100%",
                alignItems: "center",
                justifyContent: "center",
                color: "text.disabled",
                fontSize: 28,
              }}
            >
              <span aria-hidden>📷</span>
            </Stack>
          )}
          {out ? (
            <Chip
              size="small"
              label="Out of stock"
              sx={{
                position: "absolute",
                top: 8,
                left: 8,
                bgcolor: "rgba(0,0,0,0.72)",
                color: "#fff",
              }}
            />
          ) : null}
        </Box>

        <Stack spacing={0.5} sx={{ p: 1.5, flexGrow: 1 }}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 600,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {product.name}
          </Typography>
          <PriceTag amountMinor={product.priceMinor} currency={product.currency} size="body1" />
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {product.storeTitle}
            {product.storeCity ? ` · ${product.storeCity}` : ""}
          </Typography>
        </Stack>
      </CardActionArea>
    </Card>
  );
}
