import { Box, Card, CardContent, Chip, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import { readFlag } from "~/modules/platform/flags";
import { listThreadsForBuyer, listThreadsForStore } from "~/modules/chat/service";
import { listStoresForUser } from "~/modules/auth/session";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { EmptyState } from "~/ui/components/EmptyState";

/**
 * The inbox for in-platform messaging, behind the `platform_chat` flag.
 *
 * One page serves both sides of a thread. A buyer sees the conversations they
 * opened; a vendor sees the ones opened against their shop. The two are the same
 * rows read from opposite ends, and splitting them into two pages would be two
 * places to keep a badge count correct.
 */

export const meta: MetaFunction = () => [
  { title: `Messages — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  if (!(await readFlag(db, "platform_chat"))) throw new Response("Not found", { status: 404 });

  // As a buyer: every thread they opened.
  const asBuyer = await listThreadsForBuyer(db, user.id);

  // As a vendor: every thread opened against a shop they own. A user can be
  // both, and the page shows both rather than picking one.
  const stores = await listStoresForUser(db, user.id);
  const asVendor = (
    await Promise.all(stores.map((store) => listThreadsForStore(db, store.id)))
  ).flat();

  return { asBuyer, asVendor };
}

export default function MessagesInboxPage() {
  const { asBuyer, asVendor } = useLoaderData<typeof loader>();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>
          Messages
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Questions asked and answered on {BRAND_NAME}, without either side sharing a phone number.
        </Typography>

        {asBuyer.length === 0 && asVendor.length === 0 ? (
          <EmptyState
            title="No conversations yet"
            description="Open a listing and choose Message to ask a question. Your number stays private until you decide to share it."
          />
        ) : (
          <Stack spacing={3}>
            {asVendor.length > 0 ? (
              <Box>
                <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>
                  Questions about your shop
                </Typography>
                <Stack spacing={1}>
                  {asVendor.map((thread) => (
                    <ThreadRow key={thread.id} thread={thread} />
                  ))}
                </Stack>
              </Box>
            ) : null}
            {asBuyer.length > 0 ? (
              <Box>
                <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>
                  Your questions
                </Typography>
                <Stack spacing={1}>
                  {asBuyer.map((thread) => (
                    <ThreadRow key={thread.id} thread={thread} />
                  ))}
                </Stack>
              </Box>
            ) : null}
          </Stack>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function ThreadRow({
  thread,
}: {
  thread: {
    id: string;
    productId: string;
    productName: string;
    counterpartName: string;
    unreadCount: number;
  };
}) {
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack
          direction="row"
          spacing={1.5}
          sx={{ alignItems: "center", justifyContent: "space-between" }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700 }}>{thread.counterpartName}</Typography>
            <Typography variant="body2" color="text.secondary">
              About {thread.productName}
            </Typography>
          </Box>
          {thread.unreadCount > 0 ? (
            <Chip label={`${thread.unreadCount} new`} size="small" color="primary" />
          ) : null}
          <ButtonLink productId={thread.productId} />
        </Stack>
      </CardContent>
    </Card>
  );
}

function ButtonLink({ productId }: { productId: string }) {
  return (
    <RouterLink
      to={`/dashboard/messages/${productId}`}
      className="shrink-0 rounded-full bg-ink px-4 py-2 text-xs font-semibold text-paper hover:bg-ink/90"
    >
      Open
    </RouterLink>
  );
}
