import type { ReactNode } from "react";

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
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-card border border-dashed border-line bg-card/70 px-5 py-10 text-center sm:px-6 sm:py-14">
      {icon ? (
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-paper text-ink-muted">
          {icon}
        </span>
      ) : null}
      <h3 className="mt-5 font-display text-xl font-bold text-ink sm:text-2xl">{title}</h3>
      {description ? (
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div> : null}
    </div>
  );
}
