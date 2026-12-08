import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_DOMAIN, BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import { formatListingPrice } from "~/modules/listings/kinds";
import {
  BUYER_STEPS,
  HOW_A_SALE_WORKS,
  PLATFORM_FAQ,
  STATUS_VS_STORE,
  VENDOR_STEPS,
  WHAT_BIZZ_DOES,
  WHAT_BIZZ_NEVER_DOES,
} from "~/modules/content/platform";
import { breadcrumbJsonLd, siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { listPublishedProducts } from "~/modules/storefront/service";
import { variantUrl } from "~/modules/products/images";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { PaymentNotice } from "~/ui/components/SafetyNotice";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import {
  ArrowRightIcon,
  ChatIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  EyeIcon,
  FlagIcon,
  GridIcon,
  ImageIcon,
  MapPinIcon,
  PackageIcon,
  SearchIcon,
  ShieldIcon,
  StoreIcon,
  TruckIcon,
  WalletIcon,
  WhatsAppIcon,
} from "~/ui/components/icons";

/**
 * `/how-it-works` — the full explanation of the platform.
 *
 * The homepage has five seconds to make its case, so it states the promise and
 * gets out of the way. This page is where the promise is unpacked: what the
 * product is, what happens when a buyer taps the button, what is deliberately
 * *not* built, and the questions a person asks before handing a marketplace
 * their WhatsApp number.
 *
 * The phone demo lives here rather than in the hero. It is a three-bubble story
 * that needs a paragraph of context on each side to mean anything, and in the
 * hero it competed with the value proposition for the same five seconds
 * (page-cro: one job per screen). It is still rendered from a real listing, so
 * the picture is never a promise the marketplace cannot keep.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const url = new URL(request.url);

  const [navigation, demo] = await Promise.all([
    listNavigation(db),
    // One listing is enough for the phone; a second query would be a second
    // round trip to D1 for a picture.
    listPublishedProducts(db, { limit: 1 }),
  ]);

  return {
    navigation,
    demo: demo[0] ?? null,
    canonical: `${url.origin}/how-it-works`,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }: { loaderData?: LoaderData }) => {
  if (!loaderData) return [{ title: `Page not found — ${BRAND_NAME}` }];
  const title = `How ${BRAND_NAME} works | ${BRAND_NAME}`;
  const description = `What ${BRAND_NAME} is, what happens when a buyer taps “Order on WhatsApp”, what we deliberately do not build, and the answers to the questions sellers ask first.`;
  return [
    ...siteMeta({ origin: new URL(loaderData.canonical).origin }),
    { title },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: loaderData.canonical },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: loaderData.canonical },
    // An explanation page is exactly what a doubtful buyer searches for, so it
    // is indexable — unlike the dashboard behind it.
    { name: "robots", content: "index,follow" },
  ];
};

export default function HowItWorks() {
  const { navigation, demo, canonical } = useLoaderData<LoaderData>();
  const origin = new URL(canonical).origin;

  return (
    <>
      <SiteHeader browse={navigation} />

      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: "How it works" }]} />

          {/* ── Opening ─────────────────────────────────────────── */}
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
            <div className="min-w-0 rounded-card border border-line bg-green-soft p-5 sm:p-9">
              <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.14em] text-green uppercase">
                <ChatIcon className="size-4" aria-hidden="true" />
                The whole platform, explained
              </p>
              <h1 className="mt-4 font-display text-3xl leading-tight font-extrabold tracking-tight sm:text-4xl">
                A permanent shop that ends in a WhatsApp chat.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-ink-2">
                {BRAND_NAME} gives every WhatsApp vendor a searchable store with its own address.
                You list an item once; buyers find it on Google or through your link, tap one
                button, and land in your chat with the item and the price already typed. Counts and
                sale prices are real, because a shelf nobody counted is a shop nobody trusts. There
                is no checkout — the sale finishes the way it always has.
              </p>

              <dl className="mt-7 grid grid-cols-1 gap-4 border-t border-line pt-6 sm:grid-cols-3">
                {[
                  { icon: WalletIcon, k: "Commission", v: "0% during launch" },
                  { icon: ClockIcon, k: "Time to a live shop", v: "Under a minute" },
                  { icon: ShieldIcon, k: "Buyer checkout", v: "None on Bizz" },
                ].map(({ icon: Icon, k, v }) => (
                  <div key={k}>
                    <dt className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.12em] text-ink-muted uppercase">
                      <Icon className="size-3.5" aria-hidden="true" />
                      {k}
                    </dt>
                    <dd className="tabular mt-1.5 font-display text-lg font-extrabold">{v}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-8 flex flex-wrap gap-3">
                {/* Amber for the action that changes your day; ink for the one
                    that only moves you sideways. Never the chat green — that
                    hue is reserved for "this opens a conversation". */}
                <RouterLink
                  to="/login"
                  reloadDocument
                  className="press inline-flex items-center gap-2 rounded-full bg-amber px-5 py-3 text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85"
                >
                  <StoreIcon className="size-4" aria-hidden="true" />
                  Open your store — free
                </RouterLink>
                <RouterLink
                  to="/"
                  className="press inline-flex items-center gap-2 rounded-full border border-line bg-paper px-5 py-3 text-sm font-semibold text-ink-2 transition-colors hover:border-green/45 hover:text-green"
                >
                  <GridIcon className="size-4" aria-hidden="true" />
                  Browse the market first
                </RouterLink>
              </div>
            </div>

            {/* ── The phone, moved out of the hero ──────────────── */}
            <aside aria-label="Illustrative WhatsApp enquiry" className="min-w-0">
              {demo ? (
                <div className="relative mx-auto w-full max-w-sm">
                  <div
                    className="absolute inset-x-0 -inset-y-6 rounded-[3rem] bg-linear-to-br from-wa/20 via-transparent to-amber/20 blur-2xl sm:-inset-6"
                    aria-hidden="true"
                  />
                  <div className="relative rounded-card border border-line bg-card p-3 shadow-card">
                    <div className="rounded-card border border-line bg-paper p-3 text-ink">
                      <div className="flex items-center gap-2 px-1.5 pt-1 pb-3">
                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink font-display text-[11px] font-extrabold text-wa">
                          {demo.storeTitle.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-bold">
                            {demo.storeTitle}
                          </span>
                          <span className="block truncate text-[10.5px] text-ink-muted">
                            {BRAND_DOMAIN}/store/{demo.storeSlug}
                          </span>
                        </span>
                        <WhatsAppIcon className="size-4 shrink-0 text-green" aria-hidden="true" />
                      </div>

                      <p className="mb-3 text-xs font-bold tracking-wide text-ink-muted uppercase">
                        Illustrative chat
                      </p>
                      <div className="space-y-2">
                        <p className="max-w-[85%] rounded-xl rounded-bl-sm bg-card px-3 py-2 text-[12px] leading-snug shadow-card">
                          Hi! Is the {demo.name} still available?
                        </p>
                        <p className="ml-auto max-w-[88%] rounded-xl rounded-br-sm bg-wa px-3 py-2 text-[12px] leading-snug text-wa-ink shadow-card">
                          Thanks for asking!{" "}
                          <span className="tabular font-bold">{formatListingPrice(demo)}</span> —
                          here&apos;s my store 🛍 {BRAND_DOMAIN}/store/{demo.storeSlug}
                        </p>
                        <p className="max-w-[70%] rounded-xl rounded-bl-sm bg-card px-3 py-2 text-[12px] leading-snug shadow-card">
                          Thanks. Can we confirm the details here?
                        </p>
                      </div>

                      {/* The shop card that link opens: the first real listing,
                          so the picture is never invented. */}
                      <div className="mt-3 overflow-hidden rounded-2xl bg-card shadow-card">
                        <div className="relative aspect-4/3 bg-paper-dim">
                          {demo.image ? (
                            <img
                              src={variantUrl(demo.image, "thumb")}
                              alt={demo.name}
                              width={320}
                              height={240}
                              className="size-full object-cover"
                            />
                          ) : (
                            <span className="grid size-full place-items-center text-ink-muted/45">
                              <ImageIcon className="size-8" aria-hidden="true" />
                            </span>
                          )}
                          <span className="sticker tabular absolute right-2.5 bottom-2.5 px-2 py-1 font-display text-[13px] font-extrabold">
                            {formatListingPrice(demo)}
                          </span>
                        </div>
                        <div className="p-3">
                          <p className="line-clamp-1 text-[12.5px] font-bold">{demo.name}</p>
                          <p className="mt-0.5 flex items-center gap-1 text-[10.5px] text-ink-2">
                            <MapPinIcon className="size-3" aria-hidden="true" />
                            {demo.storeTitle}
                            {demo.storeCity ? ` · ${demo.storeCity}` : ""}
                          </p>
                          <span className="mt-2 flex items-center justify-center gap-1.5 rounded-full rounded-br-sm bg-wa px-3 py-1.5 text-[11.5px] font-bold text-wa-ink">
                            <span
                              className="size-1.5 rounded-full bg-wa-ink/70"
                              aria-hidden="true"
                            />
                            Chat to buy
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="mt-4 max-w-sm text-center text-xs leading-relaxed text-ink-muted">
                    An example chat using a live listing, not a transcript or a promise of a reply.
                    Payment and delivery stay between you and the seller.
                  </p>
                </div>
              ) : (
                /* No listing means no honest picture. Say so and offer the way
                   onward rather than showing an empty phone frame. */
                <div className="rounded-card border border-dashed border-line bg-card/70 px-6 py-12 text-center">
                  <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-paper text-ink-muted">
                    <ChatIcon className="size-6" aria-hidden="true" />
                  </span>
                  <h2 className="mt-5 font-display text-xl font-bold">
                    The first listing is not up yet
                  </h2>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-muted">
                    This example uses a live listing. There is no listing to show here yet.
                  </p>
                  <RouterLink
                    to="/login"
                    reloadDocument
                    className="press mt-6 inline-flex items-center gap-2 rounded-full bg-amber px-5 py-2.5 text-sm font-bold text-amber-ink transition-colors hover:bg-amber/85"
                  >
                    Be the first — open your store
                  </RouterLink>
                </div>
              )}
            </aside>
          </div>

          {/* ── The problem ─────────────────────────────────────── */}
          <section aria-labelledby="the-problem" className="mt-16">
            <h2
              id="the-problem"
              className="font-market-display text-2xl font-normal tracking-tight sm:text-3xl"
            >
              WhatsApp Status is a shop that deletes itself
            </h2>
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                {
                  icon: ClockIcon,
                  title: "Everything expires at midnight",
                  body: "A Status is gone in 24 hours, so the same ten items get re-photographed and re-posted every morning, and yesterday's interested buyer has nothing to tap today.",
                },
                {
                  icon: EyeIcon,
                  title: "Only saved contacts see it",
                  body: "The people who would buy next are exactly the people who do not have your number yet. A Status cannot be found, shared or indexed.",
                },
                {
                  icon: SearchIcon,
                  title: "“Is it still available?” again",
                  body: "With no price and no stock state on the post, every reply starts the same way — and a seller answering twenty of those stops answering at all.",
                },
              ].map(({ icon: Icon, title, body }) => (
                <div key={title} className="rounded-card border border-line bg-card p-5">
                  <span className="grid size-9 place-items-center rounded-xl bg-amber-soft text-amber-note">
                    <Icon className="size-4.5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-display text-base font-bold">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-muted">{body}</p>
                </div>
              ))}
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="WhatsApp Status and Bizz store comparison"
              className="mt-8 overflow-x-auto rounded-card border border-line bg-card shadow-card"
            >
              <table className="w-full min-w-[34rem] border-collapse text-sm">
                <caption className="px-5 py-4 text-left text-xs font-extrabold tracking-[0.14em] text-ink-muted uppercase">
                  A Status against a store
                </caption>
                <thead>
                  <tr className="border-b border-line bg-paper text-left text-xs font-extrabold tracking-[0.1em] text-ink-muted uppercase">
                    <th scope="col" className="px-5 py-3">
                      &nbsp;
                    </th>
                    <th scope="col" className="px-5 py-3">
                      WhatsApp Status
                    </th>
                    <th scope="col" className="px-5 py-3">
                      A {BRAND_NAME} store
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {STATUS_VS_STORE.map(([label, status, store]) => (
                    <tr key={label} className="border-t border-line/70">
                      <th scope="row" className="px-5 py-3.5 text-left font-semibold">
                        {label}
                      </th>
                      <td className="px-5 py-3.5 text-ink-muted">{status}</td>
                      <td className="bg-green-soft/50 px-5 py-3.5 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckIcon className="size-4 shrink-0 text-green" aria-hidden="true" />
                          {store}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ── The mechanism ───────────────────────────────────── */}
          <section aria-labelledby="the-mechanism" className="mt-16">
            <h2
              id="the-mechanism"
              className="font-market-display text-2xl font-normal tracking-tight sm:text-3xl"
            >
              What actually happens when somebody taps the button
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted">
              Three moves, in the order they happen. Nothing here requires the buyer to create an
              account, and nothing requires the seller to be online.
            </p>
            <ol className="mt-7 grid gap-3 md:grid-cols-3">
              {HOW_A_SALE_WORKS.map((step, index) => (
                <li
                  key={step.title}
                  className="flex gap-4 rounded-card border border-line bg-card p-5"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink font-display text-sm font-bold text-wa">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-display text-base font-bold">{step.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* ── The boundaries ──────────────────────────────────── */}
          <section aria-labelledby="never-does" className="mt-16">
            <div className="rounded-card border border-line bg-paper-dim p-7 sm:p-9">
              <h2
                id="never-does"
                className="font-market-display text-2xl font-normal tracking-tight sm:text-3xl"
              >
                What {BRAND_NAME} deliberately does not do
              </h2>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted">
                A marketplace that asked for your WhatsApp number is asking for a lot, so the limits
                matter as much as the features. Each of these is a description of the code, not an
                intention.
              </p>
              <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-2">
                {WHAT_BIZZ_NEVER_DOES.map((item) => (
                  <div key={item.title} className="rounded-card border border-line bg-card p-5">
                    <h3 className="flex items-center gap-2 font-display text-base font-bold">
                      <CloseIcon className="size-4 shrink-0 text-clay-deep" aria-hidden="true" />
                      {item.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-2">{item.body}</p>
                  </div>
                ))}
              </div>

              <h3 className="mt-10 font-display text-xl font-extrabold">
                And what it does do instead
              </h3>
              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                {WHAT_BIZZ_DOES.map((item) => (
                  <div key={item.title} className="rounded-card border border-line bg-card p-5">
                    <h4 className="flex items-center gap-2 font-display text-base font-bold">
                      <CheckIcon className="size-4 shrink-0 text-green" aria-hidden="true" />
                      {item.title}
                    </h4>
                    <p className="mt-2 text-sm leading-relaxed text-ink-2">{item.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ── The two to-do lists ─────────────────────────────── */}
          <section
            aria-labelledby="seller-steps"
            className="mt-14 grid grid-cols-1 gap-4 lg:grid-cols-2"
          >
            <div className="rounded-card border border-line bg-card p-5 sm:p-7">
              {/* The eyebrow is a label, not a heading: one h2 per column, so the
                  outline reads "Three steps, no capital" then "No account, no
                  app" rather than two uppercase fragments. */}
              <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.14em] text-green uppercase">
                <StoreIcon className="size-4" aria-hidden="true" />
                For sellers
              </p>
              <h2
                id="seller-steps"
                className="mt-3 font-market-display text-2xl font-normal tracking-tight sm:text-3xl"
              >
                Three steps, no capital
              </h2>
              <ol className="mt-6 space-y-5">
                {VENDOR_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink font-display text-sm font-bold text-wa">
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="font-semibold">{step.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-ink-muted">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <RouterLink
                to="/login"
                reloadDocument
                className="press mt-7 inline-flex items-center gap-2 rounded-full bg-amber px-5 py-3 text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85"
              >
                Start with your WhatsApp number
                <ArrowRightIcon className="size-4" aria-hidden="true" />
              </RouterLink>
            </div>

            <div className="rounded-card border border-line bg-card p-5 sm:p-7">
              <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.14em] text-green uppercase">
                <GridIcon className="size-4" aria-hidden="true" />
                For buyers
              </p>
              <h2 className="mt-3 font-market-display text-2xl font-normal tracking-tight sm:text-3xl">
                No account, no app
              </h2>
              <ol className="mt-6 space-y-5">
                {BUYER_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full border border-green/30 bg-green-soft font-display text-sm font-bold text-green">
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="font-semibold">{step.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-ink-muted">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <RouterLink
                to="/search"
                className="press mt-7 inline-flex items-center gap-2 rounded-full border border-line bg-card px-5 py-3 text-sm font-semibold text-ink-2 transition-colors hover:border-green/45 hover:text-green"
              >
                <SearchIcon className="size-4" aria-hidden="true" />
                Search the market
              </RouterLink>
            </div>
          </section>

          {/* ── Safety ──────────────────────────────────────────── */}
          <section aria-labelledby="safety" className="mt-16">
            <div className="rounded-card border border-line bg-card p-7 sm:p-9">
              <h2
                id="safety"
                className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tight sm:text-3xl"
              >
                <ShieldIcon className="size-5 shrink-0 text-green" aria-hidden="true" />
                When something is wrong
              </h2>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-2">
                Strangers messaging strangers needs a rulebook and a person reading it. Every
                listing carries a report link; reports are reviewed by a human, not only by a
                filter.
              </p>
              <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  {
                    icon: FlagIcon,
                    label: "Report a listing",
                    body: "From any product page. A report commits us to a first human look within 24 hours.",
                    to: "/merchant-rules",
                    cta: "Read the merchant rules",
                  },
                  {
                    icon: PackageIcon,
                    label: "What cannot be sold",
                    body: "Weapons, drugs, stolen and counterfeit goods, live animals, unlicensed medicines.",
                    to: "/prohibited-items",
                    cta: "Read the prohibited list",
                  },
                  {
                    icon: TruckIcon,
                    label: "Delivery and payment",
                    body: "Agreed between you and the seller in chat. Inspect before you pay where you can.",
                    to: "/terms",
                    cta: "Read the terms",
                  },
                  {
                    icon: ShieldIcon,
                    label: "Your data",
                    body: "Listed field by field, with your rights under the Nigeria Data Protection Act 2023.",
                    to: "/privacy",
                    cta: "Read the privacy policy",
                  },
                ].map(({ icon: Icon, label, body, to, cta }) => (
                  <li key={label} className="rounded-card border border-line bg-paper p-5">
                    <h3 className="flex items-center gap-2 font-display text-base font-bold">
                      <Icon className="size-4 shrink-0 text-clay-deep" aria-hidden="true" />
                      {label}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-2">{body}</p>
                    <RouterLink
                      to={to}
                      className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-green underline-offset-4 hover:underline"
                    >
                      {cta}
                      <ArrowRightIcon className="size-3.5" aria-hidden="true" />
                    </RouterLink>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* ── Paying safely ───────────────────────────────────── */}
          <section
            aria-labelledby="paying-safely"
            className="mt-14 rounded-card border border-line bg-green-soft p-5 sm:p-7"
          >
            <h2
              id="paying-safely"
              className="font-market-display text-2xl font-normal tracking-tight sm:text-3xl"
            >
              The money stays between you and the seller
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-2">
              This page explains what the platform does; this box explains what it deliberately does
              not do with your money, and how to behave because of that. It is the same box that
              sits under every “Order on WhatsApp” button on the site.
            </p>
            <PaymentNotice className="mt-5 max-w-2xl" />
            <RouterLink
              to="/buyer-safety"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-green underline-offset-4 hover:underline"
            >
              Read the full buying-safely guide
              <ArrowRightIcon className="size-3.5" aria-hidden="true" />
            </RouterLink>
          </section>

          {/* ── FAQ ─────────────────────────────────────────────── */}
          <section aria-labelledby="faq" className="mt-16">
            <h2
              id="faq"
              className="font-market-display text-2xl font-normal tracking-tight sm:text-3xl"
            >
              The questions sellers ask first
            </h2>
            {/* Native <details>: opens with JavaScript disabled, and is operable
                by keyboard and screen reader without one line of script. */}
            <div className="mt-6 divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
              {PLATFORM_FAQ.map((item) => (
                <details key={item.question} className="group px-5 py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                    {item.question}
                    <span
                      className="grid size-6 shrink-0 place-items-center rounded-full border border-line text-ink-muted transition-transform group-open:rotate-45"
                      aria-hidden="true"
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-2">{item.answer}</p>
                  {item.link ? (
                    <RouterLink
                      to={item.link.to}
                      className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-green underline-offset-4 hover:underline"
                    >
                      {item.link.label}
                      <ArrowRightIcon className="size-3.5" aria-hidden="true" />
                    </RouterLink>
                  ) : null}
                </details>
              ))}
            </div>
          </section>

          {/* ── Closing ─────────────────────────────────────────── */}
          <section aria-labelledby="start" className="mt-16">
            <div className="relative overflow-hidden rounded-card bg-ink px-7 py-12 text-paper sm:px-10">
              <div
                className="glow-wa absolute -top-32 -right-24 size-[26rem] rounded-full opacity-20 blur-3xl"
                aria-hidden="true"
              />
              <div className="relative max-w-2xl">
                <h2
                  id="start"
                  className="font-display text-2xl leading-tight font-extrabold tracking-tight sm:text-3xl"
                >
                  One link replaces twenty Status images.
                </h2>
                <p className="mt-4 text-base leading-relaxed text-paper/75">
                  Open a store with the WhatsApp number you already answer. It is free during
                  launch, it takes under a minute, and you can delete the account and every listing
                  from your settings at any time.
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                  <RouterLink
                    to="/login"
                    reloadDocument
                    className="press inline-flex items-center gap-2 rounded-full bg-amber px-5 py-3 text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85"
                  >
                    <StoreIcon className="size-4" aria-hidden="true" />
                    Open your store — free
                  </RouterLink>
                  <RouterLink
                    to="/"
                    className="press inline-flex items-center gap-2 rounded-full border border-paper/25 px-5 py-3 text-sm font-bold text-paper transition-colors hover:border-wa hover:text-wa"
                  >
                    Browse the market
                  </RouterLink>
                </div>
                <p className="mt-6 text-sm text-paper/70">
                  Still unsure? Email{" "}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="font-semibold text-wa underline-offset-4 hover:underline"
                  >
                    {SUPPORT_EMAIL}
                  </a>{" "}
                  and a person answers — {BRAND_DOMAIN}/store/you is what you get at the end.
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>

      <div className="market-color-mode">
        <SiteFooter browse={navigation} />
      </div>

      <script
        type="application/ld+json"
        // The visible trail above and this markup carry the same items in the
        // same order — Google asks for structured data that mirrors the page.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            breadcrumbJsonLd([
              [BRAND_NAME, `${origin}/`],
              ["How it works", `${origin}/how-it-works`],
            ]),
          ),
        }}
      />
    </>
  );
}
