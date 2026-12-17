import { parseEnquirySource, type EnquirySource } from "./source";
import { ApiError } from "~/lib/http";
import { hmacSha256Hex, randomToken, timingSafeEqualHex } from "~/lib/crypto";

/**
 * Tracked WhatsApp deep links (plan D8).
 *
 * The token is stateless: `<productId>.<nonce>.<hmac>`. Nothing is written to
 * the database until somebody actually clicks, so a page view is never counted
 * as an enquiry. The nonce makes each rendered page mint a distinct token —
 * `enquiries.token` is UNIQUE, so replaying one link can only ever be counted
 * once, which is what keeps `wa_clicks` honest.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 128-bit truncated MAC — short enough for a mobile URL, unforgeable in practice. */
const SIG_HEX_LENGTH = 32;

export type EnquiryTokenPayload = { productId: string; nonce: string; source?: EnquirySource };

export function mintNonce(): string {
  return randomToken(6);
}

export async function signEnquiryToken(
  payload: EnquiryTokenPayload,
  secret: string,
): Promise<string> {
  const body = [payload.productId, payload.nonce, ...(payload.source ? [payload.source] : [])].join(
    ".",
  );
  const sig = (await hmacSha256Hex(secret, body)).slice(0, SIG_HEX_LENGTH);
  return `${body}.${sig}`;
}

export async function verifyEnquiryToken(
  token: string,
  secret: string,
): Promise<EnquiryTokenPayload> {
  const invalid = () => new ApiError(404, "INVALID_LINK", "This WhatsApp link is no longer valid.");

  const parts = token.split(".");
  if (parts.length !== 3 && parts.length !== 4) throw invalid();
  const sig = parts.pop()!;
  const [productId, nonce, sourceField] = parts as [string, string, string?];
  const source = parseEnquirySource(sourceField);
  if (sourceField !== undefined && !source) throw invalid();

  if (!UUID_RE.test(productId)) throw invalid();
  if (nonce.length < 4 || nonce.length > 32) throw invalid();
  if (sig.length !== SIG_HEX_LENGTH || !/^[0-9a-f]+$/.test(sig)) throw invalid();

  const expected = (await hmacSha256Hex(secret, parts.join("."))).slice(0, SIG_HEX_LENGTH);
  if (!timingSafeEqualHex(expected, sig)) throw invalid();

  return { productId, nonce, ...(source ? { source } : {}) };
}

/**
 * Signing key for deep-link tokens. Dev falls back to a fixed key so the flow
 * is runnable without secrets; production refuses to start counting clicks
 * with a guessable key.
 */
export function getSigningKey(env: { TOKEN_SIGNING_KEY?: string }): string {
  const key = env.TOKEN_SIGNING_KEY;
  if (key && key.length >= 16) return key;
  if (import.meta.env.MODE === "production") {
    throw new ApiError(
      500,
      "SIGNING_KEY_MISSING",
      "TOKEN_SIGNING_KEY must be set (wrangler secret put TOKEN_SIGNING_KEY).",
    );
  }
  return "dev-only-insecure-signing-key";
}

export type TrackedLink = { tracked: true; href: string } | { tracked: false; reason: string };

/**
 * Mint a tracked deep link, or report that we cannot.
 *
 * `getSigningKey` stays strict — production must never count clicks with a
 * guessable key. But a missing secret must not take the storefront down with
 * it: throwing here 500s every product page, which means zero sales, and that
 * is far worse than temporarily losing click attribution. So the caller gets a
 * discriminated result and degrades to a direct `wa.me` link, loudly, while
 * `/healthz` and the admin console report the misconfiguration.
 */
export async function mintTrackedLink(
  env: { TOKEN_SIGNING_KEY?: string },
  payload: EnquiryTokenPayload,
): Promise<TrackedLink> {
  try {
    const token = await signEnquiryToken(payload, getSigningKey(env));
    return { tracked: true, href: `/go/whatsapp/${token}` };
  } catch (error) {
    if (error instanceof ApiError && error.code === "SIGNING_KEY_MISSING") {
      console.error(
        `[whatsapp] ${error.message} Serving an untracked link for product ${payload.productId}; clicks will not be attributed.`,
      );
      return { tracked: false, reason: error.message };
    }
    throw error;
  }
}

/**
 * The channel-aware twin of `mintTrackedLink`. The token is channel-agnostic —
 * it proves which product was asked about and that this server minted the
 * link. The channel is the route segment (`/go/<channel>/<token>`), so one
 * token can back a store's whole contact sheet, and each tap lands on the
 * resolver for the channel the buyer actually chose.
 *
 * A missing signing key degrades to untracked, exactly like the WhatsApp
 * spine: the link still works (the caller builds the direct href), it just
 * stops attributing. Never 500 the storefront over a lost secret.
 */
export async function mintTrackedChannelLink(
  env: { TOKEN_SIGNING_KEY?: string },
  channel: string,
  payload: EnquiryTokenPayload,
): Promise<TrackedLink> {
  try {
    const token = await signEnquiryToken(payload, getSigningKey(env));
    return { tracked: true, href: `/go/${channel}/${token}` };
  } catch (error) {
    if (error instanceof ApiError && error.code === "SIGNING_KEY_MISSING") {
      console.error(
        `[channel:${channel}] ${error.message} Serving an untracked link for product ${payload.productId}; clicks will not be attributed.`,
      );
      return { tracked: false, reason: error.message };
    }
    throw error;
  }
}
