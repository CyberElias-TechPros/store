import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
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
import { listCampaignsForStore } from "~/modules/monetization/sponsored";
import {
  BOOST_SPECS,
  BUMP_SPEC,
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
    // local development build does not hand out production links.
    origin: new URL(args.request.url).origin,
    store: primary ? { ...primary, plan: planRow?.plan ?? "free" } : null,
    products: products.filter((p) => p.status === "published"),
    // Sponsored campaigns for this vendor's first shop (#37). Read here rather
    // than on their own page: a campaign is a spend decision, and it belongs
    // beside the points it is paid for with.
    campaigns: primary ? await listCampaignsForStore(db, primary.id) : [],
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
  const { pointsBalance, referralCode, referralApplied, origin, store, products, campaigns } =
    useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  // Sponsored campaign form (#37). Naira in the inputs, minor units on the wire
  // — the same convention as the price fields elsewhere on this page.
  const [sponsoredProductId, setSponsoredProductId] = useState("");
  const [sponsoredBid, setSponsoredBid] = useState("50");
  const [sponsoredBudget, setSponsoredBudget] = useState("5000");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id ?? "");
  const [selectedBoost, setSelectedBoost] = useState<BoostKind>("featured");
  /**
   * Auto-renew the boost when it expires, while points last. Opt-in and off by
   * default: a vendor who buys one day of visibility should get one day, and
   * only a vendor who asks for the ladder should be charged for it.
   */
  const [autoRenew, setAutoRenew] = useState(false);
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

  /**
   * Bump the selected listing — refresh it to the top of the "newest" sort.
   *
   * Free once a week per listing, points beyond that, and never more than once
   * an hour. The free window is the honest answer to "why should I pay?": a
   * vendor who posts regularly already gets the effect for free.
   */
  async function handleBump() {
    if (!selectedProductId) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await callApi<{ free: boolean; balance: number }>(
        "/api/v1/monetization/bump",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId: selectedProductId }),
        },
      );
      if (!result.success) {
        setMessage({ type: "error", text: errorText(result, "Bump failed") });
      } else {
        setMessage({
          type: "success",
          text: result.data.free
            ? "Bumped for free — it is back at the top of the newest listings."
            : `Bumped for ${BUMP_SPEC.pointsCost} points. It is back at the top of the newest listings.`,
        });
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

  async function handleCreateCampaign() {
    if (!sponsoredProductId) {
      setMessage({ type: "error", text: "Choose a listing first." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await callApi<{ id: string }>("/api/v1/monetization/sponsored", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: sponsoredProductId,
          bidMinor: Math.round(Number(sponsoredBid) * 100),
          dailyBudgetMinor: Math.round(Number(sponsoredBudget) * 100),
        }),
      });
      if (!result.success) {
        setMessage({ type: "error", text: errorText(result, "That campaign could not start") });
      } else {
        setMessage({
          type: "success",
          text: "Campaign started. It shows above the search results.",
        });
        revalidator.revalidate();
      }
    } catch {
      setMessage({ type: "error", text: "Network error" });
    } finally {
      setBusy(false);
    }
  }

  async function toggleCampaign(id: string, current: string) {
    setBusy(true);
    setMessage(null);
    try {
      const result = await callApi<{ status: string }>(
        `/api/v1/monetization/sponsored/${id}/status`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: current === "active" ? "paused" : "active" }),
        },
      );
      if (!result.success) {
        setMessage({
          type: "error",
          text: errorText(result, "That campaign could not be changed"),
        });
      } else {
        setMessage({
          type: "success",
          text: `Campaign ${current === "active" ? "paused" : "resumed"}.`,
        });
        revalidator.revalidate();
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
          body: JSON.stringify({
            productId: selectedProductId,
            kind: selectedBoost,
            autoRenew,
          }),
        },
      );
      if (!result.success) {
        setMessage({ type: "error", text: errorText(result, "Boost failed") });
      } else {
        setMessage({
          type: "success",
          // A TOP slot is not "higher in feeds" — it is a position above every
          // other boosted listing, and the vendor should be told which one they
          // bought rather than given the wording of the cheaper product.
          text:
            selectedBoost === "top"
              ? "TOP slot bought. Your listing is at the top of its category."
              : autoRenew
                ? "Product boosted! It renews automatically while you have points."
                : "Product boosted! It will appear higher in feeds.",
        });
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
            <>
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

              <FormControlLabel
                control={
                  <Checkbox
                    checked={autoRenew}
                    onChange={(e) => setAutoRenew(e.target.checked)}
                    size="small"
                  />
                }
                label={
                  <Typography variant="body2" color="text.secondary">
                    Renew automatically when it expires, while I have points
                  </Typography>
                }
                sx={{ mt: 1.5, alignItems: "flex-start" }}
              />

              {/* The bump — Jiji's revenue mechanic in miniature. Free once a
                week per listing, points beyond that, and never more than once
                an hour. It moves the listing to the top of the "newest" sort
                rather than buying a boost slot, which is why it is a separate
                button and not another entry in the Boost dropdown. */}
              <Divider sx={{ my: 2 }} />
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={2}
                sx={{ alignItems: "center" }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="subtitle2">Bump to the top</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Refresh the listing in the newest-first feed. Free once a week, then{" "}
                    {BUMP_SPEC.pointsCost} points.
                  </Typography>
                </Box>
                <Button
                  variant="outlined"
                  disabled={busy || verifying}
                  onClick={handleBump}
                  sx={{ flexShrink: 0 }}
                >
                  Bump now
                </Button>
              </Stack>
            </>
          )}
        </CardContent>
      </Card>

      {/* Sponsored campaigns (#37, #38). A campaign puts the listing above the
          search results and charges the bid for each tap, so it belongs beside
          the points and boosts it competes with for the same budget. */}
      <Card variant="outlined">
        <CardContent>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }} gutterBottom>
            Sponsored rows
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            Put a listing above the search results and pay per tap. Bids start at ₦50 and a daily
            budget at ₦5,000; the campaign stops itself when the day&apos;s budget is spent.
          </Typography>

          {campaigns.length > 0 ? (
            <Stack spacing={1} sx={{ mb: 2 }}>
              {campaigns.map((campaign) => (
                <Stack
                  key={campaign.id}
                  direction="row"
                  spacing={1.5}
                  sx={{ alignItems: "center", flexWrap: "wrap" }}
                >
                  <Typography sx={{ fontWeight: 700 }} component="div">
                    {campaign.productName}
                  </Typography>
                  <Chip size="small" label={`${campaign.bidMinor / 100} ₦ / tap`} />
                  <Chip
                    size="small"
                    color={campaign.status === "active" ? "success" : "default"}
                    label={campaign.status}
                  />
                  <Typography variant="body2" color="text.secondary">
                    {campaign.spentMinor / 100} of {campaign.dailyBudgetMinor / 100} ₦ spent today
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={busy}
                    onClick={() => toggleCampaign(campaign.id, campaign.status)}
                  >
                    {campaign.status === "active" ? "Pause" : "Resume"}
                  </Button>
                </Stack>
              ))}
            </Stack>
          ) : null}

          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={{ alignItems: { sm: "center" } }}
          >
            <TextField
              select
              size="small"
              label="Listing"
              value={sponsoredProductId}
              onChange={(event) => setSponsoredProductId(event.target.value)}
              sx={{ minWidth: 200 }}
            >
              {products.map((product) => (
                <MenuItem key={product.id} value={product.id}>
                  {product.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              type="number"
              label="Bid (₦ / tap)"
              value={sponsoredBid}
              onChange={(event) => setSponsoredBid(event.target.value)}
              sx={{ width: 140 }}
            />
            <TextField
              size="small"
              type="number"
              label="Daily budget (₦)"
              value={sponsoredBudget}
              onChange={(event) => setSponsoredBudget(event.target.value)}
              sx={{ width: 170 }}
            />
            <Button
              variant="contained"
              disabled={busy}
              onClick={handleCreateCampaign}
              sx={{ borderRadius: "999px" }}
            >
              Start campaign
            </Button>
          </Stack>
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
