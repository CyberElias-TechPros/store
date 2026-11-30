import { Box, Button, Card, CardContent, Chip, Grid, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useRouteLoaderData } from "react-router";
import type { MetaFunction } from "react-router";
import { EmptyState } from "~/ui/components/EmptyState";
import { CopyButton } from "~/ui/components/CopyButton";
import type { DashboardLoaderData } from "./dashboard";

export const meta: MetaFunction = () => [{ title: "Dashboard — Store" }];

export default function DashboardHome() {
  const { stores, origin, productCount } = useRouteLoaderData(
    "routes/dashboard",
  ) as DashboardLoaderData;
  const store = stores[0];

  if (!store) {
    return (
      <EmptyState
        title="Create your store"
        description="Your permanent online shop takes about a minute to set up. You can change everything later."
        action={
          <Button
            component={RouterLink}
            to="/dashboard/onboarding"
            variant="contained"
            size="large"
          >
            Open my store
          </Button>
        }
        icon={<span aria-hidden>🏪</span>}
      />
    );
  }

  const storeUrl = `${origin}/store/${store.slug}`;

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 800 }}>
          {store.title}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mt: 1 }}>
          <Chip
            label={store.status}
            size="small"
            color={store.status === "published" ? "success" : "default"}
          />
          <Typography variant="body2" color="text.secondary">
            {store.city ? `${store.city}, ` : ""}
            {store.country}
          </Typography>
        </Stack>
      </Box>

      <Card variant="outlined">
        <CardContent>
          <Typography variant="subtitle2" color="text.secondary" gutterBottom>
            Your permanent store link — put it in your WhatsApp bio
          </Typography>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={{ alignItems: { sm: "center" } }}
          >
            <Typography
              variant="body1"
              sx={{
                fontFamily: "monospace",
                bgcolor: "grey.100",
                px: 1.5,
                py: 0.75,
                borderRadius: 1,
                flexGrow: 1,
              }}
            >
              {storeUrl}
            </Typography>
            <CopyButton value={storeUrl}>Copy link</CopyButton>
          </Stack>
        </CardContent>
      </Card>

      <Grid container spacing={2}>
        {[
          { label: "Product views", value: 0 },
          { label: "WhatsApp clicks", value: 0 },
          { label: "Products", value: productCount },
        ].map((stat) => (
          <Grid key={stat.label} size={{ xs: 12, sm: 4 }}>
            <Card variant="outlined" sx={{ textAlign: "center" }}>
              <CardContent>
                <Typography variant="h5" sx={{ fontWeight: 700 }}>
                  {stat.value}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {stat.label}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      <EmptyState
        title={productCount === 0 ? "Add your first product" : "Keep your catalogue fresh"}
        description="Photo, name, price, category — publishing takes under 30 seconds."
        action={
          <Button
            component={RouterLink}
            to="/dashboard/products/new"
            variant="contained"
            size="large"
          >
            {productCount === 0 ? "Add your first product" : "Add another product"}
          </Button>
        }
        icon={<span aria-hidden>📦</span>}
      />
    </Stack>
  );
}
