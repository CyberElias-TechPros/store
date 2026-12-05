import { Box, Button, Grid, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { guardLoader, requireAdminConsole } from "../guards";
import { getAdminPulse, getAdminQueue, getSystemHealth } from "~/modules/admin/service";
import { listAppeals } from "~/modules/moderation/appeals";
import { AdminKpi, AdminPageHeader, AdminStatus } from "~/ui/components/admin/AdminKit";

export const meta: MetaFunction = () => [
  { title: `Admin overview — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * What an administrator sees when they open `/dashboard`.
 *
 * Before this existed, an admin with no shop of their own was shown the vendor
 * empty state — "Create your store" — which is the wrong offer twice over: they
 * are not a merchant, and the one thing they came to do was moderate. The
 * overview instead opens on the work: what is waiting, what is broken, and the
 * three shortcuts that clear it.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db, env } = await requireAdminConsole({ request, context });
  return guardLoader(async () => {
    const [queue, pulse, health, appeals] = await Promise.all([
      getAdminQueue(db),
      getAdminPulse(db),
      getSystemHealth(db, { mode: import.meta.env.MODE, env }),
      listAppeals(db, { status: "open", limit: 5 }),
    ]);
    return { queue, pulse, health, appealCount: appeals.length };
  });
}

export default function AdminOverview() {
  const { queue, pulse, health, appealCount } = useLoaderData<typeof loader>();

  const waiting =
    queue.openReports + queue.openAppeals + queue.pendingReviews + queue.suspendedStores;
  const critical = health.status === "degraded";

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Console"
        lead={
          waiting === 0
            ? "Nothing is waiting on a decision. The numbers below are the state of the marketplace."
            : `${waiting} ${waiting === 1 ? "item needs" : "items need"} attention before the marketplace is settled.`
        }
        actions={
          <Button component={RouterLink} to="/dashboard/reports" variant="contained">
            Open report queue
          </Button>
        }
      />

      {critical ? (
        <Box
          sx={{
            p: 2,
            borderRadius: 2,
            border: "1px solid",
            borderColor: "error.main",
            bgcolor: "background.paper",
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 800, color: "error.main" }}>
            This deployment has {health.issues.filter((i) => i.severity === "critical").length}{" "}
            critical configuration {health.issues.length === 1 ? "problem" : "problems"}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {health.issues.find((i) => i.severity === "critical")?.problem ?? ""}
          </Typography>
          <Button component={RouterLink} to="/dashboard/system" size="small" sx={{ mt: 1 }}>
            See system health
          </Button>
        </Box>
      ) : null}

      {/* The queue: work, not vanity metrics. Each tile is the entrance to the
          page that clears it, so an admin never reads a number they cannot act on. */}
      <Box>
        <Typography variant="overline" color="text.secondary">
          Waiting on a decision
        </Typography>
        <Grid container spacing={2} sx={{ mt: 0.5 }}>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Open reports"
              value={queue.openReports}
              tone={queue.openReports > 0 ? "alert" : "normal"}
              href="/dashboard/reports"
              hint="Buyer reports on listings and stores"
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Open appeals"
              value={queue.openAppeals}
              tone={queue.openAppeals > 0 ? "alert" : "normal"}
              href="/dashboard/appeals"
              hint={`${appealCount} shown in the queue`}
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Reviews awaiting moderation"
              value={queue.pendingReviews}
              tone={queue.pendingReviews > 0 ? "alert" : "normal"}
              href="/dashboard/review-moderation"
              hint="Held back until a person reads them"
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Suspended stores"
              value={queue.suspendedStores}
              href="/dashboard/stores?status=suspended"
              hint="Enforcement you have applied"
            />
          </Grid>
        </Grid>
      </Box>

      <Box>
        <Typography variant="overline" color="text.secondary">
          The marketplace
        </Typography>
        <Grid container spacing={2} sx={{ mt: 0.5 }}>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Vendors"
              value={queue.vendors}
              href="/dashboard/users"
              hint={`+${pulse.newVendors7d} in the last 7 days`}
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Published listings"
              value={queue.publishedProducts}
              href="/dashboard/listings"
              hint={`+${pulse.newProducts7d} in the last 7 days`}
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Hidden listings"
              value={queue.hiddenProducts}
              href="/dashboard/listings?status=hidden"
              hint="Moderation, not deletion — republishable"
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <AdminKpi
              label="Enquiries, 7 days"
              value={pulse.newEnquiries7d}
              hint="Buyer intent reaching vendors"
            />
          </Grid>
        </Grid>
      </Box>

      <Box>
        <Typography variant="overline" color="text.secondary">
          Shortcuts
        </Typography>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.5}
          sx={{ mt: 1, flexWrap: "wrap" }}
        >
          <Button component={RouterLink} to="/dashboard/stores" variant="outlined">
            Browse stores
          </Button>
          <Button component={RouterLink} to="/dashboard/listings" variant="outlined">
            Browse listings
          </Button>
          <Button component={RouterLink} to="/dashboard/users" variant="outlined">
            Accounts
          </Button>
          <Button component={RouterLink} to="/dashboard/payments" variant="outlined">
            Payments
          </Button>
          <Button component={RouterLink} to="/dashboard/system" variant="outlined">
            System health
          </Button>
          <Button component={RouterLink} to="/dashboard/audit" variant="outlined">
            Audit trail
          </Button>
        </Stack>
      </Box>

      <Box>
        <Typography variant="overline" color="text.secondary">
          Deployment
        </Typography>
        <Stack direction="row" spacing={1.5} sx={{ mt: 1, alignItems: "center" }}>
          <AdminStatus status={health.status === "ok" ? "active" : "failed"} />
          <Typography variant="body2" color="text.secondary">
            {health.issues.length === 0
              ? "All configuration checks pass."
              : `${health.issues.length} configuration ${health.issues.length === 1 ? "issue" : "issues"} — none critical.`}
          </Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
          Rendered fresh on every load — this page is not cached.
        </Typography>
      </Box>
    </Stack>
  );
}
