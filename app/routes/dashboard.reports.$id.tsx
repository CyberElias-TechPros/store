import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  Link as MuiLink,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link, redirect, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { guardLoader, requireAdminConsole } from "../guards";
import { TimeAgo } from "~/ui/components/TimeAgo";
import { formatMoney } from "~/lib/domain/money";
import {
  applyEnforcement,
  getModerationTarget,
  getReport,
  getTargetPrecedent,
  listAuditLog,
  REASON_LABELS,
} from "~/modules/moderation/service";

export const meta: MetaFunction = () => [
  { title: `Report — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ params, context, request }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const id = params.id ?? "";

  return guardLoader(async () => {
    const report = await getReport(db, id);
    if (!report) throw new Response("Not found", { status: 404 });

    const [target, history, precedent] = await Promise.all([
      getModerationTarget(db, report.targetType, report.targetId),
      listAuditLog(db, { targetId: report.targetId, limit: 10 }),
      getTargetPrecedent(db, report.targetId),
    ]);
    return { report, target, history, precedent };
  });
}

export async function action({ request, params, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const reasonText = String(form.get("reasonText") ?? "");

  const report = await guardLoader(() => getReport(db, params.id ?? ""));
  if (!report) throw new Response("Not found", { status: 404 });

  const isStore = report.targetType === "store";
  const actionFor =
    intent === "dismiss"
      ? ("report.dismiss" as const)
      : intent === "publish" || intent === "reinstate"
        ? isStore
          ? ("store.reinstate" as const)
          : ("product.publish" as const)
        : isStore
          ? ("store.suspend" as const)
          : ("product.hide" as const);

  await guardLoader(() =>
    applyEnforcement(db, {
      action: actionFor,
      targetId: report.targetId,
      actorUserId: user.id,
      reason: reasonText || null,
      reportId: report.id,
    }),
  );

  return redirect(`/dashboard/reports?done=${actionFor}`);
}

const STATUS_COLORS: Record<string, "warning" | "success" | "default" | "error"> = {
  open: "warning",
  resolved: "success",
  dismissed: "default",
  published: "success",
  hidden: "error",
  suspended: "error",
  draft: "default",
};

/**
 * Evidence, precedent, decision and trail on one screen.
 *
 * A moderation ruling split across tabs is how inconsistent rulings happen: the
 * moderator who has to remember what the previous decision was will not. So the
 * reporter's words, the listing as it stands, how many times this target has been
 * reported before, the four actions the merchant rules describe and the audit
 * trail for this target are all read in one loader and rendered together.
 *
 * design-qa: policy ⇄ code parity, kept in both directions. The buttons here are
 * exactly the consequences the published rules promise — hide, republish,
 * suspend, reinstate, dismiss — and each states what it does *before* the click
 * (form-cro: destructive actions labelled with their consequence). The screen
 * does not claim anything the backend does not do: the public report form
 * collects no contact details, so it says there is nobody to write back to, and
 * enforcement sends no mail, so the appeal path shown is the one the rules
 * actually describe — the merchant writes to support.
 */
export default function ReportDetail() {
  const { report, target, history, precedent } = useLoaderData<typeof loader>();
  const [reason, setReason] = useState("");
  const isStore = report.targetType === "store";
  const isOpen = report.status === "open";
  // A ruling with no reason is an audit row that cannot answer "why". The rules
  // promise the reason is recorded, so the buttons stay disabled until there is
  // one worth recording.
  const reasonGiven = reason.trim().length >= 8;

  const price =
    target?.priceMinor != null && target.currency
      ? formatMoney(target.priceMinor, target.currency)
      : null;

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="Case review">
        <Typography variant="h5" component="h2">
          Report {report.id.slice(0, 8)}
        </Typography>
        <MuiLink component={Link} to="/dashboard/reports" variant="body2">
          ← Back to queue
        </MuiLink>
      </WorkspacePanel>

      {/* ── The report ───────────────────────────────────────────── */}
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <Chip
              size="small"
              color={STATUS_COLORS[report.status] ?? "default"}
              label={
                <>
                  {report.status}
                  {!isOpen && report.resolvedAt ? (
                    <>
                      {" · "}
                      <TimeAgo value={report.resolvedAt} />
                    </>
                  ) : null}
                </>
              }
            />
            <Chip size="small" variant="outlined" label={REASON_LABELS[report.reason]} />
            <Typography variant="caption" color="text.secondary">
              filed <TimeAgo value={report.createdAt} />
            </Typography>
          </Stack>

          <Typography variant="h6" component="h2" sx={{ fontWeight: 800 }}>
            {report.targetName}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {isStore ? "Store" : "Listing"}
            {report.storeName && !isStore ? ` · sold by ${report.storeName}` : ""} · reported
            through the public form
          </Typography>

          {/* The reporter's own words, quoted, because they are the evidence. */}
          <Box
            sx={{
              borderLeft: "3px solid",
              borderColor: "divider",
              pl: 1.5,
              py: 0.5,
              bgcolor: "background.default",
              borderRadius: "0 12px 12px 0",
            }}
          >
            <Typography
              variant="overline"
              sx={{ fontWeight: 800, letterSpacing: ".12em", color: "text.secondary" }}
            >
              Reporter&apos;s account
            </Typography>
            {report.note ? (
              <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                “{report.note}”
              </Typography>
            ) : (
              <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>
                No note. The reason they picked is the whole report.
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
              The public form asks for a reason and an optional note only — no account, no contact
              details. There is nobody to write back to, and nothing to verify them against.
            </Typography>
          </Box>
        </Stack>
      </Paper>

      {/* ── The listing as it stands ─────────────────────────────── */}
      {target ? (
        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Typography
            variant="overline"
            sx={{ fontWeight: 800, letterSpacing: ".12em", color: "text.secondary" }}
          >
            {isStore ? "The store as reported" : "The listing as reported"}
          </Typography>
          <Stack spacing={0.5} sx={{ mt: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
              <Chip
                size="small"
                color={STATUS_COLORS[target.status] ?? "default"}
                label={`${target.kind} · ${target.status}`}
              />
              {price ? (
                <Typography variant="body2" sx={{ fontWeight: 800 }}>
                  {price}
                </Typography>
              ) : null}
              {target.storeStatus && !isStore ? (
                <Chip
                  size="small"
                  variant="outlined"
                  color={STATUS_COLORS[target.storeStatus] ?? "default"}
                  label={`store · ${target.storeStatus}`}
                />
              ) : null}
            </Stack>

            <Typography variant="body2">
              {isStore ? "Listings" : "Views"}: {target.viewCount} · WhatsApp clicks:{" "}
              {target.waClicks}
            </Typography>
            {target.storeTitle && !isStore ? (
              <Typography variant="body2">Sold by {target.storeTitle}</Typography>
            ) : null}
            <Typography variant="body2" color="text.secondary">
              Listed <TimeAgo value={target.createdAt} />
            </Typography>

            {/* Honest about what the link does: a hidden listing 404s publicly,
                and a moderator who clicks expecting to see it will otherwise
                think the button is broken. */}
            <Box sx={{ pt: 0.5 }}>
              <MuiLink href={target.href} target="_blank" rel="noreferrer" variant="body2">
                Open the public page ↗
              </MuiLink>
              {target.status !== "published" ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                  It answers 404 right now — {target.status} listings are filtered out of every
                  public route and the sitemaps. The row is still in the database, which is why it
                  can be republished.
                </Typography>
              ) : null}
            </Box>
          </Stack>
        </Paper>
      ) : (
        <Alert variant="outlined" severity="info">
          The reported {isStore ? "store" : "listing"} no longer exists — the vendor deleted it. The
          report can still be closed, and the audit trail keeps what was recorded.
        </Alert>
      )}

      {/* ── Precedent ────────────────────────────────────────────── */}
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Typography
          variant="overline"
          sx={{ fontWeight: 800, letterSpacing: ".12em", color: "text.secondary" }}
        >
          Precedent for this {isStore ? "store" : "listing"}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: "wrap", rowGap: 1 }}>
          <Chip size="small" variant="outlined" label={`${precedent.lifetime} reports lifetime`} />
          <Chip size="small" variant="outlined" label={`${precedent.actedOn} acted on`} />
          <Chip size="small" variant="outlined" label={`${precedent.dismissed} dismissed`} />
          {precedent.firstReportAt && precedent.lifetime > 1 ? (
            <Chip
              size="small"
              variant="outlined"
              label={
                <>
                  first filed <TimeAgo value={precedent.firstReportAt} />
                </>
              }
            />
          ) : null}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
          {precedent.actedOn > 0
            ? "Enforcement has been taken against this target before. The rules escalate on a pattern, so the trail below is part of this decision, not background noise."
            : precedent.lifetime > 1
              ? "Reported before, but no action was taken. Read the trail below before treating this as a first offence."
              : "First report against this target. Nothing in the trail below contradicts the reporter."}
        </Typography>
      </Paper>

      {/* ── Decide ───────────────────────────────────────────────── */}
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
          Decide
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.5 }}>
          These are the outcomes the{" "}
          <MuiLink component={Link} to="/merchant-rules" variant="caption">
            merchant rules
          </MuiLink>{" "}
          publish, and nothing else. Each one writes the audit log with you named as the actor; the
          screen cannot promise a consequence the rules do not describe.
        </Typography>

        <form method="post">
          <Stack spacing={1.5}>
            <TextField
              name="reasonText"
              size="small"
              multiline
              minRows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why — recorded in the audit trail, and quoted to the merchant if they appeal"
              helperText={
                reasonGiven
                  ? "That reason will be attached to the audit row."
                  : "At least a sentence: the trail has to answer “why” a year from now."
              }
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />

            <Stack spacing={1}>
              {isOpen ? (
                <>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={{ xs: 0.75, sm: 1.5 }}
                    sx={{ alignItems: { xs: "stretch", sm: "center" } }}
                  >
                    <Button
                      type="submit"
                      name="intent"
                      value={isStore ? "suspend" : "hide"}
                      variant="contained"
                      color="error"
                      size="small"
                      disabled={!reasonGiven}
                      sx={{ minWidth: { sm: 190 }, justifyContent: "flex-start", flexShrink: 0 }}
                    >
                      {isStore ? "Suspend store" : "Hide listing"}
                    </Button>
                    <Typography variant="caption" color="text.secondary">
                      {isStore
                        ? "The store page and every listing in it stop resolving. The vendor can still sign in and see why."
                        : "Gone from its page, search, category, city, store page and sitemaps — instantly. Nothing is deleted: the vendor sees it marked hidden and can republish it once corrected."}
                    </Typography>
                  </Stack>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={{ xs: 0.75, sm: 1.5 }}
                    sx={{ alignItems: { xs: "stretch", sm: "center" } }}
                  >
                    <Button
                      type="submit"
                      name="intent"
                      value="dismiss"
                      variant="outlined"
                      size="small"
                      disabled={!reasonGiven}
                      sx={{ minWidth: { sm: 190 }, justifyContent: "flex-start", flexShrink: 0 }}
                    >
                      Dismiss — no violation
                    </Button>
                    <Typography variant="caption" color="text.secondary">
                      The report closes as dismissed and nothing changes publicly. Still audited: a
                      dismissal is a decision too.
                    </Typography>
                  </Stack>
                </>
              ) : (
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={{ xs: 0.75, sm: 1.5 }}
                  sx={{ alignItems: { xs: "stretch", sm: "center" } }}
                >
                  <Button
                    type="submit"
                    name="intent"
                    value={isStore ? "reinstate" : "publish"}
                    variant="outlined"
                    size="small"
                    disabled={!reasonGiven}
                    sx={{ minWidth: { sm: 190 }, justifyContent: "flex-start", flexShrink: 0 }}
                  >
                    {isStore ? "Reinstate store" : "Publish again"}
                  </Button>
                  <Typography variant="caption" color="text.secondary">
                    Restores the same web address, so links the vendor already shared keep working.
                  </Typography>
                </Stack>
              )}
            </Stack>
          </Stack>
        </form>

        <Divider sx={{ my: 2 }} />

        <Typography variant="caption" color="text.secondary">
          The merchant is not notified by this screen — no enforcement path sends mail. Their appeal
          route is the one the rules publish: they write to{" "}
          <MuiLink href={`mailto:${SUPPORT_EMAIL}`} variant="caption">
            {SUPPORT_EMAIL}
          </MuiLink>{" "}
          quoting the listing, and we tell them what was reported and what has to change. Hiding is
          reversible by design: a mistaken report should cost a merchant an afternoon, not their
          listings.
        </Typography>
      </Paper>

      {/* ── Trail ────────────────────────────────────────────────── */}
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
            Trail for this {isStore ? "store" : "listing"}
          </Typography>
          <Box sx={{ flexGrow: 1 }} />
          <MuiLink component={Link} to="/dashboard/audit" variant="caption">
            Full audit log ↗
          </MuiLink>
        </Stack>
        {history.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            No moderation actions recorded against this target before now.
          </Typography>
        ) : (
          <Stack spacing={1} divider={<Divider flexItem />} sx={{ mt: 1.5 }}>
            {history.map((entry) => (
              <Stack
                key={entry.id}
                direction="row"
                spacing={1}
                sx={{ alignItems: "baseline", flexWrap: "wrap", rowGap: 0.5 }}
              >
                <Typography variant="caption" color="text.secondary" sx={{ minWidth: 74 }}>
                  <TimeAgo value={entry.createdAt} />
                </Typography>
                <Chip
                  size="small"
                  variant="outlined"
                  color={
                    entry.action.includes("hide") || entry.action.includes("suspend")
                      ? "error"
                      : "default"
                  }
                  label={entry.action}
                />
                <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  {entry.actorEmail ?? "system"}
                  {entry.reason ? ` — “${entry.reason}”` : " — no reason given"}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </Paper>
    </Stack>
  );
}
