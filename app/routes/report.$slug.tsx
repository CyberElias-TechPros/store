import { eq } from "drizzle-orm";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { products, stores } from "~/lib/db/schema";
import { guardLoader } from "../guards";
import { ReportForm } from "~/ui/components/ReportForm";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { AlertIcon, CheckIcon, FlagIcon, ShieldIcon } from "~/ui/components/icons";
import {
  createReport,
  isReportReason,
  REASON_LABELS,
  REPORT_REASONS,
} from "~/modules/moderation/service";
import { ApiError } from "~/lib/http";
import { checkIpLimit } from "~/modules/security/rate-limit";

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  {
    title: loaderData
      ? `Report ${loaderData.target.name} — ${BRAND_NAME}`
      : `Report a listing — ${BRAND_NAME}`,
  },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * Public abuse intake (M5).
 *
 * No sign-in: the person most likely to spot a counterfeit listing is a buyer
 * who has never heard of the marketplace, and asking them to create an account
 * first would cost most of those reports. Spam is handled by collapsing
 * duplicate open reports per (target, reason) rather than by a login wall.
 */
export async function loader({ params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";

  return guardLoader(async () => {
    // One join for product + owning store. Only a published product can be
    // reported: hiding an already-hidden listing is a no-op that would just
    // pad the queue.
    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        status: products.status,
        storeTitle: stores.title,
        storeSlug: stores.slug,
      })
      .from(products)
      .innerJoin(stores, eq(stores.id, products.storeId))
      .where(eq(products.slug, slug))
      .limit(1);
    const product = rows[0];
    if (!product || product.status !== "published") {
      throw new Response("Not found", { status: 404 });
    }
    return {
      target: { type: "product" as const, id: product.id, name: product.name, slug: product.slug },
      store: { title: product.storeTitle, slug: product.storeSlug },
      reasons: REPORT_REASONS.map((value) => ({ value, label: REASON_LABELS[value] })),
    };
  });
}

export async function action({ request, params, context }: ActionFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";
  const form = await request.formData();
  const reason = form.get("reason");
  const note = form.get("note");

  // The report form is unauthenticated, so it is the cheapest thing on the site
  // to spam. Duplicate reports already collapse per (target, reason); this stops
  // someone scripting the form across many listings.
  const limit = checkIpLimit("reportPerIp", request);
  if (!limit.ok) {
    return redirect(`/report/${slug}?error=slow-down`);
  }

  const target = await guardLoader(async () => {
    const rows = await db
      .select({ id: products.id, status: products.status })
      .from(products)
      .where(eq(products.slug, slug))
      .limit(1);
    if (!rows[0] || rows[0].status !== "published")
      throw new Response("Not found", { status: 404 });
    return rows[0];
  });

  if (!isReportReason(reason)) {
    throw new Response("Pick a reason", { status: 400 });
  }

  try {
    await createReport(db, {
      targetType: "product",
      targetId: target.id,
      reason,
      note: typeof note === "string" ? note : null,
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      throw new Response("Not found", { status: 404 });
    }
    throw err;
  }

  return redirect(`/report/${slug}?sent=1`);
}

export default function ReportPage() {
  const data = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const sent = searchParams.get("sent") === "1";
  const throttled = searchParams.get("error") === "slow-down";

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 text-ink sm:px-6"
      >
        <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-green uppercase">
          <FlagIcon className="size-4" />
          Moderation
        </p>
        <h1 className="mt-3 font-market-display text-3xl font-normal tracking-tight sm:text-4xl">
          Report this listing
        </h1>

        {throttled ? (
          <div className="mt-6 flex gap-3 rounded-2xl border border-amber-note/30 bg-amber-soft p-4">
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-amber-ink" />
            <p className="text-sm leading-relaxed text-amber-ink">
              That is enough reports for now — please wait an hour. If this listing is genuinely
              dangerous, email us and we will act on it immediately.
            </p>
          </div>
        ) : null}

        {sent ? (
          <div className="mt-6 flex gap-3 rounded-2xl border border-green/25 bg-green-soft p-5">
            <CheckIcon className="mt-0.5 size-5 shrink-0 text-green" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-ink-2">
              Thanks — a person on our team has the report on{" "}
              <strong className="font-bold text-ink">{data.target.name}</strong>. The merchant rules
              commit us to a first human look within 24 hours; if it breaks those rules we hide the
              listing and tell the seller why.
            </p>
          </div>
        ) : (
          <ReportForm
            reasons={data.reasons}
            targetName={data.target.name}
            targetLine={data.store.title}
            cancelHref={`/product/${data.target.slug}`}
            notePlaceholder="What did you notice, and where in the listing?"
          />
        )}

        <p className="mt-6 flex gap-2.5 text-xs leading-relaxed text-ink-muted">
          <ShieldIcon className="mt-0.5 size-4 shrink-0 text-green" />
          Reports are reviewed by a person, not automatically. Filing a false report against a
          seller can get your own listings removed.
        </p>
      </main>

      <SiteFooter flush />
    </div>
  );
}
