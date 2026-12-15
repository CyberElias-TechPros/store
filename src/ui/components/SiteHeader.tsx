import { Form, Link as RouterLink } from "react-router";
import type { Navigation } from "~/modules/storefront/navigation";
import { BRAND_NAME } from "~/lib/brand";
import { POLICY_INDEX } from "~/modules/content/policy-index";
import { cx } from "~/ui/cx";
import { groupCategories } from "~/modules/listings/kinds";
import { TrademarkNotice } from "./SafetyNotice";
import { PLATFORM_NOT_A_PARTY } from "~/modules/content/safety";
import { SearchIcon, StoreIcon } from "./icons";
import { CompanyLine } from "./CompanyLine";
import { LanguageCurrencySelector } from "./LanguageCurrencySelector";

/** Shared public search. Keep the accessible name and URL query keys stable. */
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
  /** `dark` renders a paper-coloured submit button on an inverse surface;
   *  `light` keeps the ink button for paper sections. */
  tone?: "light" | "dark";
}) {
  const large = size === "large";
  const dark = tone === "dark";
  const hasCities = Boolean(cities && cities.length > 0);

  const input = (
    <div className="relative min-w-0 flex-1">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-muted"
      />
      <input
        type="search"
        name="q"
        defaultValue={initialQuery ?? ""}
        placeholder="Search products, services and more…"
        aria-label="Search products"
        autoFocus={autoFocus}
        className={cx(
          "w-full rounded-full border border-line bg-card pr-4 text-ink outline-none",
          "transition-colors placeholder:text-ink-muted focus:border-green focus-visible:outline-2",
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
              "min-w-0 flex-1 rounded-full border border-line bg-card px-4 text-ink outline-none sm:max-w-[38%] sm:flex-none",
              "transition-colors focus:border-green focus-visible:outline-2",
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
 * surface it sits on. The public header follows the system color scheme; footer
 * and sign-in are fixed inverse surfaces.
 *
 * The width/height attributes are the intrinsic size the script saves (it
 * prints them on every run); they let the browser reserve the box before the
 * fetch, so the header never shifts. If the script prints a different pair,
 * update them here.
 */
export function Wordmark({ tone = "dark" }: { tone?: "light" | "dark" | "system" }) {
  const image = (
    <img
      src={tone === "dark" ? "/logo-lockup-light.png" : "/logo-lockup.png"}
      width={237}
      height={96}
      alt={BRAND_NAME}
      className="h-9 w-auto shrink-0"
    />
  );
  return tone === "system" ? (
    <picture>
      <source media="(prefers-color-scheme: dark)" srcSet="/logo-lockup-light.png" />
      {image}
    </picture>
  ) : (
    image
  );
}

export function SiteHeader({
  initialQuery,
  hideSearch,
}: {
  initialQuery?: string;
  /** The homepage renders its own larger search form. */
  hideSearch?: boolean;
  /**
   * Accepted for compatibility with every route loader that already fetches
   * `listNavigation`; the header no longer renders a browse rail. Sideways
   * navigation lives in the footer's browse columns, the category page's own
   * rail and the homepage's market sections — the strip under the bar cost a
   * third of a phone screen on every page for links the footer already had.
   */
  browse?: Navigation | null;
}) {
  return (
    /* Sticky from `sm` up. On a phone the bar plus the search row is a third
       of the screen; pinning it would leave the shelves a slot to scroll in,
       so there it scrolls away like any other row and the page keeps its
       whole viewport. */
    <header className="market-color-mode z-40 border-b border-line bg-card text-ink sm:sticky sm:top-0">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap sm:px-6 sm:py-3">
        <RouterLink
          to="/"
          className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-green"
        >
          <Wordmark tone="system" />
        </RouterLink>

        {hideSearch ? (
          <span className="flex-1" />
        ) : (
          <div className="order-3 w-full min-w-0 sm:order-none sm:flex-1">
            <SearchForm initialQuery={initialQuery} />
          </div>
        )}

        {/* The explainer sits next to the sign-up CTA because the person who
            needs it is the person hesitating in front of that CTA. Hidden below
            `sm` so a phone keeps one action in the bar — the footer and the
            homepage both carry it there. */}
        <div className="hidden sm:inline-flex shrink-0">
          <LanguageCurrencySelector />
        </div>

        <RouterLink
          to="/how-it-works"
          className="ml-auto hidden shrink-0 items-center rounded-lg px-2 py-2.5 text-sm font-semibold text-ink-2 underline-offset-4 transition-colors hover:text-green hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-green sm:inline-flex"
        >
          How it works
        </RouterLink>

        {/* This opens sign-in, so it uses the brand accent, not chat green. */}
        <RouterLink
          to="/login"
          reloadDocument
          className="press ml-auto inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-brand-accent px-4 py-2.5 text-sm font-bold text-on-brand-accent transition-opacity hover:opacity-90 sm:ml-0"
        >
          <StoreIcon className="size-4" aria-hidden="true" />
          Open your store
        </RouterLink>
      </div>
    </header>
  );
}

export function SiteFooter({ browse, flush }: { browse?: Navigation | null; flush?: boolean }) {
  return (
    <footer className={cx("bg-ink text-paper", !flush && "mt-16")}>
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
                <div className="space-y-5">
                  {/* One column per market section, so the footer reads the
                      way the market is laid out — and a jobs link is never
                      filed between "Baby & Kids" and "Beauty". */}
                  {groupCategories(browse.categories).map(({ group, categories: members }) => (
                    <div key={group.slug}>
                      <p className="text-xs font-extrabold tracking-[0.14em] text-paper/55 uppercase">
                        {group.name}
                      </p>
                      <ul className="mt-3 space-y-1.5">
                        {members.map((c) => (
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
                  ))}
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
              to="/requests"
              className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
            >
              Request board
            </RouterLink>
            <RouterLink
              to="/guides"
              className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
            >
              Buying guides
            </RouterLink>
            <RouterLink
              to="/search"
              className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
            >
              Browse the market
            </RouterLink>
            {/* Only this browser's own trail, rebuilt from the signed enquiry
                cookie — the same proof the review form uses. */}
            <RouterLink
              to="/enquiries"
              className="text-sm font-semibold text-paper/80 underline-offset-4 transition-colors hover:text-wa hover:underline"
            >
              Your enquiries
            </RouterLink>
            <RouterLink
              to="/login"
              reloadDocument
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
          {/* ODbL attribution for the place data behind city pages and filters
              (scripts/locations/build.mjs). The licence asks for exactly this. */}
          <p className="mx-auto max-w-3xl text-xs leading-relaxed text-paper/60">
            Country, state and city names from the{" "}
            <a
              href="https://github.com/dr5hn/countries-states-cities-database"
              rel="license noopener noreferrer"
              target="_blank"
              className="underline underline-offset-4 hover:text-wa"
            >
              Countries States Cities Database
            </a>
            , © its contributors, used under the{" "}
            <a
              href="https://opendatacommons.org/licenses/odbl/1-0/"
              rel="license noopener noreferrer"
              target="_blank"
              className="underline underline-offset-4 hover:text-wa"
            >
              Open Database License
            </a>
            .
          </p>
          <p className="text-xs text-paper/60">
            {BRAND_NAME} · merchants publish once · customers enquire on WhatsApp
          </p>

          {/* The company line, shared with every page that has no site chrome
              of its own (sign-in, verify). One component so the RC number and
              the ministry's name cannot be spelled two ways in two footers. */}
          <CompanyLine tone="dark" />
        </div>
      </div>
    </footer>
  );
}
