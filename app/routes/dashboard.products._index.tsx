import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import {
  Link as RouterLink,
  useLoaderData,
  useRevalidator,
  useRouteLoaderData,
} from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import { readFlag } from "~/modules/platform/flags";
import { listStoresForUser } from "~/modules/auth/session";
import { createAppeal } from "~/modules/moderation/appeals";
import { ApiError } from "~/lib/http";
import { listProductsForUser } from "~/modules/products/service";
import { listAppealStatusForStore } from "~/modules/moderation/appeals";
import { redirect } from "react-router";
import { and, gte, inArray } from "drizzle-orm";
import { dailyStats } from "~/lib/db/schema";
import { toggleStock } from "~/modules/products/schema";
import { variantUrl } from "~/modules/products/images";
import { EmptyState } from "~/ui/components/EmptyState";
import { ImageIcon, PackageIcon } from "~/ui/components/icons";
import { PriceTag } from "~/ui/components/PriceTag";
import { availabilityLabel } from "~/modules/listings/kinds";
import { listingFunnel } from "~/modules/products/funnel";
import { completenessHint } from "~/modules/listings/completeness";
import { useToast } from "~/ui/components/Toast";
import type { ProductListItem } from "~/modules/products/service";
import type { DashboardLoaderData } from "./dashboard";

export const meta: MetaFunction = () => [
  { title: `Products — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const products = await listProductsForUser(db, user.id);
  const url = new URL(args.request.url);
  const mine = await listStoresForUser(db, user.id);
  // The latest word on each enforced listing, so the row can say "appeal
  // open" instead of offering a button that would 409.
  const appealStatus = mine[0] ? await listAppealStatusForStore(db, mine[0].id) : {};
  // Fourteen days of enquiry movement per listing, from the nightly rollup —
  // the shape of a fortnight, not a click log: shoppers stay untracked, and a
  // merchant still sees "Tuesday doubled" without us storing a single visit.
  const since = new Date(Date.now() - 13 * 86_400_000).toISOString().slice(0, 10);
  const ids = products.map((p) => p.id);
  const stats = ids.length
    ? await db
        .select({
          productId: dailyStats.productId,
          day: dailyStats.day,
          waClicks: dailyStats.waClicks,
        })
        .from(dailyStats)
        .where(and(gte(dailyStats.day, since), inArray(dailyStats.productId, ids)))
    : [];
  const trend: Record<string, Record<string, number>> = {};
  for (const row of stats) {
    (trend[row.productId] ??= {})[row.day] = row.waClicks;
  }
  return {
    products,
    appealStatus,
    trend,
    notice: url.searchParams.get("error") ?? url.searchParams.get("appealed"),
    // The `bulk_listing_tools` switch. Defaults on, because this is the one
    // gated feature whose whole surface is built — the switch exists so an
    // operator can take it away, not because it waits on a partner.
    bulkToolsOn: await readFlag(db, "bulk_listing_tools"),
  };
}

/**
 * The catalogue's one document action: opening an appeal against a hiding.
 * Everything else on this screen is a JSON patch, but an appeal is a statement
 * a merchant makes on the record — it gets a form, a redirect, and a row in the
 * admin queue, not a fetch() whose failure nobody sees.
 */
export async function action(args: ActionFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const form = await args.request.formData();
  if (form.get("intent") !== "appeal") throw new Response("Not found", { status: 404 });
  const mine = await listStoresForUser(db, user.id);
  if (!mine[0]) throw redirect("/dashboard/onboarding");
  try {
    await createAppeal(db, {
      storeId: mine[0].id,
      targetType: "product",
      targetId: String(form.get("productId") ?? ""),
      message: String(form.get("message") ?? ""),
    });
  } catch (err) {
    if (err instanceof ApiError) {
      throw redirect(`/dashboard/products?error=${encodeURIComponent(err.message)}`);
    }
    throw err;
  }
  throw redirect("/dashboard/products?appealed=1");
}

type ApiBody = { success: boolean; error?: { message: string } };

/**
 * The catalogue as a working queue.
 *
 * A list of products is not the same thing as a list of things to do, and a
 * merchant opens this screen to answer "what needs me?". So the rows are
 * filterable by the state that implies work (sold out, draft), and each row
 * carries a `nextMove` line: what the state costs them and which button fixes
 * it. Dashboard state always equals public state — nothing here can claim a
 * listing is live that the storefront would not show.
 */
type FilterKey = "all" | "live" | "sold_out" | "draft" | "hidden";

/**
 * A fortnight of enquiry clicks as twelve millimetres of polyline.
 *
 * Deliberately crude: no axes, no tooltip, no chart library — the question it
 * answers is "is this line flat, rising or falling?", and a merchant answers
 * it glancingly. The data is the nightly rollup, so it costs one indexed read
 * and stores nothing about any shopper.
 */
function Sparkline({ days }: { days: number[] }) {
  const max = Math.max(...days, 1);
  const w = 84;
  const h = 22;
  const pts = days
    .map(
      (v, i) =>
        `${((i / (days.length - 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`,
    )
    .join(" ");
  const total = days.reduce((a, b) => a + b, 0);
  return (
    <Box
      component="svg"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`${total} enquiries in the last 14 days`}
      sx={{
        color: total ? "text.secondary" : "text.disabled",
        display: { xs: "none", sm: "block" },
      }}
    >
      {/* A fortnight of nothing is a dotted baseline, not a solid rule that
          reads as an underline that lost its text. */}
      <polyline
        points={pts}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={total ? undefined : "2 4"}
        strokeLinecap="round"
      />
    </Box>
  );
}

function trendDays(trend: Record<string, number> | undefined): number[] {
  const out: number[] = [];
  for (let i = 13; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    out.push(trend?.[day] ?? 0);
  }
  return out;
}

function nextMove(product: ProductListItem): string | null {
  // "Hidden" is not "draft": one is the vendor's own choice, the other is a
  // moderation decision, and the merchant rules promise the vendor can see which
  // is which ("your dashboard still shows the listing, marked as hidden") plus
  // the two ways out — correct it and republish, or appeal to support.
  if (product.status === "hidden")
    return "Hidden by moderation — off every public page and the sitemaps. Correct it and republish it yourself, or appeal here: a person on the moderation team reads every appeal and the decision lands on this row.";
  if (product.status === "draft")
    return "Draft — nobody can see this. Publish it when the price and photo are right.";
  if (product.stockStatus === "out_of_stock")
    return product.listingType === "goods"
      ? "Sold out — buyers can still ask about a restock, or unpublish to clear the shelf."
      : `Marked ${availabilityLabel(product.listingType, false).toLowerCase()} — people can still ask about similar, or unpublish to take it down.`;
  if (product.images.length === 0)
    return "No photo yet — listings with a photo get the chats; add one in the editor.";
  // A listing that still has substantive gaps gets the cheapest named win, in
  // the row where the vendor works; only a structurally complete listing
  // falls through to the conversion hint.
  const hint = completenessHint(product);
  if (hint) return hint;
  // Last, and only when the listing is otherwise complete: a listing missing a
  // photo has a known problem, and telling the vendor about its conversion rate
  // at the same time is telling them about the symptom instead of the cause.
  return listingFunnel(product).hint;
}

export default function ProductList() {
  const { products, appealStatus, trend, notice, bulkToolsOn } = useLoaderData<typeof loader>();
  const { stores } = useRouteLoaderData("routes/dashboard") as DashboardLoaderData;
  const revalidator = useRevalidator();
  const { show } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  // Bulk selection. Held here rather than in a form so the toolbar can say
  // "3 selected" and the action can be a single request.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [pricePercent, setPricePercent] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [appealFor, setAppealFor] = useState<string | null>(null);
  const [appealMsg, setAppealMsg] = useState("");

  const counts = {
    all: products.length,
    live: products.filter((p) => p.status === "published" && p.stockStatus === "in_stock").length,
    sold_out: products.filter((p) => p.status === "published" && p.stockStatus === "out_of_stock")
      .length,
    draft: products.filter((p) => p.status === "draft").length,
    hidden: products.filter((p) => p.status === "hidden").length,
  } satisfies Record<FilterKey, number>;

  const visible = products.filter((product) => {
    if (filter === "all") return true;
    if (filter === "draft") return product.status === "draft";
    if (filter === "hidden") return product.status === "hidden";
    if (filter === "sold_out")
      return product.status === "published" && product.stockStatus === "out_of_stock";
    return product.status === "published" && product.stockStatus === "in_stock";
  });

  /**
   * Apply one operation across the selected listings.
   *
   * Reports per row rather than one verdict: a vendor who selected thirty and
   * has one moderation-hidden listing should be told which one and why, and the
   * other twenty-nine should still change.
   */
  async function runBulk(action: "publish" | "pause" | "price") {
    if (selected.size === 0) return;
    if (action === "price" && pricePercent.trim() === "") {
      show("Enter a percentage first, for example 10 or -5.", "error");
      return;
    }
    setBulkBusy(true);
    try {
      const res = await fetch("/api/v1/products/bulk-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          productIds: [...selected],
          pricePercent: action === "price" ? Number(pricePercent) : undefined,
        }),
      });
      const body = (await res.json()) as {
        success: boolean;
        data?: { applied: number; skipped: { id: string; reason: string }[] };
        error?: { message?: string };
      };
      if (!body.success || !body.data) {
        show(body.error?.message ?? "That change could not be applied.", "error");
        return;
      }
      const { applied, skipped } = body.data;
      if (skipped.length > 0) {
        // Name the rows that did not change. A count alone leaves the vendor
        // hunting through thirty listings for the one that stayed put.
        show(
          `${applied} changed. ${skipped.length} skipped: ${skipped
            .map((row) => row.reason)
            .slice(0, 2)
            .join(" ")}`,
          applied > 0 ? "info" : "error",
        );
      } else {
        show(`${applied} ${applied === 1 ? "listing" : "listings"} changed.`, "success");
      }
      setSelected(new Set());
      setPricePercent("");
      await revalidator.revalidate();
    } catch {
      show("That change could not be sent. Check your connection.", "error");
    } finally {
      setBulkBusy(false);
    }
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function patch(product: ProductListItem, payload: Record<string, unknown>) {
    setBusyId(product.id);
    try {
      const res = await fetch(`/api/v1/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as ApiBody;
      if (!body.success) {
        show(body.error?.message ?? "Update failed", "error");
        return;
      }
      revalidator.revalidate();
    } catch {
      show("Network error", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function duplicate(product: ProductListItem) {
    setBusyId(product.id);
    try {
      const res = await fetch(`/api/v1/products/${product.id}/duplicate`, { method: "POST" });
      const body = (await res.json()) as ApiBody;
      if (!body.success) {
        show(body.error?.message ?? "Duplicate failed", "error");
        return;
      }
      show("Duplicated as draft");
      revalidator.revalidate();
    } catch {
      show("Network error", "error");
    } finally {
      setBusyId(null);
    }
  }

  if (stores.length === 0) {
    return (
      <EmptyState
        title="No store yet"
        description="Products live inside your store — create it first."
        action={
          <Button component={RouterLink} to="/dashboard/onboarding" variant="contained">
            Create my store
          </Button>
        }
      />
    );
  }

  if (products.length === 0) {
    return (
      <EmptyState
        title="No products yet"
        description="Photo, name, price, category — publishing takes under 30 seconds."
        action={
          <Button component={RouterLink} to="/dashboard/products/new" variant="contained">
            Add your first product
          </Button>
        }
        icon={<PackageIcon className="size-7" />}
      />
    );
  }

  return (
    <Stack spacing={2}>
      <Box
        component="section"
        aria-label="Catalogue filters"
        sx={{
          p: 2,
          border: "1px solid",
          borderColor: "divider",
          borderRadius: "12px",
          bgcolor: "background.paper",
        }}
      >
        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          Listing status
        </Typography>
        {/* State filters. A count on every pill, because a filter that could be
          empty must say so before it is tapped. */}
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
          {(
            [
              ["all", "All"],
              ["live", "Live"],
              ["sold_out", "Unavailable"],
              ["draft", "Drafts"],
              ["hidden", "Moderation"],
            ] as Array<[FilterKey, string]>
          ).map(([key, label]) => (
            <Chip
              key={key}
              label={`${label} · ${counts[key]}`}
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
              color={filter === key ? "primary" : "default"}
              variant={filter === key ? "filled" : "outlined"}
              sx={{ fontWeight: 700 }}
            />
          ))}
          <Typography
            variant="caption"
            sx={{ alignSelf: "center", ml: 0.5 }}
            color="text.secondary"
          >
            {visible.length} {visible.length === 1 ? "row" : "rows"}
          </Typography>
        </Stack>
      </Box>

      {visible.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography sx={{ fontWeight: 700 }}>Nothing in this state</Typography>
            <Typography variant="body2" color="text.secondary">
              {filter === "sold_out"
                ? "Every live listing is available — that is the state you want."
                : filter === "draft"
                  ? "No drafts waiting. Everything you have written is published."
                  : filter === "hidden"
                    ? "Nothing has been hidden by moderation. If that changes, the listing stays here with the reason in the audit trail."
                    : "Nothing is live in the market right now."}
            </Typography>
            <Button
              sx={{ mt: 1.5 }}
              size="small"
              variant="outlined"
              onClick={() => setFilter("all")}
            >
              Show all {counts.all}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {notice ? (
        <Alert severity={notice === "1" ? "success" : "error"}>
          {notice === "1"
            ? "Appeal sent — the moderation queue has it, and the decision will show on this row."
            : notice}
        </Alert>
      ) : null}

      {/* Bulk toolbar. Only once something is selected — a permanent bar of
          controls over an empty selection is chrome that has to be read to be
          ignored. */}
      {bulkToolsOn && selected.size > 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1}
              sx={{ flexWrap: "wrap", alignItems: { sm: "center" } }}
            >
              <Typography sx={{ fontWeight: 700 }} component="div">
                {selected.size} selected
              </Typography>
              <Button
                size="small"
                variant="outlined"
                disabled={bulkBusy}
                onClick={() => runBulk("publish")}
              >
                Publish
              </Button>
              <Button
                size="small"
                variant="outlined"
                disabled={bulkBusy}
                onClick={() => runBulk("pause")}
              >
                Pause
              </Button>
              <TextField
                size="small"
                type="number"
                label="% price"
                placeholder="10 or -5"
                value={pricePercent}
                onChange={(event) => setPricePercent(event.target.value)}
                sx={{ width: 120 }}
                disabled={bulkBusy}
              />
              <Button
                size="small"
                variant="outlined"
                disabled={bulkBusy}
                onClick={() => runBulk("price")}
              >
                Change price
              </Button>
              <Button size="small" color="inherit" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
            </Stack>
          </CardContent>
        </Card>
      ) : null}

      {visible.map((product) => {
        const thumb = product.images[0];
        const busy = busyId === product.id;
        const move = nextMove(product);
        return (
          <Card key={product.id} variant="outlined">
            <CardContent>
              {/* The selection checkbox sits first, so the whole row reads as
                  one thing to select rather than a list of actions. */}
              {bulkToolsOn ? (
                <Box sx={{ mb: 1 }}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-ink-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-green-deep"
                      checked={selected.has(product.id)}
                      onChange={() => toggleSelected(product.id)}
                      aria-label={`Select ${product.name}`}
                    />
                    Select
                  </label>
                </Box>
              ) : null}
              {/* Photo and words share a row at every width — a 72px thumbnail
                  on a line of its own is a phone screen spent on nothing. The
                  action row sits beside them from `md`, beneath them before. */}
              <Stack
                direction={{ xs: "column", md: "row" }}
                spacing={{ xs: 1.5, md: 2 }}
                sx={{ alignItems: { md: "center" } }}
              >
                <Stack
                  direction="row"
                  spacing={{ xs: 1.5, sm: 2 }}
                  sx={{ alignItems: "center", flexGrow: 1, minWidth: 0 }}
                >
                  {thumb ? (
                    <Box
                      component="img"
                      src={variantUrl(thumb, "thumb")}
                      alt=""
                      sx={{
                        width: { xs: 56, sm: 72 },
                        height: { xs: 56, sm: 72 },
                        borderRadius: 1.5,
                        objectFit: "cover",
                        bgcolor: "background.default",
                        flexShrink: 0,
                        display: "block",
                      }}
                    />
                  ) : (
                    // The same placeholder glyph the storefront card uses, as an
                    // SVG: an emoji here depends on whichever emoji font the
                    // device has, and on some it is a hollow box.
                    <Box
                      sx={{
                        width: { xs: 56, sm: 72 },
                        height: { xs: 56, sm: 72 },
                        borderRadius: 1.5,
                        bgcolor: "background.default",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "text.disabled",
                        flexShrink: 0,
                      }}
                    >
                      <ImageIcon className="size-6" aria-hidden="true" />
                    </Box>
                  )}

                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.5 }}
                    >
                      <Typography
                        sx={{
                          fontWeight: 600,
                          minWidth: 0,
                          overflowWrap: "anywhere",
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {product.name}
                      </Typography>
                      <Chip
                        size="small"
                        label={
                          product.status === "published"
                            ? product.stockStatus === "in_stock"
                              ? "live"
                              : "sold out"
                            : product.status
                        }
                        color={
                          product.status === "published"
                            ? product.stockStatus === "in_stock"
                              ? "success"
                              : "warning"
                            : product.status === "hidden"
                              ? "error"
                              : "default"
                        }
                        variant="outlined"
                      />
                      {/* The appeal state, on the row it concerns: an open
                        appeal replaces the button (a second one would 409),
                        and a decided one says which way it went. */}
                      {product.status === "hidden" ? (
                        appealStatus[`product:${product.id}`] ? (
                          <Chip
                            size="small"
                            variant="outlined"
                            color={
                              appealStatus[`product:${product.id}`] === "open"
                                ? "warning"
                                : "default"
                            }
                            label={`appeal ${appealStatus[`product:${product.id}`]}`}
                          />
                        ) : (
                          <Button
                            size="small"
                            onClick={() => {
                              setAppealFor(product.id);
                              setAppealMsg("");
                            }}
                          >
                            Appeal
                          </Button>
                        )
                      ) : null}
                    </Stack>
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                      <PriceTag
                        amountMinor={product.priceMinor}
                        currency={product.currency}
                        priceType={product.priceType}
                        pricePeriod={product.pricePeriod}
                        size="sm"
                      />
                      <Sparkline days={trendDays(trend[product.id])} />
                    </Stack>
                    {move ? (
                      <Typography
                        variant="caption"
                        sx={{ display: "block", mt: 0.5, color: "text.secondary" }}
                      >
                        {move}
                      </Typography>
                    ) : null}
                  </Box>
                </Stack>

                <Stack
                  direction="row"
                  sx={{
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 1,
                    flexShrink: 0,
                    // Below `md` the actions sit under the photo column's
                    // left edge; the stock switch leads so the most frequent
                    // tap is the nearest one.
                    justifyContent: { xs: "flex-start", md: "flex-end" },
                  }}
                >
                  <Stack direction="row" sx={{ alignItems: "center", mr: 0.5 }}>
                    <Switch
                      size="small"
                      checked={product.stockStatus === "in_stock"}
                      disabled={busy}
                      onChange={() =>
                        void patch(product, { stockStatus: toggleStock(product.stockStatus) })
                      }
                      slotProps={{ input: { "aria-label": `Stock for ${product.name}` } }}
                    />
                    <Typography variant="caption" color="text.secondary">
                      {availabilityLabel(product.listingType, product.stockStatus === "in_stock")}
                    </Typography>
                  </Stack>

                  <Button
                    size="small"
                    variant="outlined"
                    disabled={busy}
                    sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
                    onClick={() =>
                      void patch(product, {
                        status: product.status === "published" ? "draft" : "published",
                      })
                    }
                  >
                    {product.status === "published"
                      ? "Unpublish"
                      : product.status === "hidden"
                        ? "Republish"
                        : "Publish"}
                  </Button>

                  <Button
                    size="small"
                    variant="text"
                    disabled={busy}
                    onClick={() => void duplicate(product)}
                  >
                    Duplicate
                  </Button>

                  <Button
                    component={RouterLink}
                    to={`/dashboard/products/${product.id}`}
                    size="small"
                    variant="text"
                  >
                    Edit
                  </Button>

                  {busy ? <CircularProgress size={16} /> : null}
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        );
      })}
      {/* A document form, not a fetch(): an appeal is a statement on the
          record, and it must survive a flaky connection the same way the
          report form does. */}
      <Dialog open={appealFor !== null} onClose={() => setAppealFor(null)} fullWidth maxWidth="sm">
        {/* action="?index": this module is the index route under
            /dashboard/products, and a document POST without ?index lands on
            the parent layout — which has no action and answers 405. */}
        <form method="post" action="?index">
          <input type="hidden" name="intent" value="appeal" />
          <input type="hidden" name="productId" value={appealFor ?? ""} />
          <DialogTitle>Appeal this hiding</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              A person on the moderation team reads every appeal. Say what we got wrong — the
              listing, the rule you believe it meets, and anything we should look at. Overturning
              republishes the listing; upholding leaves the hiding in place with your note on the
              trail.
            </Typography>
            <TextField
              label="Your appeal"
              name="message"
              fullWidth
              multiline
              minRows={4}
              value={appealMsg}
              onChange={(e) => setAppealMsg(e.target.value)}
              helperText="At least a sentence — 20 characters."
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAppealFor(null)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={appealMsg.trim().length < 20}>
              Send appeal
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Stack>
  );
}
