import { EMAIL_LINK_CONTINUE_PATH } from "../../../app/lib/firebase-client";
import { getDb } from "~/lib/db";
import { createEmailSender } from "./mailer";
import { requestMagicLink } from "./magic-link";

export async function sendMagicLink(
  env: CloudflareEnvironment,
  email: string,
  origin: string,
  opts: { verifyPath?: string; android?: boolean; development?: boolean } = {},
): Promise<
  | { ok: true; delivery: "bizz"; devLink?: string }
  | { ok: true; delivery: "firebase"; devLink?: never }
  | { ok: false }
> {
  const development = opts.development ?? import.meta.env.MODE !== "production";
  const primary = await requestMagicLink(
    getDb(env),
    email,
    origin,
    createEmailSender(env, { allowConsole: development }),
    { exposeDevLink: development, verifyPath: opts.verifyPath },
  );
  if (primary.ok) return { ...primary, delivery: "bizz" };

  // Firebase mints a different credential. Only use it after every provider
  // declines the Bizz link, and do not advertise it as a Bizz App Link.
  const apiKey = env.FIREBASE_WEB_API_KEY?.trim() || env.VITE_FIREBASE_API_KEY?.trim();
  if (!apiKey) return { ok: false };
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType: "EMAIL_SIGNIN",
          email,
          continueUrl: new URL(EMAIL_LINK_CONTINUE_PATH, origin).href,
          canHandleCodeInApp: true,
          ...(opts.android ? { androidPackageName: "ng.name.bizz" } : {}),
        }),
      },
    );
    if (response.ok) return { ok: true, delivery: "firebase" };
    console.warn("Firebase magic-link fallback rejected the request:", response.status);
  } catch {
    console.warn("Firebase magic-link fallback could not reach the provider.");
  }
  return { ok: false };
}
