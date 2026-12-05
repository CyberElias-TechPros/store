/**
 * Carries a referral code from the invite link (`/login?ref=CODE`) across the
 * magic-link round trip. The person taps the link, types their email, opens
 * the email on possibly another tab — by the time `/auth/verify` creates their
 * account the `?ref=` is long gone from the URL, so the login page parks it in
 * this cookie and the verify route redeems it.
 */
export const REFERRAL_COOKIE = "store_ref";

/** Codes are short upper-case tokens; anything else is ignored, never stored. */
const CODE_PATTERN = /^[A-Z0-9]{4,20}$/;

/** 30 days: long enough for "I'll sign up at the weekend", short enough to expire. */
const REFERRAL_COOKIE_TTL_S = 30 * 24 * 60 * 60;

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  const code = (raw ?? "").trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

export function serializeReferralCookie(code: string, opts: { secure: boolean }): string {
  const parts = [
    `${REFERRAL_COOKIE}=${encodeURIComponent(code)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${REFERRAL_COOKIE_TTL_S}`,
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

/** Expire the cookie once the code has been redeemed (or rejected). */
export function clearReferralCookie(opts: { secure: boolean }): string {
  const parts = [`${REFERRAL_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function readReferralCookie(header: string | null | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === REFERRAL_COOKIE) {
      try {
        return normalizeReferralCode(decodeURIComponent(rest.join("=")));
      } catch {
        return null;
      }
    }
  }
  return null;
}
