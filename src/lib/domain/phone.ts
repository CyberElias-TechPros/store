/**
 * Normalise a Nigerian or international phone number to E.164.
 *
 * Shared by buyer contact capture, bookings and the seller's customer list, so
 * a number stored from a chat button, a booking form or the inbox is always in
 * the same dialable shape.
 */
export function toCustomerPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "");
  if (!digits) return null;
  if (digits.startsWith("+"))
    return digits.slice(1).replace(/\D/g, "").length >= 10 ? digits : null;
  const local = digits.replace(/^0+/, "");
  if (local.length === 10) return `+234${local}`; // 0803… → +234803…
  if (local.length >= 11 && local.startsWith("234")) return `+${local}`;
  return digits.length >= 10 ? `+${digits}` : null;
}
