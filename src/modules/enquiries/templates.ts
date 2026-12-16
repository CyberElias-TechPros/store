/**
 * Seller reply templates — the words a small-business owner pastes into a
 * WhatsApp chat, written so the paste is safe.
 *
 * These are not AI drafts and not platform copy: they are canned replies the
 * seller owns. The danger they are written against is the kind the `buyer-
 * support` pack describes — a kind sentence that implies protection Bizz does
 * not provide ("we will refund you", "your money is safe with us", "we deliver
 * by Friday", "free delivery"). None of that is true; Bizz introduces buyer and
 * seller and steps out. So every promise here is a `{{placeholder}}` the seller
 * fills with their own answer, and the test below refuses to ship a block that
 * has quietly dropped a placeholder into a promise.
 *
 * Pure on purpose: no database, no I/O, no brand string even — a template is
 * the seller's voice, and a brand in it would read as the platform talking.
 * That keeps the module usable from the web dashboard and the Android app alike.
 */

export type ReplyPlaceholder = {
  /** The `{{slot}}` in the body the seller must replace. */
  slot: string;
  /** One line on what to write there, in the seller's own words. */
  fills: string;
};

export type ReplyTemplate = {
  id: string;
  /** The chat situation, in the seller's words: "when a buyer asks if it's still available". */
  when: string;
  /** The copy-paste block. `{{slot}}` marks a gap the seller fills before sending. */
  body: string;
  placeholders: ReplyPlaceholder[];
};

/**
 * Replace the `{{slot}}`s a block knows with the seller's values; any slot left
 * unfilled stays as `{{slot}}` so the block cannot be sent half-written. Returns
 * the filled text and the slots still open.
 */
export function applyTemplate(
  template: ReplyTemplate,
  values: Record<string, string>,
): { text: string; open: string[] } {
  const open: string[] = [];
  const text = template.body.replace(/\{\{([a-z]+)\}\}/gi, (match, slot: string) => {
    const value = (values[slot] ?? "").trim();
    if (value) return value;
    open.push(slot);
    return match;
  });
  return { text, open };
}

export const REPLY_TEMPLATES: readonly ReplyTemplate[] = [
  {
    id: "stock-confirmation",
    when: "A buyer taps Order and you confirm the item is available.",
    placeholders: [
      { slot: "item", fills: "the item, the way they wrote it (the dress, not “the one”)" },
      {
        slot: "delivery",
        fills:
          "how it reaches them: pickup, courier, your own delivery, and only the cost you actually charge",
      },
    ],
    body: "Hi, thanks for reaching out! Yes, the {{item}} is still available.\n\nDelivery: {{delivery}}.\n\nHow would you like to pay?",
  },
  {
    id: "out-of-stock",
    when: "The item is sold out and a buyer asks about it.",
    placeholders: [
      { slot: "item", fills: "the sold-out item" },
      {
        slot: "restock",
        fills:
          "an honest word: “restocking soon”, a date if you are sure of one, or “no date yet” — never a guaranteed day",
      },
      { slot: "similar", fills: "a similar item you have in stock, or “none” if you do not" },
    ],
    body: "Hi, thanks for the interest! Unfortunately the {{item}} is sold out.\n\nRestock: {{restock}}.\n\nIn the meantime I have {{similar}} if that works.\n\nI can keep this chat open and let you know the moment it is back.",
  },
  {
    id: "delivery-payment",
    when: "A buyer asks how delivery and payment work — the question behind every other one.",
    placeholders: [
      {
        slot: "delivery",
        fills:
          "your real delivery terms and your own delivery cost, or “pickup only” if that is all you offer",
      },
      {
        slot: "payment",
        fills:
          "how you actually accept payment: transfer, cash on delivery, your payment app — the way you and the buyer already do it",
      },
    ],
    body: "On delivery and payment, here is how I work:\n\nDelivery: {{delivery}}\nPayment: {{payment}}\n\nWe can agree the details here in the chat before anything is paid — that way both of us have the record.",
  },
  {
    id: "price-question",
    when: "A buyer asks about the price on a negotiable listing.",
    placeholders: [
      { slot: "item", fills: "the item" },
      {
        slot: "price",
        fills:
          "the number you will actually accept, or a small bundle if that is how you would rather sell it",
      },
      { slot: "bundle", fills: "a bundle or two-for offer, or “” to leave it out" },
    ],
    body: "Hi! The {{item}} is listed at the price shown, but {{price}}.\n\n{{bundle}}\n\nLet me know which you would like and I will hold it for you while we talk delivery.",
  },
  {
    id: "after-delivery",
    when: "The item has reached the buyer and you want to close it well.",
    placeholders: [
      { slot: "item", fills: "the item they just received" },
      { slot: "name", fills: "their name, if you know it — otherwise “there”" },
    ],
    body: "Thanks, {{name}} — glad the {{item}} reached you. If there is anything you would like to know or any issue, just reply here in the chat and I will sort it out.\n\nIf you are happy with it, a short review on the listing helps other buyers find me. A few words with what you liked is enough — no five stars required.",
  },
];

/**
 * The words a safe reply never contains. A seller's own `{{delivery}}` may say
 * “I deliver to Lagos”, but the platform must not ship a block that says it.
 */
export const FORBIDDEN_REPLY_PATTERNS: readonly RegExp[] = [
  /refund/i,
  /escrow/i,
  /\byour (money|payment|cash)\b.*(safe|safe with us|protected|guaranteed)/i,
  /guarantee/i,
  /free delivery/i,
  /we (will )?deliver/i,
  /\bSMS\b/i,
  /text (you|message)/i,
];

/** True when a finished block contains a promise the platform is not allowed to make. */
export function replyViolatesFences(text: string): boolean {
  return FORBIDDEN_REPLY_PATTERNS.some((pattern) => pattern.test(text));
}
