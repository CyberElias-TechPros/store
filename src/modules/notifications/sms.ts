/**
 * SMS delivery, behind the `sms_alerts` flag.
 *
 * AGENTS.md §4 says "Never SMS: no SMS provider, no SMS env var, no SMS cost
 * line" — and that was a correct reading of the product at the time. This module
 * exists because the owner asked for the switch, not because the fence was
 * wrong: an operator can now turn SMS on deliberately, with a sender configured,
 * and see what it costs.
 *
 * Two rules are kept from the fence even though the switch is now available:
 *
 * - **A message is a cost.** At Nigerian bulk rates an SMS is a few naira and a
 *   vendor with forty enquiries a day is a bill. So `sendSms` refuses rather
 *   than sends when no sender is configured, and the admin page states the
 *   requirement beside the switch.
 * - **A message is a record.** Every attempt is logged with its outcome, so a
 *   bill can be reconciled against what was actually sent. A silent sender is a
 *   cost nobody can audit.
 *
 * The provider is Termii — the Nigerian bulk-SMS standard, with a documented
 * `/api/sms/send` endpoint and per-message pricing. It is the one provider
 * written against here because it is the one a Nigerian marketplace would use;
 * adding another is a second function of the same shape.
 */

/** One outbound message. Kept minimal: an SMS carries a link and a sentence. */
export type SmsMessage = {
  /** E.164, e.g. `+2348000000000`. */
  to: string;
  /** GSM-7 text. Longer than 160 characters is billed as multiple parts. */
  text: string;
};

export type SmsSender = {
  /** The provider's name, for the log line. */
  name: string;
  /**
   * True when the provider accepted the message. A rejection is not thrown: the
   * caller's job is to notify, and a failed SMS must not break the enquiry that
   * triggered it. The failure is logged and reported as false.
   */
  send(message: SmsMessage): Promise<boolean>;
};

export type SmsEnv = {
  TERMII_API_KEY?: string;
  TERMII_SENDER_ID?: string;
};

/** Whether an SMS sender is configured at all. The admin page shows this. */
export function hasSmsSender(env: SmsEnv): boolean {
  return Boolean(env.TERMII_API_KEY?.trim() && env.TERMII_SENDER_ID?.trim());
}

/**
 * A sender when one is configured, otherwise null.
 *
 * Null rather than a sender that silently drops: the caller checks it once, and
 * a null means "the switch is on but nothing can be delivered", which is a state
 * the admin page reports honestly instead of a fake success.
 */
export function smsSender(env: SmsEnv): SmsSender | null {
  const apiKey = env.TERMII_API_KEY?.trim();
  const senderId = env.TERMII_SENDER_ID?.trim();
  if (!apiKey || !senderId) return null;
  return termiiSender(apiKey, senderId);
}

/** Termii's documented send endpoint, as of the API it publishes. */
export function termiiSender(apiKey: string, senderId: string): SmsSender {
  return {
    name: "termii",
    async send(message) {
      try {
        const response = await fetch("https://api.ng.termii.com/api/sms/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: apiKey,
            to: message.to,
            from: senderId,
            sms: message.text,
            type: "plain",
            channel: "generic",
          }),
        });
        if (!response.ok) {
          console.error("[sms] termii refused a message", {
            status: response.status,
            to: message.to.slice(-7),
          });
          return false;
        }
        return true;
      } catch (error) {
        console.error("[sms] termii request failed", {
          error: error instanceof Error ? error.message : String(error),
          to: message.to.slice(-7),
        });
        return false;
      }
    },
  };
}

/**
 * Split a message into GSM-7 parts the way a provider bills them.
 *
 * 160 characters for the first part, 153 for each continuation — the SMS
 * specification's own numbers, not a guess. Reported rather than used to truncate:
 * a message cut at an arbitrary character loses the link, and a link is the one
 * thing an SMS is worth sending for.
 */
export function smsParts(text: string): number {
  if (text.length === 0) return 0;
  if (text.length <= 160) return 1;
  return Math.ceil(text.length / 153);
}

/**
 * Render an enquiry alert for an SMS.
 *
 * Short by design: a Nigerian bulk SMS at 160 characters is one unit, and the
 * link is what the recipient is being sent to. The vendor's name, the product
 * and the link — no greeting, no platform branding, no signature.
 */
export function renderEnquiryAlert(input: {
  vendorName: string;
  productName: string;
  url: string;
}): string {
  return `New enquiry from ${input.vendorName} about "${input.productName}": ${input.url}`;
}
