import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { BRAND_NAME } from "~/lib/brand";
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
import { Link, redirect, useLoaderData, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { requireAdminConsole, guardLoader } from "../guards";
import { TimeAgo } from "~/ui/components/TimeAgo";
import {
  applyEnforcement,
  isReportStatus,
  listReports,
  listTargets,
  REASON_LABELS,
} from "~/modules/moderation/service";
import type { ReportStatus } from "~/modules/moderation/service";
import { EmptyState } from "~/ui/components/EmptyState";

export const meta: MetaFunction = () => [
  { title: `Report queue — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);
  const rawStatus = url.searchParams.get("status") ?? "open";
  const status =
    rawStatus === "all" || isReportStatus(rawStatus) ? rawStatus : ("open" as ReportStatus | "all");

  return guardLoader(async () => {
    const page = await listReports(db, { status, limit: 50 });
    const targets = await listTargets(
      db,
      page.rows.map((r) => r.targetId),
    );
    return {
      status,
      rows: page.rows.map((r) => ({ ...r, target: targets.get(r.targetId) ?? null })),
      openCount: page.openCount,
      total: page.total,
    };
  });
}

/**
 * Every enforcement decision goes through here as a plain form POST, so the
 * console works with JavaScript disabled and every action is idempotent-ish:
 * hiding an already-hidden product is a no-op that still writes an audit row.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const url = new URL(request.url);

  const reportId = String(form.get("reportId") ?? "");
  const targetId = String(form.get("targetId") ?? "");
  const targetType = String(form.get("targetType") ?? "product") === "store" ? "store" : "product";
  const intent = String(form.get("intent") ?? "");
  const reasonText = String(form.get("reasonText") ?? "");

  const actionFor = (() => {
    if (intent === "dismiss") return "report.dismiss" as const;
    if (targetType === "store") {
      return intent === "reinstate" ? ("store.reinstate" as const) : ("store.suspend" as const);
    }
    return intent === "publish" ? ("product.publish" as const) : ("product.hide" as const);
  })();

  if (!reportId || !targetId) throw new Response("Bad request", { status: 400 });

  await guardLoader(() =>
    applyEnforcement(db, {
      action: actionFor,
      targetId,
      actorUserId: user.id,
      reason: reasonText || null,
      reportId,
    }),
  );

  // `?index` is how React Router addresses an index route from a form; drop it
  // again so the redirect lands on a clean queue URL.
  url.searchParams.delete("index");
  url.searchParams.set("done", actionFor);
  return redirect(url.pathname + url.search);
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

export default function ReportQueue() {
  const { rows, status, openCount, total } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const done = searchParams.get("done");

  return (
    <Stack spacing={2}>
      {/* The queue header carries the promise the merchant rules make, so the
          screen and the policy cannot drift apart: moderation is a person,
          within a day. Status pills are links (they survive JS off and keep the
          filter in the URL, which is what makes a moderation decision
          shareable between two admins). */}
      <WorkspacePanel eyebrow="Review reports">
        <Typography variant="h5" component="h2" sx={{ fontWeight: 800 }}>
          Report queue
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Every report is read by a person. The merchant rules commit {BRAND_NAME} to a first human
          look within 24 hours.
        </Typography>
        <Stack
          direction="row"
          spacing={1}
          sx={{ mt: 1.5, flexWrap: "wrap", rowGap: 1, alignItems: "center" }}
        >
          {(
            [
              ["open", `Open · ${openCount}`],
              ["resolved", "Resolved"],
              ["dismissed", "Dismissed"],
              ["all", `Everything · ${total}`],
            ] as Array<[string, string]>
          ).map(([key, label]) => (
            <MuiLink
              key={key}
              component={Link}
              to={key === "open" ? "/dashboard/reports" : `/dashboard/reports?status=${key}`}
              sx={{ textDecoration: "none" }}
            >
              <Chip
                label={label}
                color={status === key ? "primary" : "default"}
                variant={status === key ? "filled" : "outlined"}
                sx={{ fontWeight: 700 }}
              />
            </MuiLink>
          ))}
        </Stack>
      </WorkspacePanel>

      {done ? (
        <Alert severity="success" onClose={() => undefined}>
          Recorded <strong>{done}</strong> in the audit trail.
        </Alert>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          title={status === "open" ? "Queue is clear" : "Nothing here"}
          description={
            status === "open"
              ? "No open reports. Anything filed by a buyer shows up here immediately."
              : "No reports with that status yet."
          }
        />
      ) : null}

      {rows.map((row) => (
        <Paper key={row.id} component="article" variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
              <Chip
                size="small"
                color={STATUS_COLORS[row.status] ?? "default"}
                label={row.status}
              />
              <Chip size="small" variant="outlined" label={REASON_LABELS[row.reason]} />
              {row.target ? (
                <Chip
                  size="small"
                  variant="outlined"
                  color={STATUS_COLORS[row.target.status] ?? "default"}
                  label={`${row.target.kind}: ${row.target.status}`}
                />
              ) : (
                <Chip size="small" variant="outlined" label="target deleted" />
              )}
              <Box sx={{ flexGrow: 1 }} />
              <Typography variant="caption" color="text.secondary">
                <TimeAgo value={row.createdAt} />
              </Typography>
            </Stack>

            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {row.targetName}
            </Typography>
            {row.storeName ? (
              <Typography variant="body2" color="text.secondary">
                Sold by {row.storeName}
              </Typography>
            ) : null}
            {row.note ? (
              <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                “{row.note}”
              </Typography>
            ) : null}

            {row.targetHref ? (
              <MuiLink component={Link} to={row.targetHref} variant="body2">
                Open the live listing ↗
              </MuiLink>
            ) : null}

            <Divider />

            <form method="post" action="?index">
              <input type="hidden" name="reportId" value={row.id} />
              <input type="hidden" name="targetId" value={row.targetId} />
              <input type="hidden" name="targetType" value={row.targetType} />
              <Stack spacing={1.5}>
                <TextField
                  name="reasonText"
                  size="small"
                  placeholder="Why? (goes in the audit trail and is shown to the vendor if asked)"
                  slotProps={{ htmlInput: { maxLength: 500 } }}
                />
                <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
                  {row.status === "open" ? (
                    <>
                      <Button
                        type="submit"
                        name="intent"
                        value={row.targetType === "store" ? "suspend" : "hide"}
                        variant="contained"
                        color="error"
                        size="small"
                      >
                        {row.targetType === "store" ? "Suspend store" : "Hide listing"}
                      </Button>
                      <Button
                        type="submit"
                        name="intent"
                        value="dismiss"
                        variant="outlined"
                        size="small"
                      >
                        Dismiss report
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="submit"
                      name="intent"
                      value={row.targetType === "store" ? "reinstate" : "publish"}
                      variant="outlined"
                      size="small"
                    >
                      {row.targetType === "store" ? "Reinstate store" : "Publish again"}
                    </Button>
                  )}
                  <Button component={Link} to={`/dashboard/reports/${row.id}`} size="small">
                    Details
                  </Button>
                </Stack>
              </Stack>
            </form>
          </Stack>
        </Paper>
      ))}

      <Typography variant="caption" color="text.secondary">
        {rows.length} shown · {openCount} open · {rows.length < 50 ? "end of queue" : "newest 50"}
      </Typography>
    </Stack>
  );
}
