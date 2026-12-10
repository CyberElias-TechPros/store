import { Alert, Box, Button, Grid, Stack, TextField, Typography } from "@mui/material";
import { Form, Link as RouterLink, redirect, useActionData, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { guardLoader, requireAdminConsole } from "../guards";
import { getAdminPulse, getAdminQueue, getSystemHealth } from "~/modules/admin/service";
import { listAppeals } from "~/modules/moderation/appeals";
import { decideVerification, listVerificationQueue } from "~/modules/trust/service";
import { TimeAgo } from "~/ui/components/TimeAgo";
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
    const [queue, pulse, health, appeals, verifications] = await Promise.all([
      getAdminQueue(db),
      getAdminPulse(db),
      getSystemHealth(db, { mode: import.meta.env.MODE, env }),
      listAppeals(db, { status: "open", limit: 5 }),
      listVerificationQueue(db),
    ]);
    return { queue, pulse, health, appealCount: appeals.length, verifications };
  });
}

/**
 * Approve or reject an identity check.
 *
 * This is the manual half of the Trust Passport: a vendor submits an identity
 * or a CAC number, and a person — not a heuristic — decides whether the badge
 * is honest. The decision writes the badge, the queue state and an audit row in
 * one batch, so a store can never be marked verified without a record of who
 * did it.
 */
export async function action({ request, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent !== "verify" && intent !== "reject") return redirect("/dashboard");

  const storeId = String(form.get("storeId") ?? "");
  if (!storeId) return { error: "That row had no store attached." };

  try {
    await decideVerification(db, {
      adminUserId: user.id,
      storeId,
      decision: intent === "verify" ? "verified" : "rejected",
      method: "manual",
      reference: String(form.get("reference") ?? "").trim() || null,
      cacNumber: String(form.get("cacNumber") ?? "").trim() || null,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not record that decision." };
  }

  return redirect("/dashboard");
}

export default function AdminOverview() {
  const { queue, pulse, health, appealCount, verifications } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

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

      {actionData?.error ? <Alert severity="error">{actionData.error}</Alert> : null}

      {/* Identity checks are the only queue item that gates something a buyer
          relies on, so it gets its own section rather than a fifth tile. */}
      <Box>
        <Typography variant="overline" color="text.secondary">
          Identity checks waiting · {verifications.length}
        </Typography>
        {verifications.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            No vendor is waiting on a badge. A store that asks appears here with what they
            submitted, and the decision is public on its trust page either way.
          </Typography>
        ) : (
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            {verifications.map((row) => (
              <Box
                key={row.storeId}
                sx={{
                  p: 2,
                  borderRadius: 2,
                  border: "1px solid",
                  borderColor: "divider",
                  bgcolor: "background.paper",
                }}
              >
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={{ xs: 0.5, sm: 2 }}
                  sx={{ justifyContent: "space-between", alignItems: { sm: "center" } }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 800 }} noWrap>
                      <RouterLink to={`/verify/${row.slug}`} style={{ color: "inherit" }}>
                        {row.title}
                      </RouterLink>
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                      {row.ownerEmail} · /store/{row.slug} · asked{" "}
                      <TimeAgo value={row.requestedAt} />
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                      {row.cacNumber ? `RC ${row.cacNumber}` : "No RC number given"}
                      {row.note ? ` · “${row.note}”` : ""}
                    </Typography>
                  </Box>

                  <Form method="post">
                    <input type="hidden" name="storeId" value={row.storeId} />
                    {/* Carried so an approval records the RC it was checked against. */}
                    <input type="hidden" name="cacNumber" value={row.cacNumber ?? ""} />
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      <TextField
                        size="small"
                        name="reference"
                        label="Your reference"
                        placeholder="ID checked, name matches"
                        sx={{ minWidth: 200 }}
                      />
                      <Button type="submit" name="intent" value="verify" variant="contained">
                        Verify
                      </Button>
                      <Button type="submit" name="intent" value="reject" color="inherit">
                        Reject
                      </Button>
                    </Stack>
                  </Form>
                </Stack>
              </Box>
            ))}
          </Stack>
        )}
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
