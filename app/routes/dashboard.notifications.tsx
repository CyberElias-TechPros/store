import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  FormControlLabel,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { Form, Link as RouterLink, redirect, useLoaderData, useNavigation } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import {
  getNotificationPrefs,
  listNotifications,
  markAllNotificationsRead,
  setNotificationPrefs,
  unreadNotificationCount,
} from "~/modules/notifications/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Notifications — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * The notification centre.
 *
 * This is the durable half of every alert the platform sends. Push is
 * best-effort and email depends on a provider; the row here is what makes "I
 * missed it" impossible. It is also where the preferences live, stated plainly,
 * because an alert a vendor cannot switch off is an alert they learn to ignore.
 *
 * There is no SMS switch, deliberately: it does not exist as a channel.
 */
export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const [items, unread, prefs] = await Promise.all([
    listNotifications(db, user.id, { limit: 50 }),
    unreadNotificationCount(db, user.id),
    getNotificationPrefs(db, user.id),
  ]);
  return { items, unread, prefs };
}

export async function action(args: ActionFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const form = await args.request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "prefs") {
    await setNotificationPrefs(db, user.id, {
      email: form.get("email") === "on",
      push: form.get("push") === "on",
    });
    return redirect("/dashboard/notifications?saved=1");
  }
  if (intent === "read-all") {
    await markAllNotificationsRead(db, user.id);
    return redirect("/dashboard/notifications");
  }
  return redirect("/dashboard/notifications");
}

export default function Notifications() {
  const { items, unread, prefs } = useLoaderData<typeof loader>();
  const submitting = useNavigation().state === "submitting";

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="What needs you">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Notifications {unread > 0 ? `· ${unread} unread` : ""}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          New enquiries, restocks people are waiting for, booking requests, reviews and account
          decisions. Everything here is also kept in the app, so a missed push loses nothing.
        </Typography>
      </WorkspacePanel>

      <Card variant="outlined">
        <CardContent>
          <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1 }}>
            How we reach you
          </Typography>
          <Box component={Form} method="post">
            <input type="hidden" name="intent" value="prefs" />
            <Stack spacing={0.5}>
              <FormControlLabel
                control={<Switch name="email" defaultChecked={prefs.email} />}
                label="Email me about enquiries, bookings and restocks"
              />
              <FormControlLabel
                control={<Switch name="push" defaultChecked={prefs.push} />}
                label="Push to my phone (Android app)"
              />
              <Typography variant="caption" color="text.secondary">
                No SMS. Messages cost money per send and break on do-not-disturb numbers, so every
                alert is in the app and by email instead.
              </Typography>
            </Stack>
            <Button
              type="submit"
              variant="outlined"
              disabled={submitting}
              sx={{ mt: 1.5, borderRadius: "999px" }}
            >
              Save preferences
            </Button>
          </Box>
        </CardContent>
      </Card>

      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
          Recent
        </Typography>
        {unread > 0 ? (
          <Box component={Form} method="post">
            <input type="hidden" name="intent" value="read-all" />
            <Button type="submit" size="small" sx={{ textTransform: "none" }}>
              Mark all read
            </Button>
          </Box>
        ) : null}
      </Stack>

      {items.length === 0 ? (
        <EmptyState
          title="Nothing yet"
          description="The bell stays empty until something happens — a new enquiry, a restock, a booking request."
        />
      ) : (
        <Card variant="outlined">
          <CardContent>
            <Stack divider={<Divider flexItem />} spacing={1.5}>
              {items.map((item) => (
                <Box key={item.id} sx={{ pt: 0.5 }}>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: "center", flexWrap: "wrap" }}
                  >
                    <Chip size="small" label={item.kind.replace("_", " ")} />
                    {!item.readAt ? (
                      <span className="size-2 rounded-full bg-green" aria-label="Unread" />
                    ) : null}
                    <Typography variant="body2" sx={{ fontWeight: item.readAt ? 500 : 800 }}>
                      {item.title}
                    </Typography>
                  </Stack>
                  {item.body ? (
                    <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                      {item.body}
                    </Typography>
                  ) : null}
                  <Stack direction="row" spacing={2} sx={{ mt: 0.5, alignItems: "center" }}>
                    <Typography variant="caption" color="text.secondary">
                      <TimeAgo value={item.createdAt} />
                    </Typography>
                    {item.href ? (
                      <RouterLink
                        to={item.href}
                        className="text-xs font-semibold text-green underline"
                      >
                        Open
                      </RouterLink>
                    ) : null}
                  </Stack>
                </Box>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
