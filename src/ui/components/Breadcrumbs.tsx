import { Link as RouterLink } from "react-router";
import { ChevronRightIcon } from "./icons";

export type Crumb = {
  /** Label shown (and read out). */
  label: string;
  /** Internal path; omitted for the current page, which renders as text. */
  to?: string;
};

/**
 * The visible breadcrumb trail. Every entity page renders this AND emits a
 * matching BreadcrumbList in JSON-LD with the same items in the same order —
 * Google's structured-data guidelines ask for markup that mirrors what a
 * person can see, and a shopper who lands on a product from search needs the
 * way up without touching the back button.
 *
 * Presentational on purpose: crumbs come from the route's loader data, so
 * this component never imports db or data modules (client bundle budget).
 */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-ink-muted">
        {items.map((item, i) => (
          <li key={`${item.to ?? "current"}-${i}`} className="flex min-w-0 items-center gap-1">
            {i > 0 ? <ChevronRightIcon aria-hidden="true" className="size-3.5" /> : null}
            {item.to ? (
              <RouterLink
                to={item.to}
                className="underline-offset-4 hover:text-green hover:underline"
              >
                {item.label}
              </RouterLink>
            ) : (
              /* The current page is the long one (a product name); it clips
                 rather than pushing the trail past the viewport. */
              <span
                aria-current="page"
                className="max-w-[16rem] truncate font-medium text-ink-2 sm:max-w-md"
              >
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
