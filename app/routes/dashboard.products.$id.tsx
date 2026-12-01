import { Stack } from "@mui/material";
import { asc } from "drizzle-orm";
import { useNavigate, useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { guardLoader, requireDashboardUser } from "../guards";
import { categories } from "~/lib/db/schema";
import { getProductForUser } from "~/modules/products/service";
import { ProductForm } from "~/ui/components/ProductForm";

export const meta: MetaFunction = () => [
  { title: `Edit product — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  return guardLoader(async () => {
    const { db, user } = await requireDashboardUser(args);
    const product = await getProductForUser(db, user.id, args.params.id ?? "");
    const categoryRows = await db
      .select({ id: categories.id, slug: categories.slug, name: categories.name })
      .from(categories)
      .orderBy(asc(categories.sortOrder));
    return { product, categories: categoryRows };
  });
}

export default function EditProduct() {
  const { product, categories: categoryRows } = useRouteLoaderData(
    "routes/dashboard.products.$id",
  ) as {
    product: {
      id: string;
      name: string;
      priceMinor: number;
      currency: string;
      categoryId: string | null;
      stockStatus: "in_stock" | "out_of_stock";
      description: string | null;
      images: string[];
    };
    categories: Array<{ id: string; slug: string; name: string }>;
  };
  const navigate = useNavigate();

  return (
    <Stack spacing={2}>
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
          description: product.description,
          images: product.images,
        }}
        onSaved={() => navigate("/dashboard/products", { replace: true })}
        onCancel={() => navigate("/dashboard/products")}
      />
    </Stack>
  );
}
