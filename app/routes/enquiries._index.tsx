import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_NAME } from "~/lib/brand";
import { formatListingPrice } from "~/modules/listings/kinds";
import { cataloguePhotoUrl } from "~/modules/products/images";
import { getReviewEligibility, readEnquiryCookie } from "~/modules/reviews/service";
import { getUserForSession } from "~/modules/auth/session";
import { sessionTokenFromRequest } from "~/modules/auth/guards";
import { listPublishedProductsByIds } from "~/modules/storefront/service";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { listNavigation } from "~/modules/storefront/navigation";
import { EmptyState } from "~/ui/components/EmptyState";
import { ChatIcon } from "~/ui/components/icons";

/**
 * `/enquiries` — the buyer's own trail, and the place a review invitation lands.
 *
 * A shopper who messages five sellers from a phone has nothing to return to:
 * the WhatsApp chat is a list of phone numbers, and the listing they liked is
 * gone from history. The signed enquiry cookie already proves which listings
 * this browser opened a chat for — it is how the review form decides who may
 * review — so the same proof rebuilds the trail.
 *
 * Two deliberate limits:
 *
 *   - **Only this browser's rows.** No account, no cross-device history, no
 *     server-side profile of a buyer. If they clear cookies the trail is gone,
 *     which is the honest cost of not having an account.
 *   - **Published rows only.** A listing that was hidden, or whose shop was
 *     suspended, disappears instead of offering a review of a page that 404s.
 */
export const meta: MetaFunction = () => [
  { title: `Your enquiries — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const productIds = readEnquiryCookie(request.headers.get("cookie"));
  const viewer = await getUserForSession(db, sessionTokenFromRequest(request));

  const [products, navigation] = await Promise.all([
    listPublishedProductsByIds(db, productIds),
    listNavigation(db),
  ]);

  // Eligibility is the same check the review form uses: a real enquiry row for
  // this product, and no review from this person yet. Asking it here means the
  // button never leads to a form that refuses.
  const rows = await Promise.all(
    products.map(async (product) => {
      const eligibility = await getReviewEligibility(db, product.id, {
        userId: viewer?.id ?? null,
        cookieProductIds: productIds,
      });
      return {
        id: product.id,
        name: product.name,
        slug: product.slug,
        storeTitle: product.storeTitle,
        storeSlug: product.storeSlug,
        priceLabel: formatListingPrice(product),
        image: product.image ? cataloguePhotoUrl(product.image, "thumb") : null,
        canReview: eligibility.eligible,
        reason: eligibility.reason,
      };
    }),
  );

  return { rows, navigation };
}

export default function EnquiriesPage() {
  const { rows, navigation } = useLoaderData<typeof loader>();

  return (
    <>
      <SiteHeader browse={navigation} />
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">
          Your enquiries
        </h1>
        <p className="mt-3 text-ink-2">
          The listings you opened a chat for, on this device. Reviews come from buyers who actually
          messaged the seller — so this page is also where you can tell the next buyer how it went.
        </p>

        {rows.length === 0 ? (
          <div className="mt-10">
            <EmptyState
              icon={<ChatIcon />}
              title="No enquiries from this browser yet"
              description="Open a listing and tap the WhatsApp button — it will appear here, with a review form once you have spoken to the seller."
              titleAs="h2"
              action={
                <RouterLink
                  to="/search"
                  className="inline-flex min-h-11 items-center rounded-full bg-green px-5 py-2.5 font-semibold text-white"
                >
                  Browse the market
                </RouterLink>
              }
            />
          </div>
        ) : (
          <ul className="mt-8 space-y-3">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-paper-2 p-4"
              >
                {row.image ? (
                  <img
                    src={row.image}
                    alt=""
                    width={64}
                    height={64}
                    loading="lazy"
                    className="h-16 w-16 shrink-0 rounded-xl object-cover"
                  />
                ) : (
                  <div className="h-16 w-16 shrink-0 rounded-xl bg-line" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <RouterLink
                    to={`/product/${row.slug}`}
                    className="block truncate font-semibold text-ink underline-offset-4 hover:underline"
                  >
                    {row.name}
                  </RouterLink>
                  <p className="truncate text-sm text-ink-2">
                    {row.priceLabel} · {row.storeTitle}
                  </p>
                </div>
                {row.canReview ? (
                  <RouterLink
                    to={`/product/${row.slug}#reviews`}
                    className="inline-flex min-h-11 items-center rounded-full bg-green px-4 py-2 text-sm font-semibold text-white"
                  >
                    Leave a review
                  </RouterLink>
                ) : (
                  <span className="text-sm text-ink-2">
                    {row.reason === "already_reviewed" ? "Reviewed — thank you" : "Chat again"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        <p className="mt-8 text-sm text-ink-2">
          This list lives in a signed cookie in this browser;{" "}
          <RouterLink className="underline underline-offset-4" to="/privacy">
            the privacy policy
          </RouterLink>{" "}
          explains what that means and how to clear it.
        </p>
      </main>
      <SiteFooter browse={navigation} />
    </>
  );
}
