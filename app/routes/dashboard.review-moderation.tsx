import {
  Alert,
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
  Typography,
} from "@mui/material";
import { Form, Link as RouterLink, useLoaderData, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { ApiError } from "~/lib/http";
import { guardLoader, requireAdminConsole } from "../guards";
import { listReviewsForAdmin } from "~/modules/admin/service";
import { setReviewStatus } from "~/modules/reviews/service";
import {
  AdminPageHeader,
  AdminStatus,
  AdminTableEmpty,
  AdminTableScroll,
} from "~/ui/components/admin/AdminKit";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Review moderation — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

const STATUSES = ["pending", "published", "rejected", "hidden", "all"] as const;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);
  const raw = url.searchParams.get("status") ?? "pending";
  const status = (STATUSES as readonly string[]).includes(raw)
    ? (raw as (typeof STATUSES)[number])
    : "pending";

  return guardLoader(async () => {
    const reviews = await listReviewsForAdmin(db, { status, limit: 200 });
    return { reviews, status };
  });
}

/**
 * Publish, reject or hide a review.
 *
 * Delegates to `setReviewStatus`, which recomputes *both* rating rollups in the
 * same call. Writing the status here directly would leave a product showing a
 * five-star average with no published five-star review behind it, and that is
 * the kind of inconsistency nobody notices until the vendor complains.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const reviewId = String(form.get("reviewId") ?? "");
  const intent = String(form.get("intent") ?? "");

  const status =
    intent === "publish"
      ? ("published" as const)
      : intent === "reject"
        ? ("rejected" as const)
        : intent === "hide"
          ? ("hidden" as const)
          : null;
  if (!reviewId || !status) throw new Response("Bad request", { status: 400 });

  try {
    await setReviewStatus(db, reviewId, status, {
      moderatedByUserId: user.id,
      note: String(form.get("note") ?? "") || null,
    });
  } catch (err) {
    if (err instanceof ApiError) {
      return redirect(`/dashboard/review-moderation?error=${encodeURIComponent(err.message)}`);
    }
    throw err;
  }
  return redirect(`/dashboard/review-moderation?done=${status}`);
}

export default function AdminReviewsPage() {
  const { reviews, status } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const done = params.get("done");
  const error = params.get("error");

  return (
    <Stack spacing={3}>
      {done ? <Alert severity="success">Review {done}.</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}

      <AdminPageHeader
        title="Review moderation"
        lead="Buyer reviews are held until a person reads them. Publishing or hiding one recomputes the product and shop averages immediately, so the storefront never shows an average built from reviews nobody approved."
      />

      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
        {STATUSES.map((key) => (
          <Button
            key={key}
            component={RouterLink}
            to={`/dashboard/review-moderation?status=${key}`}
            size="small"
            variant={status === key ? "contained" : "text"}
            sx={{ textTransform: "capitalize" }}
          >
            {key}
          </Button>
        ))}
      </Stack>

      {reviews.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="body2" color="text.secondary">
              Nothing {status === "all" ? "" : `${status} `}here. The queue is clear.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <AdminTableScroll>
          <Table size="small" sx={{ minWidth: 940 }}>
            <TableHead>
              <TableRow>
                <TableCell>Review</TableCell>
                <TableCell>Listing</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>When</TableCell>
                <TableCell align="right">Action</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {reviews.length === 0 ? (
                <AdminTableEmpty colSpan={5} message="Nothing here." />
              ) : null}
              {reviews.map((review) => (
                <TableRow key={review.id} hover>
                  <TableCell sx={{ maxWidth: 380 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      {/* Plain text rather than the storefront's star graphic:
                          a moderator is comparing ratings quickly, not admiring
                          them, and "4/5" scans faster down a column than icons. */}
                      <Typography variant="caption" sx={{ fontWeight: 800, whiteSpace: "nowrap" }}>
                        {review.rating}/5
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {review.authorName}
                      </Typography>
                    </Stack>
                    {review.title ? (
                      <Typography variant="body2" sx={{ fontWeight: 700, mt: 0.5 }}>
                        {review.title}
                      </Typography>
                    ) : null}
                    {review.body ? (
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{
                          mt: 0.25,
                          display: "-webkit-box",
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {review.body}
                      </Typography>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {review.productSlug ? (
                      <Typography
                        component={RouterLink}
                        to={`/product/${review.productSlug}`}
                        variant="body2"
                        sx={{ color: "primary.main", textDecoration: "none", fontWeight: 600 }}
                      >
                        {review.productName}
                      </Typography>
                    ) : (
                      <Typography variant="body2" color="text.secondary">
                        (deleted listing)
                      </Typography>
                    )}
                    <Typography variant="caption" color="text.secondary">
                      {review.storeTitle ?? ""}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <AdminStatus status={review.status} />
                  </TableCell>
                  <TableCell>
                    <Typography variant="caption" color="text.secondary">
                      <TimeAgo value={review.createdAt} />
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    <Stack direction="row" spacing={0.5} sx={{ justifyContent: "flex-end" }}>
                      {review.status !== "published" ? (
                        <Box component={Form} method="post" sx={{ display: "inline" }}>
                          <input type="hidden" name="reviewId" value={review.id} />
                          <input type="hidden" name="intent" value="publish" />
                          <Button type="submit" size="small" color="success">
                            Publish
                          </Button>
                        </Box>
                      ) : null}
                      {review.status !== "hidden" ? (
                        <Box component={Form} method="post" sx={{ display: "inline" }}>
                          <input type="hidden" name="reviewId" value={review.id} />
                          <input type="hidden" name="intent" value="hide" />
                          <Button type="submit" size="small" color="warning">
                            Hide
                          </Button>
                        </Box>
                      ) : null}
                      {review.status !== "rejected" ? (
                        <Box component={Form} method="post" sx={{ display: "inline" }}>
                          <input type="hidden" name="reviewId" value={review.id} />
                          <input type="hidden" name="intent" value="reject" />
                          <Button type="submit" size="small" color="error">
                            Reject
                          </Button>
                        </Box>
                      ) : null}
                    </Stack>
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
