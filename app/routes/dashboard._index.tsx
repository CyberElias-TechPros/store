import { Box, Button, Card, CardContent, Chip, Grid, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useRouteLoaderData } from "react-router";
import type { MetaFunction } from "react-router";
import { EmptyState } from "~/ui/components/EmptyState";
import { CopyButton } from "~/ui/components/CopyButton";
import { timeAgo } from "~/lib/domain/time";
import type { DashboardLoaderData } from "./dashboard";

export const meta: MetaFunction = () => [{ title: "Dashboard — Store" }];

export default function DashboardHome() {
  const { stores, origin, totals } = useRouteLoaderData("routes/dashboard") as DashboardLoaderData;
  const store = stores[0];
  const productCount = totals.productCount;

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
          { label: "Product views", value: totals.viewCount },
          { label: "WhatsApp clicks", value: totals.waClicks },
          { label: "Products", value: `${totals.publishedCount}/${productCount} live` },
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

      {totals.recentEnquiries.length > 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Latest WhatsApp clicks
            </Typography>
            <Stack spacing={1.5}>
              {totals.recentEnquiries.map((enquiry) => (
                <Stack
                  key={enquiry.id}
                  direction="row"
                  spacing={1.5}
                  sx={{ alignItems: "center", justifyContent: "space-between" }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" noWrap>
                      {enquiry.productName ?? "Removed product"}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {enquiry.referrerHost ? `via ${enquiry.referrerHost}` : "direct visit"}
                    </Typography>
                  </Box>
                  <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
                    {timeAgo(enquiry.createdAt)}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      ) : null}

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
