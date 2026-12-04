import { BRAND_NAME } from "~/lib/brand";
import {
  Box,
  Button,
  Chip,
  Divider,
  Link as MuiLink,
  Paper,
  Stack,
  TextField,
  Typography,
  Alert,
} from "@mui/material";
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { eq } from "drizzle-orm";
import { dailyStats } from "~/lib/db/schema";
import { guardLoader, requireAdminConsole } from "../guards";
import { TimeAgo } from "~/ui/components/TimeAgo";
import {
  ACTION_LABELS,
  ENFORCEMENT_ACTIONS,
  listAuditLog,
  listTargets,
  type EnforcementAction,
} from "~/modules/moderation/service";
import { EmptyState } from "~/ui/components/EmptyState";

export const meta: MetaFunction = () => [
  { title: `Audit trail — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

const WINDOWS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 0, label: "All time" },
] as const;

/** How many rows the console will read in one go. The service caps at 500; the
 *  default window keeps the first paint small. */
const ROW_LIMIT = 200;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);

  // Filters live in the URL, not in component state: a moderator handing a
  // colleague "everything mary@ did last week" hands them a link, and the same
  // link is what an appeal or a regulator's question gets answered with.
  const actionParam = url.searchParams.get("action") ?? "";
  const action = (ENFORCEMENT_ACTIONS as readonly string[]).includes(actionParam)
    ? (actionParam as EnforcementAction)
    : undefined;
  const actor = (url.searchParams.get("actor") ?? "").trim().toLowerCase() || undefined;
  const daysParam = Number(url.searchParams.get("days") ?? 7);
  const days = Number.isFinite(daysParam) && daysParam >= 0 ? Math.trunc(daysParam) : 7;
  const sinceMs = days > 0 ? Date.now() - days * 86_400_000 : undefined;

  return guardLoader(async () => {
    const entries = await listAuditLog(db, {
      limit: ROW_LIMIT,
      action,
      actorEmail: actor,
      sinceMs,
    });
    const targets = await listTargets(
      db,
      entries.map((e) => e.target ?? ""),
    );
    // A dead-man's switch for the nightly rollup. Once the cron has run at
    // least once, a missing yesterday means it died — and the console that
    // reads these numbers should say so out loud instead of quietly ageing.
    // A brand-new database has no rows at all, which is "not started", not
    // "broken", so it stays silent.
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const anyRow = await db.select({ day: dailyStats.day }).from(dailyStats).limit(1);
    const yesterdayRow = anyRow.length
      ? await db
          .select({ day: dailyStats.day })
          .from(dailyStats)
          .where(eq(dailyStats.day, yesterday))
          .limit(1)
      : [];
    const cronStale = anyRow.length > 0 && yesterdayRow.length === 0;

    return {
      days,
      cronStale,
      action: action ?? null,
      actor: actor ?? null,
      entries: entries.map((e) => ({
        ...e,
        targetId: e.target,
        target: e.target ? (targets.get(e.target) ?? null) : null,
      })),
    };
  });
}

type Row = Awaited<ReturnType<typeof loader>>["entries"][number];

/**
 * Who did what, when, and why — filterable by the three questions ops actually
 * asks.
 *
 * Append-only in practice: nothing in the app updates or deletes `audit_logs`
 * rows, and this page is the reason a vendor can be told exactly why their
 * listing disappeared. The filter vocabulary is imported from the moderation
 * service rather than typed here, so the console cannot offer an action the
 * backend does not record, and cannot forget one it does.
 *
 * What this log is not: it records enforcement, not access. Sign-ins, page views
 * and exports are not rows here, and the footer says so plainly — an audit log
 * that implies a coverage it does not have is worse than one that states its
 * scope, because somebody will rely on it.
 */
export default function AuditPage() {
  const { entries, days, action, actor, cronStale } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();

  function withParams(next: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(next)) {
      if (value === null || value === "") params.delete(key);
      else params.set(key, value);
    }
    setSearchParams(params, { replace: true });
  }

  function exportCsv() {
    const head = ["when", "actor", "action", "target", "target_status", "reason", "report_id"];
    const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const lines = entries.map((row) =>
      [
        new Date(row.createdAt).toISOString(),
        row.actorEmail ?? "system",
        row.action,
        row.target?.name ?? row.targetId ?? "",
        row.target?.status ?? "",
        row.reason ?? "",
        row.reportId ?? "",
      ]
        .map((cell) => csvCell(String(cell)))
        .join(","),
    );
    const blob = new Blob([[head.map(csvCell).join(","), ...lines].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-${days > 0 ? `${days}d` : "all"}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Stack spacing={2}>
      {cronStale ? (
        <Alert severity="warning">
          The nightly analytics rollup has not written yesterday&apos;s row — the cron may be dead.
          Counts below are cumulative and still correct, but anything phrased as
          &ldquo;yesterday&rdquo; or &ldquo;last week&rdquo; is stale until it runs again.
        </Alert>
      ) : null}
      <MuiLink component={Link} to="/dashboard/reports" variant="body2">
        ← Back to queue
      </MuiLink>

      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        sx={{ alignItems: { sm: "flex-end" } }}
      >
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
            Audit trail
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {entries.length} {entries.length === 1 ? "action" : "actions"} in this window, newest
            first. Rows are never edited or deleted.
          </Typography>
        </Box>
        {/* The download is the rows already on screen, as CSV — it exposes
            nothing the page does not, so it needs no separate permission. */}
        <Button variant="outlined" size="small" onClick={exportCsv} disabled={entries.length === 0}>
          Export CSV
        </Button>
      </Stack>

      {/* ── Filters: who / what / when ───────────────────────────── */}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
            {WINDOWS.map((w) => (
              <Chip
                key={w.days}
                label={w.label}
                onClick={() => withParams({ days: w.days === 0 ? "0" : String(w.days) })}
                color={days === w.days ? "primary" : "default"}
                variant={days === w.days ? "filled" : "outlined"}
                sx={{ fontWeight: 700 }}
              />
            ))}
            {/* Separates "when" from "what". Hidden once the chips wrap onto
                several lines, where a vertical rule would float mid-row. */}
            <Divider
              orientation="vertical"
              flexItem
              sx={{ mx: 0.5, my: 0.5, display: { xs: "none", md: "block" } }}
            />
            {ENFORCEMENT_ACTIONS.map((a) => (
              <Chip
                key={a}
                label={ACTION_LABELS[a]}
                onClick={() => withParams({ action: action === a ? null : a })}
                color={action === a ? "primary" : "default"}
                variant={action === a ? "filled" : "outlined"}
                sx={{ fontWeight: 700 }}
              />
            ))}
          </Stack>

          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={{ alignItems: { xs: "stretch", sm: "center" } }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const value = new FormData(e.currentTarget).get("actor");
                withParams({ actor: typeof value === "string" ? value.trim() : null });
              }}
              style={{ display: "contents" }}
            >
              <TextField
                name="actor"
                size="small"
                label="Actor email"
                placeholder="admin@…"
                defaultValue={actor ?? ""}
                sx={{ minWidth: { xs: 0, sm: 240 }, width: { xs: "100%", sm: "auto" } }}
                helperText="Exact address. “system” rows have no actor and only appear unfiltered."
              />
              <Button type="submit" variant="outlined" size="small">
                Filter
              </Button>
            </form>
            {actor || action || days !== 7 ? (
              <Button
                size="small"
                variant="text"
                onClick={() => setSearchParams({}, { replace: true })}
              >
                Clear filters
              </Button>
            ) : null}
          </Stack>
        </Stack>
      </Paper>

      {entries.length === 0 ? (
        <EmptyState
          title="Nothing recorded in this window"
          description="Every hide, suspension, republication, reinstatement and dismissal lands here with the actor, the target and their reason. Widen the window or clear the filters."
          action={
            <Button variant="outlined" onClick={() => setSearchParams({}, { replace: true })}>
              Show all time
            </Button>
          }
        />
      ) : (
        <Paper variant="outlined" sx={{ p: 2 }}>
          {/* Column headings, because a log read as a list of sentences is a log
              nobody scans. Hidden from screen readers: each row repeats its own
              labels in the visually-hidden text below. */}
          <Stack
            direction="row"
            spacing={2}
            aria-hidden="true"
            sx={{
              pb: 1,
              borderBottom: "1px solid",
              borderColor: "divider",
              // The four columns only exist from `md`; below that each row
              // is a small card that carries its own labels.
              display: { xs: "none", md: "flex" },
            }}
          >
            <Typography variant="caption" sx={{ fontWeight: 800, width: 120, flexShrink: 0 }}>
              When
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 800, width: 180, flexShrink: 0 }}>
              Actor
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 800, width: 170, flexShrink: 0 }}>
              Action
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 800, flexGrow: 1 }}>
              Target and reason
            </Typography>
          </Stack>

          <Stack divider={<Divider flexItem />}>
            {entries.map((row: Row) => (
              <Stack
                key={row.id}
                direction={{ xs: "column", md: "row" }}
                spacing={{ xs: 0.75, md: 2 }}
                sx={{ py: 1.25 }}
              >
                {/* Phone/tablet: when, actor and action on one wrapping line,
                    the target and reason beneath. Desktop: the four columns. */}
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    display: { xs: "flex", md: "contents" },
                    alignItems: "center",
                    flexWrap: "wrap",
                    rowGap: 0.5,
                    minWidth: 0,
                  }}
                >
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ width: { md: 120 }, flexShrink: 0 }}
                  >
                    <TimeAgo value={row.createdAt} />
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{
                      width: { md: 180 },
                      flexShrink: { xs: 1, md: 0 },
                      minWidth: 0,
                      fontWeight: 600,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {row.actorEmail ?? "system"}
                  </Typography>
                  <Box sx={{ width: { md: 170 }, flexShrink: 0 }}>
                    <Chip
                      size="small"
                      color={
                        row.action.includes("hide") || row.action.includes("suspend")
                          ? "error"
                          : row.action.includes("dismiss")
                            ? "default"
                            : "success"
                      }
                      variant="outlined"
                      label={ACTION_LABELS[row.action as EnforcementAction] ?? row.action}
                    />
                  </Box>
                </Stack>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: "anywhere" }}>
                    {row.target?.name ?? row.targetId ?? "—"}
                    {row.target?.status ? (
                      <Typography component="span" variant="caption" color="text.secondary">
                        {" "}
                        · now {row.target.status}
                      </Typography>
                    ) : null}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ overflowWrap: "anywhere" }}
                  >
                    {row.reason ? `“${row.reason}”` : "No reason given."}
                    {row.reportId ? ` · report ${row.reportId.slice(0, 8)}` : ""}
                  </Typography>
                  {row.target?.slug ? (
                    <MuiLink
                      component={Link}
                      to={`/${row.target.kind}/${row.target.slug}`}
                      variant="caption"
                    >
                      {row.target.kind}/{row.target.slug} ↗
                    </MuiLink>
                  ) : null}
                </Box>
              </Stack>
            ))}
          </Stack>
        </Paper>
      )}

      <Typography variant="caption" color="text.secondary">
        What this log covers, and what it does not: every enforcement action — hide, republish,
        suspend, reinstate, dismiss — with the administrator, the target, the reason and the time,
        written in the same transaction as the action so the two cannot diverge. It is not an access
        log: sign-ins, page views and CSV downloads are not rows here. Nothing is ever updated or
        deleted, and the {ROW_LIMIT}-row window is a read limit, not a retention one.
      </Typography>
    </Stack>
  );
}
