import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from "@mui/material";
import { useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { MetaFunction } from "react-router";
import { EmptyState } from "~/ui/components/EmptyState";
import { ChatIcon } from "~/ui/components/icons";
import { TimeAgo } from "~/ui/components/TimeAgo";

export const meta: MetaFunction = () => [
  { title: `Requests — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * The vendor's inbox.
 *
 * Every "Chat to buy" tap leaves a row, and until now the only place a vendor
 * could see one was a card of the last eight on the overview — newest first,
 * with no way to answer from it. A lead is the most perishable thing a vendor
 * has: the buyer is holding their phone right now, and by tomorrow they have
 * bought from somebody else.
 *
 * So this page is one job: a list of people to reply to, each with the message
 * already written. The reply link opens the vendor's own WhatsApp with a
 * sentence that names the item, because "Hello — you asked about the Ankara
 * tote" answers several questions at once and "Hi" answers none.
 *
 * It is explicitly not an order list. The platform never sees the chat, so it
 * cannot know what was agreed or whether anything was sold. What it knows is
 * that somebody asked and when, and pretending to know more would be inventing
 * data the vendor would then make decisions on.
 */
export default function Requests() {
  const data = useRouteLoaderData("routes/dashboard") as
    | {
        requests?: Array<{
          id: string;
          productName: string | null;
          productSlug: string | null;
          replyUrl: string | null;
          referrerHost: string | null;
          source?: string | null;
          createdAt: string;
        }>;
      }
    | undefined;
  const requests = data?.requests ?? [];

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="Seller inbox">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Requests
        </Typography>
        <Typography variant="body2" color="text.secondary">
          People who tapped to chat about one of your listings. {BRAND_NAME} never reads the
          conversation — this is who asked, and about what.
        </Typography>
      </WorkspacePanel>

      {requests.length === 0 ? (
        <EmptyState
          title="No requests yet"
          description="When a buyer taps “Chat to buy” on one of your listings, they will appear here so you can answer them."
        />
      ) : (
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2} divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
              {requests.map((request) => (
                <Stack
                  key={request.id}
                  direction={{ xs: "column", sm: "row" }}
                  spacing={1.5}
                  sx={{ alignItems: { sm: "center" }, justifyContent: "space-between", pt: 1 }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: "center", flexWrap: "wrap" }}
                    >
                      <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                        {request.productName ?? "A removed listing"}
                      </Typography>
                      {request.source &&
                      request.source !== "unknown" &&
                      request.source !== "external" ? (
                        <Chip
                          size="small"
                          label={`via ${request.source === "android" ? "Android app" : request.source}`}
                        />
                      ) : request.referrerHost ? (
                        <Chip size="small" label={`via ${request.referrerHost}`} />
                      ) : null}
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      <TimeAgo value={request.createdAt} />
                    </Typography>
                  </Box>

                  {request.replyUrl ? (
                    <Button
                      href={request.replyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      size="small"
                      variant="contained"
                      startIcon={<ChatIcon className="size-4" />}
                      sx={{ flexShrink: 0, borderRadius: "999px" }}
                    >
                      Reply on WhatsApp
                    </Button>
                  ) : (
                    <Typography variant="caption" color="error">
                      Your WhatsApp number needs fixing in Settings
                    </Typography>
                  )}
                </Stack>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
