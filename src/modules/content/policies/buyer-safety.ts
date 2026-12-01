import type { Policy } from "../policy-types";
import {
  ADVANCE_PAYMENT_WARNING,
  PAYMENT_ROLE_LINE,
  PLATFORM_NOT_A_PARTY,
  TRADEMARK_NOTICE,
} from "../safety";

/**
 * Buyer safety and payments.
 *
 * The four original policy pages answer "what do you do with my data" and "what
 * are the rules". None of them answered the question a buyer actually has at the
 * moment of the tap: *who holds my money, and what happens if this goes wrong?*
 * For a marketplace whose entire payment flow is "two strangers in a chat", that
 * silence is not neutrality — it is the gap an advance-payment scam lives in.
 *
 * Every claim here is a claim about what the software does. There is no escrow,
 * no checkout, no refund button, and no dispute form, and the page says so in
 * those words rather than implying a protection we would then have to build.
 * The red-flag list and the "what we can do" list are the same four enforcement
 * actions the moderation service implements — no outcome is promised that
 * `applyEnforcement` cannot produce.
 */
export const BUYER_SAFETY: Policy = {
  slug: "buyer-safety",
  path: "/buyer-safety",
  title: "Buying safely: money, delivery and what Bizz is not",
  shortTitle: "Buying safely",
  description: `How payment works on {{brand}}: it does not, here. What to check before you pay a seller, the red flags that mean walk away, and exactly what we can and cannot do when a sale goes wrong.`,
  status: "approved",
  effectiveDate: "2026-11-30",
  sections: [
    {
      heading: "In short",
      blocks: [
        {
          kind: "list",
          items: [
            PAYMENT_ROLE_LINE,
            "There is no checkout, no card form, no escrow and no refund button anywhere on this site. If a page ever asks you to pay {{brand}}, it is not {{brand}}.",
            "The seller you message is the whole counterparty: the price you settle on, the delivery you agree, and the money that moves are between the two of you.",
            PLATFORM_NOT_A_PARTY,
          ],
        },
      ],
    },
    {
      heading: "How a purchase actually works here",
      blocks: [
        {
          kind: "table",
          head: ["Step", "Who does it", "What {{brand}} does"],
          rows: [
            [
              "You tap “Order on WhatsApp”",
              "You",
              "Opens a chat to the seller's number with the item and price already typed. We count the click; we never read the chat",
            ],
            [
              "You agree price, quantity and delivery",
              "You and the seller, in the chat",
              "Nothing. The agreement lives in your chat, which is your record of it",
            ],
            [
              "You pay",
              "You, directly to the seller — cash on delivery, transfer, or whatever you both agree",
              "Nothing touches this site. We take no cut, so there is no payment for us to hold, lose or refund",
            ],
            [
              "The seller delivers or hands over",
              "The seller",
              "Nothing. Delivery is the seller's obligation to you, not ours",
            ],
            [
              "Something is wrong",
              "You report the listing",
              "We read the report, and we can hide the listing or suspend the store. We cannot get your money back",
            ],
          ],
        },
        {
          kind: "note",
          text: "Because we take no part in the payment, we also have no way to verify that a seller shipped anything, and no leverage beyond removing them from the market. Treat that as the price of a marketplace that charges nobody anything: it is honest, and it is limited.",
        },
      ],
    },
    {
      heading: "Before you pay anyone",
      blocks: [
        {
          kind: "list",
          items: [
            "Check the store page: how long it has been listed, how many items it carries, and whether the city matches the one you were told.",
            "Ask for a photo or a short video of the actual item, today, not the listing photo. Listing photos can be older than the stock.",
            "Agree the total in the chat, including delivery, before anything moves. “We'll settle that later” is where disputes start.",
            "Prefer paying when the item is in front of you. If delivery is unavoidable, prefer a method that leaves a record and a named recipient.",
            "Keep the chat. It is the only written record of what was promised, and it is what a report is decided on.",
          ],
        },
        {
          kind: "note",
          text: ADVANCE_PAYMENT_WARNING,
        },
        {
          kind: "paragraph",
          text: "A store may publish its own delivery and payment terms; where it has, they appear on the store page above the chat button. Read them before you agree anything in the chat — and treat a chat that contradicts them as a warning, not a negotiation.",
        },
      ],
    },
    {
      heading: "Red flags: walk away and report",
      blocks: [
        {
          kind: "list",
          items: [
            "A seller who demands a transfer before delivery and refuses to meet, to video-call, or to show the item.",
            "A price that drops the moment you hesitate. Bait pricing — listing low to collect messages — is a suspension offence under the [[merchant rules|/merchant-rules]].",
            "A chat that moves you off WhatsApp to a “payment link”, a form, or a site that looks like this one. We will never send you a payment link, because we have no payments.",
            "A seller who asks you to pay a “{{brand}} fee”, “verification fee” or “delivery insurance” to us. There is no such fee; during launch the service is free for sellers and buyers alike.",
            "Brand-name goods at a fraction of retail price. Counterfeits are [[prohibited|/prohibited-items]] and are the single most reported category here.",
          ],
        },
      ],
    },
    {
      heading: "When a sale goes wrong",
      blocks: [
        {
          kind: "paragraph",
          text: "Report the listing from its page — no account needed, a reason and an optional note. Every report is read by a person; the [[merchant rules|/merchant-rules]] commit us to a first human look within 24 hours. The four things that can happen are the four things our moderation system does: the report is dismissed with a reason, the listing is hidden, the listing is republished after correction, or the whole store is suspended. Hiding keeps the page for old links, marked hidden; nothing is deleted, so evidence survives.",
        },
        {
          kind: "paragraph",
          text: "What we cannot do: refund you, freeze a transfer, compel a delivery, or arbitrate between two accounts of the same conversation. If money has moved and the seller has vanished, that is a matter for your bank and for the police — in Nigeria, report cyber-fraud to the Nigerian Police Force Cybercrime Unit or the EFCC, and your bank can sometimes recall a transfer made within hours. Write to {{supportEmail}} as well and we will tell you what was reported and what we did about the listing.",
        },
        {
          kind: "note",
          text: "The honest summary: we are a shop window and a phone book, not a bank, a courier or a court. Everything valuable about that — no commission, no checkout, no account for buyers — is the same thing that leaves the payment between you and the seller.",
        },
      ],
    },
    {
      heading: "Names and trademarks",
      blocks: [
        {
          kind: "paragraph",
          text: TRADEMARK_NOTICE,
        },
        {
          kind: "paragraph",
          text: "Our own mark is a shopping bag, drawn for this service and generated by a script in the public repository; it borrows nothing from anyone. See also the [[terms|/terms]] for the full allocation of responsibility, and [[how it works|/how-it-works]] for what happens between the tap and the chat.",
        },
      ],
    },
  ],
};
