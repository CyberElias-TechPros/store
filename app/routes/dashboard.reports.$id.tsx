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
import { Link, redirect, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { guardLoader, requireAdminConsole } from "../guards";
import { timeAgo } from "~/lib/domain/time";
import {
  applyEnforcement,
  getModerationTarget,
  getReport,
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

    const [target, history] = await Promise.all([
      getModerationTarget(db, report.targetType, report.targetId),
      listAuditLog(db, { targetId: report.targetId, limit: 10 }),
    ]);
    return { report, target, history };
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

export default function ReportDetail() {
  const { report, target, history } = useLoaderData<typeof loader>();
  const isStore = report.targetType === "store";

  return (
    <Stack spacing={2}>
      <MuiLink component={Link} to="/dashboard/reports" variant="body2">
        ← Back to queue
      </MuiLink>

      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <Chip
              size="small"
              color={report.status === "open" ? "warning" : "default"}
              label={report.status}
            />
            <Chip size="small" variant="outlined" label={REASON_LABELS[report.reason]} />
            <Typography variant="caption" color="text.secondary">
              filed {timeAgo(report.createdAt)}
              {report.resolvedAt ? ` · closed ${timeAgo(report.resolvedAt)}` : ""}
            </Typography>
          </Stack>

          <Typography variant="h6" sx={{ fontWeight: 800 }}>
            {report.targetName}
          </Typography>
          {report.note ? (
            <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
              “{report.note}”
            </Typography>
          ) : (
            <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>
              No note from the reporter.
            </Typography>
          )}
        </Stack>
      </Paper>

      {target ? (
        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
            Listing
          </Typography>
          <Stack spacing={0.5}>
            <Typography variant="body2">
              Status: <strong>{target.status}</strong>
              {target.kind === "product" ? " (product)" : " (store)"}
            </Typography>
            {target.storeTitle ? (
              <Typography variant="body2">
                Store: {target.storeTitle}
                {target.storeStatus ? ` · ${target.storeStatus}` : ""}
              </Typography>
            ) : null}
            <Typography variant="body2">
              {target.kind === "store" ? "Products" : "Views"}: {target.viewCount} · WhatsApp
              clicks: {target.waClicks}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Listed {timeAgo(target.createdAt)}
            </Typography>
            <Box sx={{ pt: 0.5 }}>
              <MuiLink component={Link} to={target.href} variant="body2">
                Open {target.href} ↗
              </MuiLink>
            </Box>
          </Stack>
        </Paper>
      ) : (
        <Alert variant="outlined" severity="info">
          The reported listing no longer exists — the vendor deleted it. You can still close the
          report.
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
          Decide
        </Typography>
        <form method="post">
          <Stack spacing={1.5}>
            <TextField
              name="reasonText"
              size="small"
              multiline
              minRows={2}
              placeholder="Reason for the decision — stored in the audit trail"
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
              {report.status === "open" ? (
                <>
                  <Button
                    type="submit"
                    name="intent"
                    value={isStore ? "suspend" : "hide"}
                    variant="contained"
                    color="error"
                    size="small"
                  >
                    {isStore ? "Suspend store" : "Hide listing"}
                  </Button>
                  <Button
                    type="submit"
                    name="intent"
                    value="dismiss"
                    variant="outlined"
                    size="small"
                  >
                    Dismiss as invalid
                  </Button>
                </>
              ) : (
                <Button
                  type="submit"
                  name="intent"
                  value={isStore ? "reinstate" : "publish"}
                  variant="outlined"
                  size="small"
                >
                  {isStore ? "Reinstate store" : "Publish again"}
                </Button>
              )}
            </Stack>
          </Stack>
        </form>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
          Hiding is instant on every public route — search, homepage, category, city, store page and
          sitemaps all filter on published status. Nothing is deleted; “publish again” undoes it.
        </Typography>
      </Paper>

      <Paper variant="outlined" sx={{ p: 2.5 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
          History for this listing
        </Typography>
        {history.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No previous moderation actions.
          </Typography>
        ) : (
          <Stack spacing={1} divider={<Divider flexItem />}>
            {history.map((entry) => (
              <Stack key={entry.id} direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
                <Chip size="small" variant="outlined" label={entry.action} />
                <Typography variant="body2">
                  {entry.actorEmail ?? "system"} · {timeAgo(entry.createdAt)}
                  {entry.reason ? ` — ${entry.reason}` : ""}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </Paper>
    </Stack>
  );
}
