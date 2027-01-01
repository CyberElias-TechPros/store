import { Box, Button, Card, CardContent, Stack, TextField, Typography } from "@mui/material";
import { Link as RouterLink, useLoaderData, useRevalidator } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import { readFlag } from "~/modules/platform/flags";
import { listMessages, openThread, sendMessage } from "~/modules/chat/service";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { ArrowLeftIcon } from "~/ui/components/icons";

/**
 * One in-platform conversation.
 *
 * Behind the `platform_chat` flag, which defaults off. When it is on this page
 * is the whole feature: the thread, the messages, and the box that sends one.
 * When it is off the route 404s — a page that explains the feature is disabled
 * would advertise a switch, and there is nothing to read either way.
 */

export const meta: MetaFunction = () => [
  { title: `Messages — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request, context, params }: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser({ request, context } as LoaderFunctionArgs);
  if (!(await readFlag(db, "platform_chat"))) throw new Response("Not found", { status: 404 });

  // `params.id` is the listing, not the thread: the buyer's URL is about what
  // they asked, and `openThread` resolves or creates the thread behind it.
  const thread = await openThread(db, user.id, params.id ?? "");
  if (!thread) throw new Response("Not found", { status: 404 });
  const messages = await listMessages(db, thread.id, user.id);
  return { thread, messages, viewerId: user.id };
}

export async function action({ request, context, params }: ActionFunctionArgs) {
  const { db, user } = await requireDashboardUser({ request, context } as LoaderFunctionArgs);
  if (!(await readFlag(db, "platform_chat"))) throw new Response("Not found", { status: 404 });
  const thread = await openThread(db, user.id, params.id ?? "");
  if (!thread) return redirect("/dashboard/messages");
  const form = await request.formData();
  const body = String(form.get("body") ?? "");
  const result = await sendMessage(db, thread.id, user.id, body);
  if (!result.ok) return { error: result.reason };
  return redirect(`/dashboard/messages/${params.id}`);
}

export default function MessagesPage() {
  const { thread, messages } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <RouterLink
          to="/dashboard/messages"
          className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-green-deep hover:underline"
        >
          <ArrowLeftIcon className="size-4" />
          All conversations
        </RouterLink>

        <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>
          {thread.counterpartName}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          About{" "}
          <RouterLink
            to={`/products/${thread.productId}`}
            className="font-semibold text-green-deep hover:underline"
          >
            {thread.productName}
          </RouterLink>
          . Your number has not been shared.
        </Typography>

        <Card variant="outlined">
          <CardContent>
            <Stack spacing={1.5} sx={{ mb: 2 }}>
              {messages.length === 0 ? (
                <Typography color="text.secondary">
                  No messages yet. Ask your question below — the shop answers here, and you can
                  always move to WhatsApp when you are ready.
                </Typography>
              ) : (
                messages.map((message) => (
                  <Box
                    key={message.id}
                    sx={{
                      alignSelf: message.sender === "buyer" ? "flex-end" : "flex-start",
                      maxWidth: "85%",
                      borderRadius: 2,
                      px: 1.5,
                      py: 1,
                      bgcolor: message.sender === "buyer" ? "primary.main" : "grey.100",
                      color: message.sender === "buyer" ? "primary.contrastText" : "text.primary",
                    }}
                  >
                    <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                      {message.body}
                    </Typography>
                  </Box>
                ))
              )}
            </Stack>

            <Box
              component="form"
              method="post"
              sx={{ display: "flex", gap: 1 }}
              onSubmit={() => {
                // The action redirects; revalidate so the new message shows
                // without a manual refresh.
                void revalidator.revalidate();
              }}
            >
              <TextField
                name="body"
                fullWidth
                size="small"
                label="Your message"
                placeholder="Is this still available?"
                multiline
                maxRows={4}
              />
              <Button type="submit" variant="contained" sx={{ borderRadius: "999px" }}>
                Send
              </Button>
            </Box>
          </CardContent>
        </Card>
      </main>
      <SiteFooter />
    </div>
  );
}
