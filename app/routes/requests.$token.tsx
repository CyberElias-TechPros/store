import {
  Form,
  Link as RouterLink,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { formatMoney, toMinorUnits } from "~/lib/domain/money";
import { siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { closeRequest, getRequestByToken, respondToRequest } from "~/modules/requests/service";
import { getUserForSession, parseSessionCookie } from "~/modules/auth/session";
import { checkLimit } from "~/modules/security/rate-limit";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { TimeAgo } from "~/ui/components/TimeAgo";
import { StoreIcon, CheckIcon, MapPinIcon, ShieldIcon, ChatIcon } from "~/ui/components/icons";
import { stores as storesTable, merchants } from "~/lib/db/schema";
import { eq } from "drizzle-orm";

/**
 * `/requests/:token` — one request, its answers, and the two forms that matter.
 *
 * Two people open this page:
 *
 *   - **the requester**, who follows the link they were given. They can close
 *     their request by confirming the email they posted with — the token alone
 *     is not enough to end somebody else's post;
 *   - **a vendor**, signed in, who sees a reply form once. The unique index on
 *     (request, store) is what stops a shop answering itself five times; this
 *     page just hides the form when they have already replied.
 *
 * The public read never includes the requester's email — that is the whole
 * reason a person is willing to post.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const detail = await getRequestByToken(db, params.token ?? "");
  if (!detail) throw new Response("Request not found", { status: 404, statusText: "Not Found" });

  const url = new URL(request.url);
  const [navigation, user] = await Promise.all([
    listNavigation(db),
    getUserForSession(db, parseSessionCookie(request.headers.get("cookie"))),
  ]);

  let viewer: { signedIn: boolean; storeSlug: string | null; myResponseId: string | null } = {
    signedIn: false,
    storeSlug: null,
    myResponseId: null,
  };

  if (user) {
    const rows = await db
      .select({ slug: storesTable.slug })
      .from(storesTable)
      .innerJoin(merchants, eq(storesTable.merchantId, merchants.id))
      .where(eq(merchants.ownerUserId, user.id))
      .limit(1);
    const slug = rows[0]?.slug ?? null;
    const mine = detail.responses.find((response) => response.storeSlug === slug);
    viewer = { signedIn: true, storeSlug: slug, myResponseId: mine?.id ?? null };
  }

  const closed = detail.responsesCount > 0 && url.searchParams.get("posted") === "1";
  return { detail, navigation, viewer, justPosted: url.searchParams.get("posted") === "1", closed };
}

export async function action({ request, params, context }: ActionFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const token = params.token ?? "";

  if (intent === "close") {
    const closed = await closeRequest(db, token, { email: String(form.get("email") ?? "") });
    if (!closed) return { error: "That email does not match the one used to post this request." };
    return redirect(`/requests/${token}`);
  }

  if (intent === "respond") {
    const user = await getUserForSession(db, parseSessionCookie(request.headers.get("cookie")));
    if (!user) return redirect(`/login?next=/requests/${token}`);
    const perUser = checkLimit("requestRespondPerUser", user.id);
    if (!perUser.ok) {
      return { error: "You have answered a lot of requests this hour. Try again shortly." };
    }
    const priceRaw = String(form.get("price") ?? "").trim();
    try {
      await respondToRequest(
        db,
        {
          userId: user.id,
          token,
          message: String(form.get("message") ?? ""),
          priceMinor: priceRaw ? toMinorUnits(priceRaw, "NGN") : null,
        },
        { env, origin: new URL(request.url).origin },
      );
      return redirect(`/requests/${token}?posted=1#answers`);
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Could not send that answer." };
    }
  }

  return { error: "Unknown action." };
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData) return [{ title: `Request not found — ${BRAND_NAME}` }];
  const { detail } = loaderData;
  return [
    { title: `${detail.title} — a buyer request on ${BRAND_NAME}` },
    {
      name: "description",
      content:
        detail.description?.slice(0, 155) ??
        `A buyer is looking for: ${detail.title}. ${detail.responsesCount} shop${
          detail.responsesCount === 1 ? "" : "s"
        } answered.`,
    },
    { name: "robots", content: "noindex,follow" },
    ...siteMeta({ origin: `https://${BRAND_DOMAIN}` }),
  ];
};

export default function RequestDetail() {
  const { detail, navigation, viewer, justPosted } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submitting = useNavigation().state === "submitting";

  return (
    <>
      <SiteHeader browse={navigation} />
      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
          <Breadcrumbs
            items={[
              { label: "Home", to: "/" },
              { label: "Requests", to: "/requests" },
              { label: detail.title },
            ]}
          />

          {justPosted ? (
            <div
              role="status"
              className="mt-4 rounded-card border border-green/30 bg-green-soft px-4 py-3 text-sm text-ink-2"
            >
              <strong className="font-bold text-green">Your request is live.</strong> Save this link
              — it is where the answers appear. Shops in your area have been notified.
            </div>
          ) : null}

          <article className="mt-4 rounded-card border border-line bg-card p-5 shadow-card sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold tracking-[0.14em] text-green uppercase">
                  Buyer request · {detail.kind}
                </p>
                <h1 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
                  {detail.title}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                  {detail.cityName ? (
                    <span className="inline-flex items-center gap-1">
                      <MapPinIcon className="size-3.5" aria-hidden="true" />
                      {detail.cityName}
                    </span>
                  ) : null}
                  {detail.categoryName ? <span>{detail.categoryName}</span> : null}
                  <span>
                    posted <TimeAgo value={detail.createdAt} />
                  </span>
                  {detail.expiresAt ? (
                    <span>
                      expires{" "}
                      {detail.expiresAt.toLocaleDateString("en-NG", {
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                  ) : null}
                </div>
              </div>
              {detail.budgetMinor ? (
                <p className="tabular shrink-0 rounded-full bg-green-soft px-3 py-1.5 text-sm font-extrabold text-green">
                  up to {formatMoney(detail.budgetMinor, detail.currency)}
                </p>
              ) : null}
            </div>

            {detail.description ? (
              <p className="mt-4 text-sm leading-relaxed whitespace-pre-line text-ink-2">
                {detail.description}
              </p>
            ) : null}

            <p className="mt-4 rounded-card border border-dashed border-line bg-paper px-3 py-2 text-xs text-ink-muted">
              {detail.buyerName ? `${detail.buyerName} posted this. ` : ""}
              Replies go to them by email. {BRAND_NAME} does not take payment; agree the details in
              your own chat before money moves.
            </p>
          </article>

          <section id="answers" className="mt-6">
            <h2 className="font-display text-lg font-extrabold">
              {detail.responses.length === 0
                ? "No answers yet"
                : `${detail.responses.length} shop${
                    detail.responses.length === 1 ? "" : "s"
                  } answered`}
            </h2>

            {detail.responses.length > 0 ? (
              <ul className="mt-3 space-y-3">
                {detail.responses.map((response) => (
                  <li key={response.id} className="rounded-card border border-line bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <RouterLink
                        to={`/store/${response.storeSlug}`}
                        className="inline-flex items-center gap-2 font-display text-base font-extrabold hover:text-green"
                      >
                        <StoreIcon className="size-4 text-green" aria-hidden="true" />
                        {response.storeTitle}
                      </RouterLink>
                      <div className="flex items-center gap-2 text-xs text-ink-muted">
                        {response.storeVerified ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-green-soft px-2 py-0.5 font-bold text-green">
                            <ShieldIcon className="size-3" aria-hidden="true" />
                            Verified
                          </span>
                        ) : null}
                        <span>
                          <TimeAgo value={response.createdAt} />
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-sm whitespace-pre-line text-ink-2">
                      {response.message}
                    </p>
                    {response.priceMinor ? (
                      <p className="tabular mt-2 text-sm font-bold">
                        {formatMoney(response.priceMinor, detail.currency)}
                      </p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      <RouterLink
                        to={`/store/${response.storeSlug}`}
                        className="font-semibold text-green underline"
                      >
                        See the shop
                      </RouterLink>
                      <RouterLink
                        to={`/verify/${response.storeSlug}`}
                        className="text-ink-muted underline"
                      >
                        Trust record
                      </RouterLink>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-2">
                Shops nearby have been notified. Answers usually arrive the same day.
              </p>
            )}
          </section>

          {/* A vendor answers once. */}
          {viewer.signedIn && viewer.storeSlug && !viewer.myResponseId ? (
            <Form
              method="post"
              className="mt-6 rounded-card border border-line bg-card p-5 shadow-card"
            >
              <input type="hidden" name="intent" value="respond" />
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
                <ChatIcon className="size-4 text-green" aria-hidden="true" />
                Answer as {viewer.storeSlug}
              </h2>
              <p className="mt-1 text-xs text-ink-muted">
                Say what you have, the price and where you are. One answer per shop.
              </p>
              <label
                htmlFor="message"
                className="mt-3 block text-xs font-bold tracking-wide text-ink-2 uppercase"
              >
                Your answer
              </label>
              <textarea
                id="message"
                name="message"
                rows={4}
                minLength={10}
                maxLength={1200}
                required
                placeholder="I have it in white, sizes 40–45, ₦42,000. Pickup in Yaba or delivery ₦2,500."
                className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-sm outline-none focus:border-green"
              />
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div>
                  <label
                    htmlFor="price"
                    className="block text-xs font-bold tracking-wide text-ink-2 uppercase"
                  >
                    Price (₦, optional)
                  </label>
                  <input
                    id="price"
                    name="price"
                    inputMode="numeric"
                    placeholder="42000"
                    className="tabular mt-1.5 w-40 rounded-lg border border-line bg-paper px-3 py-2 text-sm outline-none focus:border-green"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="press inline-flex items-center gap-2 rounded-full bg-amber px-5 py-2.5 text-sm font-bold text-amber-ink shadow-card disabled:opacity-60"
                >
                  {submitting ? "Sending…" : "Send my answer"}
                </button>
              </div>
              {result?.error ? (
                <p role="alert" className="mt-3 text-sm text-red-700">
                  {result.error}
                </p>
              ) : null}
            </Form>
          ) : null}

          {viewer.signedIn && viewer.myResponseId ? (
            <p className="mt-6 flex items-center gap-2 rounded-card border border-green/30 bg-green-soft px-4 py-3 text-sm text-ink-2">
              <CheckIcon className="size-4 text-green" aria-hidden="true" />
              You answered this request. The buyer has been emailed.
            </p>
          ) : null}

          {!viewer.signedIn ? (
            <div className="mt-6 rounded-card border border-line bg-card p-5">
              <p className="text-sm text-ink-2">
                Have a shop? Sign in to answer this request — the buyer is notified by email and
                your reply appears here with your verified badge.
              </p>
              <RouterLink
                to={`/login?next=/requests/${detail.token}`}
                className="press mt-3 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-paper"
              >
                Sign in to answer
              </RouterLink>
            </div>
          ) : null}

          {/* The requester closes their own post by confirming their email. */}
          <details className="mt-8 rounded-card border border-line bg-paper p-4">
            <summary className="cursor-pointer text-sm font-semibold text-ink-2">
              Posted this? You can close it.
            </summary>
            <Form method="post" className="mt-3 flex flex-wrap items-end gap-3">
              <input type="hidden" name="intent" value="close" />
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="close-email"
                  className="block text-xs font-bold text-ink-2 uppercase"
                >
                  The email you used
                </label>
                <input
                  id="close-email"
                  name="email"
                  type="email"
                  required
                  className="mt-1 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink-2 hover:border-green/45 hover:text-green"
              >
                Close request
              </button>
            </Form>
            {result?.error ? <p className="mt-2 text-xs text-red-700">{result.error}</p> : null}
          </details>
        </div>
      </main>
      <SiteFooter browse={navigation} />
    </>
  );
}
