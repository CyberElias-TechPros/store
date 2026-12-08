import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { Button, Stack, Typography } from "@mui/material";
import { Outlet, useLocation, useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { Link as RouterLink } from "react-router";
import type { MetaFunction } from "react-router";
import type { DashboardLoaderData } from "./dashboard";

export const meta: MetaFunction = () => [
  { title: `Products — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/** Products section layout: heading + new-product action + child outlet. */
export default function ProductsLayout() {
  const { stores } = useRouteLoaderData("routes/dashboard") as DashboardLoaderData;
  const hasStore = stores.length > 0;
  const { pathname } = useLocation();
  const onNew = pathname.endsWith("/products/new");
  const onEdit = pathname !== "/dashboard/products" && !onNew;

  return (
    <Stack spacing={3}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={{ xs: 1.5, sm: 2 }}
        sx={{ alignItems: { xs: "stretch", sm: "center" }, justifyContent: "space-between" }}
      >
        <WorkspacePanel eyebrow="Shop counter" sx={{ minWidth: 0 }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
            {onNew ? "Add a listing" : onEdit ? "Edit listing" : "Products"}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {hasStore
              ? onNew || onEdit
                ? "Review the listing details and availability before publishing."
                : "Everything in your catalogue — edit, duplicate, toggle stock."
              : "Create your store first, then add products."}
          </Typography>
        </WorkspacePanel>
        {hasStore && !onNew && !onEdit ? (
          <Button
            component={RouterLink}
            to="/dashboard/products/new"
            variant="contained"
            sx={{ flexShrink: 0, alignSelf: { xs: "flex-start", sm: "center" } }}
          >
            New product
          </Button>
        ) : null}
      </Stack>
      <Outlet />
    </Stack>
  );
}
