import {
  Box,
  Button,
  Card,
  CardContent,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { Form, Link as RouterLink, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { redirect } from "react-router";
import { guardLoader, requireAdminConsole } from "../guards";
import { listStoresForAdmin } from "~/modules/admin/service";
import { applyEnforcement } from "~/modules/moderation/service";
import {
  AdminPageHeader,
  AdminStatus,
  AdminTableEmpty,
  AdminTableScroll,
} from "~/ui/components/admin/AdminKit";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Stores — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

const STATUSES = ["all", "published", "suspended"] as const;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);
  const raw = url.searchParams.get("status") ?? "all";
  const status = (STATUSES as readonly string[]).includes(raw)
    ? (raw as (typeof STATUSES)[number])
    : "all";
  const search = url.searchParams.get("q") ?? "";

  return guardLoader(async () => {
    const stores = await listStoresForAdmin(db, { status, search, limit: 200 });
    return { stores, status, search };
  });
}

/**
 * Suspend or reinstate a store, from the list.
 *
 * This goes through `applyEnforcement` rather than writing the status directly,
 * so a suspension made from *this* page and one made from a report detail page
 * produce an identical audit row. Two code paths writing the same column is how
 * an audit trail acquires holes.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const storeId = String(form.get("storeId") ?? "");
  const intent = String(form.get("intent") ?? "");
  const query = String(form.get("returnTo") ?? "");

  if (!storeId) throw new Response("Bad request", { status: 400 });
  if (intent !== "suspend" && intent !== "reinstate") {
    throw new Response("Bad request", { status: 400 });
  }

  await guardLoader(() =>
    applyEnforcement(db, {
      action: intent === "suspend" ? "store.suspend" : "store.reinstate",
      targetId: storeId,
      actorUserId: user.id,
      reason: String(form.get("reason") ?? "") || null,
    }),
  );

  return redirect(`/dashboard/stores${query ? `?${query}` : ""}`);
}

export default function AdminStoresPage() {
  const { stores, status, search } = useLoaderData<typeof loader>();
  const returnTo = new URLSearchParams({ status, ...(search ? { q: search } : {}) }).toString();

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Stores"
        lead="Every shop, including the suspended ones. Suspending removes a shop from the marketplace immediately — the public pages already filter on status, so there is no cache to clear."
      />

      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
        {STATUSES.map((key) => (
          <Button
            key={key}
            component={RouterLink}
            to={`/dashboard/stores?status=${key}${search ? `&q=${encodeURIComponent(search)}` : ""}`}
            size="small"
            variant={status === key ? "contained" : "text"}
            sx={{ textTransform: "capitalize" }}
          >
            {key === "all" ? `Everything · ${stores.length}` : key}
          </Button>
        ))}
        <Box
          component={Form}
          method="get"
          sx={{ ml: { sm: "auto" }, width: { xs: "100%", sm: 260 } }}
        >
          <input type="hidden" name="status" value={status} />
          <TextField
            name="q"
            defaultValue={search}
            size="small"
            fullWidth
            placeholder="Shop, slug or vendor email"
            slotProps={{ htmlInput: { "aria-label": "Search stores" } }}
          />
        </Box>
      </Stack>

      {stores.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="body2" color="text.secondary">
              {search
                ? `No store matches “${search}”.`
                : `No ${status === "all" ? "" : `${status} `}stores yet.`}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <AdminTableScroll>
          <Table size="small" sx={{ minWidth: 820 }}>
            <TableHead>
              <TableRow>
                <TableCell>Shop</TableCell>
                <TableCell>Vendor</TableCell>
                <TableCell align="right">Listings</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Opened</TableCell>
                <TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {stores.length === 0 ? <AdminTableEmpty colSpan={6} message="Nothing here." /> : null}
              {stores.map((store) => (
                <TableRow key={store.id} hover>
                  <TableCell>
                    <Typography
                      component={RouterLink}
                      to={`/store/${store.slug}`}
                      variant="body2"
                      sx={{ fontWeight: 700, color: "primary.main", textDecoration: "none" }}
                    >
                      {store.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {store.city ? `${store.city}, ` : ""}
                      {store.country}
                      {store.hasOpenAppeal ? " · has an open appeal" : ""}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                      {store.vendorEmail}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">{store.productCount}</TableCell>
                  <TableCell>
                    <AdminStatus status={store.status} />
                  </TableCell>
                  <TableCell>
                    <Typography variant="caption" color="text.secondary">
                      <TimeAgo value={store.createdAt} />
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Box component={Form} method="post" sx={{ display: "inline" }}>
                      <input type="hidden" name="storeId" value={store.id} />
                      <input type="hidden" name="returnTo" value={returnTo} />
                      <input
                        type="hidden"
                        name="intent"
                        value={store.status === "suspended" ? "reinstate" : "suspend"}
                      />
                      <Button
                        type="submit"
                        size="small"
                        color={store.status === "suspended" ? "success" : "error"}
                      >
                        {store.status === "suspended" ? "Reinstate" : "Suspend"}
                      </Button>
                    </Box>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </AdminTableScroll>
      )}
    </Stack>
  );
}
