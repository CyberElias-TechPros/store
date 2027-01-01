import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { Box, Button, Card, CardContent, Chip, Divider, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import { listStoresForUser } from "~/modules/auth/session";
import { getVendorInsights } from "~/modules/analytics/insights";
import { getVendorRange } from "~/modules/analytics/series";

export const meta: MetaFunction = () => [
  { title: `Insights — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * The seller's own numbers, in one place.
 *
 * Jiji sells a "Seller Insights" report as a paid extra. The numbers behind it
 * are not new here — `analytics/rollup.ts` already attributes every view and
 * every WhatsApp click to a UTC day — but a dashboard a vendor has to remember
 * to open is a dashboard most vendors never open, and a vendor who sees nothing
 * concludes the platform does nothing for them.
 *
 * This page is the same report the monthly email sends, available on demand.
 * Every figure is one the platform recorded; nothing is estimated or modelled.
 */
export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const storeRows = await listStoresForUser(db, user.id);
  if (storeRows.length === 0) return { stores: [], insights: null, range: null };

  // One store per vendor in v1, but the query is written for the general case:
  // a vendor with several stores gets the first one's numbers here, and the
  // monthly email sends one report per store.
  const store = storeRows[0]!;
  const [insights, range] = await Promise.all([
    getVendorInsights(db, store.id),
    getVendorRange(db, user.id),
  ]);
  return { stores: storeRows, insights, range };
}

export default function DashboardInsights() {
  const { stores, insights, range } = useLoaderData<typeof loader>();

  if (!insights) {
    return (
      <Stack spacing={2.5}>
        <WorkspacePanel eyebrow="Your numbers">
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            Insights
          </Typography>
          <Typography color="text.secondary">
            Open a store and publish a listing first — these are the numbers your listings produce.
          </Typography>
        </WorkspacePanel>
        <Button
          component={RouterLink}
          to="/dashboard"
          variant="contained"
          sx={{ alignSelf: "flex-start" }}
        >
          Go to your dashboard
        </Button>
      </Stack>
    );
  }

  const change =
    insights.previousViews > 0
      ? ((insights.views - insights.previousViews) / insights.previousViews) * 100
      : null;

  return (
    <Stack spacing={2.5}>
      <WorkspacePanel eyebrow={`${insights.monthLabel} report`}>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
          Insights
        </Typography>
        <Typography color="text.secondary">
          {insights.storeTitle} — every number here is one we recorded. We take no commission and
          never hold your money.
        </Typography>
      </WorkspacePanel>

      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <Card variant="outlined" sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="overline" color="text.secondary">
              Views
            </Typography>
            <Typography variant="h4" sx={{ fontWeight: 700, my: 0.5 }}>
              {insights.views.toLocaleString("en-NG")}
            </Typography>
            {change !== null ? (
              <Chip
                size="small"
                color={change >= 0 ? "success" : "default"}
                variant="outlined"
                label={`${Math.abs(change).toFixed(0)}% ${change >= 0 ? "more" : "fewer"} than last month`}
              />
            ) : (
              <Typography variant="caption" color="text.secondary">
                No previous month to compare against
              </Typography>
            )}
          </CardContent>
        </Card>

        <Card variant="outlined" sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="overline" color="text.secondary">
              WhatsApp messages
            </Typography>
            <Typography variant="h4" sx={{ fontWeight: 700, my: 0.5 }}>
              {insights.waClicks.toLocaleString("en-NG")}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {insights.chatRate !== null
                ? `${insights.chatRate.toFixed(1)}% of viewers messaged you`
                : "No views yet"}
            </Typography>
          </CardContent>
        </Card>

        <Card variant="outlined" sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="overline" color="text.secondary">
              Busiest day
            </Typography>
            <Typography variant="h6" sx={{ fontWeight: 700, my: 0.5 }}>
              {insights.bestDay ? insights.bestDay.day : "—"}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {insights.bestDay
                ? `${insights.bestDay.views} views, ${insights.bestDay.waClicks} messages`
                : "No traffic this month"}
            </Typography>
          </CardContent>
        </Card>
      </Stack>

      <Card variant="outlined">
        <CardContent>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }} gutterBottom>
            Most viewed listings
          </Typography>
          {insights.topListings.length === 0 ? (
            <Typography color="text.secondary">
              No published listings yet. Post one and it gets a fresh position in the newest-first
              feed.
            </Typography>
          ) : (
            <Stack divider={<Divider flexItem />} spacing={1.25}>
              {insights.topListings.map((listing) => (
                <Stack
                  key={listing.id}
                  direction="row"
                  spacing={1.5}
                  sx={{ alignItems: "center", justifyContent: "space-between" }}
                >
                  <Typography
                    component={RouterLink}
                    to={`/product/${listing.slug}`}
                    sx={{
                      fontWeight: 600,
                      color: "text.primary",
                      textDecoration: "none",
                      "&:hover": { textDecoration: "underline" },
                      minWidth: 0,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {listing.name}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
                    {listing.views} views · {listing.waClicks} messages
                  </Typography>
                </Stack>
              ))}
            </Stack>
          )}
          {insights.quietListings > 0 ? (
            <Box sx={{ mt: 2 }}>
              <Chip
                variant="outlined"
                label={`${insights.quietListings} ${insights.quietListings === 1 ? "listing had" : "listings had"} no views this month`}
              />
            </Box>
          ) : null}
        </CardContent>
      </Card>

      {range ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }} gutterBottom>
              Last 7 days
            </Typography>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: "flex-end", height: 80 }}>
              {range.days.map((day) => {
                // Bars are relative to the best day in the window, so a quiet
                // week still shows its shape instead of a flat line of zeros.
                const peak = Math.max(...range.days.map((d) => d.views), 1);
                const height = Math.round((day.views / peak) * 72);
                return (
                  <Box
                    key={day.day}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      height: 72,
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "flex-end",
                      alignItems: "center",
                    }}
                    title={`${day.day}: ${day.views} views, ${day.waClicks} messages`}
                  >
                    <Box
                      sx={{
                        width: "100%",
                        maxWidth: 28,
                        height: Math.max(height, day.views > 0 ? 3 : 1),
                        borderRadius: 0.5,
                        bgcolor: day.views > 0 ? "primary.main" : "action.disabledBackground",
                      }}
                    />
                  </Box>
                );
              })}
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
              {range.days[0]?.day} to {range.days[range.days.length - 1]?.day}
            </Typography>
          </CardContent>
        </Card>
      ) : null}

      {stores.length > 1 ? (
        <Typography variant="caption" color="text.secondary">
          You have {stores.length} stores. The monthly email sends one report per store; this page
          shows {insights.storeTitle}.
        </Typography>
      ) : null}
    </Stack>
  );
}
