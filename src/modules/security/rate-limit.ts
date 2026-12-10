/**
 * Fixed-window rate limiting (M5 security pass).
 *
 * ── What this is, and what it is not ────────────────────────────────────────
 * The counter lives in a module-scoped `Map`, i.e. **per Worker isolate**. It is
 * a backstop that stops one client from hammering one isolate — enough to make
 * mail-bombing, upload abuse and report-spam expensive. It is *not* a global
 * limit: Cloudflare can route requests to many isolates, and a determined
 * attacker can spread across them. The real edge control is a Cloudflare WAF
 * rate-limiting rule (dashboard, per zone), which needs the deployed domain and
 * account access. Both are wanted; this one works today and costs nothing.
 *
 * ── Why the limits are generous per IP ──────────────────────────────────────
 * Most Nigerian mobile traffic arrives through carrier-grade NAT, where hundreds
 * of unrelated people share one public IP. A tight per-IP limit on a public
 * read path would lock out real buyers to stop a hypothetical scraper, so:
 *
 *   - unauthenticated *writes* are limited per IP **and** per identity
 *     (magic links per email address, uploads per signed-in user);
 *   - public *reads* (search, product pages) are not IP-limited at all — they
 *     are already bounded by page size and by an indexed FTS query, and the
 *     honest defence there is Cloudflare's edge cache and WAF, not the app.
 */

export type RateLimitDecision =
  | { ok: true; remaining: number; resetAt: number }
  | { ok: false; retryAfter: number; resetAt: number };

export type Bucket = { count: number; resetAt: number };

export type RateLimitRule = { limit: number; windowMs: number };

/**
 * One shared store per isolate. Entries are pruned when they expire, so this
 * cannot grow without bound even under a spray of distinct keys.
 */
const store = new Map<string, Bucket>();

/** Pure core: take one unit from `key`'s window. Unit-tested. */
export function takeToken(
  buckets: Map<string, Bucket>,
  key: string,
  rule: RateLimitRule,
  now: number,
): RateLimitDecision {
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + rule.windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { ok: true, remaining: rule.limit - 1, resetAt };
  }

  if (existing.count >= rule.limit) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      resetAt: existing.resetAt,
    };
  }

  existing.count += 1;
  return { ok: true, remaining: rule.limit - existing.count, resetAt: existing.resetAt };
}

/** Drop expired buckets so a key spray cannot grow the map forever. */
export function prune(buckets: Map<string, Bucket>, now: number): number {
  let removed = 0;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export const LIMITS = {
  /** Per email address: stops someone mail-bombing a person they dislike. */
  magicLinkPerEmail: { limit: 3, windowMs: 60 * 60 * 1000 },
  /**
   * Per IP: cost control on SMTP sends, not enumeration defence — the endpoint
   * answers `sent: true` whether or not the address has an account, so there is
   * nothing to enumerate. Deliberately loose: one Nigerian mobile carrier IP can
   * carry hundreds of unrelated people, and a tight limit here locks out real
   * vendors to stop an attacker who can trivially change IP anyway. 60/hour
   * still makes a single client unable to spray the mail server.
   */
  magicLinkPerIp: { limit: 60, windowMs: 60 * 60 * 1000 },
  /** Per signed-in user: an upload is a write to R2 plus three encodes. */
  uploadPerUser: { limit: 60, windowMs: 60 * 1000 },
  /** Per IP: the report form is unauthenticated, so it is the cheapest to spam. */
  reportPerIp: { limit: 20, windowMs: 60 * 60 * 1000 },
  basketPerIp: { limit: 60, windowMs: 60 * 1000 },
  /**
   * Per IP: the Android app's magic-link request and token exchange. The
   * per-email limit above already protects a person from mail-bombing; this
   * one bounds an IP-less-but-not-really client spraying exchanges at the
   * endpoint to guess tokens (which are 256-bit, so it is cost control, not
   * a security boundary — the same stance as `magicLinkPerIp`).
   */
  mobileAuthPerIp: { limit: 30, windowMs: 10 * 60 * 1000 },
  /**
   * Per user: FCM token registration. The app registers on every cold start
   * and on every token rotation, so the normal rate is a handful a day — this
   * exists so a buggy client loop or a stolen session cannot turn the table
   * into a write amplifier.
   */
  fcmRegisterPerUser: { limit: 20, windowMs: 10 * 60 * 1000 },
  /**
   * Per IP: posting a public request. Unauthenticated and it sends email, so it
   * is the second-cheapest thing to spam after the report form. Ten an hour is
   * far above any real shopper and far below a nuisance.
   */
  requestPostPerIp: { limit: 10, windowMs: 60 * 60 * 1000 },
  /** Per IP: a booking request is unauthenticated and notifies a vendor. */
  bookingPerIp: { limit: 20, windowMs: 60 * 60 * 1000 },
  /** Per vendor: answers to the request board, so one shop cannot flood it. */
  requestRespondPerUser: { limit: 30, windowMs: 60 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export type LimitName = keyof typeof LIMITS;

/**
 * The client IP — but only from a source that cannot be forged.
 *
 * Returns `null` when there is no trustworthy source, which is the case in local
 * dev and in any deployment that is not behind Cloudflare. `x-forwarded-for` is
 * deliberately NOT used: with no trusted proxy in front of the app a client can
 * put anything in it, which lets an attacker either rotate the header to dodge a
 * limit or set a victim's IP to burn that victim's bucket. Cloudflare always
 * sets `cf-connecting-ip` at the edge and overwrites whatever the client sent,
 * so on the real deployment this is never null.
 *
 * Callers must treat `null` as "skip the IP-scoped limit", never as "one shared
 * bucket": lumping every IP-less request into a single `unknown` key merges
 * unrelated people into one allowance. That is not a hypothetical — it is exactly
 * what made a local smoke-test battery throttle itself out of existence, and in
 * a NAT-heavy market the production version of that mistake locks out real
 * buyers. See `checkIpLimit`.
 */
export function clientIp(request: Request): string | null {
  const header = request.headers.get("cf-connecting-ip");
  if (header?.trim() && isPublicIp(header.trim())) return header.trim();
  const cf = (request as Request & { cf?: { clientIp?: string } }).cf;
  if (cf?.clientIp && isPublicIp(cf.clientIp)) return cf.clientIp;
  return null;
}

/**
 * Is this a public unicast address, i.e. one that can identify a distinct remote
 * client? Loopback, RFC1918, link-local and unique-local addresses cannot: on a
 * real Cloudflare edge `cf-connecting-ip` is always the client's public address,
 * so seeing a private one means the request never came through the edge — local
 * dev, or a proxy that hides the client behind its own address.
 *
 * The local case is not academic. `wrangler dev` and `vite preview` inject
 * `cf-connecting-ip: 127.0.0.1` into *every* request, so keying a limit on it
 * puts the whole machine in one bucket: a smoke-test battery then throttles
 * itself, and in production the same mistake behind a mis-set proxy would lump
 * every user together. Both are worse than no IP limit at all, which is why the
 * answer here is `null` ("skip") rather than a shared placeholder key.
 *
 * Deliberately NOT skipped: 100.64.0.0/10 (carrier-grade NAT). It is shared, but
 * it is a real public-facing address that Cloudflare reports for a large share
 * of Nigerian mobile traffic, and the limits above are sized for exactly that.
 */
export function isPublicIp(ip: string): boolean {
  const value = ip.trim().toLowerCase();
  if (!value) return false;

  // IPv4-mapped IPv6 (::ffff:127.0.0.1) — judge the mapped address.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value);
  const v4 = mapped?.[1] ?? (value.includes(":") ? null : value);

  if (v4) {
    const parts = v4.split(".").map((part) => Number(part));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false; // Unparseable: treat as untrustworthy rather than as a key.
    }
    const [a, b] = parts as [number, number, number, number];
    if (a === 0) return false; // 0.0.0.0/8 "this network"
    if (a === 10) return false; // RFC1918
    if (a === 127) return false; // loopback
    if (a === 169 && b === 254) return false; // link-local
    if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918
    if (a === 192 && b === 168) return false; // RFC1918
    if (a === 192 && b === 0) return false; // 192.0.0.0/24 and 192.0.2.0/24 (TEST-NET-1)
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
    if (a >= 224) return false; // multicast and reserved
    return true;
  }

  if (value === "::") return false; // unspecified
  if (value === "::1") return false; // loopback
  if (
    value.startsWith("fe8") ||
    value.startsWith("fe9") ||
    value.startsWith("fea") ||
    value.startsWith("feb")
  ) {
    return false; // fe80::/10 link-local
  }
  if (value.startsWith("fc") || value.startsWith("fd")) return false; // fc00::/7 unique local
  if (value.startsWith("ff")) return false; // multicast
  return value.includes(":"); // anything else that looks like IPv6
}

export type IpLimitDecision = RateLimitDecision | { ok: true; skipped: "no-trusted-ip" };

/**
 * Take a token from the shared per-isolate store, or throw nothing — the caller
 * decides what a rejection looks like (429 for an API, a redirect for a form).
 */
export function checkLimit(
  name: LimitName,
  key: string,
  now: number = Date.now(),
): RateLimitDecision {
  if (store.size > 5_000) prune(store, now);
  return takeToken(store, `${name}:${key}`, LIMITS[name], now);
}

/**
 * IP-scoped variant: skips the limit entirely when the request carries no
 * trustworthy client IP, so an IP-less deployment is not rate limited against
 * every other IP-less request. Identity-scoped limits (per email, per user) have
 * no such escape and must be checked separately — this function is never a
 * substitute for them.
 */
export function checkIpLimit(
  name: LimitName,
  request: Request,
  now: number = Date.now(),
): IpLimitDecision {
  const ip = clientIp(request);
  if (!ip) return { ok: true, skipped: "no-trusted-ip" };
  return checkLimit(name, ip, now);
}

/** Test/reset hook. Not used in production paths. */
export function resetLimits(): void {
  store.clear();
}
