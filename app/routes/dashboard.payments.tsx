import {
  Box,
  Button,
  Card,
  CardContent,
  Grid,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { formatMoney } from "~/lib/domain/money";
import { guardLoader, requireAdminConsole } from "../guards";
import { getPaymentTotals, listPaymentsForAdmin } from "~/modules/admin/service";
import {
  AdminKpi,
  AdminPageHeader,
  AdminStatus,
  AdminTableEmpty,
  AdminTableScroll,
} from "~/ui/components/admin/AdminKit";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Payments — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

const STATUSES = ["all", "succeeded", "pending", "failed"] as const;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);
  const raw = url.searchParams.get("status") ?? "all";
  const status = (STATUSES as readonly string[]).includes(raw)
    ? (raw as (typeof STATUSES)[number])
    : "all";

  return guardLoader(async () => {
    const [payments, totals] = await Promise.all([
      listPaymentsForAdmin(db, { status, limit: 200 }),
      getPaymentTotals(db),
    ]);
    return { payments, totals, status };
  });
}

/**
 * Payments, read-only.
 *
 * Deliberately read-only: a payment's status is the payment processor's
 * statement of fact, and a console that can flip it locally is a console that
 * can quietly disagree with the bank. Anything that looks wrong is investigated
 * at Paystack and reconciled there.
 */
export default function AdminPaymentsPage() {
  const { payments, totals, status } = useLoaderData<typeof loader>();

  return (
    <Stack spacing={3}>
      <AdminPageHeader
        title="Payments"
        lead="Reader for the payment ledger. Status is what Paystack told us; nothing here changes it, because a console that can disagree with the processor is a console nobody can audit."
      />

      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <AdminKpi
            label="Collected"
            value={formatMoney(totals.succeededMinor, "NGN")}
            tone="good"
            hint="Succeeded, all time"
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <AdminKpi
            label="Pending"
            value={formatMoney(totals.pendingMinor, "NGN")}
            hint="Awaiting the processor"
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <AdminKpi
            label="Failed"
            value={totals.failedCount}
            tone={totals.failedCount > 0 ? "alert" : "normal"}
            hint="Check these for a pattern"
          />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <AdminKpi label="Transactions" value={totals.count} hint="Every row in the ledger" />
        </Grid>
      </Grid>

      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
        {STATUSES.map((key) => (
          <Button
            key={key}
            component={RouterLink}
            to={`/dashboard/payments?status=${key}`}
            size="small"
            variant={status === key ? "contained" : "text"}
            sx={{ textTransform: "capitalize" }}
          >
            {key}
          </Button>
        ))}
      </Stack>

      {payments.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="body2" color="text.secondary">
              {totals.count === 0
                ? "No payments recorded yet. Boosts and points are the current paid features."
                : `No ${status === "all" ? "" : `${status} `}transactions.`}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <AdminTableScroll>
          <Table size="small" sx={{ minWidth: 880 }}>
            <TableHead>
              <TableRow>
                <TableCell>Reference</TableCell>
                <TableCell>Account</TableCell>
                <TableCell>Kind</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>When</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {payments.length === 0 ? (
                <AdminTableEmpty colSpan={6} message="Nothing here." />
              ) : null}
              {payments.map((payment) => (
                <TableRow key={payment.id} hover>
                  <TableCell>
                    <Typography
                      variant="caption"
                      sx={{ fontFamily: "monospace", overflowWrap: "anywhere" }}
                    >
                      {payment.reference}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                      {payment.userEmail ?? "(deleted account)"}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="caption" sx={{ textTransform: "capitalize" }}>
                      {payment.kind.replace(/_/g, " ")}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                    {formatMoney(payment.amountMinor, payment.currency)}
                  </TableCell>
                  <TableCell>
                    <AdminStatus status={payment.status} />
                  </TableCell>
                  <TableCell>
                    <Box component="span">
                      <Typography variant="caption" color="text.secondary">
                        <TimeAgo value={payment.createdAt} />
                      </Typography>
                    </Box>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </AdminTableScroll>
      )}
    </Stack>
  );
}
