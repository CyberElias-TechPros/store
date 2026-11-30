/** Relative timestamps for the dashboard. Accepts Date, ISO string or ms. */
export function timeAgo(input: Date | string | number, now: Date = new Date()): string {
  const then = input instanceof Date ? input : new Date(input);
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000);

  if (!Number.isFinite(seconds)) return "";
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;

  const weeks = Math.round(days / 7);
  if (weeks < 5) return `${weeks}w ago`;

  return then.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}

/** Future-dated input (clock skew) collapses to "just now". */
export function isFuture(input: Date | string | number, now: Date = new Date()): boolean {
  const then = input instanceof Date ? input : new Date(input);
  return then.getTime() > now.getTime();
}
