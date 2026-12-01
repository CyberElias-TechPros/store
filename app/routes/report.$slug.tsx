import { eq } from "drizzle-orm";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { products, stores } from "~/lib/db/schema";
import { guardLoader } from "../guards";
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
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:px-6"
      >
        <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-green uppercase">
          <FlagIcon className="size-4" />
          Moderation
        </p>
        <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
          Report this listing
        </h1>

        {throttled ? (
          <div className="mt-6 flex gap-3 rounded-2xl border border-amber-note/30 bg-amber-soft p-4">
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-amber-note" />
            <p className="text-sm leading-relaxed text-ink-2">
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
          <div className="mt-6 rounded-card border border-line bg-card p-6 shadow-card">
            <p className="rounded-2xl bg-paper px-4 py-3 text-sm">
              <strong className="font-semibold text-ink">{data.target.name}</strong>
              <span className="text-ink-muted"> · {data.store.title}</span>
            </p>

            {/* A plain document POST: reporting a dangerous listing has to work
                with JavaScript off and for somebody in a hurry. */}
            <form method="post" className="mt-5">
              <fieldset>
                <legend className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
                  What is wrong with it?
                </legend>
                <div className="mt-3 space-y-2">
                  {data.reasons.map((r) => (
                    <label
                      key={r.value}
                      className="flex cursor-pointer items-center gap-3 rounded-2xl border border-line bg-paper px-4 py-3 text-sm transition-colors has-checked:border-green has-checked:bg-green-soft"
                    >
                      <input
                        type="radio"
                        name="reason"
                        value={r.value}
                        required
                        className="size-4 accent-green-deep"
                      />
                      {r.label}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="mt-5">
                <label
                  htmlFor="note"
                  className="mb-1.5 block text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase"
                >
                  Anything we should know? (optional)
                </label>
                <textarea
                  id="note"
                  name="note"
                  rows={3}
                  maxLength={1000}
                  placeholder="What did you notice, and where in the listing?"
                  className="w-full rounded-2xl border border-line bg-paper px-4 py-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-muted focus:border-green"
                />
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  className="press inline-flex items-center gap-2 rounded-full bg-clay-deep px-5 py-3 text-sm font-bold text-paper transition-colors hover:bg-clay-ink"
                >
                  <FlagIcon className="size-4" />
                  Send report
                </button>
                <a
                  href={`/product/${data.target.slug}`}
                  className="press rounded-full px-4 py-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
                >
                  Cancel
                </a>
              </div>
            </form>
          </div>
        )}

        <p className="mt-6 flex gap-2.5 text-xs leading-relaxed text-ink-muted">
          <ShieldIcon className="mt-0.5 size-4 shrink-0 text-green" />
          Reports are reviewed by a person, not automatically. Filing a false report against a
          seller can get your own listings removed.
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}
