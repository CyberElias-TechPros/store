/**
 * Conditional class joiner.
 *
 * Tailwind classes are strings, so the only thing a component needs is "join the
 * truthy ones". A dependency (clsx, tailwind-merge) would cost bundle bytes on a
 * budget that is already tight, and class conflicts are avoided by construction:
 * each component decides its own classes in one place.
 */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
