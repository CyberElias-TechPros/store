import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { guardLoader, requireDashboardUser } from "../guards";
import { listReviewsForStore } from "~/modules/reviews/service";
import { listStoresForUser } from "~/modules/auth/session";

export const meta: MetaFunction = () => [
  { title: `Reviews — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * A vendor's review queue.
 *
 * Pending first and counted in the tab label, because a review nobody has looked
 * at is the only one with a deadline — a published review can be hidden later,
 * but a buyer who was told "waiting for approval" should not wait a month.
 */
export async function loader(args: LoaderFunctionArgs) {
  return guardLoader(async () => {
    const { db, user } = await requireDashboardUser(args);
    // `requireDashboardUser` returns the session, not the merchant's stores, so
    // the ownership-scoped store list is fetched here rather than trusted from
    // the layout loader — a child loader must never assume its parent ran.
    const storeRows = await listStoresForUser(db, user.id);
    const store = storeRows[0];
    if (!store) return { store: null, reviews: [] };

    const reviews = await listReviewsForStore(db, store.id, { status: "all" });
    return { store: { id: store.id, title: store.title }, reviews };
  });
}

type ReviewRow = Awaited<ReturnType<typeof loader>>["reviews"][number];

const STATUS_LABEL: Record<string, string> = {
  pending: "Waiting",
  published: "Published",
  rejected: "Rejected",
  hidden: "Hidden",
};

export default function DashboardReviews() {
  const data = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  /**
   * The four queues a vendor actually works through.
   *
   * "Awaiting reply" is the one that was missing: Jiji gives sellers a single
   * place listing reviews that still need an answer, and without it a vendor
   * has to open every published review on every product to find the ones they
   * never answered. A review left unanswered is the same signal to a buyer as a
   * vendor who does not care, and the vendor usually just could not find it.
   */
  const [tab, setTab] = useState<"pending" | "unreplied" | "published" | "all">("pending");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Which review's reply box is open, and what is typed in it. */
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");

  // After a moderation action the loader refreshes the list; if a second vendor
  // tab already changed the same review we would render a stale row, so the
  // action response is not trusted to be the new truth.
  //
  // This used to be `useEffect(() => setError(null), [data])`, which re-rendered
  // on every loader refresh purely to clear state. Comparing during render does
  // the same thing without the extra pass: when the data identity changes, any
  // error from the previous data is stale by definition.
  const [errorFor, setErrorFor] = useState<unknown>(null);
  if (errorFor !== null && errorFor !== data) {
    setErrorFor(null);
    setError(null);
  }

  const reviews: ReviewRow[] = data.reviews;
  const pendingCount = reviews.filter((review) => review.status === "pending").length;
  // Published, and no reply yet. A pending review cannot be answered — the
  // vendor has not approved it, so it is not on the storefront to reply under.
  const unrepliedCount = reviews.filter(
    (review) => review.status === "published" && !review.vendorReply,
  ).length;

  const visible = reviews.filter((review) => {
    if (tab === "all") return true;
    if (tab === "pending") return review.status === "pending";
    if (tab === "unreplied") return review.status === "published" && !review.vendorReply;
    return review.status === "published";
  });

  async function moderate(id: string, status: "published" | "rejected" | "hidden") {
    setBusy(id);
    setError(null);
    try {
      const response = await fetch(`/api/v1/reviews/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = (await response.json()) as
        { success: true } | { success: false; error: { message: string } };
      if (!response.ok || !body.success) {
        setErrorFor(data);
        setError(("error" in body && body.error.message) || "Could not update that review.");
        return;
      }
      revalidator.revalidate();
    } catch {
      setError("Network error — try again.");
      setErrorFor(data);
    } finally {
      setBusy(null);
    }
  }

  /**
   * Save (or clear) the public reply.
   *
   * An empty box clears it, because the most common correction is "I should not
   * have written that" and asking a vendor to find a separate delete button for
   * it is a worse experience than letting them empty the field.
   */
  async function saveReply(id: string) {
    setBusy(id);
    setError(null);
    try {
      const response = await fetch(`/api/v1/reviews/${id}/reply`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reply: replyDraft }),
      });
      const body = (await response.json()) as
        | { success: true; data: { cleared: boolean } }
        | { success: false; error: { message: string } };
      if (!response.ok || !body.success) {
        setErrorFor(data);
        setError(("error" in body && body.error.message) || "Could not save that reply.");
        return;
      }
      setReplyingTo(null);
      setReplyDraft("");
      revalidator.revalidate();
    } catch {
      setError("Network error — try again.");
      setErrorFor(data);
    } finally {
      setBusy(null);
    }
  }

  if (!data.store) {
    return (
      <Typography color="text.secondary">
        Create a store first — reviews appear on products, and products live in a store.
      </Typography>
    );
  }

  return (
    <Stack spacing={2.5}>
      <WorkspacePanel eyebrow="Seller feedback">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
          Reviews
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Buyers who messaged you about a product can review it. Nothing appears on your storefront
          until you approve it, and only approved reviews count toward the rating on the product
          page.
        </Typography>
      </WorkspacePanel>

      {error ? <Alert severity="error">{error}</Alert> : null}

      <Tabs
        value={tab}
        onChange={(_, value: "pending" | "unreplied" | "published" | "all") => setTab(value)}
        variant="scrollable"
        scrollButtons={false}
        allowScrollButtonsMobile
        sx={{ borderBottom: 1, borderColor: "divider" }}
      >
        <Tab
          value="pending"
          label={`Waiting${pendingCount > 0 ? ` (${pendingCount})` : ""}`}
          disabled={pendingCount === 0 && visible.length === 0 && reviews.length === 0}
        />
        <Tab
          value="unreplied"
          label={`Awaiting reply${unrepliedCount > 0 ? ` (${unrepliedCount})` : ""}`}
        />
        <Tab value="published" label="Published" />
        <Tab value="all" label={`All (${reviews.length})`} />
      </Tabs>

      {visible.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography color="text.secondary">
              {reviews.length === 0
                ? "No reviews yet. A buyer can leave one after they message you about a product — the review arrives here first."
                : tab === "pending"
                  ? "Nothing is waiting for you. Approved reviews are on your storefront."
                  : tab === "unreplied"
                    ? "Every published review has a reply. Nothing to answer."
                    : "No reviews in this tab yet."}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <Stack spacing={1.5}>
          {visible.map((review) => (
            <Card key={review.id} variant="outlined">
              <CardContent>
                <Stack spacing={1.25}>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: "center", flexWrap: "wrap" }}
                  >
                    <Chip
                      size="small"
                      label={`${review.rating}★`}
                      color={
                        review.rating >= 4 ? "success" : review.rating <= 2 ? "error" : "default"
                      }
                    />
                    <Typography variant="subtitle2">{review.productName}</Typography>
                    <Chip
                      size="small"
                      variant="outlined"
                      label={STATUS_LABEL[review.status] ?? review.status}
                    />
                    <Typography variant="caption" color="text.secondary" sx={{ ml: "auto" }}>
                      {new Date(review.createdAt).toLocaleDateString("en-NG", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </Typography>
                  </Stack>

                  {review.title ? (
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                      {review.title}
                    </Typography>
                  ) : null}
                  {review.body ? (
                    <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
                      {review.body}
                    </Typography>
                  ) : null}
                  <Typography variant="caption" color="text.secondary">
                    — {review.authorName}
                  </Typography>

                  {/* An existing reply, shown above the actions so it is
                      always visible rather than hidden behind an edit state. */}
                  {review.vendorReply ? (
                    <Box sx={{ borderLeft: 3, borderColor: "success.light", pl: 1.5 }}>
                      <Typography
                        variant="caption"
                        sx={{ fontWeight: 700, textTransform: "uppercase", color: "success.dark" }}
                      >
                        Your reply
                      </Typography>
                      <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
                        {review.vendorReply}
                      </Typography>
                    </Box>
                  ) : null}

                  {replyingTo === review.id ? (
                    <Stack spacing={1}>
                      <TextField
                        multiline
                        minRows={3}
                        fullWidth
                        size="small"
                        label="Public reply"
                        value={replyDraft}
                        onChange={(event) => setReplyDraft(event.target.value.slice(0, 1000))}
                        helperText="Shown under this review on your storefront. Leave empty to remove it."
                      />
                      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                        <Button
                          size="small"
                          variant="contained"
                          disabled={busy === review.id}
                          onClick={() => saveReply(review.id)}
                        >
                          Save reply
                        </Button>
                        <Button
                          size="small"
                          onClick={() => {
                            setReplyingTo(null);
                            setReplyDraft("");
                          }}
                        >
                          Cancel
                        </Button>
                      </Stack>
                    </Stack>
                  ) : null}

                  <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
                    {/* Only a published review can be answered: a reply to a
                        pending review is an answer to a question nobody asked. */}
                    {review.status === "published" ? (
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busy === review.id}
                        onClick={() => {
                          setReplyingTo(review.id);
                          setReplyDraft(review.vendorReply ?? "");
                        }}
                      >
                        {review.vendorReply ? "Edit reply" : "Reply"}
                      </Button>
                    ) : null}
                    {review.status !== "published" ? (
                      <Button
                        size="small"
                        variant="contained"
                        disabled={busy === review.id}
                        onClick={() => moderate(review.id, "published")}
                      >
                        Publish
                      </Button>
                    ) : null}
                    {review.status !== "rejected" ? (
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        disabled={busy === review.id}
                        onClick={() => moderate(review.id, "rejected")}
                      >
                        Reject
                      </Button>
                    ) : null}
                    {review.status === "published" ? (
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busy === review.id}
                        onClick={() => moderate(review.id, "hidden")}
                      >
                        Hide
                      </Button>
                    ) : null}
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
