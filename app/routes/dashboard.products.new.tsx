import { Stack } from "@mui/material";
import { redirect, useNavigate, useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { requireDashboardUser } from "../guards";
import { getOwnedStoreIdForUser } from "~/modules/products/service";
import { listCategoryOptions, type CategoryOption } from "~/modules/categories/service";
import { ProductForm } from "~/ui/components/ProductForm";

export const meta: MetaFunction = () => [
  { title: `New listing — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const storeId = await getOwnedStoreIdForUser(db, user.id);
  if (!storeId) throw redirect("/dashboard/onboarding");
  return { categories: await listCategoryOptions(db), draftScope: storeId };
}

export default function NewProduct() {
  const { categories, draftScope } = useRouteLoaderData("routes/dashboard.products.new") as {
    categories: CategoryOption[];
    draftScope: string;
  };
  const navigate = useNavigate();

  return (
    <Stack spacing={2}>
      <ProductForm
        key={draftScope}
        draftScope={draftScope}
        mode="create"
        categories={categories}
        onSaved={({ id, status }) =>
          navigate(status === "draft" && id ? `/dashboard/products/${id}` : "/dashboard/products", {
            replace: true,
          })
        }
        onCancel={() => navigate("/dashboard/products")}
      />
    </Stack>
  );
}
