import { AppBar, Box, Button, Chip, Container, Toolbar, Typography } from "@mui/material";
import { Outlet, redirect, useLoaderData, useNavigate } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";

export const meta: MetaFunction = () => [{ title: "Dashboard — Store" }];

export type DashboardLoaderData = {
  user: { id: string; email: string; role: string };
  origin: string;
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
  const stores = await listStoresForUser(db, user.id);
  const origin = new URL(request.url).origin;
  return { user, origin, stores } satisfies DashboardLoaderData;
}

export default function DashboardLayout() {
  const { user, stores } = useLoaderData<typeof loader>();
  const navigate = useNavigate();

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
        <Toolbar>
          <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: -0.5, flexGrow: 1 }}>
            Store
            <Box component="span" sx={{ color: "primary.main" }}>
              .
            </Box>
          </Typography>
          {store ? (
            <Chip
              label={`/store/${store.slug}`}
              size="small"
              variant="outlined"
              sx={{ mr: 2, display: { xs: "none", sm: "flex" } }}
            />
          ) : null}
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mr: 2, display: { xs: "none", md: "block" } }}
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
