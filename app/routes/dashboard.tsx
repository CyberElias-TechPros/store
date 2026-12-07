import { Box, Button, Container, Typography } from "@mui/material";
import { Link as RouterLink, NavLink, Outlet, redirectDocument, useLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { CompanyLine } from "~/ui/components/CompanyLine";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";
import { getVendorRange } from "~/modules/analytics/series";
import type { VendorRange } from "~/modules/analytics/series";
import { getVendorTotals } from "~/modules/storefront/service";
import { listVendorRequests } from "~/modules/enquiries/service";
import { inkPanel } from "~/ui/theme";
import type { VendorTotals } from "~/modules/storefront/service";

export const meta: MetaFunction = () => [
  { title: `Dashboard — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export type DashboardLoaderData = {
  user: { id: string; email: string; role: string };
  origin: string;
  totals: VendorTotals;
  range: VendorRange;
  stores: Array<{
    id: string;
    slug: string;
    title: string;
    city: string | null;
    country: string;
    whatsappE164: string;
    currency: string;
    status: string;
    logoKey: string | null;
    createdAt: Date;
  }>;
  /** The vendor's inbox, newest first — see `dashboard.requests`. */
  requests: Array<{
    id: string;
    productName: string | null;
    productSlug: string | null;
    replyUrl: string | null;
    referrerHost: string | null;
    createdAt: Date;
  }>;
};

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const user = await getUserForSession(db, token);
  if (!user) return redirectDocument("/login");

  const [storeRows, totals, range] = await Promise.all([
    listStoresForUser(db, user.id),
    getVendorTotals(db, user.id),
    getVendorRange(db, user.id),
  ]);

  // Loaded here rather than in the child route so the nav can show a count: a
  // vendor who has a request waiting should see that from any dashboard page,
  // not only after they think to open the inbox.
  const requests = await listVendorRequests(db, user.id);

  const origin = new URL(request.url).origin;
  return {
    user,
    origin,
    totals,
    range,
    stores: storeRows,
    requests,
  } satisfies DashboardLoaderData;
}

const NAV = [
  { to: "/dashboard", label: "Overview", end: true },
  { to: "/dashboard/products", label: "Products", end: false },
  { to: "/dashboard/requests", label: "Requests", end: false },
  { to: "/dashboard/reviews", label: "Reviews", end: false },
  { to: "/dashboard/settings", label: "Settings", end: false },
];

/**
 * Admin-only section. Vendors never see these links and get a 404 if they guess
 * the URL.
 *
 * Ordered by how often a moderator needs it: the queue first, then the browse
 * surfaces they reach for when a report does not explain the problem, then the
 * two diagnostic pages at the bottom.
 */
const ADMIN_NAV = [
  { to: "/dashboard/console", label: "Console", end: true },
  { to: "/dashboard/reports", label: "Reports", end: false },
  { to: "/dashboard/appeals", label: "Appeals", end: false },
  { to: "/dashboard/review-moderation", label: "Reviews", end: false },
  { to: "/dashboard/stores", label: "Stores", end: false },
  { to: "/dashboard/listings", label: "Listings", end: false },
  { to: "/dashboard/users", label: "Accounts", end: false },
  { to: "/dashboard/payments", label: "Payments", end: false },
  { to: "/dashboard/audit", label: "Audit log", end: false },
  { to: "/dashboard/system", label: "System health", end: false },
];

/**
 * The merchant console shell — Market OS.
 *
 * The storefront's dark furniture is the site's own chrome (header, footer); in
 * the dashboard the ink column is the *operations* rail, and the paper column to
 * its right is the work. That split is the whole idea of this half of the
 * product: a vendor is not browsing a shop here, they are running one, so the
 * layout is a sidebar plus a queue rather than a page of cards.
 *
 * Two links are permanent on purpose, because the isolation audit found the
 * dashboard could wall a merchant in:
 *   · the brand at the top of the rail goes to the public marketplace;
 *   · "View my store" goes to the merchant's own public shop page — the page
 *     their buyers actually see, which is the one thing a dashboard must never
 *     hide. `scripts/launch-bash.sh` §19 pins both.
 */
export default function DashboardLayout() {
  const { user, stores } = useLoaderData<typeof loader>();
  const hasStore = stores.length > 0;
  const store = stores[0];

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  /**
   * A vendor who has not opened a shop yet still gets the navigation.
   *
   * This used to be `hasStore ? NAV : []`, so a brand-new sign-in — which is
   * exactly the moment someone is least sure the product worked — landed on a
   * near-blank page with a single button and no way to tell whether they were
   * signed in at all. The Products, Reviews and Settings links would lead to an
   * empty shell at that point, so they are dropped until there is a shop to
   * manage; Overview and the Onboarding step stay, which is what makes the page
   * read as "you are in, here is your next step" rather than "nothing here".
   */
  const items =
    user.role === "admin"
      ? [...NAV, ...ADMIN_NAV]
      : hasStore
        ? NAV
        : NAV.filter((item) => item.to === "/dashboard" || item.to === "/dashboard/onboarding");

  const navButtonSx = {
    justifyContent: { xs: "center", md: "flex-start" },
    fontWeight: 600,
    color: inkPanel.textSoft,
    borderRadius: 3,
    px: 1.5,
    minHeight: 40,
    flexShrink: 0,
    whiteSpace: "nowrap",
    "&:hover": { bgcolor: inkPanel.hover, color: "#ffffff" },
    "&.active": { bgcolor: inkPanel.active, color: "#ffffff", fontWeight: 700 },
  } as const;

  return (
    <Box
      sx={{
        minHeight: "100dvh",
        bgcolor: "background.default",
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
      }}
    >
      {/* Rail: a column on desktop; on a phone or portrait tablet a compact bar
          (brand, store link, sign out) over one horizontally scrolling row of
          pills. Wrapping the pills used to cost a vendor on a 360px phone the
          first ~580px of every screen before any work appeared. A drawer would
          hide the way out behind a tap, which is the isolation problem again in
          a smaller font — so the links stay visible, they just scroll. */}
      <Box
        component="nav"
        aria-label="Dashboard"
        sx={{
          bgcolor: inkPanel.bg,
          color: inkPanel.text,
          display: "flex",
          flexDirection: "column",
          gap: { xs: 1, md: 0.5 },
          px: { xs: 2, md: 1.75 },
          py: { xs: 1.5, md: 2.25 },
          width: { xs: "100%", md: 236 },
          flexShrink: 0,
          minWidth: 0,
        }}
      >
        {/* Top row: brand on the left; on phones the store link and sign-out
            share the row so the work starts within ~110px of the top. */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            minWidth: 0,
            pb: { xs: 0, md: 2 },
          }}
        >
          <Typography
            component={RouterLink}
            to="/"
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1.25,
              fontFamily: (t) => t.typography.h1.fontFamily,
              fontSize: 20,
              fontWeight: 800,
              letterSpacing: "-0.02em",
              color: inkPanel.text,
              textDecoration: "none",
              px: 1.25,
              py: 0.5,
              borderRadius: 2,
              flexShrink: 0,
              "&:hover": { color: "#ffffff" },
            }}
          >
            {BRAND_NAME}
            <Box component="span" sx={{ color: inkPanel.chat }}>
              .
            </Box>
          </Typography>

          <Box
            sx={{
              display: { xs: "flex", md: "none" },
              alignItems: "center",
              gap: 0.5,
              ml: "auto",
              minWidth: 0,
            }}
          >
            {store ? (
              <Button
                component={RouterLink}
                to={`/store/${store.slug}`}
                size="small"
                variant="text"
                title={`View my store · /store/${store.slug}`}
                sx={{
                  color: inkPanel.chat,
                  fontWeight: 700,
                  borderRadius: 3,
                  px: 1.5,
                  minHeight: 40,
                  whiteSpace: "nowrap",
                  "&:hover": { bgcolor: inkPanel.hover, color: inkPanel.chat },
                }}
              >
                View my store
              </Button>
            ) : null}
            <Button
              onClick={logout}
              size="small"
              variant="text"
              sx={{
                color: inkPanel.textSoft,
                fontWeight: 600,
                borderRadius: 3,
                px: 1.5,
                minHeight: 40,
                whiteSpace: "nowrap",
                "&:hover": { bgcolor: inkPanel.hover, color: "#ffffff" },
              }}
            >
              Sign out
            </Button>
          </Box>
        </Box>

        {items.length > 0 ? (
          <Box
            sx={{
              display: "flex",
              gap: 0.5,
              flexDirection: { xs: "row", md: "column" },
              // One scrolling row below `md`. The negative margin lets the
              // first and last pill reach the screen edge so a half-visible
              // pill advertises that the row scrolls; the padding restores
              // the gutter inside the scroller.
              overflowX: { xs: "auto", md: "visible" },
              mx: { xs: -2, md: 0 },
              px: { xs: 2, md: 0 },
              pb: { xs: 0.5, md: 0 },
              scrollbarWidth: "none",
              "&::-webkit-scrollbar": { display: "none" },
              scrollSnapType: { xs: "x proximity", md: "none" },
              WebkitOverflowScrolling: "touch",
            }}
          >
            {items.map((item) => (
              <Button
                key={item.to}
                component={NavLink}
                to={item.to}
                end={item.end}
                size="small"
                variant="text"
                sx={{ ...navButtonSx, scrollSnapAlign: "start" }}
              >
                {item.label}
              </Button>
            ))}
          </Box>
        ) : null}

        {/* Desktop-only meta block: the full store path, the account, sign out.
            On phones the row above carries the two actions and the account
            lives in Settings, where the email is editable context, not chrome. */}
        <Box
          sx={{
            mt: { md: "auto" },
            pt: { xs: 0, md: 3 },
            display: { xs: "none", md: "grid" },
            gap: 1,
            minWidth: 0,
          }}
        >
          {store ? (
            <Button
              component={RouterLink}
              to={`/store/${store.slug}`}
              size="small"
              variant="text"
              sx={{
                justifyContent: "flex-start",
                textAlign: "left",
                color: inkPanel.chat,
                fontWeight: 700,
                borderRadius: 3,
                px: 1.5,
                minHeight: 40,
                minWidth: 0,
                overflowWrap: "anywhere",
                "&:hover": { bgcolor: inkPanel.hover, color: inkPanel.chat },
              }}
            >
              View my store · /store/{store.slug}
            </Button>
          ) : null}
          <Typography
            sx={{ px: 1.5, fontSize: 12.5, color: inkPanel.textFaint, overflowWrap: "anywhere" }}
          >
            {user.email}
            {user.role === "admin" ? " · admin" : ""}
          </Typography>
          <Button
            onClick={logout}
            size="small"
            variant="text"
            sx={{
              justifyContent: "flex-start",
              color: inkPanel.textSoft,
              fontWeight: 600,
              borderRadius: 3,
              px: 1.5,
              minHeight: 40,
              "&:hover": { bgcolor: inkPanel.hover, color: "#ffffff" },
            }}
          >
            Sign out
          </Button>
        </Box>
      </Box>

      <Container
        component="main"
        id="main-content"
        tabIndex={-1}
        maxWidth="lg"
        sx={{
          py: { xs: 2.5, sm: 3, md: 4 },
          px: { xs: 2, sm: 3, md: 4 },
          minWidth: 0,
          flex: 1,
          // The main column must be allowed to shrink below its content's
          // intrinsic width, or one long slug in a card widens the viewport.
          width: "100%",
        }}
      >
        <Outlet />

        {/*
          The company line, on every dashboard page too. A merchant console is
          still a page of the same website, and the RC number is what makes the
          platform's operator verifiable — a vendor handing over their business
          details has more reason to check it than a shopper does, not less.
          `mt-auto` pushes it to the bottom of the column so it reads as a
          footer rather than another card in the page.
        */}
        <Box component="footer" sx={{ mt: "auto", pt: 6 }}>
          <CompanyLine tone="light" />
        </Box>
      </Container>
    </Box>
  );
}
