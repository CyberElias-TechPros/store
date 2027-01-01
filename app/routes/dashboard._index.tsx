import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { Box, Button, Card, CardContent, Chip, Grid, Stack, Typography } from "@mui/material";
import { Link as RouterLink, redirect, useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { requireDashboardUser } from "../guards";
import { EmptyState } from "~/ui/components/EmptyState";
import { PackageIcon } from "~/ui/components/icons";
import { CopyButton } from "~/ui/components/CopyButton";
import { TimeAgo } from "~/ui/components/TimeAgo";
import type { DashboardLoaderData } from "./dashboard";

export const meta: MetaFunction = () => [
  { title: `Dashboard — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * An administrator is not a merchant, so they do not belong on the vendor home.
 *
 * Before this, an admin who owned no shop was shown the vendor empty state —
 * "Create your store" — which is the wrong offer: they came to moderate, and the
 * page invited them to open a shop instead. The console is where an admin's day
 * starts, so `/dashboard` hands them over to it.
 */
export async function loader(args: LoaderFunctionArgs) {
  const { user } = await requireDashboardUser(args);
  if (user.role === "admin") return redirect("/dashboard/console");
  return null;
}

export default function DashboardHome() {
  const { stores, origin, totals, range } = useRouteLoaderData(
    "routes/dashboard",
  ) as DashboardLoaderData;
  const store = stores[0];
  const productCount = totals.productCount;

  if (!store) {
    /*
     * A signed-in person with no shop is not an unfinished vendor.
     *
     * Everybody who signs in to save a search, keep a list of shops they like
     * or leave a review lands here, and until now the only thing this page said
     * to them was "create your store" — which answers a question they did not
     * ask. They are a buyer, which is the larger half of the market and the
     * half the platform has never given an account to.
     *
     * So: what a buyer's account is *for*, and one honest door to selling for
     * the minority who came to sell. There is deliberately no fake dashboard
     * below it — order history and saved searches are not built, and a card
     * counting zero of something that does not exist is worse than a sentence
     * saying so.
     */
    return (
      <Stack spacing={2}>
        <WorkspacePanel eyebrow="Account">
          <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
            Your account
          </Typography>
          <Typography variant="body2" color="text.secondary">
            You are signed in as a buyer. {BRAND_NAME} keeps the shopping side small on purpose: the
            conversation, the price and the delivery all happen with the seller, and we never stand
            between you and them.
          </Typography>
        </WorkspacePanel>

        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle2" gutterBottom>
              What having an account does
            </Typography>
            <Stack component="ul" spacing={1} sx={{ pl: 2.5, m: 0 }}>
              <Typography component="li" variant="body2">
                Leaving a review on something you actually enquired about — reviews here need a real
                “Chat to buy” tap, which is why they are worth reading.
              </Typography>
              <Typography component="li" variant="body2">
                Reporting a listing or a shop, and having the report traceable.
              </Typography>
              <Typography component="li" variant="body2">
                Keeping your saved items across devices —{" "}
                <RouterLink
                  to="/dashboard/saved"
                  className="font-semibold text-green underline-offset-4 hover:underline"
                >
                  see your list
                </RouterLink>
                .
              </Typography>
            </Stack>
          </CardContent>
        </Card>

        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle2" gutterBottom>
              Thinking of selling?
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              A shop is free, takes about a minute, and buyers reach you on your own WhatsApp —
              nothing is paid for here and no commission is taken.
            </Typography>
            <Button component={RouterLink} to="/dashboard/onboarding" variant="outlined">
              Open a store
            </Button>
          </CardContent>
        </Card>
      </Stack>
    );
  }

  const storeUrl = `${origin}/store/${store.slug}`;
  const queue = totals.nextMoves;

  return (
    <Stack spacing={3}>
      <WorkspacePanel eyebrow="Shop counter">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800, overflowWrap: "anywhere" }}>
          {store.title}
        </Typography>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: "center", mt: 1, flexWrap: "wrap", rowGap: 1 }}
        >
          <Chip
            label={store.status === "published" ? "Live in the market" : store.status}
            size="small"
            color={store.status === "published" ? "success" : "default"}
          />
          <Typography variant="body2" color="text.secondary">
            {store.city ? `${store.city}, ` : ""}
            {store.country}
          </Typography>
          <Typography variant="body2" sx={{ color: "text.disabled" }} aria-hidden="true">
            ·
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {totals.publishedCount} live {totals.publishedCount === 1 ? "item" : "items"}
          </Typography>
        </Stack>
      </WorkspacePanel>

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
                bgcolor: "background.default",
                border: 1,
                borderColor: "divider",
                px: 1.5,
                py: 0.75,
                borderRadius: 3,
                flexGrow: 1,
                minWidth: 0,
                fontSize: { xs: 14, sm: 16 },
                overflowWrap: "anywhere",
              }}
            >
              {storeUrl}
            </Typography>
            <CopyButton value={storeUrl}>Copy link</CopyButton>
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
            One link replaces twenty Status images — and it keeps working after 24 hours.
          </Typography>
        </CardContent>
      </Card>

      {/* The pulse. Three numbers, each with the label the launch gate pins:
          what happened, what it produced, and how much of the catalogue is
          actually on the shelf. Views without chats is the number that should
          worry a vendor, so they sit side by side rather than on two screens. */}
      <Grid container spacing={2}>
        {[
          { label: "Product views", value: totals.viewCount, note: "all time" },
          { label: "WhatsApp clicks", value: totals.waClicks, note: "chats started" },
          {
            label: "Products",
            value: `${totals.publishedCount}/${productCount} live`,
            note: totals.publishedCount === productCount ? "nothing hidden" : "some not public",
          },
        ].map((stat, index) => (
          /* Two numbers abreast on a phone and the third full width beneath
             them, so the pulse fits one screen; three across from `sm`. */
          <Grid key={stat.label} size={{ xs: index === 2 ? 12 : 6, sm: 4 }}>
            <Card variant="outlined" sx={{ height: "100%" }}>
              <CardContent sx={{ p: { xs: 1.75, sm: 2 } }}>
                <Typography
                  variant="caption"
                  sx={{ textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 800 }}
                >
                  {stat.label}
                </Typography>
                <Typography
                  variant="h5"
                  component="p"
                  sx={{
                    fontWeight: 800,
                    fontFamily: (t) => t.typography.h1.fontFamily,
                    mt: 0.5,
                    fontSize: { xs: "1.25rem", sm: "1.5rem" },
                    overflowWrap: "anywhere",
                  }}
                >
                  {stat.value}
                </Typography>
                <Typography variant="caption" sx={{ color: "primary.main", fontWeight: 700 }}>
                  {stat.note}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      {/* Do next. Derived from the merchant's own rows (see getVendorTotals):
          a sold-out item is losing chats now, a draft is invisible, and a
          listing with views but no clicks has a price or photo worth a second
          look. The card says what to do and links straight to the editor. */}
      {queue.length > 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle2" color="text.secondary" gutterBottom>
              Do next
            </Typography>
            <Stack spacing={1}>
              {queue.map((move) => (
                <Stack
                  key={move.id}
                  direction={{ xs: "column", sm: "row" }}
                  spacing={1.5}
                  sx={{
                    alignItems: { sm: "center" },
                    justifyContent: "space-between",
                    border: 1,
                    borderColor: "divider",
                    borderRadius: 4,
                    px: 2,
                    py: 1.5,
                    gap: 1.5,
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.5 }}
                    >
                      <Chip
                        size="small"
                        label={
                          move.kind === "sold_out"
                            ? "sold out"
                            : move.kind === "draft"
                              ? "draft"
                              : "no chats yet"
                        }
                        color={
                          move.kind === "sold_out"
                            ? "error"
                            : move.kind === "draft"
                              ? "warning"
                              : "default"
                        }
                      />
                      <Typography
                        variant="body2"
                        sx={{ fontWeight: 700, minWidth: 0, overflowWrap: "anywhere" }}
                      >
                        {move.name}
                      </Typography>
                    </Stack>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: "block", mt: 0.5 }}
                    >
                      {move.detail}
                    </Typography>
                  </Box>
                  <Button
                    component={RouterLink}
                    to={`/dashboard/products/${move.id}`}
                    size="small"
                    variant={move.kind === "sold_out" ? "contained" : "outlined"}
                    sx={{ flexShrink: 0 }}
                  >
                    {move.action}
                  </Button>
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      ) : null}

      <Card variant="outlined">
        <CardContent>
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: "baseline",
              justifyContent: "space-between",
              flexWrap: "wrap",
              rowGap: 0.5,
            }}
          >
            <Typography variant="subtitle2" color="text.secondary">
              {range.rangeLabel}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {range.totals.views} views · {range.totals.waClicks} clicks
            </Typography>
          </Stack>

          {/* Bars are plain divs: no chart library on a page vendors open on
              mobile data, and it renders identically with JS disabled. */}
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "flex-end", mt: 1.5 }}>
            {range.days.map((day) => {
              const peak = Math.max(...range.days.map((d) => d.views), 1);
              return (
                <Box
                  key={day.day}
                  sx={{ flexGrow: 1, flexBasis: 0, minWidth: 0, textAlign: "center" }}
                >
                  <Box
                    title={`${day.day}: ${day.views} views, ${day.waClicks} WhatsApp clicks`}
                    sx={{
                      height: `${Math.max(3, Math.round((day.views / peak) * 48))}px`,
                      borderRadius: 1,
                      bgcolor:
                        day.waClicks > 0
                          ? "primary.main"
                          : day.views > 0
                            ? "primary.light"
                            : "action.hover",
                    }}
                  />
                  <Typography
                    variant="caption"
                    sx={{ fontSize: { xs: 10, sm: 11 }, color: "text.secondary", display: "block" }}
                  >
                    {day.day.slice(5)}
                  </Typography>
                </Box>
              );
            })}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
            Today updates live; earlier days come from the nightly rollup. A darker bar is a day
            somebody started a chat.
          </Typography>
        </CardContent>
      </Card>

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
                    <TimeAgo value={enquiry.createdAt} />
                  </Typography>
                </Stack>
              ))}
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
              These happened in the last few minutes to days. The chat itself lives in your WhatsApp
              — {BRAND_NAME} never reads it.
            </Typography>
          </CardContent>
        </Card>
      ) : null}

      {productCount === 0 ? (
        <EmptyState
          title="Add your first product"
          description="Photo, name, price, category — publishing takes under 30 seconds."
          action={
            <Button
              component={RouterLink}
              to="/dashboard/products/new"
              variant="contained"
              size="large"
            >
              Add your first product
            </Button>
          }
          icon={<PackageIcon className="size-7" />}
        />
      ) : queue.length === 0 ? (
        /* Nothing needs doing — say so, then offer the one growth action. A
           dashboard that always shows a to-do list teaches vendors to ignore
           it; one that can say "you are clear" earns the days it does not. */
        <Card variant="outlined" sx={{ bgcolor: "primary.light", borderColor: "primary.light" }}>
          <CardContent>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
              sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
            >
              <Box>
                <Typography sx={{ fontWeight: 800 }}>Your catalogue is live and tidy</Typography>
                <Typography variant="body2" color="text.secondary">
                  Every product is published and in stock. The next move is a new one.
                </Typography>
              </Box>
              <Button
                component={RouterLink}
                to="/dashboard/products/new"
                variant="contained"
                sx={{ flexShrink: 0 }}
              >
                Add another product
              </Button>
            </Stack>
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}
