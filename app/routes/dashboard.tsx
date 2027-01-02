import { useSyncExternalStore } from "react";
import { Alert, Box, Button, Container, ThemeProvider, Typography } from "@mui/material";
import { Link as RouterLink, NavLink, Outlet, redirectDocument, useLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { theme } from "~/ui/theme";
import { Wordmark } from "~/ui/components/SiteHeader";
import { CompanyLine } from "~/ui/components/CompanyLine";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";
import { getStoreManager } from "~/modules/stores/manager";
import { getVendorRange } from "~/modules/analytics/series";
import type { VendorRange } from "~/modules/analytics/series";
import { getVendorTotals } from "~/modules/storefront/service";
import { listVendorRequests } from "~/modules/enquiries/service";
import { unreadNotificationCount } from "~/modules/notifications/service";
import { pendingBookingCount } from "~/modules/bookings/service";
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
  /** Unread notifications, for the bell in the sidebar. */
  unreadNotifications: number;
  /**
   * The vendor's assigned manager (#41), or null. Null renders nothing: a store
   * with no manager must not advertise one.
   */
  manager: { contact: string; note: string | null } | null;
  /** Booking requests waiting on the vendor, for the same badge. */
  pendingBookings: number;
  /** The vendor's inbox, newest first — see `dashboard.requests`. */
  requests: Array<{
    id: string;
    productName: string | null;
    productSlug: string | null;
    replyUrl: string | null;
    referrerHost: string | null;
    createdAt: Date;
    buyerName?: string | null;
    buyerPhone?: string | null;
    buyerNote?: string | null;
    buyerCallUrl?: string | null;
    buyerWhatsappUrl?: string | null;
  }>;
};

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const user = await getUserForSession(db, token);
  if (!user) return redirectDocument("/login");

  const [storeRows, totals, range, unreadNotifications, pendingBookings] = await Promise.all([
    listStoresForUser(db, user.id),
    getVendorTotals(db, user.id),
    getVendorRange(db, user.id),
    unreadNotificationCount(db, user.id),
    pendingBookingCount(db, user.id),
  ]);

  // Loaded here rather than in the child route so the nav can show a count: a
  // vendor who has a request waiting should see that from any dashboard page,
  // not only after they think to open the inbox.
  const requests = await listVendorRequests(db, user.id);

  const origin = new URL(request.url).origin;
  /**
   * The vendor's assigned manager (#41), for the first store.
   *
   * Null when nobody is assigned, and the page renders nothing at all: a store
   * with no manager must not advertise one. This is the record of an assignment,
   * not an inbox — routing messages to a manager is the staffing decision, and
   * pretending otherwise would be selling a feature that does not exist.
   */
  const manager = storeRows[0] ? await getStoreManager(db, storeRows[0].id) : null;

  return {
    user,
    origin,
    totals,
    range,
    stores: storeRows,
    requests,
    unreadNotifications,
    pendingBookings,
    manager,
  } satisfies DashboardLoaderData;
}

const SELLER_NAV = [
  { to: "/dashboard", label: "Overview", end: true },
  { to: "/dashboard/products", label: "Catalogue", end: false },
  { to: "/dashboard/import", label: "Bulk import", end: false },
  { to: "/dashboard/readiness", label: "Search listing health", end: true },
  { to: "/dashboard/insights", label: "Insights", end: true },
  { to: "/dashboard/requests", label: "Inbox", end: false },
  { to: "/dashboard/customers", label: "Customers", end: false },
  { to: "/dashboard/bookings", label: "Bookings", end: false },
  { to: "/dashboard/records", label: "Receipts", end: false },
  { to: "/dashboard/reviews", label: "Reviews", end: false },
  { to: "/dashboard/verify", label: "Trust record", end: false },
  { to: "/dashboard/notifications", label: "Notifications", end: false },
  { to: "/dashboard/settings", label: "Shop settings", end: false },
  { to: "/dashboard/points", label: "Points & boosts", end: false },
];
const ACCOUNT_NAV = [
  SELLER_NAV[0],
  { to: "/dashboard/onboarding", label: "Open a store", end: true },
];

const ADMIN_NAV = [
  { to: "/dashboard/console", label: "Console", end: true },
  { to: "/dashboard/reports", label: "Reports", end: false },
  { to: "/dashboard/appeals", label: "Appeals", end: false },
  { to: "/dashboard/review-moderation", label: "Reviews", end: false },
  { to: "/dashboard/stores", label: "Stores", end: false },
  { to: "/dashboard/listings", label: "Listings", end: false },
  { to: "/dashboard/users", label: "Accounts", end: false },
  { to: "/dashboard/payments", label: "Payments", end: false },
  { to: "/dashboard/search-gaps", label: "Search gaps", end: false },
  { to: "/dashboard/audit", label: "Audit log", end: false },
  { to: "/dashboard/system", label: "System health", end: false },
];

function WorkspaceNav({ label, items }: { label: string; items: typeof SELLER_NAV }) {
  return (
    <nav aria-label={label} className="min-w-0">
      <p className="mb-1.5 px-2 text-xs font-bold tracking-[0.12em] text-ink-muted uppercase">
        {label}
      </p>
      <ul className="flex gap-1.5 overflow-x-auto pb-1 md:flex-col md:overflow-visible">
        {items.map((item) => (
          <li key={item.to} className="shrink-0">
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap ${
                  isActive ? "bg-green-soft text-green" : "text-ink-2 hover:bg-paper-dim"
                }`
              }
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const never = () => () => {};

/**
 * The dashboard is drawn in the browser. The server still checks the session and
 * loads the data, and sends both with the page; it only skips building MUI's
 * markup, which costs several times what a Worker may spend on a request and
 * which no crawler or link preview ever reads.
 */
export default function DashboardLayout() {
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  if (!inBrowser) return <DashboardLoading />;
  return (
    <ThemeProvider theme={theme}>
      <DashboardShell />
    </ThemeProvider>
  );
}

function DashboardLoading() {
  return (
    <div className="flex min-h-dvh flex-col bg-paper md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="border-b border-line bg-card px-4 py-3 md:border-r md:border-b-0 md:py-5">
        <Wordmark tone="light" />
      </div>
      <main id="main-content" tabIndex={-1} aria-busy="true" className="px-4 py-8 sm:px-6">
        <p role="status" className="text-sm font-semibold text-ink-muted">
          Loading your dashboard…
        </p>
        <noscript>
          <p className="mt-2 text-sm text-ink-2">The dashboard needs JavaScript turned on.</p>
        </noscript>
      </main>
    </div>
  );
}

function DashboardShell() {
  const { user, stores, unreadNotifications, pendingBookings, manager } =
    useLoaderData<typeof loader>();
  const store = stores[0];
  const isAdmin = user.role === "admin";

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <div className="flex min-h-dvh flex-col bg-paper md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
      <aside
        aria-label="Dashboard"
        className="min-w-0 border-b border-line bg-card px-4 py-3 md:border-r md:border-b-0 md:py-5"
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3 md:items-start">
          <RouterLink
            to="/"
            aria-label={`${BRAND_NAME} marketplace`}
            className="inline-flex shrink-0 rounded-lg"
          >
            <Wordmark tone="light" />
          </RouterLink>
          <Button
            onClick={logout}
            size="small"
            variant="outlined"
            sx={{ ml: "auto", display: { xs: "inline-flex", md: "none" } }}
          >
            Sign out
          </Button>
        </div>
        <div className="mt-3 space-y-3">
          <WorkspaceNav
            label={store ? "Shop counter" : "Account"}
            items={store ? SELLER_NAV : ACCOUNT_NAV}
          />
          {isAdmin ? <WorkspaceNav label="Administration" items={ADMIN_NAV} /> : null}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 md:flex-col md:items-stretch">
          {unreadNotifications > 0 || pendingBookings > 0 ? (
            <RouterLink
              to="/dashboard/notifications"
              className="inline-flex min-h-11 items-center justify-between gap-2 rounded-lg border border-green/30 bg-green-soft px-3 text-sm font-bold text-green"
            >
              <span>Needs you</span>
              <span className="tabular rounded-full bg-green px-2 py-0.5 text-[11px] font-extrabold text-paper">
                {unreadNotifications + pendingBookings}
              </span>
            </RouterLink>
          ) : null}
          {store ? (
            <RouterLink
              to={`/store/${store.slug}`}
              className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-bold text-green hover:bg-green-soft"
            >
              View my store
            </RouterLink>
          ) : null}
          <Typography sx={{ color: "text.secondary", fontSize: 12, overflowWrap: "anywhere" }}>
            {user.email}
          </Typography>
          <Button
            onClick={logout}
            size="small"
            variant="outlined"
            sx={{ alignSelf: "start", display: { xs: "none", md: "inline-flex" } }}
          >
            Sign out
          </Button>
        </div>
      </aside>

      <Container
        component="main"
        id="main-content"
        tabIndex={-1}
        maxWidth="xl"
        sx={{ width: "100%", minWidth: 0, py: { xs: 2, sm: 3, md: 4 } }}
      >
        {/* The vendor's assigned manager (#41), above every dashboard page.

            Rendered only when someone is actually assigned: "contact your
            manager" with nobody behind it is the same offence as an invented
            claim, and a vendor who follows it finds a dead end. */}
        {manager ? (
          <Alert severity="info" icon={false} sx={{ mb: 3, borderRadius: 3 }}>
            <strong>Your account manager</strong>
            <br />
            {manager.contact}
            {manager.note ? ` · ${manager.note}` : ""}
          </Alert>
        ) : null}
        <Outlet />
        <Box
          component="footer"
          sx={{ mt: 5, pt: 2, borderTop: "1px solid", borderColor: "divider" }}
        >
          <CompanyLine tone="light" />
        </Box>
      </Container>
    </div>
  );
}
