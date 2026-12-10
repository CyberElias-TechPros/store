import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { getPublishedStoreBySlug } from "~/modules/storefront/service";
import { formatTenure, getPublishedTrustBySlug, trustBadges } from "~/modules/trust/service";
import { humaniseResponse } from "~/modules/inbox/service";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { StarRating } from "~/ui/components/StarRating";
import {
  ShieldIcon,
  StoreIcon,
  CheckIcon,
  ClockIcon,
  FlagIcon,
  ChatIcon,
} from "~/ui/components/icons";

/**
 * `/verify/:slug` — the Trust Passport, as a page anyone can open.
 *
 * This exists for a reason outside the app: a buyer who has been sent a store
 * link has no way to tell a real shop from a convincing screenshot. A stable
 * URL that a vendor can put in an Instagram bio, print on a receipt, or send in
 * a chat is worth more than a badge that only renders on Bizz itself.
 *
 * The rule the page enforces in what it shows: every claim carries its source.
 * "Verified" means a human checked something; "usually replies in about 2
 * hours" means there were at least five answered enquiries to measure. Nothing
 * here is inferred, and a new shop simply has fewer lines rather than a
 * flattering default.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";

  const [trust, store, navigation] = await Promise.all([
    getPublishedTrustBySlug(db, slug),
    getPublishedStoreBySlug(db, slug),
    listNavigation(db),
  ]);
  if (!trust || !store)
    throw new Response("Shop not found", { status: 404, statusText: "Not Found" });

  const url = new URL(request.url);
  return {
    trust,
    store: {
      slug: store.slug,
      title: store.title,
      city: store.city,
      whatsappE164: store.whatsappE164,
    },
    badges: trustBadges(trust),
    responseNote: humaniseResponse(trust.responseMinutes),
    navigation,
    canonical: `${url.origin}/verify/${slug}`,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData) return [{ title: `Shop not found — ${BRAND_NAME}` }];
  const { trust, store, canonical } = loaderData;
  const origin = new URL(canonical).origin;
  const title = `${store.title} — trust record | ${BRAND_NAME}`;
  const description = trust.verified
    ? `${store.title} is a verified seller on ${BRAND_NAME}: ${formatTenure(
        trust.daysOnBizz,
      )} on the platform, ${trust.enquiries30d} enquiries in the last 30 days.`
    : `${store.title} on ${BRAND_NAME}: ${formatTenure(
        trust.daysOnBizz,
      )} on the platform, ${trust.reviews.count} reviews.`;
  return [
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: `${origin}/verify/${store.slug}` },
    ...siteMeta({ origin }),
  ];
};

export default function VerifyPage() {
  const { trust, store, badges, responseNote, navigation, canonical } = useLoaderData<LoaderData>();
  const origin = new URL(canonical).origin;

  const facts = [
    {
      label: "On Bizz since",
      value: trust.memberSince.toLocaleDateString("en-NG", {
        month: "long",
        year: "numeric",
      }),
      note: `${formatTenure(trust.daysOnBizz)} of history`,
    },
    {
      label: "Live listings",
      value: String(trust.listings),
      note: trust.lastPublishedAt
        ? `last updated ${trust.lastPublishedAt.toLocaleDateString("en-NG", {
            day: "numeric",
            month: "short",
          })}`
        : "nothing published yet",
    },
    {
      label: "Enquiries (30 days)",
      value: String(trust.enquiries30d),
      note: "people who opened a chat",
    },
    {
      label: "Reply speed",
      value: responseNote ? responseNote.replace("usually replies ", "") : "not measured yet",
      note: responseNote
        ? "median across answered enquiries"
        : "needs at least 5 answered enquiries",
    },
  ];

  return (
    <>
      <SiteHeader browse={navigation} />
      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
          <Breadcrumbs
            items={[
              { label: "Home", to: "/" },
              { label: store.title, to: `/store/${store.slug}` },
              { label: "Trust record" },
            ]}
          />

          <section className="mt-4 rounded-card border border-line bg-card p-5 shadow-card sm:p-8">
            <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.14em] text-green uppercase">
              <ShieldIcon className="size-4" aria-hidden="true" />
              Trust record
            </p>
            <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              {store.title}
            </h1>
            <p className="mt-2 text-sm text-ink-muted">
              {store.city ? `${store.city} · ` : ""}
              {BRAND_DOMAIN}/store/{store.slug}
            </p>

            {badges.length > 0 ? (
              <ul className="mt-5 flex flex-wrap gap-2">
                {badges.map((badge) => (
                  <li
                    key={badge.id}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${
                      badge.tone === "positive"
                        ? "bg-green-soft text-green"
                        : "bg-paper-dim text-ink-2"
                    }`}
                  >
                    <CheckIcon className="size-3.5" aria-hidden="true" />
                    {badge.label}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-5 rounded-card border border-dashed border-line bg-paper px-4 py-3 text-sm text-ink-2">
                This is a new shop, so there is no history to show yet. Buyers can still see its
                listings, and every enquiry below is counted from the day it opened.
              </p>
            )}

            <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-6 sm:grid-cols-4">
              {facts.map((fact) => (
                <div key={fact.label}>
                  <dt className="text-[11px] font-extrabold tracking-[0.1em] text-ink-muted uppercase">
                    {fact.label}
                  </dt>
                  <dd className="tabular mt-1 font-display text-lg font-extrabold">{fact.value}</dd>
                  <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">{fact.note}</p>
                </div>
              ))}
            </dl>

            <div className="mt-7 flex flex-wrap gap-3">
              <RouterLink
                to={`/store/${store.slug}`}
                className="press inline-flex items-center gap-2 rounded-full bg-amber px-5 py-2.5 text-sm font-bold text-amber-ink shadow-card"
              >
                <StoreIcon className="size-4" aria-hidden="true" />
                Open the shop
              </RouterLink>
              <RouterLink
                to={`/report/store/${store.slug}`}
                className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-ink-2 hover:border-green/45 hover:text-green"
              >
                <FlagIcon className="size-4" aria-hidden="true" />
                Report a problem
              </RouterLink>
            </div>
          </section>

          <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-card border border-line bg-card p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
                <ChatIcon className="size-4 text-green" aria-hidden="true" />
                Reviews
              </h2>
              {trust.reviews.count > 0 ? (
                <>
                  <div className="mt-3 flex items-center gap-2">
                    <StarRating rating={trust.reviews.average ?? 0} count={trust.reviews.count} />
                    <span className="tabular text-sm font-bold">
                      {(trust.reviews.average ?? 0).toFixed(1)}
                    </span>
                    <span className="text-sm text-ink-muted">
                      from {trust.reviews.count} {trust.reviews.count === 1 ? "review" : "reviews"}
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-ink-2">
                    Only a buyer who opened a chat about a listing can review it, and every review
                    is read by a moderator before it appears.
                  </p>
                </>
              ) : (
                <p className="mt-3 text-sm text-ink-2">
                  No reviews yet. Reviews can only be left by buyers who enquired, so the first one
                  usually arrives after the first sale.
                </p>
              )}
            </div>

            <div className="rounded-card border border-line bg-card p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
                <ClockIcon className="size-4 text-green" aria-hidden="true" />
                What this record does not claim
              </h2>
              <ul className="mt-3 space-y-2 text-sm text-ink-2">
                <li>
                  Bizz never sees the chat, so it cannot confirm a sale, a price or a delivery.
                </li>
                <li>
                  {trust.reportsUpheld === 0
                    ? "No report against this shop has been upheld."
                    : `${trust.reportsUpheld} report${
                        trust.reportsUpheld === 1 ? "" : "s"
                      } against this shop ${trust.reportsUpheld === 1 ? "was" : "were"} upheld.`}
                </li>
                <li>
                  {trust.verified
                    ? "Verification confirms identity or business registration. It is not a guarantee of any transaction."
                    : "This shop has not completed identity verification."}
                </li>
              </ul>
              <p className="mt-3 text-xs text-ink-muted">
                Pay only when you are satisfied, and read{" "}
                <RouterLink to="/buyer-safety" className="underline">
                  buyer safety
                </RouterLink>
                .
              </p>
            </div>
          </section>

          <p className="mt-6 text-center text-xs text-ink-muted">
            This page is generated from the shop&apos;s activity on {BRAND_NAME}. Share it:
            <span className="tabular">
              {" "}
              {origin}/verify/{store.slug}
            </span>
          </p>
        </div>
      </main>
      <SiteFooter browse={navigation} />
    </>
  );
}
