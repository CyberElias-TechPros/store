import { Form, Link as RouterLink } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { POLICY_INDEX } from "~/modules/content/policy-index";
import { cx } from "~/ui/cx";
import { SearchIcon, StoreIcon, WhatsAppIcon } from "./icons";

/**
 * Shared chrome for every public page.
 *
 * The field names and accessible labels here are a contract, not styling:
 * `name="q"`, `aria-label="Search products"` and a submit button whose text is
 * "Search" are what the Playwright specs and the smoke scripts look for. Restyle
 * freely, rename never.
 */
export function SearchForm({
  initialQuery,
  initialCity,
  cities,
  autoFocus,
  size = "small",
  action = "/",
}: {
  initialQuery?: string;
  initialCity?: string;
  cities?: Array<{ city: string; count: number }>;
  autoFocus?: boolean;
  size?: "small" | "large";
  /** Where the query submits — category pages keep their own scope. */
  action?: string;
}) {
  const large = size === "large";

  return (
    <Form method="get" action={action} className="w-full">
      <div className="flex flex-col gap-2 sm:flex-row">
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
              "w-full rounded-full border border-line bg-white pr-4 text-ink outline-none",
              "transition-colors placeholder:text-ink-muted/70 focus:border-wa-deep",
              large ? "py-3.5 pl-11 text-base" : "py-2.5 pl-10 text-sm",
            )}
          />
        </div>

        {cities && cities.length > 0 ? (
          <select
            name="city"
            defaultValue={initialCity ?? ""}
            aria-label="Filter by city"
            className={cx(
              "shrink-0 rounded-full border border-line bg-white px-4 text-ink outline-none",
              "transition-colors focus:border-wa-deep",
              large ? "py-3.5 text-base" : "py-2.5 text-sm",
            )}
          >
            <option value="">All cities</option>
            {cities.map((c) => (
              <option key={c.city} value={c.city}>
                {c.city}
              </option>
            ))}
          </select>
        ) : null}

        <button
          type="submit"
          className={cx(
            "press inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-ink font-semibold text-paper",
            "transition-colors hover:bg-ink-soft",
            large ? "px-6 py-3.5 text-base" : "px-5 py-2.5 text-sm",
          )}
        >
          <SearchIcon className="size-4" />
          Search
        </button>
      </div>
    </Form>
  );
}

export function SiteHeader({
  initialQuery,
  hideSearch,
}: {
  initialQuery?: string;
  /** The homepage renders its own larger search form. */
  hideSearch?: boolean;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap sm:px-6">
        <RouterLink to="/" className="flex shrink-0 items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-ink text-wa">
            <WhatsAppIcon className="size-4.5" />
          </span>
          <span className="font-display text-xl font-extrabold tracking-tight text-ink">
            {BRAND_NAME}
            <span className="text-wa-dark">.</span>
          </span>
        </RouterLink>

        {hideSearch ? (
          <span className="flex-1" />
        ) : (
          <div className="order-3 w-full min-w-0 sm:order-none sm:flex-1">
            <SearchForm initialQuery={initialQuery} />
          </div>
        )}

        <RouterLink
          to="/login"
          className="press ml-auto inline-flex shrink-0 items-center gap-2 rounded-full bg-wa px-4 py-2.5 text-sm font-bold text-ink shadow-card transition-colors hover:bg-wa/85"
        >
          <StoreIcon className="size-4" />
          Open your store
        </RouterLink>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line bg-paper-dim/60">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-sm">
            <p className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-lg bg-ink text-wa">
                <WhatsAppIcon className="size-4" />
              </span>
              <span className="font-display text-lg font-extrabold tracking-tight">
                {BRAND_NAME}
                <span className="text-wa-dark">.</span>
              </span>
            </p>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              A permanent, searchable home for what you sell. Post it once, share one link, and
              close the sale in the WhatsApp chat you already have.
            </p>
          </div>

          {/* A marketplace asking strangers to message each other has to be able
              to point at its rules from every page, so these live in the footer
              rather than on a page nobody navigates to. */}
          <nav aria-label="Policies" className="flex flex-wrap gap-x-6 gap-y-2">
            {POLICY_INDEX.map((policy) => (
              <RouterLink
                key={policy.slug}
                to={policy.path}
                className="text-sm font-medium text-ink-soft underline-offset-4 transition-colors hover:text-wa-dark hover:underline"
              >
                {policy.shortTitle}
              </RouterLink>
            ))}
          </nav>
        </div>

        <p className="mt-8 border-t border-line pt-6 text-center text-xs text-ink-muted">
          {BRAND_NAME} · merchants publish once · customers enquire on WhatsApp
        </p>
      </div>
    </footer>
  );
}
