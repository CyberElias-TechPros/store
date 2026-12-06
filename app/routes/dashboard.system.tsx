import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Form, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { guardLoader, requireAdminConsole } from "../guards";
import { getAdminQueue, getSystemHealth } from "~/modules/admin/service";
import { AdminKpi, AdminPageHeader } from "~/ui/components/admin/AdminKit";

export const meta: MetaFunction = () => [
  { title: `System health — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db, env } = await requireAdminConsole({ request, context });
  return guardLoader(async () => {
    const health = await getSystemHealth(db, { mode: import.meta.env.MODE, env });
    const queue = await getAdminQueue(db);
    return { health, queue, ran: null as string | null };
  });
}

/**
 * Re-run the dropshipping sync by hand.
 *
 * The same job runs on a schedule from a GitHub Action carrying a day-window
 * token; `POST /api/v1/ops/cron/dropship-sync` accepts an *admin session* as an
 * alternative precisely so an operator can re-run it after a failure without
 * waiting for the next window or handling the token themselves.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  await requireAdminConsole({ request, context });
  const form = await request.formData();
  if (form.get("intent") !== "run-dropship-sync") {
    throw new Response("Bad request", { status: 400 });
  }

  // Forward the admin's own cookie: the endpoint re-checks the session itself,
  // so this page never holds a copy of the cron token.
  const response = await fetch(new URL("/api/v1/ops/cron/dropship-sync", request.url), {
    method: "POST",
    headers: {
      Cookie: request.headers.get("Cookie") ?? "",
      "Content-Type": "application/json",
    },
  });
  const body = (await response.json().catch(() => null)) as
    | { success: true; data: Record<string, unknown> }
    | { success: false; error: { message: string } }
    | null;

  if (!response.ok || !body || !body.success) {
    const message =
      body && "error" in body ? body.error.message : `The job returned ${response.status}.`;
    return { ran: `Sync failed: ${message}` };
  }

  const data = body.data as { processed?: number; failed?: number } | undefined;
  return {
    ran: `Sync finished — ${data?.processed ?? 0} processed, ${data?.failed ?? 0} failed.`,
  };
}

const COUNT_LABELS: Array<[string, string]> = [
  ["users", "Accounts"],
  ["stores", "Stores"],
  ["products", "Listings"],
  ["enquiries", "Enquiries"],
  ["reviews", "Reviews"],
  ["reports", "Reports"],
  ["auditRows", "Audit rows"],
  ["pushTokens", "Registered devices"],
  ["payments", "Payments"],
  ["pointsRows", "Points entries"],
];

/**
 * The page that makes a 2am `degraded` actionable.
 *
 * `/healthz` is public and deliberately vague — it reports booleans, because
 * which secret is missing is not the internet's business. This is the other
 * half of that decision: the administrator sees the actual problem *and the
 * exact command that fixes it*.
 */
export default function AdminSystemPage() {
  const { health, queue, ran } = useLoaderData<typeof loader>();
  const critical = health.issues.filter((issue) => issue.severity === "critical");
  const warnings = health.issues.filter((issue) => issue.severity === "warning");

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="System health"
        lead="Configuration checks against the running deployment, and the row counts behind the storefront. Nothing here is cached — reloading re-reads the environment."
      />

      {ran ? (
        <Alert severity={ran.startsWith("Sync failed") ? "error" : "success"}>{ran}</Alert>
      ) : null}

      {/*
        Three states, not two. `status` is about *critical* issues only, so
        "ok" with warnings still means something is degraded — saying "no
        problems" above a table of three warnings is how a console teaches its
        operator to stop reading it.
      */}
      {health.issues.length === 0 ? (
        <Alert severity="success">
          No configuration problems. Every check in <code>auditConfig</code> passes.
        </Alert>
      ) : critical.length > 0 ? (
        <Alert severity="error">
          {critical.length} critical {critical.length === 1 ? "problem" : "problems"} — a core
          journey is broken or silently degraded.
        </Alert>
      ) : (
        <Alert severity="warning">
          {warnings.length} {warnings.length === 1 ? "warning" : "warnings"} — nothing is broken,
          but something is degraded.
        </Alert>
      )}

      {health.issues.length > 0 ? (
        <Card variant="outlined">
          <CardContent sx={{ p: 0, "&:last-child": { pb: 0 } }}>
            <Box sx={{ overflowX: "auto" }}>
              <Table size="small" sx={{ minWidth: 720 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Severity</TableCell>
                    <TableCell>Setting</TableCell>
                    <TableCell>What breaks</TableCell>
                    <TableCell>The fix</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {health.issues.map((issue) => (
                    <TableRow key={issue.key}>
                      <TableCell>
                        <Chip
                          size="small"
                          label={issue.severity}
                          color={issue.severity === "critical" ? "error" : "warning"}
                          sx={{ textTransform: "capitalize", fontWeight: 600 }}
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="caption" sx={{ fontFamily: "monospace" }}>
                          {issue.key}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">{issue.problem}</Typography>
                      </TableCell>
                      <TableCell>
                        <Typography
                          variant="caption"
                          component="code"
                          sx={{
                            fontFamily: "monospace",
                            bgcolor: "action.hover",
                            px: 0.75,
                            py: 0.25,
                            borderRadius: 1,
                            display: "inline-block",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {issue.fix}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </CardContent>
        </Card>
      ) : null}

      <Box>
        <Typography variant="overline" color="text.secondary">
          Data
        </Typography>
        <Grid container spacing={2} sx={{ mt: 0.5 }}>
          {COUNT_LABELS.map(([key, label]) => (
            <Grid key={key} size={{ xs: 6, sm: 4, md: 2.4 }}>
              <AdminKpi label={label} value={health.counts[key] ?? 0} />
            </Grid>
          ))}
        </Grid>
      </Box>

      <Box>
        <Typography variant="overline" color="text.secondary">
          Queue
        </Typography>
        <Grid container spacing={2} sx={{ mt: 0.5 }}>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi label="Open reports" value={queue.openReports} />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi label="Open appeals" value={queue.openAppeals} />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi label="Pending reviews" value={queue.pendingReviews} />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi label="Suspended stores" value={queue.suspendedStores} />
          </Grid>
        </Grid>
      </Box>

      <Card variant="outlined">
        <CardContent>
          <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
            Dropshipping sync
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: "68ch" }}>
            Normally runs on a 12-hour schedule. Re-run it here after a failure — the request is
            forwarded with your own session, so the cron token never reaches this page. Running it
            twice is harmless: the sync is idempotent on the supplier SKU.
          </Typography>
          <Box component={Form} method="post" sx={{ mt: 2 }}>
            <input type="hidden" name="intent" value="run-dropship-sync" />
            <Button type="submit" variant="outlined">
              Run sync now
            </Button>
          </Box>
        </CardContent>
      </Card>

      <Typography variant="caption" color="text.secondary">
        Running in <strong>{health.mode}</strong> mode. Checks are stricter in production: a missing
        signing key is a warning here and a critical failure there.
      </Typography>
    </Stack>
  );
}
