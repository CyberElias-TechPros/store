import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from "@mui/material";
import { Form, Link as RouterLink, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import { listSavedItems, removeSavedItem } from "~/modules/watch/service";
import {
  describeSavedSearch,
  listSavedSearches,
  removeSavedSearch,
} from "~/modules/search/saved-searches";
import { buildSearchHref } from "~/modules/search/query";
import { formatMoney } from "~/lib/domain/money";
import { EmptyState } from "~/ui/components/EmptyState";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";

export const meta: MetaFunction = () => [
  { title: `Saved listings — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * The saved-items list.
 *
 * The API (`/api/v1/saved`) and both apps have had this for a while; the
 * website had a "Tell me when it's back" button and nowhere to see what had
 * been saved. The buyer dashboard already promises "keeping your saved items
 * across devices", which was true of the app and not of the site — this is the
 * page that makes the promise true everywhere.
 *
 * There is no buyer order history here, and there never will be: the sale
 * happens in a WhatsApp chat the platform cannot see, so a list of zero orders
 * would be a fiction (docs/feature-roadmap.md §5.4).
 */
export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const [items, searches] = await Promise.all([
    listSavedItems(db, user.id),
    listSavedSearches(db, user.id),
  ]);
  return {
    items,
    searches: searches.map((search) => ({
      ...search,
      labels: describeSavedSearch(search),
      // The link back to the search, rebuilt from the stored primitives through
      // the same builder the search page uses — so it cannot drift from the
      // real filter names.
      href: buildSearchHref(search.filters),
    })),
  };
}

export async function action(args: ActionFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const form = await args.request.formData();
  const intent = String(form.get("intent") ?? "item");
  if (intent === "search") {
    const id = String(form.get("searchId") ?? "");
    if (id) await removeSavedSearch(db, user.id, id);
    return { ok: true };
  }
  const productId = String(form.get("productId") ?? "");
  if (productId) await removeSavedItem(db, user.id, productId);
  return { ok: true };
}

export default function SavedListingsPage() {
  const { items, searches } = useLoaderData<typeof loader>();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <WorkspacePanel eyebrow="Your list">
          <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>
            Saved listings
          </Typography>
          <Typography color="text.secondary">
            Everything you asked to be told about. Restock alerts arrive in the app, by push and by
            email — never by SMS.
          </Typography>
        </WorkspacePanel>

        {/* Saved searches first: a buyer who saved a search is waiting to be
            told, and that is the more active intention of the two. */}
        <Card variant="outlined" sx={{ mt: 3 }}>
          <CardContent>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }} gutterBottom>
              Saved searches
            </Typography>
            {searches.length === 0 ? (
              <Typography color="text.secondary">
                Save a search from the search page and we&apos;ll tell you when something new
                matches.
              </Typography>
            ) : (
              <Stack spacing={1.5}>
                {searches.map((search) => (
                  <Stack
                    key={search.id}
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1.5}
                    sx={{
                      alignItems: { sm: "center" },
                      justifyContent: "space-between",
                    }}
                  >
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography
                        component={RouterLink}
                        to={search.href}
                        sx={{
                          fontWeight: 700,
                          color: "text.primary",
                          textDecoration: "none",
                          "&:hover": { textDecoration: "underline" },
                          overflowWrap: "anywhere",
                        }}
                      >
                        {search.term || "All listings"}
                      </Typography>
                      {search.labels.length > 0 ? (
                        <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: "wrap" }}>
                          {search.labels.map((label) => (
                            <Chip key={label} label={label} size="small" variant="outlined" />
                          ))}
                        </Stack>
                      ) : null}
                    </Box>
                    <Form method="post">
                      <input type="hidden" name="intent" value="search" />
                      <input type="hidden" name="searchId" value={search.id} />
                      <Button type="submit" variant="text" color="inherit" size="small">
                        Remove
                      </Button>
                    </Form>
                  </Stack>
                ))}
              </Stack>
            )}
          </CardContent>
        </Card>

        <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mt: 3 }}>
          Saved listings
        </Typography>

        {items.length === 0 ? (
          <Box sx={{ mt: 3 }}>
            <EmptyState
              title="Nothing saved yet"
              description="Tap “Tell me when it's back” on a sold-out listing, or save anything you want to come back to."
              action={
                <Button component={RouterLink} to="/search" variant="contained">
                  Browse the market
                </Button>
              }
            />
          </Box>
        ) : (
          <Stack spacing={1.5} sx={{ mt: 3 }}>
            {items.map((item) => (
              <Card key={item.productId} variant="outlined">
                <CardContent>
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={2}
                    sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
                  >
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography
                        component={RouterLink}
                        to={`/product/${item.slug}`}
                        sx={{
                          fontWeight: 700,
                          color: "text.primary",
                          textDecoration: "none",
                          "&:hover": { textDecoration: "underline" },
                          overflowWrap: "anywhere",
                        }}
                      >
                        {item.name}
                      </Typography>
                      <Stack direction="row" spacing={1} sx={{ mt: 0.5, flexWrap: "wrap" }}>
                        <Typography variant="body2" color="text.secondary">
                          {item.storeTitle}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {formatMoney(item.priceMinor, item.currency)}
                        </Typography>
                        {item.stockStatus === "out_of_stock" ? (
                          <Chip label="Sold out" size="small" color="warning" />
                        ) : null}
                        {item.notifyOnRestock ? (
                          <Chip label="Restock alert on" size="small" variant="outlined" />
                        ) : null}
                      </Stack>
                    </Box>
                    <Form method="post">
                      <input type="hidden" name="productId" value={item.productId} />
                      <Button type="submit" variant="text" color="inherit" size="small">
                        Remove
                      </Button>
                    </Form>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
