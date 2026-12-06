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
 * Order is about cost, not correctness — Resend first because the domain is
 * verified there. It falls through on a *failed send*, not on a missing key, so
 * a Resend 5xx during an incident still delivers the link someone is waiting
 * for instead of silently doing nothing.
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

/** Pick the sender based on available environment configuration. */
export function createEmailSender(env: CloudflareEnvironment): EmailSender {
  // No display name in the default unless one is configured *and* the domain is
  // verified: a brand attached to an unverified domain is a promise the provider
  // will not keep, and it is what puts a marketplace email in spam.
  const from = env.EMAIL_FROM ?? env.RESEND_FROM ?? "signin@bizz.name.ng";
  const senders: EmailSender[] = [];
  if (env.RESEND_API_KEY) senders.push(resendEmailSender({ apiKey: env.RESEND_API_KEY, from }));
  if (env.BREVO_API_KEY) senders.push(brevoEmailSender({ apiKey: env.BREVO_API_KEY, from }));
  if (senders.length === 0) return consoleEmailSender;
  return senders.length === 1 ? senders[0]! : fallbackEmailSender(senders);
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
