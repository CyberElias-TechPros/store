import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from "@mui/material";
import { Form, redirect, useActionData, useLoaderData, useNavigation } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import {
  BOOKING_LABELS,
  canTransition,
  listBookingsForVendor,
  setBookingStatus,
  type BookingStatus,
} from "~/modules/bookings/service";
import { EmptyState } from "~/ui/components/EmptyState";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Bookings — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * Bookings for service listings.
 *
 * A vendor's calendar, not an appointment system: the buyer asked for a time,
 * and the vendor answers yes or no. There is no deposit, no cancellation policy
 * and no reminder robot — the polite version of what already happens in a chat,
 * with the details written down.
 */
export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  return { bookings: await listBookingsForVendor(db, user.id) };
}

export async function action(args: ActionFunctionArgs) {
  const { db, env, user } = await requireDashboardUser(args);
  const form = await args.request.formData();
  const bookingId = String(form.get("bookingId") ?? "");
  const status = String(form.get("status") ?? "") as BookingStatus;
  try {
    await setBookingStatus(db, env, {
      userId: user.id,
      bookingId,
      status,
      origin: new URL(args.request.url).origin,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not update that booking." };
  }
  return redirect("/dashboard/bookings");
}

export default function Bookings() {
  const { bookings } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submitting = useNavigation().state === "submitting";

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="Service calendar">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Bookings
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Times buyers asked for on your service listings. Confirming or declining emails them
          automatically — {BRAND_NAME} never sends SMS.
        </Typography>
      </WorkspacePanel>

      {result?.error ? <Alert severity="error">{result.error}</Alert> : null}

      {bookings.length === 0 ? (
        <EmptyState
          title="No booking requests yet"
          description="Add a service listing and buyers can ask for a time instead of only chatting."
        />
      ) : (
        <Stack spacing={1.5}>
          {bookings.map((booking) => (
            <Card key={booking.id} variant="outlined">
              <CardContent>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={1.5}
                  sx={{ justifyContent: "space-between", alignItems: { sm: "center" } }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: "center", flexWrap: "wrap" }}
                    >
                      <Typography variant="body2" sx={{ fontWeight: 800 }}>
                        {booking.serviceName ?? "Service"}
                      </Typography>
                      <Chip
                        size="small"
                        label={BOOKING_LABELS[booking.status]}
                        color={
                          booking.status === "confirmed"
                            ? "success"
                            : booking.status === "requested"
                              ? "warning"
                              : "default"
                        }
                      />
                    </Stack>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {booking.startsAt.toLocaleString("en-NG", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {booking.buyerName} · {booking.buyerPhone}
                      {booking.buyerEmail ? " · emailed" : " · no email given"}
                      {booking.note ? ` · “${booking.note}”` : ""} · asked{" "}
                      <TimeAgo value={booking.createdAt} />
                    </Typography>
                  </Box>

                  <Box
                    component={Form}
                    method="post"
                    sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}
                  >
                    <input type="hidden" name="bookingId" value={booking.id} />
                    {(["confirmed", "declined", "completed", "cancelled"] as BookingStatus[])
                      .filter((status) => canTransition(booking.status, status))
                      .map((status) => (
                        <Button
                          key={status}
                          type="submit"
                          name="status"
                          value={status}
                          size="small"
                          disabled={submitting}
                          variant={status === "confirmed" ? "contained" : "outlined"}
                          sx={{ borderRadius: "999px", textTransform: "none" }}
                        >
                          {status === "confirmed"
                            ? "Confirm"
                            : status === "declined"
                              ? "Decline"
                              : status === "completed"
                                ? "Done"
                                : "Cancel"}
                        </Button>
                      ))}
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
