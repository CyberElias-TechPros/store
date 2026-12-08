import { eq } from "drizzle-orm";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { stores } from "~/lib/db/schema";
import { guardLoader } from "../guards";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { ReportForm } from "~/ui/components/ReportForm";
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
      : `Report a store — ${BRAND_NAME}`,
  },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * Public abuse intake for a whole store.
 *
 * The listing form (`/report/:slug`) existed first, and it covers most abuse —
 * but the scam that hurts a buyer worst is rarely one bad listing: it is a shop
 * whose entire catalogue is bait. The moderation backend has always accepted
 * store targets (suspension escalates from exactly such a report), yet there was
 * no door into it for the person being scammed. This is that door, with the same
 * rules as the listing form: no sign-in, duplicate open reports collapse per
 * (target, reason), and the IP bucket is shared so the two forms cannot be
 * scripted in parallel.
 *
 * Only a store that is still published can be reported: suspending an already
 * suspended store is a no-op that would pad the queue, exactly as re-reporting a
 * hidden listing would.
 */
export async function loader({ params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";

  return guardLoader(async () => {
    const rows = await db
      .select({ id: stores.id, title: stores.title, slug: stores.slug, status: stores.status })
      .from(stores)
      .where(eq(stores.slug, slug))
      .limit(1);
    const store = rows[0];
    if (!store || store.status !== "published") {
      throw new Response("Not found", { status: 404 });
    }
    return {
      target: { id: store.id, name: store.title, slug: store.slug },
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

  const limit = checkIpLimit("reportPerIp", request);
  if (!limit.ok) {
    return redirect(`/report/store/${slug}?error=slow-down`);
  }

  const target = await guardLoader(async () => {
    const rows = await db
      .select({ id: stores.id, status: stores.status })
      .from(stores)
      .where(eq(stores.slug, slug))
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
      targetType: "store",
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

  return redirect(`/report/store/${slug}?sent=1`);
}

export default function ReportStorePage() {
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
          Report this store
        </h1>

        {throttled ? (
          <div className="mt-6 flex gap-3 rounded-2xl border border-amber-note/30 bg-amber-soft p-4">
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-amber-ink" />
            <p className="text-sm leading-relaxed text-amber-ink">
              That is enough reports for now — please wait an hour. If this store is genuinely
              dangerous, email us and we will act on it immediately.
            </p>
          </div>
        ) : null}

        {sent ? (
          <div className="mt-6 flex gap-3 rounded-2xl border border-green/25 bg-green-soft p-5">
            <CheckIcon className="mt-0.5 size-5 shrink-0 text-green" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-ink-2">
              Thanks — a person on our team has the report on{" "}
              <strong className="font-bold text-ink">{data.target.name}</strong>. A store report is
              read as a question about the whole shop: if it holds, the store is suspended and every
              listing in it stops resolving. The merchant rules commit us to a first human look
              within 24 hours.
            </p>
          </div>
        ) : (
          <ReportForm
            reasons={data.reasons}
            targetName={data.target.name}
            targetLine="the whole store, every listing in it"
            cancelHref={`/store/${data.target.slug}`}
            notePlaceholder="What happened, and which listings or chats show it?"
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
