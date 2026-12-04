import { Box, Button, Container, Typography } from "@mui/material";
import {
  Link as RouterLink,
  NavLink,
  Outlet,
  redirect,
  useLoaderData,
} from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";
import { getVendorRange } from "~/modules/analytics/series";
import type { VendorRange } from "~/modules/analytics/series";
import { getVendorTotals } from "~/modules/storefront/service";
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
};

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const user = await getUserForSession(db, token);
  if (!user) return redirect("/login");

  const [storeRows, totals, range] = await Promise.all([
    listStoresForUser(db, user.id),
    getVendorTotals(db, user.id),
    getVendorRange(db, user.id),
  ]);

  const origin = new URL(request.url).origin;
  return { user, origin, totals, range, stores: storeRows } satisfies DashboardLoaderData;
}

const NAV = [
  { to: "/dashboard", label: "Overview", end: true },
  { to: "/dashboard/products", label: "Products", end: false },
  { to: "/dashboard/reviews", label: "Reviews", end: false },
  { to: "/dashboard/settings", label: "Settings", end: false },
];

/** Admin-only section. Vendors never see these links and get a 404 if they guess the URL. */
const ADMIN_NAV = [
  { to: "/dashboard/reports", label: "Reports", end: false },
  { to: "/dashboard/appeals", label: "Appeals", end: false },
  { to: "/dashboard/audit", label: "Audit log", end: false },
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

  const items = user.role === "admin" ? [...NAV, ...ADMIN_NAV] : hasStore ? NAV : [];

  return (
    <Box
      sx={{
        minHeight: "100dvh",
        bgcolor: "background.default",
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
      }}
    >
      {/* Rail: fixed on desktop, stacked above the work on a phone. A drawer
          would hide the way out behind a tap, which is the isolation problem
          again in a smaller font. */}
      <Box
        component="nav"
        aria-label="Dashboard"
        sx={{
          bgcolor: inkPanel.bg,
          color: inkPanel.text,
          display: "flex",
          flexDirection: "column",
          gap: 0.5,
          px: { xs: 2, md: 1.75 },
          py: { xs: 2, md: 2.25 },
          width: { xs: "100%", md: 236 },
          flexShrink: 0,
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
            pb: { xs: 1.5, md: 2 },
            borderRadius: 2,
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
            display: "flex",
            gap: 0.5,
            flexWrap: { xs: "wrap", md: "nowrap" },
            flexDirection: { xs: "row", md: "column" },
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
              sx={{
                justifyContent: { xs: "center", md: "flex-start" },
                fontWeight: 600,
                color: inkPanel.textSoft,
                borderRadius: 3,
                px: 1.5,
                minHeight: 40,
                "&:hover": { bgcolor: inkPanel.hover, color: "#ffffff" },
                "&.active": { bgcolor: inkPanel.active, color: "#ffffff", fontWeight: 700 },
              }}
            >
              {item.label}
            </Button>
          ))}
        </Box>

        <Box sx={{ mt: { md: "auto" }, pt: { xs: 1.5, md: 3 }, display: "grid", gap: 1 }}>
          {store ? (
            <Button
              component={RouterLink}
              to={`/store/${store.slug}`}
              size="small"
              variant="text"
              sx={{
                justifyContent: "flex-start",
                color: inkPanel.chat,
                fontWeight: 700,
                borderRadius: 3,
                px: 1.5,
                minHeight: 40,
                "&:hover": { bgcolor: inkPanel.hover, color: inkPanel.chat },
              }}
            >
              View my store · /store/{store.slug}
            </Button>
          ) : null}
          <Typography
            sx={{ px: 1.5, fontSize: 12.5, color: inkPanel.textFaint, wordBreak: "break-all" }}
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
        sx={{ py: { xs: 3, md: 4 }, px: { xs: 2.5, md: 4 }, minWidth: 0, flex: 1 }}
      >
        <Outlet />
      </Container>
    </Box>
  );
}
