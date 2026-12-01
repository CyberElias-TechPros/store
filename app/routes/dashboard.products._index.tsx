import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { useState } from "react";
import {
  Link as RouterLink,
  useLoaderData,
  useRevalidator,
  useRouteLoaderData,
} from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import { listProductsForUser } from "~/modules/products/service";
import { toggleStock } from "~/modules/products/schema";
import { variantUrl } from "~/modules/products/images";
import { EmptyState } from "~/ui/components/EmptyState";
import { PriceTag } from "~/ui/components/PriceTag";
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
  return { products };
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

function nextMove(product: ProductListItem): string | null {
  // "Hidden" is not "draft": one is the vendor's own choice, the other is a
  // moderation decision, and the merchant rules promise the vendor can see which
  // is which ("your dashboard still shows the listing, marked as hidden") plus
  // the two ways out — correct it and republish, or appeal to support.
  if (product.status === "hidden")
    return "Hidden by moderation — off every public page and the sitemaps. Correct it and republish it yourself, or write to support to appeal.";
  if (product.status === "draft")
    return "Draft — nobody can see this. Publish it when the price and photo are right.";
  if (product.stockStatus === "out_of_stock")
    return "Sold out — buyers can still ask about a restock, or unpublish to clear the shelf.";
  if (product.images.length === 0)
    return "No photo yet — listings with a photo get the chats; add one in the editor.";
  return null;
}

export default function ProductList() {
  const { products } = useLoaderData() as { products: ProductListItem[] };
  const { stores } = useRouteLoaderData("routes/dashboard") as DashboardLoaderData;
  const revalidator = useRevalidator();
  const { show } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");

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
        icon={<span aria-hidden>📦</span>}
      />
    );
  }

  return (
    <Stack spacing={2}>
      {/* State filters. A count on every pill, because a filter that could be
          empty must say so before it is tapped. */}
      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
        {(
          [
            ["all", "All"],
            ["live", "Live"],
            ["sold_out", "Sold out"],
            ["draft", "Drafts"],
            ["hidden", "Hidden"],
          ] as Array<[FilterKey, string]>
        ).map(([key, label]) => (
          <Chip
            key={key}
            label={`${label} · ${counts[key]}`}
            onClick={() => setFilter(key)}
            color={filter === key ? "primary" : "default"}
            variant={filter === key ? "filled" : "outlined"}
            sx={{ fontWeight: 700 }}
          />
        ))}
        <Typography variant="caption" sx={{ alignSelf: "center", ml: 0.5 }} color="text.secondary">
          {visible.length} {visible.length === 1 ? "row" : "rows"}
        </Typography>
      </Stack>

      {visible.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography sx={{ fontWeight: 700 }}>Nothing in this state</Typography>
            <Typography variant="body2" color="text.secondary">
              {filter === "sold_out"
                ? "Every live product is in stock — that is the state you want."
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

      {visible.map((product) => {
        const thumb = product.images[0];
        const busy = busyId === product.id;
        const move = nextMove(product);
        return (
          <Card key={product.id} variant="outlined">
            <CardContent>
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={2}
                sx={{ alignItems: { sm: "center" } }}
              >
                <Box
                  component="img"
                  src={thumb ? variantUrl(thumb, "thumb") : undefined}
                  alt=""
                  sx={{
                    width: 72,
                    height: 72,
                    borderRadius: 1.5,
                    objectFit: "cover",
                    bgcolor: "background.default",
                    display: thumb ? "block" : "none",
                  }}
                />
                {!thumb ? (
                  <Box
                    sx={{
                      width: 72,
                      height: 72,
                      borderRadius: 1.5,
                      bgcolor: "background.default",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "text.disabled",
                    }}
                  >
                    📷
                  </Box>
                ) : null}

                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: "center", flexWrap: "wrap" }}
                  >
                    <Typography sx={{ fontWeight: 600 }} noWrap>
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
                  </Stack>
                  <PriceTag
                    amountMinor={product.priceMinor}
                    currency={product.currency}
                    size="sm"
                  />
                  {move ? (
                    <Typography
                      variant="caption"
                      sx={{ display: "block", mt: 0.5, color: "text.secondary" }}
                    >
                      {move}
                    </Typography>
                  ) : null}
                </Box>

                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}
                >
                  <Stack direction="row" sx={{ alignItems: "center" }}>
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
                      {product.stockStatus === "in_stock" ? "In stock" : "Out"}
                    </Typography>
                  </Stack>

                  <Button
                    size="small"
                    variant="outlined"
                    disabled={busy}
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
    </Stack>
  );
}
