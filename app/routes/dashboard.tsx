import { AppBar, Box, Button, Chip, Container, Toolbar, Typography } from "@mui/material";
import {
  Link as RouterLink,
  NavLink,
  Outlet,
  redirect,
  useLoaderData,
  useNavigate,
} from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";
import { getVendorRange } from "~/modules/analytics/series";
import type { VendorRange } from "~/modules/analytics/series";
import { getVendorTotals } from "~/modules/storefront/service";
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
  { to: "/dashboard/settings", label: "Settings", end: false },
];

/** Admin-only section. Vendors never see these links and get a 404 if they guess the URL. */
const ADMIN_NAV = [
  { to: "/dashboard/reports", label: "Reports", end: false },
  { to: "/dashboard/audit", label: "Audit", end: false },
];

export default function DashboardLayout() {
  const { user, stores } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const hasStore = stores.length > 0;

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    navigate("/login", { replace: true });
  }

  const store = stores[0];

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar
        position="static"
        color="inherit"
        elevation={0}
        sx={{ borderBottom: 1, borderColor: "divider" }}
      >
        <Toolbar sx={{ gap: 2, flexWrap: "wrap" }}>
          {/* The AppBar brand is the dashboard's way out to the public
              marketplace — a merchant should never be walled in. */}
          <Typography
            component={RouterLink}
            to="/"
            variant="h6"
            sx={{
              fontWeight: 800,
              letterSpacing: -0.5,
              textDecoration: "none",
              color: "text.primary",
            }}
          >
            {BRAND_NAME}
            <Box component="span" sx={{ color: "primary.main" }}>
              .
            </Box>
          </Typography>

          <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
            {(user.role === "admin" ? [...NAV, ...ADMIN_NAV] : hasStore ? NAV : []).map((item) => (
              <Button
                key={item.to}
                component={NavLink}
                to={item.to}
                end={item.end}
                size="small"
                variant="text"
                sx={{
                  fontWeight: 500,
                  color: "text.secondary",
                  "&.active": { color: "primary.main", fontWeight: 700 },
                }}
              >
                {item.label}
              </Button>
            ))}
          </Box>

          <Box sx={{ flexGrow: 1 }} />

          {store ? (
            <Chip
              component={RouterLink}
              to={`/store/${store.slug}`}
              clickable
              label={`View my store · /store/${store.slug}`}
              size="small"
              variant="outlined"
              sx={{ display: { xs: "none", sm: "flex" } }}
            />
          ) : null}
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ display: { xs: "none", md: "block" } }}
          >
            {user.email}
          </Typography>
          <Button variant="outlined" size="small" onClick={logout}>
            Sign out
          </Button>
        </Toolbar>
      </AppBar>
      <Container component="main" id="main-content" tabIndex={-1} maxWidth="md" sx={{ py: 4 }}>
        <Outlet />
      </Container>
    </Box>
  );
}
