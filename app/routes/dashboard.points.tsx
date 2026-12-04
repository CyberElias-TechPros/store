import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData, useRevalidator } from "react-router";
import { eq } from "drizzle-orm";
import { BRAND_NAME } from "~/lib/brand";
import { stores as stores_, users } from "~/lib/db/schema";
import { listStoresForUser } from "~/modules/auth/session";
import { listProductsForUser } from "~/modules/products/service";
import {
  BOOST_SPECS,
  PLANS,
  POINT_PACKS,
  type BoostKind,
  type PlanId,
} from "~/modules/monetization/plans";
import { requireDashboardUser } from "../guards";

export const meta: MetaFunction = () => [
  { title: `Points, Plans & Boosts — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const [userRow] = await db
    .select({
      pointsBalance: users.pointsBalance,
      referralCode: users.referralCode,
    })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);

  const stores = await listStoresForUser(db, user.id);
  const products = await listProductsForUser(db, user.id);
  const primary = stores[0] ?? null;

  // `listStoresForUser` deliberately selects the public storefront columns, so
  // the plan is read separately rather than widening a query five other routes
  // depend on.
  const [planRow] = primary
    ? await db
        .select({ plan: stores_.plan, planExpiresAt: stores_.planExpiresAt })
        .from(stores_)
        .where(eq(stores_.id, primary.id))
        .limit(1)
    : [];

  return {
    pointsBalance: userRow?.pointsBalance ?? 0,
    referralCode: userRow?.referralCode ?? "",
    store: primary ? { ...primary, plan: planRow?.plan ?? "free" } : null,
    products: products.filter((p) => p.status === "published"),
  };
}

export default function DashboardPoints() {
  const { pointsBalance, referralCode, store, products } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id ?? "");
  const [selectedBoost, setSelectedBoost] = useState<BoostKind>("featured");

  const inviteUrl = referralCode ? `https://bizz.name.ng/login?ref=${referralCode}` : "";

  async function handleCheckin() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/monetization/points/checkin", { method: "POST" });
      const data = (await res.json()) as { error?: string; pointsAwarded?: number };
      if (!res.ok) {
        setMessage({ type: "error", text: data.error ?? "Check-in failed" });
      } else {
        setMessage({
          type: "success",
          text: `Checked in! +${data.pointsAwarded ?? 10} pts added.`,
        });
        revalidator.revalidate();
      }
    } catch {
      setMessage({ type: "error", text: "Network error" });
    } finally {
      setBusy(false);
    }
  }

  async function handlePaystack(kind: "plan" | "points", targetId: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/monetization/paystack/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          targetId,
          storeId: store?.id,
          callbackUrl: `${window.location.origin}/dashboard/points`,
        }),
      });
      const data = (await res.json()) as { authorizationUrl?: string; error?: string };
      if (!res.ok || !data.authorizationUrl) {
        setMessage({ type: "error", text: data.error ?? "Could not start Paystack checkout" });
      } else {
        // `window.location.assign` rather than `.href = …`: identical behaviour,
        // and the React Compiler can see it is a side effect rather than a write
        // to a value defined outside the component.
        window.location.assign(data.authorizationUrl);
      }
    } catch {
      setMessage({ type: "error", text: "Network error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleBoost() {
    if (!selectedProductId) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/monetization/boosts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: selectedProductId, kind: selectedBoost }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMessage({ type: "error", text: data.error ?? "Boost failed" });
      } else {
        setMessage({ type: "success", text: "Product boosted! It will appear higher in feeds." });
        revalidator.revalidate();
      }
    } catch {
      setMessage({ type: "error", text: "Network error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={3} sx={{ maxWidth: 900, mx: "auto", py: { xs: 0, sm: 1 } }}>
      <Box>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>
          Points, Plans &amp; Boosts
        </Typography>
        <Typography color="text.secondary">
          Earn points daily, invite friends, upgrade your store plan, or boost products.
        </Typography>
      </Box>

      {message ? <Alert severity={message.type}>{message.text}</Alert> : null}

      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="overline" color="text.secondary">
              Points Balance
            </Typography>
            <Typography
              variant="h3"
              component="p"
              sx={{ fontWeight: 700, my: 1, overflowWrap: "anywhere" }}
            >
              {pointsBalance} pts
            </Typography>
            <Button variant="contained" disabled={busy} onClick={handleCheckin}>
              Daily Check-in (+10 pts)
            </Button>
          </CardContent>
        </Card>

        <Card sx={{ flex: 1 }}>
          <CardContent>
            <Typography variant="overline" color="text.secondary">
              Refer &amp; Earn
            </Typography>
            <Typography variant="body2" sx={{ my: 1 }}>
              Earn +50 pts when a friend signs up and +100 pts when they open a store.
            </Typography>
            {inviteUrl ? (
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
                <TextField
                  size="small"
                  fullWidth
                  value={inviteUrl}
                  sx={{ minWidth: 0 }}
                  slotProps={{ input: { readOnly: true } }}
                />
                <Button
                  variant="outlined"
                  onClick={() => {
                    void navigator.clipboard.writeText(inviteUrl);
                    setMessage({ type: "success", text: "Invite link copied!" });
                  }}
                >
                  Copy
                </Button>
              </Stack>
            ) : null}
          </CardContent>
        </Card>
      </Stack>

      <Card>
        <CardContent>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }} gutterBottom>
            Boost a Product
          </Typography>
          {products.length === 0 ? (
            <Typography color="text.secondary">Publish a product first to boost it.</Typography>
          ) : (
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
              sx={{ alignItems: "stretch" }}
            >
              <TextField
                select
                label="Product"
                size="small"
                fullWidth
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
              >
                {products.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Boost"
                size="small"
                fullWidth
                value={selectedBoost}
                onChange={(e) => setSelectedBoost(e.target.value as BoostKind)}
              >
                {Object.values(BOOST_SPECS).map((b) => (
                  <MenuItem key={b.kind} value={b.kind}>
                    {b.label} ({b.pointsCost} pts)
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="contained"
                disabled={busy}
                onClick={handleBoost}
                sx={{ flexShrink: 0 }}
              >
                Boost now
              </Button>
            </Stack>
          )}
        </CardContent>
      </Card>

      <Box>
        <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }} gutterBottom>
          Store Plans
        </Typography>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          {(Object.keys(PLANS) as PlanId[]).map((planId) => {
            const p = PLANS[planId];
            const isCurrent = store?.plan === planId;
            return (
              <Card key={planId} sx={{ flex: 1 }}>
                <CardContent>
                  <Stack
                    direction="row"
                    sx={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 1,
                    }}
                  >
                    <Typography variant="h6" component="h3" sx={{ fontWeight: 700 }}>
                      {p.name}
                    </Typography>
                    {isCurrent ? <Chip label="Current" color="primary" size="small" /> : null}
                  </Stack>
                  <Typography variant="h5" component="p" sx={{ fontWeight: 700, my: 1 }}>
                    {p.priceMonthlyNgnMinor === 0
                      ? "Free"
                      : `₦${(p.priceMonthlyNgnMinor / 100).toLocaleString()}/mo`}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {p.maxProducts === null
                      ? "Unlimited products"
                      : `Up to ${p.maxProducts} products`}{" "}
                    · {p.maxVideos} videos {p.verifiedBadge ? "· Verified badge" : ""}
                  </Typography>
                  {planId !== "free" && !isCurrent ? (
                    <Button
                      variant="outlined"
                      fullWidth
                      disabled={busy || !store}
                      onClick={() => handlePaystack("plan", planId)}
                    >
                      Upgrade to {p.name}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      </Box>

      <Box>
        <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }} gutterBottom>
          Buy Points
        </Typography>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          {POINT_PACKS.map((pack) => (
            <Card key={pack.id} sx={{ flex: 1 }}>
              <CardContent>
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                  {pack.name}
                </Typography>
                <Typography variant="h6" component="p" sx={{ my: 1 }}>
                  ₦{(pack.priceNgnMinor / 100).toLocaleString()}
                </Typography>
                <Button
                  variant="outlined"
                  fullWidth
                  disabled={busy}
                  onClick={() => handlePaystack("points", pack.id)}
                >
                  Buy {pack.points} pts
                </Button>
              </CardContent>
            </Card>
          ))}
        </Stack>
      </Box>
    </Stack>
  );
}
