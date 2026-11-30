import { AppBar, Box, Button, Chip, Container, Toolbar, Typography } from "@mui/material";
import { count, eq } from "drizzle-orm";
import { NavLink, Outlet, redirect, useLoaderData, useNavigate } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { merchants, products, stores } from "~/lib/db/schema";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";

export const meta: MetaFunction = () => [{ title: "Dashboard — Store" }];

export type DashboardLoaderData = {
  user: { id: string; email: string; role: string };
  origin: string;
  productCount: number;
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
  const storeRows = await listStoresForUser(db, user.id);

  const countRows = await db
    .select({ value: count() })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, user.id));
  const productCount = countRows[0]?.value ?? 0;

  const origin = new URL(request.url).origin;
  return { user, origin, productCount, stores: storeRows } satisfies DashboardLoaderData;
}

const NAV = [
  { to: "/dashboard", label: "Overview", end: true },
  { to: "/dashboard/products", label: "Products", end: false },
  { to: "/dashboard/settings", label: "Settings", end: false },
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
          <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: -0.5 }}>
            Store
            <Box component="span" sx={{ color: "primary.main" }}>
              .
            </Box>
          </Typography>

          {hasStore ? (
            <Box sx={{ display: "flex", gap: 0.5 }}>
              {NAV.map((item) => (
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
          ) : null}

          <Box sx={{ flexGrow: 1 }} />

          {store ? (
            <Chip
              label={`/store/${store.slug}`}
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
      <Container maxWidth="md" sx={{ py: 4 }}>
        <Outlet />
      </Container>
    </Box>
  );
}
