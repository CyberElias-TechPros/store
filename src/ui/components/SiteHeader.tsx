import { Form, Link as RouterLink, useLocation } from "react-router";
import type { Navigation } from "~/modules/storefront/navigation";
import { BRAND_NAME } from "~/lib/brand";
import { POLICY_INDEX } from "~/modules/content/policy-index";
import { cx } from "~/ui/cx";
import { TrademarkNotice } from "./SafetyNotice";
import { PLATFORM_NOT_A_PARTY } from "~/modules/content/safety";
import { SearchIcon, StoreIcon } from "./icons";

/**
 * Shared chrome for every public page — Market OS.
 *
 * The bar is ink, the rails are paper. That inversion is the whole storefront
 * hierarchy in two colours: the dark strip is the shop's own furniture (brand,
 * search, "open your store"), and everything light below it is the market —
 * shelves, sellers, stickers. A shopper learns it on the first page and never
 * has to relearn it.
 *
 * The field names and accessible labels here are a contract, not styling:
 * `name="q"`, `aria-label="Search products"` and a submit button whose text is
 * "Search" are what the Playwright specs and the smoke scripts look for. The
 * browse row must keep `aria-label="Browse categories"` and the footer
 * `aria-label="Browse"`, because `scripts/launch-bash.sh` §18 pins them as the
 * proof that no deep page is a dead end. Restyle freely, rename never.
 */
export function SearchForm({
  initialQuery,
  initialCity,
  cities,
  autoFocus,
  size = "small",
  action = "/",
  tone = "light",
}: {
  initialQuery?: string;
  initialCity?: string;
  cities?: Array<{ city: string; count: number }>;
  autoFocus?: boolean;
  size?: "small" | "large";
  /** Where the query submits — category pages keep their own scope. */
  action?: string;
  /** `dark` renders the submit button in wa-green on an ink bar (the header);
   *  `light` keeps the ink button for paper sections. The input is white in
   *  both, because a search field that blends into its background is a field
   *  nobody finds. */
  tone?: "light" | "dark";
}) {
  const large = size === "large";
  const dark = tone === "dark";
  const hasCities = Boolean(cities && cities.length > 0);

  const input = (
    <div className="relative min-w-0 flex-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-muted" />
      <input
        type="search"
        name="q"
        defaultValue={initialQuery ?? ""}
        placeholder="Search handbags, phones, shoes…"
        aria-label="Search products"
        autoFocus={autoFocus}
        className={cx(
          "w-full rounded-full border border-line bg-card pr-4 text-ink outline-none",
          "transition-colors placeholder:text-ink-muted focus:border-green",
          dark && "focus:border-wa",
          large ? "min-h-13 py-3.5 pl-11 text-base" : "min-h-11 py-2.5 pl-10 text-sm",
        )}
      />
    </div>
  );

  // One row at every width: a search box whose button sits on its own line
  // reads as two controls. Below `sm` the small (header) variant shows the
  // icon alone, but the label stays in the accessible name — the specs and
  // screen readers both find the button by its text.
  const submit = (
    <button
      type="submit"
      className={cx(
        "press inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-bold",
        "transition-colors",
        /* A control, not a chat: on ink the button is paper, on paper it
           is ink. The reserved green only ever means "opens a chat". */
        dark ? "bg-paper text-ink hover:bg-paper/85" : "bg-ink text-paper hover:bg-ink-2",
        large ? "min-h-13 px-6 py-3.5 text-base" : "min-h-11 px-3.5 py-2.5 text-sm sm:px-5",
      )}
    >
      <SearchIcon className="size-4" aria-hidden="true" />
      <span className={large ? undefined : "sr-only sm:not-sr-only"}>Search</span>
    </button>
  );

  if (!hasCities) {
    return (
      <Form method="get" action={action} className="w-full">
        <div className="flex gap-2">
          {input}
          {submit}
        </div>
      </Form>
    );
  }

  // With a city filter the phone layout is two rows — the field, then the
  // select and the button sharing a line — and `sm:contents` dissolves the
  // second row into the single desktop row without duplicating markup.
  return (
    <Form method="get" action={action} className="w-full">
      <div className="flex flex-col gap-2 sm:flex-row">
        {input}
        <div className="flex min-w-0 gap-2 sm:contents">
          <select
            name="city"
            defaultValue={initialCity ?? ""}
            aria-label="Filter by city"
            className={cx(
              "min-w-0 flex-1 rounded-full border border-line bg-card px-4 text-ink outline-none sm:flex-none",
              "transition-colors focus:border-green",
              large ? "min-h-13 py-3.5 text-base" : "min-h-11 py-2.5 text-sm",
            )}
          >
            <option value="">All cities</option>
            {cities?.map((c) => (
              <option key={c.city} value={c.city}>
                {c.city}
              </option>
            ))}
          </select>
          {submit}
        </div>
      </div>
    </Form>
  );
}

/**
 * The brand lockup: bag, wordmark, spark and swoosh — one raster, two inks.
 *
 * scripts/make-logo.py derives both variants from brand/bizz-logo-master.png at
 * a fixed 96 px height: the navy wordmark for paper surfaces, and the same
 * lockup with the navy recoloured to paper for ink surfaces. `tone` names the
 * surface it sits on, as it always has — the header, the footer and the sign-in
 * page are ink; the error page is paper.
 *
 * The width/height attributes are the intrinsic size the script saves (it
 * prints them on every run); they let the browser reserve the box before the
 * fetch, so the header never shifts. If the script prints a different pair,
 * update them here.
 */
export function Wordmark({ tone = "dark" }: { tone?: "light" | "dark" }) {
  return (
    <img
      src={tone === "dark" ? "/logo-lockup-light.png" : "/logo-lockup.png"}
      width={237}
      height={96}
      alt={BRAND_NAME}
      className="h-9 w-auto shrink-0"
    />
  );
}

export function SiteHeader({
  initialQuery,
  hideSearch,
  browse,
}: {
  initialQuery?: string;
  /** The homepage renders its own larger search form. */
  hideSearch?: boolean;
  /** Category shortcuts, fetched by the route loader (see
   *  `listNavigation`). Type-only import keeps this component free of data
   *  code; pages whose loaders must not touch the db simply omit it. */
  browse?: Navigation | null;
}) {
  // The rail marks where the shopper already is. Derived from the URL rather
  // than passed down: a route that forgets the prop would otherwise render a
  // rail that silently disagrees with the page underneath it.
  const { pathname } = useLocation();
  const activeCategory = pathname.startsWith("/category/")
    ? decodeURIComponent(pathname.slice("/category/".length).split("/")[0] ?? "")
    : null;
  const activeCity = pathname.startsWith("/city/")
    ? decodeURIComponent(pathname.slice("/city/".length).split("/")[0] ?? "")
    : null;
  const cities = browse?.cities.slice(0, 4) ?? [];

  return (
    /* Sticky from `sm` up. On a phone the bar plus the search row is a third
       of the screen; pinning it would leave the shelves a slot to scroll in,
       so there it scrolls away like any other row and the page keeps its
       whole viewport. */
    <header className="z-40 border-b border-ink/25 bg-ink text-paper shadow-card sm:sticky sm:top-0">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap sm:px-6 sm:py-3">
        <RouterLink
          to="/"
          className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-wa"
        >
          <Wordmark tone="dark" />
        </RouterLink>

        {hideSearch ? (
          <span className="flex-1" />
        ) : (
          <div className="order-3 w-full min-w-0 sm:order-none sm:flex-1">
            <SearchForm initialQuery={initialQuery} tone="dark" />
          </div>
        )}

        {/* The explainer sits next to the sign-up CTA because the person who
            needs it is the person hesitating in front of that CTA. Hidden below
            `sm` so a phone keeps one action in the bar — the footer and the
            homepage both carry it there. */}
        <RouterLink
          to="/how-it-works"
          className="ml-auto hidden shrink-0 items-center rounded-lg px-2 py-2.5 text-sm font-semibold text-paper/75 underline-offset-4 transition-colors hover:text-wa hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-wa sm:inline-flex"
        >
          How it works
        </RouterLink>

        {/* Amber, not wa-green: this button navigates to a sign-in form, and the
            reserved green may only ever mean "this opens a chat". The label is
            the promise the product actually keeps — free, and no commission. */}
        <RouterLink
          to="/login"
          className="press ml-auto inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-amber px-4 py-2.5 text-sm font-bold text-amber-ink shadow-card transition-colors hover:bg-amber/85 sm:ml-0"
        >
          <StoreIcon className="size-4" aria-hidden="true" />
          Open your store
        </RouterLink>
      </div>

      {/* Site-wide browse row: before this, categories and cities were only
          reachable from homepage sections, so a shopper on any deep page had
          no way sideways except the back button. Horizontally scrollable on
          narrow screens instead of a hamburger: ten links fit in a swipe.

          Counts are shown because a rail that cannot say how much is behind a
          link is a rail that hides the thin shelves — and `listNavigation`
          already computed the number, so this costs no query. */}
      {browse && browse.categories.length > 0 ? (
        <nav aria-label="Browse categories" className="border-t border-paper/12 bg-paper">
          <ul className="no-scrollbar mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto px-4 py-2 sm:px-6">
            {browse.categories.map((c) => {
              const on = c.slug === activeCategory;
              return (
                <li key={c.slug} className="shrink-0">
                  <RouterLink
                    to={`/category/${c.slug}`}
                    aria-current={on ? "page" : undefined}
                    className={cx(
                      "inline-flex min-h-9 items-baseline gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold underline-offset-4 transition-colors",
                      on
                        ? "border-green bg-green-soft text-green"
                        : "border-line bg-card text-ink-2 hover:border-green/45 hover:text-green",
                    )}
                  >
                    {c.name}
                    <span
                      className={cx(
                        "tabular text-[11px] font-bold",
                        on ? "text-green" : "text-ink-muted",
                      )}
                    >
                      {c.productCount}
                    </span>
                  </RouterLink>
                </li>
              );
            })}

            {/* Cities ride the same rail: "near me" is the other way a shopper
                narrows a market, and giving it a second row would push the
                shelves below the fold on a phone. */}
            {cities.length > 0 ? (
              <>
                <li aria-hidden="true" className="shrink-0 self-stretch border-l border-line" />
                {cities.map((c) => {
                  const on = c.slug === activeCity;
                  return (
                    <li key={c.slug} className="shrink-0">
                      <RouterLink
                        to={`/city/${c.slug}`}
                        aria-current={on ? "page" : undefined}
                        className={cx(
                          "inline-flex min-h-9 items-baseline gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold underline-offset-4 transition-colors",
                          on
                            ? "border-green bg-green-soft text-green"
                            : "border-line bg-paper-dim/70 text-ink-2 hover:border-green/45 hover:text-green",
                        )}
                      >
                        {c.city}
                        <span
                          className={cx(
                            "tabular text-[11px] font-bold",
                            on ? "text-green" : "text-ink-muted",
                          )}
                        >
                          {c.storeCount}
                        </span>
                      </RouterLink>
                    </li>
                  );
                })}
              </>
            ) : null}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}

export function SiteFooter({ browse }: { browse?: Navigation | null }) {
  return (
    <footer className="mt-16 bg-ink text-paper">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        {/* Two columns from `sm`, four from `lg`: four flex columns side by
            side used to share 640px and wrap mid-word. */}
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto] lg:gap-12">
          <div className="max-w-sm min-w-0">
            <Wordmark tone="dark" />
            <p className="mt-4 text-sm leading-relaxed text-paper/70">
              A permanent, searchable home for what you sell. Post it once, share one link, and
              close the sale in the WhatsApp chat you already have.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-paper/70">
              <span className="font-display text-base font-extrabold text-wa">0%</span> commission
              during launch — we never touch the money. You agree payment and delivery in your own
              chat.
            </p>
          </div>

          {browse && (browse.categories.length > 0 || browse.cities.length > 0) ? (
            <nav aria-label="Browse" className="grid min-w-0 grid-cols-2 gap-6 sm:gap-10">
              {browse.categories.length > 0 ? (
                <div>
                  <p className="text-xs font-extrabold tracking-[0.14em] text-paper/55 uppercase">
                    Categories
                  </p>
                  <ul className="mt-3 space-y-1.5">
                    {browse.categories.map((c) => (
                      <li key={c.slug}>
                        <RouterLink
                          to={`/category/${c.slug}`}
                          className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
                        >
                          {c.name}
                        </RouterLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {browse.cities.length > 0 ? (
                <div>
                  <p className="text-xs font-extrabold tracking-[0.14em] text-paper/55 uppercase">
                    Cities
                  </p>
                  <ul className="mt-3 space-y-1.5">
                    {browse.cities.map((c) => (
                      <li key={c.slug}>
                        <RouterLink
                          to={`/city/${c.slug}`}
                          className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
                        >
                          {c.city}
                        </RouterLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </nav>
          ) : null}

          {/* What the product is, and who to write to. A footer that only lists
              legal documents tells a visitor the site is a contract, not a
              shop; and a support address that exists only inside a policy PDF
              is an address nobody will find when they need it. */}
          <nav aria-label="About" className="flex min-w-0 flex-col gap-2">
            <p className="text-xs font-extrabold tracking-[0.14em] text-paper/55 uppercase">
              About
            </p>
            <RouterLink
              to="/how-it-works"
              className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
            >
              How it works
            </RouterLink>
            <RouterLink
              to="/search"
              className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
            >
              Browse the market
            </RouterLink>
            <RouterLink
              to="/login"
              className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
            >
              Open your store
            </RouterLink>
          </nav>

          {/* A marketplace asking strangers to message each other has to be able
              to point at its rules from every page, so these live in the footer
              rather than on a page nobody navigates to. */}
          <nav aria-label="Policies" className="flex min-w-0 flex-col gap-2">
            <p className="text-xs font-extrabold tracking-[0.14em] text-paper/55 uppercase">
              Policies
            </p>
            {POLICY_INDEX.map((policy) => (
              <RouterLink
                key={policy.slug}
                to={policy.path}
                className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
              >
                {policy.shortTitle}
              </RouterLink>
            ))}
          </nav>
        </div>

        <div className="mt-10 space-y-2 border-t border-paper/15 pt-6 text-center">
          {/* Every page, because the misunderstanding this prevents — "the site
              took my money and vanished" — can start from any page. */}
          <p className="mx-auto max-w-3xl text-xs leading-relaxed text-paper/60">
            {PLATFORM_NOT_A_PARTY}
          </p>
          <TrademarkNotice tone="dark" className="mx-auto max-w-3xl" />
          <p className="text-xs text-paper/60">
            {BRAND_NAME} · merchants publish once · customers enquire on WhatsApp
          </p>
        </div>
      </div>
    </footer>
  );
}
