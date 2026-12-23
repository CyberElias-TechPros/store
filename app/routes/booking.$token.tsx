import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { BOOKING_LABELS, getBookingByToken } from "~/modules/bookings/service";
import { listNavigation } from "~/modules/storefront/navigation";
import type { BookingStatus } from "~/modules/bookings/service";
import { buildWaMeUrl } from "~/modules/enquiries/message";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { CopyButton } from "~/ui/components/CopyButton";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { CheckIcon, ClockIcon, ShieldIcon, WhatsAppIcon } from "~/ui/components/icons";

/**
 * `/booking/:token` — the buyer's side of a service request.
 *
 * The page answers the only three questions a person has after asking for a
 * time: did it go through, when is it, and what happens next. It is not an
 * appointment system and it does not take money — a booking is an enquiry with
 * a time attached, and the deposit (if the vendor wants one) still happens on
 * the vendor's own terms.
 *
 * The token is the credential: unguessable, only ever shared by the buyer's own
 * mail, and it opens exactly one booking.
 */
export async function loader({ params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const [booking, navigation] = await Promise.all([
    getBookingByToken(db, params.token ?? ""),
    listNavigation(db),
  ]);
  if (!booking) throw new Response("Booking not found", { status: 404, statusText: "Not Found" });
  return { booking, navigation, origin: `https://${BRAND_DOMAIN}` };
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData) return [{ title: `Booking not found — ${BRAND_NAME}` }];
  return [
    { title: `Your booking with ${loaderData.booking.storeTitle} — ${BRAND_NAME}` },
    // A buyer's slot is private. Never indexed, not even under its token.
    { name: "robots", content: "noindex,nofollow" },
    ...siteMeta({ origin: loaderData.origin }),
  ];
};

const STATUS_TONE: Record<BookingStatus, { chip: string; title: string; body: string }> = {
  requested: {
    chip: "bg-amber/15 text-ink",
    title: "Waiting for the shop to confirm",
    body: "They have your request. A reply comes by email and in your notifications — you do not have to reload this page.",
  },
  confirmed: {
    chip: "bg-green-soft text-green",
    title: "This time is yours",
    body: "The shop confirmed. Message them if anything changes — arriving late is a chat, not a form.",
  },
  declined: {
    chip: "bg-line text-ink-2",
    title: "The shop could not take this time",
    body: "Ask for another slot from their listing. Nothing was charged, because nothing is ever charged here.",
  },
  cancelled: {
    chip: "bg-line text-ink-2",
    title: "This booking was cancelled",
    body: "If that was a mistake, ask the shop for a new time — the first request stays in their records.",
  },
  completed: {
    chip: "bg-green-soft text-green",
    title: "Done",
    body: "This booking is closed. Ask the shop for a receipt if you need one for your records.",
  },
};

export default function BookingPage() {
  const { booking, navigation } = useLoaderData<typeof loader>();
  const tone = STATUS_TONE[booking.status];
  const when = booking.startsAt.toLocaleString("en-NG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
  const waHref = buildWaMeUrl(
    booking.storeWhatsappE164,
    `Hello ${booking.storeTitle} — about my booking on ${when}${
      booking.serviceName ? ` for ${booking.serviceName}` : ""
    }.`,
  );

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
          <Breadcrumbs
            items={[
              { label: "Home", to: "/" },
              { label: booking.storeTitle, to: `/store/${booking.storeSlug}` },
              { label: "Booking" },
            ]}
          />

          <article className="mt-4 overflow-hidden rounded-card border border-line bg-card shadow-card">
            <header className="border-b border-line px-5 py-5 sm:px-7">
              <p
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-extrabold tracking-[0.12em] uppercase ${tone.chip}`}
              >
                <ClockIcon className="size-3.5" aria-hidden="true" />
                {BOOKING_LABELS[booking.status]}
              </p>
              <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
                {tone.title}
              </h1>
              <p className="mt-1 text-sm text-ink-2">{tone.body}</p>
            </header>

            <div className="px-5 py-5 sm:px-7">
              <dl className="space-y-4">
                <div>
                  <dt className="text-[11px] font-extrabold tracking-[0.14em] text-ink-muted uppercase">
                    When
                  </dt>
                  <dd className="mt-1 font-display text-lg font-extrabold tracking-tight tabular">
                    {when}
                  </dd>
                  <dd className="text-xs text-ink-muted">West Africa Time (Lagos)</dd>
                </div>

                <div>
                  <dt className="text-[11px] font-extrabold tracking-[0.14em] text-ink-muted uppercase">
                    What
                  </dt>
                  <dd className="mt-1 text-sm font-bold">{booking.serviceName ?? "A service"}</dd>
                  <dd className="text-xs text-ink-muted">
                    with{" "}
                    <RouterLink
                      to={`/store/${booking.storeSlug}`}
                      className="font-bold text-green underline-offset-2 hover:underline"
                    >
                      {booking.storeTitle}
                    </RouterLink>
                  </dd>
                </div>

                <div>
                  <dt className="text-[11px] font-extrabold tracking-[0.14em] text-ink-muted uppercase">
                    Asked for by
                  </dt>
                  <dd className="mt-1 text-sm">
                    {booking.buyerName}
                    <span className="text-ink-muted"> · {booking.buyerPhone}</span>
                  </dd>
                  <dd className="text-xs text-ink-muted">
                    {booking.buyerEmail
                      ? `Updates go to ${booking.buyerEmail} — by email, never by SMS.`
                      : "No email was given, so replies arrive in the chat."}
                  </dd>
                </div>

                {booking.note ? (
                  <div>
                    <dt className="text-[11px] font-extrabold tracking-[0.14em] text-ink-muted uppercase">
                      Your note
                    </dt>
                    <dd className="mt-1 rounded-card border border-dashed border-line bg-paper px-3 py-2 text-sm text-ink-2">
                      “{booking.note}”
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                {waHref ? (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="press inline-flex items-center gap-2 rounded-full bg-wa px-4 py-2.5 text-sm font-bold text-wa-ink"
                  >
                    <WhatsAppIcon className="size-4" aria-hidden="true" />
                    Message the shop
                  </a>
                ) : null}
                <CopyButton
                  value={`${BRAND_DOMAIN}/booking/${booking.token}`}
                  className="press inline-flex items-center gap-2 rounded-full border border-line px-4 py-2.5 text-sm font-bold text-ink-2 hover:border-green/45"
                >
                  Copy this link
                </CopyButton>
              </div>
            </div>

            <footer className="border-t border-line bg-paper px-5 py-4 text-xs text-ink-muted sm:px-7">
              <p className="flex items-start gap-2">
                <ShieldIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {BRAND_NAME} carries the request, not the money. Any deposit is agreed and paid
                  directly with the shop, on their own terms. Keep this link — it is the only
                  reference you need.
                </span>
              </p>
              <p className="mt-2 flex items-center gap-1.5">
                <CheckIcon className="size-3.5" aria-hidden="true" />
                Reference {booking.token.slice(0, 10).toUpperCase()}
              </p>
            </footer>
          </article>
        </div>
      </main>
      <SiteFooter browse={navigation} />
    </>
  );
}
