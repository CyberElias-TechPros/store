import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { BRAND_NAME } from "~/lib/brand";
import { Button, Stack, Typography } from "@mui/material";
import { Link, Outlet, useLoaderData, useLocation } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { requireAdminConsole } from "../guards";
import { countOpenReports } from "~/modules/moderation/service";

export const meta: MetaFunction = () => [
  { title: `Reports — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db } = await requireAdminConsole({ request, context });
  return { openCount: await countOpenReports(db) };
}

const TABS = [
  {
    to: "/dashboard/reports",
    label: "Queue",
    match: (p: string, s: string) =>
      p === "/dashboard/reports" && s !== "resolved" && s !== "dismissed" && s !== "all",
  },
  {
    to: "/dashboard/reports?status=resolved",
    label: "Handled",
    match: (p: string, s: string) =>
      p === "/dashboard/reports" && (s === "resolved" || s === "dismissed" || s === "all"),
  },
  {
    to: "/dashboard/audit",
    label: "Audit trail",
    match: (p: string) => p.startsWith("/dashboard/audit"),
  },
];

/** Moderation section layout. Admin-only; vendors see a 404. */
export default function ReportsLayout() {
  const { openCount } = useLoaderData<typeof loader>();
  const { pathname, search } = useLocation();
  const status = new URLSearchParams(search).get("status") ?? "";

  return (
    <Stack spacing={3}>
      <WorkspacePanel eyebrow="Trust & safety">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Moderation
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {openCount === 0
            ? "No open reports."
            : `${openCount} open ${openCount === 1 ? "report" : "reports"} waiting on a decision.`}
        </Typography>
      </WorkspacePanel>

      <Stack direction="row" spacing={0.5} sx={{ flexWrap: "wrap" }}>
        {TABS.map((tab) => {
          const active = tab.match(pathname, status);
          return (
            <Button
              key={tab.label}
              component={Link}
              to={tab.to}
              size="small"
              variant="text"
              sx={{
                fontWeight: active ? 700 : 500,
                color: active ? "primary.main" : "text.secondary",
              }}
            >
              {tab.label}
            </Button>
          );
        })}
      </Stack>

      <Outlet />
    </Stack>
  );
}
