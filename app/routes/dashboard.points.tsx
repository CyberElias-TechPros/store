import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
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
import { useEffect, useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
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
      referredBy: users.referredBy,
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
    // Once a code has been applied the "have a code?" box is pointless — the
    // API refuses a second one — so the page does not offer it again.
    referralApplied: Boolean(userRow?.referredBy),
    // Invite links must point at the site the vendor is actually using, so a
    // preview or staging deployment does not hand out production links.
    origin: new URL(args.request.url).origin,
    store: primary ? { ...primary, plan: planRow?.plan ?? "free" } : null,
    products: products.filter((p) => p.status === "published"),
  };
}

/**
 * Every monetization endpoint answers with the API envelope —
 * `{ success: true, data }` or `{ success: false, error: { code, message } }`.
 * Reading it in one place keeps the handlers from ever rendering the error
 * *object* (which is exactly what used to crash this page).
 */
type Envelope<T> =
  { success: true; data: T } | { success: false; error?: { code?: string; message?: string } };

async function callApi<T>(input: string, init?: RequestInit): Promise<Envelope<T>> {
  const res = await fetch(input, init);
  const body = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (body && typeof body === "object" && "success" in body) return body;
  return { success: false, error: { message: `Request failed (${res.status})` } };
}

function errorText(env: { success: false; error?: { message?: string } }, fallback: string) {
  return env.error?.message ?? fallback;
}

export default function DashboardPoints() {
  const { pointsBalance, referralCode, referralApplied, origin, store, products } =
    useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id ?? "");
  const [selectedBoost, setSelectedBoost] = useState<BoostKind>("featured");
  const [friendCode, setFriendCode] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();

  const inviteUrl = referralCode ? `${origin}/login?ref=${referralCode}` : "";

  // Paystack sends the vendor back here with `?reference=` (and `trxref=`).
  // The webhook settles most payments on its own, but the person standing on
  // this page needs to see the outcome now — so the reference is verified
  // once, the balance/plan reloaded, and the query cleared so a refresh does
  // not re-run it.
  const paystackReference = searchParams.get("reference") ?? searchParams.get("trxref");
  // While the reference is being verified the buttons are held, derived from
  // the URL rather than a setState inside the effect.
  const verifying = Boolean(paystackReference);
  useEffect(() => {
    if (!paystackReference) return;
    let cancelled = false;
    callApi<{ alreadySettled?: boolean }>(
      `/api/v1/monetization/paystack/verify?reference=${encodeURIComponent(paystackReference)}`,
    )
      .then((result) => {
        if (cancelled) return;
        if (result.success) {
          setMessage({
            type: "success",
            text: result.data.alreadySettled
              ? "Payment confirmed — this purchase was already added to your account."
              : "Payment confirmed — your purchase has been added to your account.",
          });
          revalidator.revalidate();
        } else {
          setMessage({
            type: "error",
            text: errorText(result, "We could not confirm that payment yet."),
          });
        }
      })
      .catch(() => {
        if (!cancelled) setMessage({ type: "error", text: "Network error" });
      })
      .finally(() => {
        if (!cancelled) setSearchParams({}, { replace: true });
      });
    return () => {
      cancelled = true;
    };
    // Only the reference matters; the setters and revalidator are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paystackReference]);

  async function handleCheckin() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await callApi<{ claimed: boolean; balance: number; awarded: number }>(
        "/api/v1/monetization/claim-daily",
        { method: "POST" },
      );
      if (!result.success) {
        setMessage({ type: "error", text: errorText(result, "Check-in failed") });
      } else if (!result.data.claimed) {
        setMessage({
          type: "error",
          text: "You have already checked in today — come back tomorrow for another +10 pts.",
        });
      } else {
        setMessage({ type: "success", text: `Checked in! +${result.data.awarded} pts added.` });
        revalidator.revalidate();
      }
    } catch {
      setMessage({ type: "error", text: "Network error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleRedeemCode() {
    const code = friendCode.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await callApi<{ awarded: number }>("/api/v1/monetization/referral", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!result.success) {
        setMessage({ type: "error", text: errorText(result, "That code could not be applied") });
      } else {
        setMessage({
          type: "success",
          text: `Code applied — +${result.data.awarded} pts for you and your friend.`,
        });
        setFriendCode("");
        revalidator.revalidate();
      }
    } catch {
      setMessage({ type: "error", text: "Network error" });
    } finally {
      setBusy(false);
    }
  }

  async function handlePaystack(kind: "plan" | "points", itemId: string) {
    setBusy(true);
    setMessage(null);
    try {
      const result = await callApi<{ authorizationUrl: string }>(
        "/api/v1/monetization/paystack/initialize",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            itemId,
            callbackUrl: `${window.location.origin}/dashboard/points`,
          }),
        },
      );
      if (!result.success || !result.data.authorizationUrl) {
        setMessage({
          type: "error",
          text: result.success
            ? "Could not start Paystack checkout"
            : errorText(result, "Could not start Paystack checkout"),
        });
      } else {
        // `window.location.assign` rather than `.href = …`: identical behaviour,
        // and the React Compiler can see it is a side effect rather than a write
        // to a value defined outside the component.
        window.location.assign(result.data.authorizationUrl);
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
      const result = await callApi<{ expiresAt: string; balance: number }>(
        "/api/v1/monetization/boost",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId: selectedProductId, kind: selectedBoost }),
        },
      );
      if (!result.success) {
        setMessage({ type: "error", text: errorText(result, "Boost failed") });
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
      <WorkspacePanel eyebrow="Seller rewards">
        <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>
          Points, Plans &amp; Boosts
        </Typography>
        <Typography color="text.secondary">
          Earn points daily, invite friends, upgrade your store plan, or boost products.
        </Typography>
      </WorkspacePanel>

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
            <Button variant="contained" disabled={busy || verifying} onClick={handleCheckin}>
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
            {referralApplied ? null : (
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", minWidth: 0, mt: 2 }}
                component="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleRedeemCode();
                }}
              >
                <TextField
                  size="small"
                  fullWidth
                  label="Have a friend's code?"
                  value={friendCode}
                  onChange={(e) => setFriendCode(e.target.value.toUpperCase())}
                  sx={{ minWidth: 0 }}
                  slotProps={{ htmlInput: { maxLength: 20, autoCapitalize: "characters" } }}
                />
                <Button
                  type="submit"
                  variant="outlined"
                  disabled={busy || verifying || !friendCode.trim()}
                >
                  Apply
                </Button>
              </Stack>
            )}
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
                disabled={busy || verifying}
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
                  disabled={busy || verifying}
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
