import { Alert, Box, Stack } from "@mui/material";
import { asc, eq } from "drizzle-orm";
import { useNavigate, useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { guardLoader, requireDashboardUser } from "../guards";
import { productVariants } from "~/lib/db/schema";
import { listCategoryOptions, type CategoryOption } from "~/modules/categories/service";
import {
  kindCopy,
  type Attributes,
  type PricePeriod,
  type PriceType,
} from "~/modules/listings/kinds";
import { parseOptionsJson } from "~/modules/products/variants";
import { VariantEditor } from "~/ui/components/VariantEditor";
import { getProductForUser } from "~/modules/products/service";
import { latestEnforcementReason } from "~/modules/moderation/service";
import { ProductForm } from "~/ui/components/ProductForm";

export const meta: MetaFunction = () => [
  { title: `Edit listing — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  return guardLoader(async () => {
    const { db, user } = await requireDashboardUser(args);
    const product = await getProductForUser(db, user.id, args.params.id ?? "");
    const categoryRows = await listCategoryOptions(db);
    // Variations are loaded with the product so the editor opens showing what is
    // published, not an empty grid that would overwrite it on the next save.
    const variantRows = await db
      .select({
        id: productVariants.id,
        sku: productVariants.sku,
        optionsJson: productVariants.optionsJson,
        priceMinor: productVariants.priceMinor,
        stockStatus: productVariants.stockStatus,
      })
      .from(productVariants)
      .where(eq(productVariants.productId, product.id))
      .orderBy(asc(productVariants.sortOrder));

    // Why a hidden listing was hidden. The editor is the only place a vendor
    // sees their listing, and a save that fails with "hidden by moderation" and
    // no reason is a dead end — the vendor either opens a ticket or gives up.
    // Jiji shows the rejection reason in the form itself.
    const moderation = await latestEnforcementReason(db, product.id);

    return {
      product,
      moderation,
      categories: categoryRows,
      variants: variantRows.map((row) => ({
        id: row.id,
        sku: row.sku,
        options: parseOptionsJson(row.optionsJson),
        priceMinor: row.priceMinor,
        stockStatus: row.stockStatus as "in_stock" | "out_of_stock",
      })),
    };
  });
}

export default function EditProduct() {
  const {
    product,
    moderation,
    categories: categoryRows,
    variants,
  } = useRouteLoaderData("routes/dashboard.products.$id") as {
    moderation: { reason: string | null; action: string; at: number } | null;
    product: {
      id: string;
      name: string;
      priceMinor: number;
      currency: string;
      categoryId: string | null;
      stockStatus: "in_stock" | "out_of_stock";
      stockQuantity: number | null;
      compareAtPriceMinor: number | null;
      description: string | null;
      images: string[];
      videoKey: string | null;
      listingType: string;
      priceType: PriceType;
      pricePeriod: PricePeriod | null;
      attributes: Attributes;
    };
    categories: CategoryOption[];
    variants: Array<{
      id: string;
      sku: string | null;
      options: Array<{ name: string; value: string }>;
      priceMinor: number | null;
      stockStatus: "in_stock" | "out_of_stock";
    }>;
  };
  const navigate = useNavigate();

  return (
    <Stack spacing={2}>
      {/* The moderation reason, above the form where the vendor is looking.
          Only when there is one: an enforcement applied without a reason, and
          a listing nobody moderated, both render nothing. */}
      {moderation?.reason ? (
        <Alert severity="warning" variant="outlined">
          <strong>This listing was hidden by moderation.</strong> {moderation.reason}
          {moderation.at ? (
            <Box component="span" sx={{ display: "block", mt: 0.5, opacity: 0.8 }}>
              {new Date(moderation.at).toLocaleDateString("en-NG", {
                year: "numeric",
                month: "short",
                day: "numeric",
              })}
            </Box>
          ) : null}
        </Alert>
      ) : null}
      <ProductForm
        mode="edit"
        categories={categoryRows}
        initial={{
          id: product.id,
          name: product.name,
          priceMinor: product.priceMinor,
          currency: product.currency,
          categoryId: product.categoryId,
          stockStatus: product.stockStatus,
          stockQuantity: product.stockQuantity,
          compareAtPriceMinor: product.compareAtPriceMinor,
          description: product.description,
          images: product.images,
          videoKey: product.videoKey,
          listingType: product.listingType,
          priceType: product.priceType,
          pricePeriod: product.pricePeriod,
          attributes: product.attributes,
        }}
        onSaved={() => navigate("/dashboard/products", { replace: true })}
        onCancel={() => navigate("/dashboard/products")}
      />
      {/* Size and colour variations are a goods idea; a flat or a vacancy has
          none, and offering the grid would only invite nonsense rows. */}
      {kindCopy(product.listingType).allowsVariants ? (
        <VariantEditor
          productId={product.id}
          productPriceMinor={product.priceMinor}
          currency={product.currency}
          images={product.images}
          initialVariants={variants}
        />
      ) : null}
    </Stack>
  );
}
