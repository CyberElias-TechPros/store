/**
 * Email delivery abstraction (plan: Gmail SMTP in production, console in dev).
 *
 * - Local development: magic links are printed to the server console.
 * - Production: Gmail SMTP over an implicit-TLS socket (cloudflare:sockets),
 *   authenticated with a Google App Password stored as a Cloudflare secret.
 *   Gmail allows 500 mails/day — ample for magic-link traffic at MVP scale.
 */

import { sendGmail } from "./smtp";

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

/** Pick the sender based on available environment configuration. */
export function createEmailSender(env: CloudflareEnvironment): EmailSender {
  if (env.GMAIL_SMTP_USER && env.GMAIL_SMTP_PASS) {
    return gmailSmtpSender({
      user: env.GMAIL_SMTP_USER,
      pass: env.GMAIL_SMTP_PASS,
      from: env.GMAIL_SMTP_FROM ?? env.GMAIL_SMTP_USER,
    });
  }
  return consoleEmailSender;
}

export function gmailSmtpSender(creds: { user: string; pass: string; from: string }): EmailSender {
  return {
    async send(message) {
      try {
        await sendGmail({
          user: creds.user,
          pass: creds.pass,
          from: creds.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
        });
        return true;
      } catch (err) {
        console.error("Gmail SMTP send failed:", err);
        return false;
      }
    },
  };
}
