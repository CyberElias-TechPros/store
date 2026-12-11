import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { formatMoney } from "~/lib/domain/money";
import { siteMeta } from "~/modules/seo/meta";
import { listNavigation } from "~/modules/storefront/navigation";
import { listOpenRequests } from "~/modules/requests/service";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { EmptyState } from "~/ui/components/EmptyState";
import { TimeAgo } from "~/ui/components/TimeAgo";
import { MapPinIcon, SearchIcon, StoreIcon, ChatIcon } from "~/ui/components/icons";

/**
 * `/requests` — the reverse marketplace.
 *
 * A catalogue answers "what do these shops have?". This page answers the
 * question Nigerian shoppers actually start with: "who has this?" A request is
 * public, dated and expires, so it reads as a live board rather than an archive.
 *
 * The board is indexable on purpose — it is one of the few pages on a
 * marketplace that produces genuinely unique long-tail text ("size 42 white
 * sneakers in Surulere") — but contact details never appear here, only on the
 * tokenised detail page.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const url = new URL(request.url);
  const cityParam = Number.parseInt(url.searchParams.get("city") ?? "", 10);

  const [items, navigation] = await Promise.all([
    listOpenRequests(db, {
      cityId: Number.isFinite(cityParam) ? cityParam : undefined,
      limit: 50,
    }),
    listNavigation(db),
  ]);

  return {
    items,
    navigation,
    cities: navigation.cities.filter((city) => typeof city.cityId === "number").slice(0, 12),
    selectedCity: Number.isFinite(cityParam) ? cityParam : null,
    canonical: `${url.origin}/requests`,
  };
}

type LoaderData = Awaited<ReturnType<typeof loader>>;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  const origin = `https://${BRAND_DOMAIN}`;
  return [
    { title: `Requests — buyers looking for something | ${BRAND_NAME}` },
    {
      name: "description",
      content:
        "Buyers post what they are looking for and Nigerian shops answer. Ask for a size, a budget, a city or a deadline.",
    },
    {
      tagName: "link",
      rel: "canonical",
      href: loaderData?.canonical ?? `${origin}/requests`,
    },
    ...siteMeta({ origin }),
  ];
};

export default function RequestsBoard() {
  const { items, navigation, cities, selectedCity } = useLoaderData<LoaderData>();

  return (
    <>
      <SiteHeader browse={navigation} />
      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
          <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: "Requests" }]} />

          <section className="mt-4 rounded-card border border-line bg-green-soft p-5 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="min-w-0 max-w-2xl">
                <p className="flex items-center gap-2 text-xs font-extrabold tracking-[0.14em] text-green uppercase">
                  <SearchIcon className="size-4" aria-hidden="true" />
                  The other side of the market
                </p>
                <h1 className="mt-2.5 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
                  Can&apos;t find it? Ask for it.
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-ink-2 sm:text-base">
                  Say what you need — a size, a colour, a budget, the area you are in. Shops in that
                  city see your request and answer; you get the replies by email and on your own
                  link. No account needed.
                </p>
              </div>
              <RouterLink
                to="/requests/new"
                className="press inline-flex shrink-0 items-center gap-2 rounded-full bg-amber px-5 py-3 text-sm font-bold text-amber-ink shadow-card"
              >
                <ChatIcon className="size-4" aria-hidden="true" />
                Post a request
              </RouterLink>
            </div>
          </section>

          {cities.length > 0 ? (
            <nav aria-label="Filter by city" className="mt-5 flex flex-wrap gap-2">
              <RouterLink
                to="/requests"
                className={`rounded-full border px-3 py-1.5 text-xs font-bold ${
                  selectedCity === null
                    ? "border-green bg-green-soft text-green"
                    : "border-line text-ink-2 hover:border-green/45"
                }`}
              >
                Everywhere
              </RouterLink>
              {cities.map((city) => (
                <RouterLink
                  key={city.cityId ?? city.city}
                  to={`/requests?city=${city.cityId ?? ""}`}
                  className={`rounded-full border px-3 py-1.5 text-xs font-bold ${
                    selectedCity === city.cityId
                      ? "border-green bg-green-soft text-green"
                      : "border-line text-ink-2 hover:border-green/45"
                  }`}
                >
                  {city.city}
                </RouterLink>
              ))}
            </nav>
          ) : null}

          <section className="mt-6">
            {items.length === 0 ? (
              <EmptyState
                title="No open requests right now"
                description="Be the first to ask. A clear request — item, size, budget, area — gets answers the same day."
                action={
                  <RouterLink
                    to="/requests/new"
                    className="press inline-flex items-center gap-2 rounded-full bg-amber px-5 py-2.5 text-sm font-bold text-amber-ink"
                  >
                    Post a request
                  </RouterLink>
                }
                icon={<SearchIcon className="size-6" />}
              />
            ) : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {items.map((item) => (
                  <li key={item.id}>
                    <RouterLink
                      to={`/requests/${item.token}`}
                      className="block h-full rounded-card border border-line bg-card p-4 shadow-card transition-colors hover:border-green/45"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h2 className="font-display text-base leading-snug font-extrabold">
                          {item.title}
                        </h2>
                        <span className="shrink-0 rounded-full bg-paper-dim px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-ink-2 uppercase">
                          {item.kind}
                        </span>
                      </div>
                      {item.description ? (
                        <p className="mt-1.5 line-clamp-2 text-sm text-ink-2">{item.description}</p>
                      ) : null}
                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                        {item.cityName ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPinIcon className="size-3.5" aria-hidden="true" />
                            {item.cityName}
                          </span>
                        ) : null}
                        {item.budgetMinor ? (
                          <span className="tabular font-semibold text-ink-2">
                            up to {formatMoney(item.budgetMinor, item.currency)}
                          </span>
                        ) : null}
                        <span>
                          <TimeAgo value={item.createdAt} />
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <StoreIcon className="size-3.5" aria-hidden="true" />
                          {item.responsesCount} {item.responsesCount === 1 ? "reply" : "replies"}
                        </span>
                      </div>
                    </RouterLink>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="mt-8 text-center text-xs text-ink-muted">
            Requests expire after two weeks. Shops answer inside {BRAND_NAME}; a request never
            publishes anyone&apos;s phone number or email.
          </p>
        </div>
      </main>
      <SiteFooter browse={navigation} />
    </>
  );
}
