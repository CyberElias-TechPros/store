import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Stack,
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
import { EmptyState } from "~/ui/components/EmptyState";
import { ChatIcon } from "~/ui/components/icons";
import { TimeAgo } from "~/ui/components/TimeAgo";
import { requireDashboardUser } from "../guards";
import { REPLY_TEMPLATES, type ReplyTemplate } from "~/modules/enquiries/templates";
import { useToast } from "~/ui/components/Toast";
import {
  dueFollowUps,
  inboxStats,
  OUTCOME_HINTS,
  OUTCOME_LABELS,
  OUTCOMES,
  type Outcome,
} from "~/modules/inbox/service";

export const meta: MetaFunction = () => [
  { title: `Requests — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const [stats, followUps] = await Promise.all([
    inboxStats(db, user.id),
    dueFollowUps(db, user.id),
  ]);
  return { stats, followUps };
}

/**
 * The vendor's inbox.
 *
 * Every "Chat to buy" tap leaves a row, and until now the only place a vendor
 * could see one was a card of the last eight on the overview — newest first,
 * with no way to answer from it. A lead is the most perishable thing a vendor
 * has: the buyer is holding their phone right now, and by tomorrow they have
 * bought from somebody else.
 *
 * So this page is one job: a list of people to reply to, each with the message
 * already written.
 *
 * ### What changed with the expansion
 *
 * The page now asks the vendor *what happened*, in one tap, right under the
 * reply button. That is the only conversion data this platform will ever have —
 * it never reads the chat — and it is what turns this page from a log into the
 * screen a vendor opens after every conversation. Recording an outcome is
 * optional, never a form, and never blocks replying.
 */
/**
 * Copy-paste reply blocks, next to the button that opens the chat.
 *
 * The templates are the seller's own words, with `{{slot}}` gaps for the facts
 * only they know (their delivery cost, their restock plan). The platform never
 * writes those slots — filling in a promise Bizz does not make (a refund, a
 * delivery date, free delivery) is exactly what the fences forbid, so the
 * copy keeps the slot visible instead of inventing an answer.
 */
function QuickReplies() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const { show } = useToast();

  async function copy(template: ReplyTemplate) {
    try {
      await navigator.clipboard.writeText(template.body);
      setCopied(template.id);
      show("Copied — fill the {{slots}} with your own words before sending.");
      window.setTimeout(() => setCopied((id) => (id === template.id ? null : id)), 2_000);
    } catch {
      show("Could not copy — select the text and copy it manually.", "error");
    }
  }

  return (
    <Card variant="outlined">
      <CardContent sx={{ p: 0 }}>
        <Button
          fullWidth
          variant="text"
          onClick={() => setOpen((v) => !v)}
          endIcon={<Typography variant="caption">{open ? "Hide" : "Show"}</Typography>}
          sx={{ textTransform: "none", fontWeight: 700, justifyContent: "flex-start", py: 1.5 }}
        >
          Quick replies — safe words for the chat
        </Button>
        {open ? (
          <Stack divider={<Divider flexItem />} sx={{ px: 2, pb: 1 }}>
            {REPLY_TEMPLATES.map((template) => (
              <Stack key={template.id} spacing={0.75} sx={{ py: 1.5 }}>
                <Typography variant="caption" sx={{ fontWeight: 700 }}>
                  {template.when}
                </Typography>
                <Typography
                  component="pre"
                  variant="body2"
                  sx={{
                    fontFamily: "inherit",
                    whiteSpace: "pre-wrap",
                    color: "text.primary",
                    m: 0,
                  }}
                >
                  {template.body}
                </Typography>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => void copy(template)}
                    sx={{ borderRadius: "999px", textTransform: "none" }}
                  >
                    {copied === template.id ? "Copied" : "Copy"}
                  </Button>
                  {template.placeholders.length > 0 ? (
                    <Typography variant="caption" color="text.secondary">
                      {template.placeholders.map((p) => p.slot).join(" · ")} — fill these in
                    </Typography>
                  ) : null}
                </Stack>
              </Stack>
            ))}
          </Stack>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * Recovery for leads whose buyer did not leave a number on the listing — e.g.
 * the number came through in the WhatsApp chat, or the seller wrote it down.
 * Saved on the enquiry itself, so the next time they open the inbox the lead
 * is a person they can call rather than an anonymous tap.
 */
function BuyerPhoneForm({ enquiryId, onSaved }: { enquiryId: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/inbox/enquiries/${enquiryId}/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, name }),
      });
      const body = (await res.json().catch(() => null)) as {
        success: boolean;
        error?: { message?: string };
      } | null;
      if (!body?.success) throw new Error(body?.error?.message ?? "Could not save that number.");
      setOpen(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that number.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button
        size="small"
        variant="text"
        onClick={() => setOpen(true)}
        sx={{ borderRadius: "999px", textTransform: "none", fontSize: "0.75rem" }}
      >
        + Add buyer's number
      </Button>
    );
  }

  return (
    <Stack spacing={1} sx={{ mt: 0.5, maxWidth: 420 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="0803 123 4567"
          aria-label="Buyer's phone number"
          className="w-full rounded-xl border border-line bg-paper px-3 py-1.5 text-sm text-ink focus:border-green focus:outline-none"
        />
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (optional)"
          aria-label="Buyer's name"
          className="w-full rounded-xl border border-line bg-paper px-3 py-1.5 text-sm text-ink focus:border-green focus:outline-none"
        />
        <Button
          size="small"
          variant="contained"
          disabled={busy}
          onClick={() => void save()}
          sx={{ borderRadius: "999px", textTransform: "none", flexShrink: 0 }}
        >
          Save
        </Button>
        <Button
          size="small"
          variant="text"
          onClick={() => setOpen(false)}
          sx={{ borderRadius: "999px", textTransform: "none", flexShrink: 0 }}
        >
          Cancel
        </Button>
      </Stack>
      {error ? (
        <Typography variant="caption" color="error">
          {error}
        </Typography>
      ) : null}
    </Stack>
  );
}

export default function Requests() {
  const { stats, followUps } = useLoaderData<typeof loader>();
  const data = useRouteLoaderData("routes/dashboard") as
    | {
        requests?: Array<{
          id: string;
          productName: string | null;
          productSlug: string | null;
          replyUrl: string | null;
          referrerHost: string | null;
          source?: string | null;
          createdAt: string;
          outcome: Outcome | null;
          outcomeNote: string | null;
          outcomeAmountMinor: number | null;
          respondedAt: string | null;
          customerId: string | null;
          customerName: string | null;
          buyerName: string | null;
          buyerPhone: string | null;
          buyerNote: string | null;
          buyerCallUrl: string | null;
          buyerWhatsappUrl: string | null;
        }>;
      }
    | undefined;
  const requests = data?.requests ?? [];
  const revalidator = useRevalidator();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function record(enquiryId: string, outcome: Outcome) {
    setBusyId(enquiryId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/inbox/enquiries/${enquiryId}/outcome`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome }),
      });
      const body = (await res.json().catch(() => null)) as {
        success: boolean;
        error?: { message?: string };
      } | null;
      if (!body?.success) throw new Error(body?.error?.message ?? "Could not save that.");
      revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that.");
    } finally {
      setBusyId(null);
    }
  }

  const summary = stats.summary;
  const replyNote =
    stats.medianResponseMinutes === null
      ? "Not enough answered enquiries yet"
      : `You usually reply in ${stats.medianResponseMinutes} min`;

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="Seller inbox">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Requests
        </Typography>
        <Typography variant="body2" color="text.secondary">
          People who tapped to chat about one of your listings. {BRAND_NAME} never reads the
          conversation — this is who asked, what about, their number when they left one, and what
          you say happened.
        </Typography>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(4, 1fr)" },
            gap: 1.5,
            mt: 2,
          }}
        >
          {[
            { label: "Enquiries (30 days)", value: String(summary.total) },
            { label: "Recorded", value: `${summary.recorded}/${summary.total}` },
            {
              label: "Win rate",
              value: summary.winRate === null ? "—" : `${Math.round(summary.winRate * 100)}%`,
            },
            { label: "Reply speed", value: replyNote },
          ].map((item) => (
            <Box key={item.label}>
              <Typography
                variant="caption"
                sx={{ display: "block", textTransform: "uppercase", letterSpacing: "0.08em" }}
                color="text.secondary"
              >
                {item.label}
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 800 }}>
                {item.value}
              </Typography>
            </Box>
          ))}
        </Box>
      </WorkspacePanel>

      {error ? <Alert severity="error">{error}</Alert> : null}

      <QuickReplies />

      {followUps.length > 0 ? (
        <Alert severity="info" icon={false}>
          <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
            {followUps.length} enquiry{followUps.length === 1 ? "" : "ies"} from earlier have no
            outcome recorded
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Recording what happened takes one tap and is the only way your win rate can be
            calculated. Scroll to the older rows below.
          </Typography>
        </Alert>
      ) : null}

      {requests.length === 0 ? (
        <EmptyState
          title="No requests yet"
          description="When a buyer taps “Chat to buy” on one of your listings, they will appear here so you can answer them."
        />
      ) : (
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2} divider={<Divider flexItem />}>
              {requests.map((request) => (
                <Stack key={request.id} spacing={1.25} sx={{ pt: 1 }}>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1.5}
                    sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: "center", flexWrap: "wrap" }}
                      >
                        <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                          {request.productName ?? "A removed listing"}
                        </Typography>
                        {request.outcome ? (
                          <Chip
                            size="small"
                            color={request.outcome === "won" ? "success" : "default"}
                            label={OUTCOME_LABELS[request.outcome]}
                          />
                        ) : null}
                        {request.buyerName ? (
                          <Chip
                            size="small"
                            color="primary"
                            variant="outlined"
                            label={request.buyerName}
                          />
                        ) : request.customerName ? (
                          <Chip size="small" variant="outlined" label={request.customerName} />
                        ) : null}
                        {request.buyerPhone ? (
                          <Chip
                            size="small"
                            color="success"
                            variant="outlined"
                            label={request.buyerPhone}
                          />
                        ) : null}
                        {request.source &&
                        request.source !== "unknown" &&
                        request.source !== "external" ? (
                          <Chip
                            size="small"
                            label={`via ${request.source === "android" ? "Android app" : request.source}`}
                          />
                        ) : request.referrerHost ? (
                          <Chip size="small" label={`via ${request.referrerHost}`} />
                        ) : null}
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        <TimeAgo value={request.createdAt} />
                        {request.respondedAt ? " · replied" : " · not answered yet"}
                      </Typography>
                      {request.buyerNote ? (
                        <Typography variant="body2" sx={{ mt: 0.5 }}>
                          Buyer's note: {request.buyerNote}
                        </Typography>
                      ) : null}
                    </Box>

                    <Stack
                      direction="row"
                      spacing={1}
                      useFlexGap
                      sx={{ flexWrap: "wrap", flexShrink: 0 }}
                    >
                      {request.buyerWhatsappUrl ? (
                        <Button
                          href={request.buyerWhatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          size="small"
                          variant="contained"
                          startIcon={<ChatIcon className="size-4" />}
                          sx={{ borderRadius: "999px" }}
                        >
                          Message buyer
                        </Button>
                      ) : null}
                      {request.buyerCallUrl ? (
                        <Button
                          href={request.buyerCallUrl}
                          size="small"
                          variant="outlined"
                          sx={{ borderRadius: "999px" }}
                        >
                          Call buyer
                        </Button>
                      ) : null}
                      {request.replyUrl ? (
                        <Button
                          href={request.replyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          size="small"
                          variant={request.buyerPhone ? "outlined" : "contained"}
                          startIcon={<ChatIcon className="size-4" />}
                          sx={{ borderRadius: "999px" }}
                        >
                          {request.buyerPhone ? "Open my chat" : "Reply on WhatsApp"}
                        </Button>
                      ) : !request.buyerPhone ? (
                        <Typography variant="caption" color="error">
                          Your WhatsApp number needs fixing in Settings
                        </Typography>
                      ) : null}
                    </Stack>
                  </Stack>

                  {!request.buyerPhone ? (
                    <BuyerPhoneForm
                      enquiryId={request.id}
                      onSaved={() => revalidator.revalidate()}
                    />
                  ) : null}

                  {/* The two-tap outcome row. Labels are verbs, not nouns, so the
                      vendor is answering "what happened?" rather than choosing a
                      status from a taxonomy they have never seen. */}
                  <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", gap: 0.75 }}>
                    {OUTCOMES.map((outcome) => (
                      <Button
                        key={outcome}
                        size="small"
                        variant={request.outcome === outcome ? "contained" : "outlined"}
                        color={outcome === "won" ? "success" : "inherit"}
                        disabled={busyId === request.id}
                        title={OUTCOME_HINTS[outcome]}
                        onClick={() => record(request.id, outcome)}
                        sx={{ borderRadius: "999px", textTransform: "none", fontSize: "0.75rem" }}
                      >
                        {OUTCOME_LABELS[outcome]}
                      </Button>
                    ))}
                    {request.outcome ? (
                      <Button
                        size="small"
                        component={RouterLink}
                        to="/dashboard/customers"
                        sx={{ borderRadius: "999px", textTransform: "none", fontSize: "0.75rem" }}
                      >
                        Customers →
                      </Button>
                    ) : null}
                  </Stack>
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
