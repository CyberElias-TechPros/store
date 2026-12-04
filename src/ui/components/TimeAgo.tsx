import { timeAgo } from "~/lib/domain/time";

/**
 * Relative timestamp that survives hydration.
 *
 * `timeAgo()` is computed from the clock, so the server's "3s ago" is already
 * "4s ago" by the time the browser hydrates — React treated that as a text
 * mismatch and regenerated the whole dashboard tree on the client (visible as
 * a hydration error on any page with a fresh row). The text here is allowed
 * to differ between the two renders; the machine-readable `dateTime` and the
 * absolute `title` do not depend on when the page is read.
 */
export function TimeAgo({
  value,
  className,
}: {
  value: Date | string | number;
  className?: string;
}) {
  const date = value instanceof Date ? value : new Date(value);
  const valid = Number.isFinite(date.getTime());
  return (
    <time
      dateTime={valid ? date.toISOString() : undefined}
      title={
        valid
          ? date.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })
          : undefined
      }
      suppressHydrationWarning
      className={className}
    >
      {timeAgo(date)}
    </time>
  );
}
