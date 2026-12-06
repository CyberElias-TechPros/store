/**
 * Email delivery abstraction (plan: Gmail SMTP in production, console in dev).
 *
 * ── The sender name ─────────────────────────────────────────────────────────
 * Resend (and every reputable sender) ignores the display name in `from` unless
 * the domain in that address is **verified on the account**. Set
 * `EMAIL_FROM="Bizz <signin@bizz.name.ng>"` without verifying `bizz.name.ng`
 * first and the mail does not arrive as "Bizz" — it either fails, or is sent
 * from the provider's own sandbox domain. That is the whole reason a correctly
 * configured `EMAIL_FROM` can still show the wrong name in an inbox.
 *
 * So: verify the domain in the Resend dashboard, then set `EMAIL_FROM`. The
 * fallback below is deliberately the plain address with no display name, because
 * a wrong name is more confusing than no name.
 *
 *
 * - Local development: magic links are printed to the server console.
 * - Production: Gmail SMTP over an implicit-TLS socket (cloudflare:sockets),
 *   authenticated with a Google App Password stored as a Cloudflare secret.
 *   Gmail allows 500 mails/day — ample for magic-link traffic at MVP scale.
 */

import { EMAIL_LINK_CONTINUE_PATH, firebaseWebConfig } from "../../../app/lib/firebase-client";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<boolean>;
}

export const consoleEmailSender: EmailSender = {
  async send(message) {
    console.log(
      [
        "──────────────────────────────────────────────",
        "📧 EMAIL (console sender — configure Gmail SMTP for production)",
        `To: ${message.to}`,
        `Subject: ${message.subject}`,
        "",
        message.text,
        "──────────────────────────────────────────────",
      ].join("\n"),
    );
    return true;
  },
};

/**
 * Brevo, as the stand-in when Resend refuses.
 *
 * Sign-in here *is* email — there is no other way into a store — so a single
 * provider is a single point of failure for the whole product. Resend's free
 * tier is 100 emails/day, and an outage lasts as long as it lasts. Brevo's free
 * tier is 300/day, which makes it a real second leg rather than a token one.
 */
export function brevoEmailSender(creds: { apiKey: string; from: string }): EmailSender {
  return {
    async send(message) {
      try {
        const res = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: {
            "api-key": creds.apiKey,
            "Content-Type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify({
            sender: parseFrom(creds.from),
            to: [{ email: message.to }],
            subject: message.subject,
            textContent: message.text,
          }),
        });
        if (!res.ok) {
          console.error("Brevo send failed:", res.status, await res.text().catch(() => ""));
          return false;
        }
        return true;
      } catch (err) {
        console.error("Brevo send failed:", err);
        return false;
      }
    },
  };
}

/**
 * Firebase as a *third* sender, server-side.
 *
 * Firebase has always been the primary way in, but only from the browser: the
 * login page calls `sendSignInLinkToEmail` in the page and the SDK sends the
 * mail. That means Firebase could never be a leg of the server-side rotation —
 * when Resend and Brevo were both down, nothing was left.
 *
 * This closes that. `accounts:sendOobCode` with `requestType=EMAIL_SIGNIN` is
 * the same call the browser SDK makes, authenticated by the public web API key
 * (which is public by design — it identifies the project, it does not authorise
 * anything). Firebase then mails a link to `continueUrl`.
 *
 * ### Why this sender reports `false` instead of throwing
 *
 * The whole point of a rotation is that one dead leg does not cost the message.
 * Firebase needs `FIREBASE_WEB_API_KEY` and a `continueUrl` that is an
 * authorised domain; if either is wrong this returns `false`, the ring moves on,
 * and the person still gets their link. Reporting `false` here is the honest
 * answer to "did you send it" — not "could I have".
 */
export function firebaseEmailSender(creds: { apiKey: string; continueUrl: string }): EmailSender {
  return {
    async send(message) {
      try {
        const res = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(creds.apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requestType: "EMAIL_SIGNIN",
              email: message.to,
              continueUrl: creds.continueUrl,
              canHandleCodeInApp: true,
            }),
          },
        );
        if (!res.ok) {
          // 400 usually means the address is malformed or the continue URL is
          // not on an authorised domain; 403 means the API key is wrong or the
          // project has email-link sign-in switched off.
          console.error(
            "Firebase send failed:",
            res.status,
            (await res.text().catch(() => "")).slice(0, 300),
          );
          return false;
        }
        return true;
      } catch (err) {
        console.error("Firebase send failed:", err);
        return false;
      }
    },
  };
}

/**
 * `"Bizz <signin@bizz.name.ng>"` → `{ name: "Bizz", email: "signin@…" }`.
 *
 * Brevo wants the two halves as separate fields; Resend wants the one string.
 * Parsing here keeps `EMAIL_FROM` a single env var, so the two providers cannot
 * drift into sending from different addresses.
 */
export function parseFrom(from: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  if (!match) return { email: from.trim() };
  const name = match[1]?.trim();
  return name ? { name, email: match[2].trim() } : { email: match[2].trim() };
}

/**
 * Try each sender in turn until one accepts the message.
 *
 * Order is about cost, not correctness. It falls through on a *failed send*, not
 * on a missing key, so a Resend 5xx during an incident still delivers the link
 * someone is waiting for instead of silently doing nothing.
 *
 * ── Rotation ────────────────────────────────────────────────────────────────
 * `createEmailSender` hands the list to `rotatingEmailSender` instead, which
 * starts at a different provider each time. Two reasons:
 *
 *   - A provider that is slow-but-working otherwise eats every send, and the
 *     others are never exercised. Their keys silently expire and nobody finds
 *     out until the day the first one breaks.
 *   - Free tiers are daily quotas (Resend 100, Brevo 300). Spreading sign-ins
 *     across providers means a busy day is bounded by the sum rather than by
 *     whichever provider is first.
 *
 * This function is kept as the strict, always-in-order case — it is what a
 * caller gets when order is deliberate, and it is what the rotation falls back
 * to when only one sender is configured.
 */
export function fallbackEmailSender(senders: EmailSender[]): EmailSender {
  return {
    async send(message) {
      for (const sender of senders) {
        if (await sender.send(message)) return true;
      }
      console.error("Every email sender failed for", message.to);
      return false;
    },
  };
}

/**
 * One sign-in email, tried across every configured provider, starting somewhere
 * different each time.
 *
 * `start` moves the whole list rather than shuffling it, so the order is still
 * deliberate — a rotation is not a random choice. On a failure it continues
 * round the ring from where it started, which means a single dead provider
 * costs one failed request and never costs the message.
 *
 * `attempts` is returned rather than logged only, because "which provider
 * actually sent this" is the question nobody can answer after an incident
 * otherwise. Callers may ignore it; `createEmailSender`'s wrapper logs it.
 */
export function rotatingEmailSender(
  senders: EmailSender[],
  start: number,
  /** Names, in the same order as `senders`. Supplied by `createEmailSender`,
   *  where the label is known; omitted when a caller has plain senders, in which
   *  case the label falls back to whatever the closure reports. */
  labels?: string[],
): EmailSender & { name: string } {
  const offset =
    senders.length > 0 ? ((start % senders.length) + senders.length) % senders.length : 0;
  const ordered = senders.length > 0 ? [...senders.slice(offset), ...senders.slice(0, offset)] : [];
  const names = labels
    ? [...labels.slice(offset), ...labels.slice(0, offset)]
    : ordered.map((s) => senderName(s));
  return {
    name: names[0] ?? "console",
    async send(message) {
      for (let i = 0; i < ordered.length; i += 1) {
        if (await ordered[i]!.send(message)) {
          if (i > 0) {
            console.warn(
              `[mailer] ${names[0]} failed; ${names[i]} delivered to ${message.to} instead.`,
            );
          }
          return true;
        }
      }
      console.error("[mailer] every provider refused", message.to, "tried:", names.join(", "));
      return false;
    },
  };
}

/** A stable label for each sender, so logs name the provider not "[object]". */
function senderName(sender: EmailSender): string {
  if (sender === consoleEmailSender) return "console";
  // The constructors close over their credentials, so the label is attached
  // there rather than re-derived from a function name that the bundler mangles.
  return (sender as EmailSender & { name?: string }).name ?? "unknown";
}

/**
 * A per-process counter, not per-request and not random.
 *
 * Random is worse than useless here: with two providers it would send two
 * consecutive sign-ins to the same one about half the time, which is exactly the
 * behaviour this is meant to avoid. A counter that only ever moves forward
 * guarantees the spread in the only sense that matters — over any run of N
 * sends, each configured provider is first roughly N/N times.
 */
let rotation = 0;

/** Pick the sender based on available environment configuration. */
export function createEmailSender(
  env: CloudflareEnvironment,
  opts: {
    /** The site's own origin, used to build Firebase's `continueUrl`. Passed in
     *  rather than read from an env var: every caller already has `request.url`,
     *  and a second source of truth for "where is this site" is how preview
     *  deployments start mailing links back to production. */
    origin?: string;
  } = {},
): EmailSender {
  // No display name in the default unless one is configured *and* the domain is
  // verified: a brand attached to an unverified domain is a promise the provider
  // will not keep, and it is what puts a marketplace email in spam.
  const from = env.EMAIL_FROM ?? env.RESEND_FROM ?? "signin@bizz.name.ng";
  const senders: EmailSender[] = [];

  // Firebase first when it is configured: it is the product's primary identity
  // provider, its mail arrives from a domain Google itself vouches for, and it
  // has no daily cap a marketplace this size will reach. `APP_ORIGIN` is
  // required because the continue URL has to be an authorised domain — without
  // it Firebase rejects the request, so there is nothing to attempt.
  const firebase = firebaseWebConfig(env as unknown as Record<string, string | undefined>);
  if (firebase && opts.origin) {
    senders.push({
      ...firebaseEmailSender({
        apiKey: firebase.apiKey,
        continueUrl: new URL(EMAIL_LINK_CONTINUE_PATH, opts.origin).toString(),
      }),
      name: "firebase",
    } as EmailSender);
  }

  if (env.RESEND_API_KEY) {
    senders.push({
      ...resendEmailSender({ apiKey: env.RESEND_API_KEY, from }),
      name: "resend",
    } as EmailSender);
  }
  if (env.BREVO_API_KEY) {
    senders.push({
      ...brevoEmailSender({ apiKey: env.BREVO_API_KEY, from }),
      name: "brevo",
    } as EmailSender);
  }
  if (senders.length === 0) return consoleEmailSender;
  if (senders.length === 1) return senders[0]!;
  rotation += 1;
  return rotatingEmailSender(
    senders,
    rotation,
    senders.map((s) => senderName(s)),
  );
}

export function resendEmailSender(creds: { apiKey: string; from: string }): EmailSender {
  return {
    async send(message) {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: creds.from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
          }),
        });
        if (!res.ok) {
          console.error("Resend send failed:", res.status, await res.text().catch(() => ""));
          return false;
        }
        return true;
      } catch (err) {
        console.error("Resend send failed:", err);
        return false;
      }
    },
  };
}
