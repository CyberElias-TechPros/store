import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  Grid,
  Link as MuiLink,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Link, useLoaderData, useSearchParams } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { guardLoader, requireAdminConsole } from "../guards";
import {
  SEARCH_LOG_RETENTION_DAYS,
  searchZeroHeadline,
  searchZeroReport,
} from "~/modules/analytics/search-log";
import { AdminKpi, AdminPageHeader, AdminTableScroll } from "~/ui/components/admin/AdminKit";
import { EmptyState } from "~/ui/components/EmptyState";

export const meta: MetaFunction = () => [
  { title: `Search gaps — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * `GET /api/v1/admin/search-zero` has the data; this page is how an operator
 * actually reads it. The distinction matters: a report that only exists as JSON
 * is a report nobody opens, and the whole point of the log is that somebody looks
 * at it on a Monday and decides what the catalogue is missing.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  const requested = Number(new URL(request.url).searchParams.get("days") ?? 7);
  const days = requested === 30 ? 30 : 7;

  return guardLoader(async () => {
    const report = await searchZeroReport(db, { days });
    return {
      days,
      report,
      headline: searchZeroHeadline(report),
      retentionDays: SEARCH_LOG_RETENTION_DAYS,
    };
  });
}

export default function SearchGapsPage() {
  const { days, report, headline, retentionDays } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();

  return (
    <Stack spacing={2}>
      <AdminPageHeader
        title="Search gaps"
        lead={
          <>
            What buyers typed and did not find. Aggregate only: a row is a term, a UTC day and a
            result count — no account, no session, no address. Kept {retentionDays} days.
          </>
        }
        actions={
          <Stack direction="row" spacing={1} component="nav" aria-label="Window">
            {[7, 30].map((window) => (
              <MuiLink
                key={window}
                component={Link}
                to={`/dashboard/search-gaps?days=${window}`}
                sx={{ textDecoration: "none" }}
              >
                <Chip
                  label={`${window} days`}
                  color={days === window ? "primary" : "default"}
                  variant={days === window ? "filled" : "outlined"}
                  sx={{ fontWeight: 700 }}
                />
              </MuiLink>
            ))}
          </Stack>
        }
      />

      <Alert severity={report.zeroSearches > 0 ? "info" : "success"}>{headline}</Alert>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 4 }}>
          <AdminKpi
            label="Searches"
            value={report.totalSearches.toLocaleString()}
            hint={`last ${days} days`}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <AdminKpi
            label="Found nothing"
            value={report.zeroSearches.toLocaleString()}
            hint={`${report.zeroRate}% of all searches`}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <AdminKpi
            label="Distinct gap terms"
            value={report.gaps.length.toLocaleString()}
            hint="worst first"
          />
        </Grid>
      </Grid>

      <Card>
        <CardContent>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 800 }}>
            What is missing
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            A gap is a term that returned no listings at least once. The last zero day separates a
            dead term from a typo somebody corrected by searching again.
          </Typography>
          {report.gaps.length === 0 ? (
            <Box sx={{ mt: 2 }}>
              <EmptyState
                title="No gaps in this window"
                description="Every search either found something or has not been made yet. Check the 30-day window before concluding the catalogue is complete."
              />
            </Box>
          ) : (
            <AdminTableScroll>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Term</TableCell>
                    <TableCell align="right">Searches</TableCell>
                    <TableCell align="right">Found nothing</TableCell>
                    <TableCell align="right">Last zero</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {report.gaps.map((gap) => (
                    <TableRow key={gap.term}>
                      <TableCell component="th" scope="row">
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {gap.term}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">{gap.searches}</TableCell>
                      <TableCell align="right">
                        <Chip
                          size="small"
                          label={gap.zeroSearches}
                          color={gap.zeroSearches >= 3 ? "warning" : "default"}
                          variant="outlined"
                        />
                      </TableCell>
                      <TableCell align="right">{gap.lastZeroDay ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </AdminTableScroll>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 800 }}>
            What people want
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            The same window, every term — demand, not only failure. A term that is searched often
            and found is a category worth featuring.
          </Typography>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mt: 1.5 }}>
            {report.terms.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                Nothing recorded yet.
              </Typography>
            ) : (
              report.terms.map((term) => (
                <Chip key={term.term} label={`${term.term} · ${term.searches}`} size="small" />
              ))
            )}
          </Stack>
        </CardContent>
      </Card>

      {params.get("days") === "30" ? null : (
        <Typography variant="caption" color="text.secondary">
          Showing a week. A term that vanished from this list did not necessarily stop being wanted
          — switch to 30 days before acting.
        </Typography>
      )}
    </Stack>
  );
}
