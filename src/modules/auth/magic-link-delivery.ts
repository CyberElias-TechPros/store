import { BRAND_DOMAIN } from "~/lib/brand";
import { getDb } from "~/lib/db";
import { createEmailSender } from "./mailer";
import { requestMagicLink, type MagicLinkResult } from "./magic-link";

const SIGN_IN_ORIGIN = `https://${BRAND_DOMAIN}`;

export async function sendMagicLink(
  env: CloudflareEnvironment,
  email: string,
  origin: string,
  opts: { verifyPath?: string; development?: boolean } = {},
): Promise<MagicLinkResult | { ok: false; reason: "WRONG_ORIGIN" }> {
  const development = opts.development ?? import.meta.env.MODE !== "production";
  // Don't send a preview's token to production: the two may not share a DB.
  if (!development && origin !== SIGN_IN_ORIGIN) return { ok: false, reason: "WRONG_ORIGIN" };

  // Providers deliver the Bizz token unchanged; Firebase never wraps this URL.
  return requestMagicLink(
    getDb(env),
    email,
    development ? origin : SIGN_IN_ORIGIN,
    createEmailSender(env, { allowConsole: development }),
    { exposeDevLink: development, verifyPath: opts.verifyPath },
  );
}
