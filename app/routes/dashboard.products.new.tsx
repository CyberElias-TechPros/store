import { Stack } from "@mui/material";
import { redirect, useNavigate, useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { requireDashboardUser } from "../guards";
import { getOwnedStoreIdForUser } from "~/modules/products/service";
import { categories } from "~/lib/db/schema";
import { asc } from "drizzle-orm";
import { ProductForm } from "~/ui/components/ProductForm";

export const meta: MetaFunction = () => [
  { title: `New product — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const storeId = await getOwnedStoreIdForUser(db, user.id);
  if (!storeId) throw redirect("/dashboard/onboarding");
  const rows = await db
    .select({ id: categories.id, slug: categories.slug, name: categories.name })
    .from(categories)
    .orderBy(asc(categories.sortOrder));
  return { categories: rows };
}

export default function NewProduct() {
  const { categories } = useRouteLoaderData("routes/dashboard.products.new") as {
    categories: Array<{ id: string; slug: string; name: string }>;
  };
  const navigate = useNavigate();

  return (
    <Stack spacing={2}>
      <ProductForm
        mode="create"
        categories={categories}
        onSaved={() => navigate("/dashboard/products", { replace: true })}
        onCancel={() => navigate("/dashboard/products")}
      />
    </Stack>
  );
}
