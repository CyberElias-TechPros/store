import { BRAND_NAME } from "~/lib/brand";
import { Box, Chip, Divider, Link as MuiLink, Paper, Stack, Typography } from "@mui/material";
import { Link, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { guardLoader, requireAdminConsole } from "../guards";
import { timeAgo } from "~/lib/domain/time";
import { listAuditLog, listTargets } from "~/modules/moderation/service";
import { EmptyState } from "~/ui/components/EmptyState";

export const meta: MetaFunction = () => [
  { title: `Audit trail — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });

  return guardLoader(async () => {
    const entries = await listAuditLog(db, { limit: 100 });
    const targets = await listTargets(
      db,
      entries.map((e) => e.target ?? ""),
    );
    return {
      entries: entries.map((e) => ({
        ...e,
        targetId: e.target,
        target: e.target ? (targets.get(e.target) ?? null) : null,
      })),
    };
  });
}

/**
 * Who did what, when, and why. Append-only in practice: nothing in the app
 * updates or deletes `audit_logs` rows, and this page is the reason a vendor can
 * be told exactly why their listing disappeared.
 */
export default function AuditPage() {
  const { entries } = useLoaderData<typeof loader>();

  return (
    <Stack spacing={2}>
      <MuiLink component={Link} to="/dashboard/reports" variant="body2">
        ← Back to queue
      </MuiLink>

      <Box>
        <Typography variant="h6" component="h1" sx={{ fontWeight: 800 }}>
          Audit trail
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Newest {entries.length} moderation actions. Rows are never edited or deleted.
        </Typography>
      </Box>

      {entries.length === 0 ? (
        <EmptyState
          title="Nothing recorded yet"
          description="Every hide, suspend, publish, reinstate and dismissal lands here with the actor and their reason."
        />
      ) : (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1.5} divider={<Divider flexItem />}>
            {entries.map((entry) => (
              <Stack key={entry.id} spacing={0.5}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                  <Chip
                    size="small"
                    color={
                      entry.action.includes("hide") || entry.action.includes("suspend")
                        ? "error"
                        : "default"
                    }
                    label={entry.action}
                  />
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {entry.target?.name ?? entry.targetId ?? "—"}
                  </Typography>
                  <Box sx={{ flexGrow: 1 }} />
                  <Typography variant="caption" color="text.secondary">
                    {timeAgo(entry.createdAt)}
                  </Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  by {entry.actorEmail ?? "system"}
                  {entry.reason ? ` — “${entry.reason}”` : " — no reason given"}
                  {entry.reportId ? ` · report ${entry.reportId.slice(0, 8)}` : ""}
                </Typography>
                {entry.target?.slug ? (
                  <MuiLink
                    component={Link}
                    to={`/${entry.target.kind}/${entry.target.slug}`}
                    variant="caption"
                  >
                    {entry.target.kind}/{entry.target.slug} ({entry.target.status})
                  </MuiLink>
                ) : null}
              </Stack>
            ))}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}
