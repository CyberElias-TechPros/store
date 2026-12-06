import type { ReactNode } from "react";
import { Link } from "react-router";

/**
 * Empty state.
 *
 * The dashed border is deliberate: a solid card reads as "content that failed to
 * load", while a dashed one reads as "space waiting to be filled", which is the
 * true state of a new vendor's catalogue or a search that matched nothing.
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
  /**
   * Concrete places to go instead — categories, cities, a relaxed search.
   *
   * A dead end is the worst thing an empty state can be: "Nothing matched" plus
   * a single button back to the page you are already on leaves the shopper with
   * nothing to do but leave. Suggestions turn the same message into a fork.
   */
  suggestions,
  /** Heading level. `h3` suits a section inside a page that has its own title;
   *  pass `h1` when the empty state *is* the page (a dashboard with no store yet). */
  titleAs: Title = "h3",
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  /** A row of links, rendered under the action. Rendered only when non-empty. */
  suggestions?: Array<{ label: string; to: string; meta?: string }>;
  titleAs?: "h1" | "h2" | "h3";
}) {
  return (
    <div className="rounded-card border border-dashed border-line bg-card/70 px-5 py-10 text-center sm:px-6 sm:py-14">
      {icon ? (
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-paper text-ink-muted">
          {icon}
        </span>
      ) : null}
      <Title className="mt-5 font-display text-xl font-bold text-ink sm:text-2xl">{title}</Title>
      {description ? (
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div> : null}
      {suggestions && suggestions.length > 0 ? (
        <div className="mt-8 border-t border-line pt-6">
          <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
            Try one of these instead
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {suggestions.map((s) => (
              <Link
                key={s.to}
                to={s.to}
                className="press rounded-full border border-line bg-card px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-ink/30 hover:bg-paper-dim"
              >
                {s.label}
                {s.meta ? (
                  <span className="tabular ml-1.5 text-xs font-normal text-ink-muted">
                    {s.meta}
                  </span>
                ) : null}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
