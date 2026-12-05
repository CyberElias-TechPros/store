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
import { redirect } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { formatMoney } from "~/lib/domain/money";
import { guardLoader, requireAdminConsole } from "../guards";
import { listProductsForAdmin } from "~/modules/admin/service";
import { applyEnforcement } from "~/modules/moderation/service";
import {
  AdminPageHeader,
  AdminStatus,
  AdminTableEmpty,
  AdminTableScroll,
} from "~/ui/components/admin/AdminKit";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Listings — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

const STATUSES = ["all", "published", "hidden", "draft"] as const;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);
  const raw = url.searchParams.get("status") ?? "all";
  const status = (STATUSES as readonly string[]).includes(raw)
    ? (raw as (typeof STATUSES)[number])
    : "all";
  const search = url.searchParams.get("q") ?? "";

  return guardLoader(async () => {
    const listings = await listProductsForAdmin(db, { status, search, limit: 200 });
    return { listings, status, search };
  });
}

/** Hide or republish a listing. Same enforcement path the report queue uses. */
export async function action({ request, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const productId = String(form.get("productId") ?? "");
  const intent = String(form.get("intent") ?? "");
  const query = String(form.get("returnTo") ?? "");

  if (!productId) throw new Response("Bad request", { status: 400 });
  if (intent !== "hide" && intent !== "publish") {
    throw new Response("Bad request", { status: 400 });
  }

  await guardLoader(() =>
    applyEnforcement(db, {
      action: intent === "hide" ? "product.hide" : "product.publish",
      targetId: productId,
      actorUserId: user.id,
      reason: String(form.get("reason") ?? "") || null,
    }),
  );

  return redirect(`/dashboard/listings${query ? `?${query}` : ""}`);
}

export default function AdminListingsPage() {
  const { listings, status, search } = useLoaderData<typeof loader>();
  const returnTo = new URLSearchParams({ status, ...(search ? { q: search } : {}) }).toString();

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Listings"
        lead="Every listing, including hidden and unpublished drafts. Hiding is a status change, not a delete — the listing keeps its history and can be republished."
      />

      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
        {STATUSES.map((key) => (
          <Button
            key={key}
            component={RouterLink}
            to={`/dashboard/listings?status=${key}${search ? `&q=${encodeURIComponent(search)}` : ""}`}
            size="small"
            variant={status === key ? "contained" : "text"}
            sx={{ textTransform: "capitalize" }}
          >
            {key === "all" ? `Everything · ${listings.length}` : key}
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
            placeholder="Listing, slug or shop"
            slotProps={{ htmlInput: { "aria-label": "Search listings" } }}
          />
        </Box>
      </Stack>

      {listings.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="body2" color="text.secondary">
              {search
                ? `No listing matches “${search}”.`
                : `No ${status === "all" ? "" : `${status} `}listings yet.`}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <AdminTableScroll>
          <Table size="small" sx={{ minWidth: 900 }}>
            <TableHead>
              <TableRow>
                <TableCell>Listing</TableCell>
                <TableCell>Shop</TableCell>
                <TableCell align="right">Price</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Added</TableCell>
                <TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {listings.length === 0 ? (
                <AdminTableEmpty colSpan={6} message="Nothing here." />
              ) : null}
              {listings.map((listing) => (
                <TableRow key={listing.id} hover>
                  <TableCell>
                    <Typography
                      component={RouterLink}
                      to={`/product/${listing.slug}`}
                      variant="body2"
                      sx={{ fontWeight: 700, color: "primary.main", textDecoration: "none" }}
                    >
                      {listing.name}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">{listing.storeTitle}</Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    {formatMoney(listing.priceMinor, listing.currency)}
                  </TableCell>
                  <TableCell>
                    <AdminStatus status={listing.status} />
                  </TableCell>
                  <TableCell>
                    <Typography variant="caption" color="text.secondary">
                      <TimeAgo value={listing.createdAt} />
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Box component={Form} method="post" sx={{ display: "inline" }}>
                      <input type="hidden" name="productId" value={listing.id} />
                      <input type="hidden" name="returnTo" value={returnTo} />
                      <input
                        type="hidden"
                        name="intent"
                        value={listing.status === "hidden" ? "publish" : "hide"}
                      />
                      <Button
                        type="submit"
                        size="small"
                        color={listing.status === "hidden" ? "success" : "error"}
                      >
                        {listing.status === "hidden" ? "Republish" : "Hide"}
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
