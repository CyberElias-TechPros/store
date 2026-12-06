import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { Form, Link as RouterLink, useLoaderData, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { ApiError } from "~/lib/http";
import { guardLoader, requireAdminConsole } from "../guards";
import { changeAccountState, listUsersForAdmin } from "~/modules/admin/service";
import {
  AdminPageHeader,
  AdminStatus,
  AdminTableEmpty,
  AdminTableScroll,
} from "~/ui/components/admin/AdminKit";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Accounts — ${BRAND_NAME} admin` },
  { name: "robots", content: "noindex,nofollow" },
];

const ROLES = ["all", "vendor", "admin"] as const;
const STATUSES = ["all", "active", "suspended"] as const;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const url = new URL(request.url);
  const rawRole = url.searchParams.get("role") ?? "all";
  const rawStatus = url.searchParams.get("status") ?? "all";
  const role = (ROLES as readonly string[]).includes(rawRole)
    ? (rawRole as (typeof ROLES)[number])
    : "all";
  const status = (STATUSES as readonly string[]).includes(rawStatus)
    ? (rawStatus as (typeof STATUSES)[number])
    : "all";
  const search = url.searchParams.get("q") ?? "";

  return guardLoader(async () => {
    const accounts = await listUsersForAdmin(db, { role, status, search, limit: 200 });
    // The viewer's own id, so the UI can disable the buttons that would be
    // refused anyway — a disabled control explains itself better than a 400.
    return { accounts, role, status, search, viewerId: user.id };
  });
}

export async function action({ request, context }: ActionFunctionArgs) {
  const { db, user } = await requireAdminConsole({ request, context });
  const form = await request.formData();
  const targetUserId = String(form.get("userId") ?? "");
  const intent = String(form.get("intent") ?? "");

  const action =
    intent === "suspend"
      ? ("user.suspend" as const)
      : intent === "reinstate"
        ? ("user.reinstate" as const)
        : intent === "promote"
          ? ("user.promote" as const)
          : null;
  if (!targetUserId || !action) throw new Response("Bad request", { status: 400 });

  try {
    await changeAccountState(db, {
      action,
      targetUserId,
      actorUserId: user.id,
      reason: String(form.get("reason") ?? "") || null,
    });
  } catch (err) {
    // Refusals here are ordinary policy ("you cannot suspend yourself"), not
    // faults, so they come back as a message on the page rather than a 500.
    if (err instanceof ApiError) {
      return redirect(`/dashboard/users?error=${encodeURIComponent(err.message)}`);
    }
    throw err;
  }

  return redirect(`/dashboard/users?done=${action}`);
}

const DONE_COPY: Record<string, string> = {
  "user.suspend": "Account suspended and signed out everywhere.",
  "user.reinstate": "Account reinstated.",
  "user.promote": "Promoted to administrator.",
};

export default function AdminUsersPage() {
  const { accounts, role, status, search, viewerId } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const done = params.get("done");
  const error = params.get("error");

  const link = (over: Record<string, string>) =>
    `/dashboard/users?${new URLSearchParams({ role, status, ...(search ? { q: search } : {}), ...over }).toString()}`;

  return (
    <Stack spacing={3}>
      {done && DONE_COPY[done] ? <Alert severity="success">{DONE_COPY[done]}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}

      <AdminPageHeader
        title="Accounts"
        lead="Vendors and administrators. Suspending signs the person out of every device and stops them signing in; reinstating reverses it. Promotions are audited."
      />

      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
        {ROLES.map((key) => (
          <Button
            key={key}
            component={RouterLink}
            to={link({ role: key, status })}
            size="small"
            variant={role === key ? "contained" : "text"}
            sx={{ textTransform: "capitalize" }}
          >
            {key === "all" ? "Everyone" : `${key}s`}
          </Button>
        ))}
        <Box sx={{ width: 1, height: 20, bgcolor: "divider", mx: 0.5 }} />
        {STATUSES.map((key) => (
          <Button
            key={key}
            component={RouterLink}
            to={link({ role, status: key })}
            size="small"
            variant={status === key ? "outlined" : "text"}
            sx={{ textTransform: "capitalize" }}
          >
            {key}
          </Button>
        ))}
        <Box
          component={Form}
          method="get"
          sx={{ ml: { sm: "auto" }, width: { xs: "100%", sm: 260 } }}
        >
          <input type="hidden" name="role" value={role} />
          <input type="hidden" name="status" value={status} />
          <TextField
            name="q"
            defaultValue={search}
            size="small"
            fullWidth
            placeholder="Search by email"
            slotProps={{ htmlInput: { "aria-label": "Search accounts by email" } }}
          />
        </Box>
      </Stack>

      {accounts.length === 0 ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="body2" color="text.secondary">
              {search ? `No account matches “${search}”.` : "No accounts match this filter."}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <AdminTableScroll>
          <Table size="small" sx={{ minWidth: 960 }}>
            <TableHead>
              <TableRow>
                <TableCell>Account</TableCell>
                <TableCell>Role</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Stores</TableCell>
                <TableCell align="right">Listings</TableCell>
                <TableCell align="right">Devices</TableCell>
                <TableCell>Joined</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {accounts.length === 0 ? (
                <AdminTableEmpty colSpan={8} message="Nothing here." />
              ) : null}
              {accounts.map((account) => {
                const isSelf = account.id === viewerId;
                return (
                  <TableRow key={account.id} hover>
                    <TableCell>
                      <Typography
                        variant="body2"
                        sx={{ overflowWrap: "anywhere", fontWeight: 600 }}
                      >
                        {account.email}
                      </Typography>
                      {isSelf ? (
                        <Typography variant="caption" color="text.secondary">
                          that&apos;s you
                        </Typography>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <AdminStatus status={account.role} />
                    </TableCell>
                    <TableCell>
                      <AdminStatus status={account.status} />
                    </TableCell>
                    <TableCell align="right">{account.storeCount}</TableCell>
                    <TableCell align="right">{account.productCount}</TableCell>
                    <TableCell align="right">
                      {account.deviceCount === 0 ? (
                        <Typography variant="caption" color="text.secondary">
                          none
                        </Typography>
                      ) : (
                        account.deviceCount
                      )}
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">
                        <TimeAgo value={account.createdAt} />
                      </Typography>
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                      {isSelf ? (
                        <Typography variant="caption" color="text.secondary">
                          —
                        </Typography>
                      ) : (
                        <Stack direction="row" spacing={0.5} sx={{ justifyContent: "flex-end" }}>
                          {account.role === "admin" ? null : (
                            <Box component={Form} method="post" sx={{ display: "inline" }}>
                              <input type="hidden" name="userId" value={account.id} />
                              <input
                                type="hidden"
                                name="intent"
                                value={account.status === "suspended" ? "reinstate" : "suspend"}
                              />
                              <Button
                                type="submit"
                                size="small"
                                color={account.status === "suspended" ? "success" : "error"}
                              >
                                {account.status === "suspended" ? "Reinstate" : "Suspend"}
                              </Button>
                            </Box>
                          )}
                          {account.role === "admin" ? null : (
                            <Box component={Form} method="post" sx={{ display: "inline" }}>
                              <input type="hidden" name="userId" value={account.id} />
                              <input type="hidden" name="intent" value="promote" />
                              <Button type="submit" size="small">
                                Make admin
                              </Button>
                            </Box>
                          )}
                        </Stack>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </AdminTableScroll>
      )}

      <Typography variant="caption" color="text.secondary">
        Every action here writes an audit row with the administrator, the target and the time. See
        the{" "}
        <Box
          component={RouterLink}
          to="/dashboard/audit"
          sx={{ color: "primary.main", textDecoration: "none", fontWeight: 600 }}
        >
          audit trail
        </Box>
        .
      </Typography>
    </Stack>
  );
}
