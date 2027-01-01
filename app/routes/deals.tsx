import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { listPublishedProductsPage } from "~/modules/storefront/service";
import { saleDisplay } from "~/modules/products/stock";
import { ProductShelf } from "~/ui/components/ProductShelf";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { EmptyState } from "~/ui/components/EmptyState";
import { ArrowLeftIcon } from "~/ui/components/icons";
import { readFlag } from "~/modules/platform/flags";

/**
 * Deals (docs/jiji-feature-gap-analysis.md #5).
 *
 * `products.compare_at_price_minor` has always rendered a strike-through price
 * on the product page, but there was no way to browse the listings that have
 * one: no Deals group, no discount filter, nothing on the homepage. A vendor who
 * cut a price had one buyer — whoever happened to open that listing.
 *
 * The shelf is a browse surface, not a search result set: a paged list of
 * everything on offer. `ProductShelf` already owns append-on-scroll for exactly
 * that, and `ChatCard` already renders the sale badge through `saleDisplay`, so
 * the card on this page is the same card as everywhere else with the same rule.
 *
 * The filter and the badge share one predicate. `listPublishedProducts` with
 * `dealsOnly` keeps a listing whose stated previous price is *above* the current
 * one — the same comparison `saleDisplay` makes — so a card on this shelf always
 * has a badge to show, and a vendor who typed the same number twice has not made
 * an offer.
 */

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  // Off means the shelf does not exist, so the route is a 404 rather than an
  // empty page that promises one. A page that says "no deals right now" when
  // the operator turned the shelf off is a lie about the feature.
  if (!(await readFlag(db, "deals_shelf"))) throw new Response("Not found", { status: 404 });

  const requested = Math.max(
    1,
    Number.parseInt(new URL(request.url).searchParams.get("page") ?? "1", 10) || 1,
  );

  const page = await listPublishedProductsPage(db, {
    dealsOnly: true,
    page: requested,
    pageSize: 24,
  });

  // A listing whose badge would floor to "0% off" — one kobo off ₦15,000 — is
  // not a deal a shopper came for, and a card with no badge in a list that
  // promises one is the same lie the filter exists to prevent. Dropping it here
  // rather than in the template keeps the card and the shelf agreeing about
  // what belongs.
  const deals = page.items
    .map((item) => ({ item, sale: saleDisplay(item) }))
    .filter((entry) => entry.sale.percentOff !== null)
    .map((entry) => entry.item);

  return {
    deals,
    page: { page: page.page, pageCount: page.pageCount, total: page.total },
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = () => [
  { title: `Deals — ${BRAND_NAME}` },
  {
    name: "description",
    content: "Listings whose vendor has cut the price. Every one states what it was before.",
  },
];

export default function DealsPage() {
  const { deals, page } = useLoaderData<LoaderData>();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <RouterLink
          to="/"
          className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-green-deep hover:underline"
        >
          <ArrowLeftIcon className="size-4" />
          Back to the market
        </RouterLink>

        <h1 className="text-2xl font-bold text-ink sm:text-3xl">Deals</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-muted">
          Listings where the vendor states a previous price. A listing only appears here when that
          price is genuinely above the current one — the same rule the product page uses to show a
          saving.
        </p>

        {deals.length === 0 ? (
          <div className="mt-8">
            <EmptyState
              title="No deals right now"
              description="Vendors add them as they cut prices. Check back, or browse the whole market."
            />
          </div>
        ) : (
          <div className="mt-6">
            <ProductShelf
              products={deals}
              page={page}
              routeId="routes/deals"
              endNote={() => (
                <span>
                  That is every listing on offer.{" "}
                  <RouterLink
                    to="/search"
                    className="font-semibold text-green-deep hover:underline"
                  >
                    Search the whole market
                  </RouterLink>
                  .
                </span>
              )}
            />
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
