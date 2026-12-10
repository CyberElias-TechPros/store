import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  Form,
  Link as RouterLink,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { eq } from "drizzle-orm";
import { BRAND_NAME } from "~/lib/brand";
import { formatMoney, toMinorUnits } from "~/lib/domain/money";
import { stores } from "~/lib/db/schema";
import { listStoresForUser } from "~/modules/auth/session";
import { requireDashboardUser } from "../guards";
import { createReceipt, listReceipts, normaliseItems } from "~/modules/records/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { TimeAgo } from "~/ui/components/TimeAgo";
import { CopyButton } from "~/ui/components/CopyButton";

export const meta: MetaFunction = () => [
  { title: `Records — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * Records: the receipt a vendor sends after a sale.
 *
 * Deliberately a form rather than a feed of orders: the sale happened in a chat
 * the platform cannot see, so the only honest source of a receipt is the vendor
 * typing what they sold. The public link it produces is the piece that travels —
 * to the buyer, into a bookkeeper's inbox, and (later) into an e-invoice.
 */
export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const mine = await listStoresForUser(db, user.id);
  const store = mine[0]
    ? (await db.select().from(stores).where(eq(stores.id, mine[0].id)).limit(1))[0]
    : null;
  const receipts = store ? await listReceipts(db, user.id, { storeId: store.id }) : [];
  return {
    origin: new URL(args.request.url).origin,
    store: store
      ? { id: store.id, title: store.title, slug: store.slug, currency: store.currency }
      : null,
    receipts,
  };
}

export async function action(args: ActionFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const form = await args.request.formData();
  if (String(form.get("intent") ?? "") !== "create") return { error: "Unknown action." };

  const description = String(form.get("item") ?? "").trim();
  const unitRaw = String(form.get("unit") ?? "").trim();
  const quantity = Number.parseInt(String(form.get("quantity") ?? "1"), 10) || 1;
  if (!description || !unitRaw) return { error: "A receipt needs an item and a price." };

  try {
    await createReceipt(db, {
      userId: user.id,
      storeId: String(form.get("storeId") ?? ""),
      buyerName: String(form.get("buyerName") ?? "") || null,
      buyerPhone: String(form.get("buyerPhone") ?? "") || null,
      items: normaliseItems([{ name: description, quantity, unit: toMinorUnits(unitRaw, "NGN") }]),
      deliveryMinor: String(form.get("delivery") ?? "").trim()
        ? toMinorUnits(String(form.get("delivery")), "NGN")
        : 0,
      note: String(form.get("note") ?? "") || null,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not issue that receipt." };
  }
  return redirect("/dashboard/records?issued=1");
}

export default function Records() {
  const { origin, store, receipts } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submitting = useNavigation().state === "submitting";

  if (!store) {
    return (
      <EmptyState
        title="Open a shop first"
        description="Receipts are issued in your shop's name."
        action={
          <Button component={RouterLink} to="/dashboard/onboarding" variant="contained">
            Open a store
          </Button>
        }
      />
    );
  }

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="Records">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Receipts
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Issue a receipt for a sale you made in your chat, and send the buyer the link.{" "}
          {BRAND_NAME} does not take the money, so this records the sale rather than processing it.
        </Typography>
      </WorkspacePanel>

      {result?.error ? <Alert severity="error">{result.error}</Alert> : null}

      <Card variant="outlined">
        <CardContent>
          <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1 }}>
            New receipt
          </Typography>
          <Box
            component={Form}
            method="post"
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "2fr 1fr 1fr" },
              gap: 1.5,
            }}
          >
            <input type="hidden" name="intent" value="create" />
            <input type="hidden" name="storeId" value={store.id} />
            <TextField name="item" label="What did you sell?" required size="small" fullWidth />
            <TextField
              name="unit"
              label={`Unit price (${store.currency})`}
              required
              size="small"
              slotProps={{ htmlInput: { inputMode: "numeric" } }}
            />
            <TextField
              name="quantity"
              label="Quantity"
              size="small"
              defaultValue="1"
              slotProps={{ htmlInput: { inputMode: "numeric" } }}
            />
            <TextField name="buyerName" label="Buyer's name (optional)" size="small" />
            <TextField
              name="buyerPhone"
              label="Buyer's phone (optional)"
              size="small"
              slotProps={{ htmlInput: { inputMode: "tel" } }}
            />
            <TextField
              name="delivery"
              label="Delivery (optional)"
              size="small"
              slotProps={{ htmlInput: { inputMode: "numeric" } }}
            />
            <TextField
              name="note"
              label="Note for the buyer (optional)"
              size="small"
              sx={{ gridColumn: { sm: "1 / -1" } }}
            />
            <Box sx={{ gridColumn: { sm: "1 / -1" } }}>
              <Button
                type="submit"
                variant="contained"
                disabled={submitting}
                sx={{ borderRadius: "999px" }}
              >
                {submitting ? "Issuing…" : "Issue receipt"}
              </Button>
            </Box>
          </Box>
        </CardContent>
      </Card>

      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: "center", justifyContent: "space-between" }}
      >
        <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
          Issued ({receipts.length})
        </Typography>
        <Button
          size="small"
          href={`/api/v1/receipts/export.csv?store=${store.id}`}
          sx={{ textTransform: "none" }}
        >
          Download CSV for your bookkeeper
        </Button>
      </Stack>

      {receipts.length === 0 ? (
        <EmptyState
          title="No receipts yet"
          description="The first one takes about twenty seconds. The buyer gets a link they can keep."
        />
      ) : (
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={1.5} divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
              {receipts.map((receipt) => {
                const url = `/receipt/${receipt.publicToken}`;
                return (
                  <Stack
                    key={receipt.id}
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1}
                    sx={{ pt: 1, justifyContent: "space-between", alignItems: { sm: "center" } }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: "center", flexWrap: "wrap" }}
                      >
                        <Typography variant="body2" sx={{ fontWeight: 800 }} className="tabular">
                          {receipt.number}
                        </Typography>
                        <Chip
                          size="small"
                          label={
                            receipt.status === "void"
                              ? "Void"
                              : formatMoney(receipt.totalMinor, receipt.currency)
                          }
                          color={receipt.status === "void" ? "default" : "success"}
                        />
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {receipt.buyerName ?? "Walk-in"} ·{" "}
                        {receipt.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")} ·{" "}
                        <TimeAgo value={receipt.issuedAt} />
                      </Typography>
                    </Box>
                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        component={RouterLink}
                        to={url}
                        sx={{ textTransform: "none" }}
                      >
                        Open
                      </Button>
                      <CopyButton value={`${origin}${url}`}>Copy link</CopyButton>
                    </Stack>
                  </Stack>
                );
              })}
            </Stack>
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
