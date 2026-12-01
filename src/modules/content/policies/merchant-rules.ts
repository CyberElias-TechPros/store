import type { Policy } from "../policy-types";

/**
 * Merchant rules.
 *
 * Separate from the terms because the audience is different: the terms protect
 * the marketplace, these tell a seller on their first afternoon what will get a
 * listing hidden. Every rule here maps onto something the moderation system can
 * actually enforce — a report reason, a hide, a suspension — and the enforcement
 * ladder is written down because "we may remove things" is not a rule anyone can
 * plan around.
 */
export const MERCHANT_RULES: Policy = {
  slug: "merchant-rules",
  path: "/merchant-rules",
  title: "Merchant rules",
  shortTitle: "Merchant rules",
  description: `How to write a listing that stays published on {{brand}}, and what happens when one breaks the rules.`,
  status: "approved",
  effectiveDate: "2026-11-30",
  sections: [
    {
      heading: "The one rule",
      blocks: [
        {
          kind: "paragraph",
          text: "List what you actually have, at the price you will actually charge, and answer when someone messages you. Everything below is a consequence of that.",
        },
        {
          kind: "paragraph",
          text: "A marketplace where buyers learn that listings are unreliable dies fast, and it dies in the WhatsApp thread where the buyer says so. These rules exist to protect the merchants who are honest, not to police them.",
        },
      ],
    },
    {
      heading: "Listing accuracy",
      blocks: [
        {
          kind: "list",
          items: [
            "Use your own photographs of the actual item. Stock images from a supplier's catalogue, screenshots of another vendor's listing, or watermarked photos from a marketplace are not allowed.",
            "The price is in naira and is the price a buyer will pay, not a starting point for negotiation and not a price that only applies if they buy ten.",
            "Say what condition the item is in. If it is used, refurbished, ex-UK, a display unit, or a factory second, put that in the description — buyers cannot see the item, so the words have to do the work.",
            "Mark it out of stock when it is gone. A listing that keeps attracting messages for something you sold three weeks ago wastes your time and the buyer's.",
            "Do not put your WhatsApp number, Instagram handle, bank details or a price negotiation in the description. The enquiry button already opens a chat, and contact details in listing text are how a listing gets used to spam or defraud.",
            'One product per listing. A listing that says "ankara gowns, shoes, bags, belts — DM for prices" is a shop sign, not a product, and it cannot be searched for or reported accurately.',
          ],
        },
      ],
    },
    {
      heading: "Your store",
      blocks: [
        {
          kind: "list",
          items: [
            "One store per merchant in this version, with one business name. Do not open a second store to relist something that was hidden.",
            "Your store address is permanent once buyers have it. Renaming a product does not change its web address, precisely so the link you printed on a package or posted in a Status keeps working.",
            'Do not name your store after a brand you do not own, or in a way that suggests an affiliation you do not have. "Nike Lagos" is not available to a merchant who resells assorted trainers.',
            "The city you list should be where you actually are, because buyers use it to judge whether collection is possible.",
          ],
        },
      ],
    },
    {
      heading: "Answering buyers",
      blocks: [
        {
          kind: "list",
          items: [
            "Your WhatsApp number is public on every listing. Use a number you answer, and expect messages from strangers.",
            "Do not raise the price after someone enquires. Bait pricing — listing low to collect messages — is the fastest way to be reported and suspended.",
            "Do not add a buyer to a broadcast list or a group without asking them first. They messaged you about one item; that is not consent to be marketed to.",
            "Do not ask a buyer to pay into a personal account for an item you do not have. We cannot see those chats, but when a buyer reports it we act on the report.",
          ],
        },
      ],
    },
    {
      heading: "What you cannot sell",
      blocks: [
        {
          kind: "paragraph",
          text: "The [[prohibited items list|/prohibited-items]] is the full list, and it includes the categories we will remove on sight: weapons, drugs and unlicensed medicines, stolen goods, counterfeits, fake documents and currency, human remains and protected wildlife, sexual content and services, hacking tools and personal data, unlicensed financial products and get-rich schemes, and hate content.",
        },
        {
          kind: "paragraph",
          text: "Some items are allowed with conditions — alcohol, tobacco, food, medicines, refurbished electronics, and anything else a regulator has a hand in. The conditions are on that page. If you are unsure whether an item is allowed, ask at {{supportEmail}} before you list it.",
        },
      ],
    },
    {
      heading: "Claims you must not make",
      blocks: [
        {
          kind: "list",
          items: [
            'That an item is genuine, original or authorised when it is not. "Original quality", "first copy" and "1:1" all mean counterfeit, and everyone knows it.',
            "That a product cures, treats or prevents an illness, including fertility, weight, skin-bleaching and sexual-performance claims. These are the reports we act on fastest, because they hurt people.",
            "That you are verified, approved, endorsed or partnered with {{brand}} or with any brand. We issue no badges in this version.",
            "Guaranteed returns, guaranteed profit or guaranteed delivery that you cannot honour.",
            "Testimonials, screenshots of transfers, or reviews you made up.",
          ],
        },
      ],
    },
    {
      heading: "Your own legal responsibilities",
      blocks: [
        {
          kind: "paragraph",
          text: "You are running a business and we are only the shop window. You are responsible for registering your business where required, for the taxes on what you sell, for any licence or permit an item needs, for product safety and labelling (including NAFDAC registration numbers where they apply), for registering devices that require it, and for honouring the consumer rights your buyers have under Nigerian law. Selling here does not transfer any of that to us.",
        },
      ],
    },
    {
      heading: "How enforcement works",
      blocks: [
        {
          kind: "table",
          head: ["Step", "What happens", "Effect"],
          rows: [
            [
              "1. A report",
              "Anyone reports a listing, with a reason and an optional note. No sign-in needed",
              "Nothing changes publicly yet; it enters the moderation queue",
            ],
            [
              "2. Review",
              "An administrator reads the report and the listing",
              "Either dismissed with a reason, or acted on",
            ],
            [
              "3. Listing hidden",
              "The product is set to hidden",
              "Gone from its page, search, category, city and store pages and the sitemaps — immediately, with no cache purge. Your dashboard still shows the listing, marked as hidden",
            ],
            [
              "4. Reinstated, or escalated",
              "A hidden listing can be republished by you or by an administrator; a pattern of reports can escalate",
              "Reinstating restores the same web address, so links you already shared keep working",
            ],
            [
              "5. Store suspended",
              "For serious or repeated breaches, the whole store is suspended",
              "Your store page and every product in it stop resolving. You can still sign in and see why",
            ],
            [
              "6. Removed",
              "A suspended store that stays suspended, or an account deleted",
              "Listings and photos are deleted. The moderation record of what was published and why it was removed is kept",
            ],
          ],
        },
        {
          kind: "note",
          text: "Every enforcement decision is written to an audit log with the administrator, the action, the target and the reason. Hiding is reversible by design: a mistaken report should cost a merchant an afternoon, not their listings.",
        },
      ],
    },
    {
      heading: "Appealing a decision",
      blocks: [
        {
          kind: "paragraph",
          text: "Write to {{supportEmail}} with your store address and, if you have it, the listing that was hidden. Say what you think is wrong and what you have changed. Appeals about accuracy are usually resolved by correcting the listing — send us the corrected text or photos and we will reinstate it. Appeals that ask us to keep a prohibited item published will not succeed, whatever the reason.",
        },
        {
          kind: "paragraph",
          text: "You can see the state of every listing yourself in your [[dashboard|/dashboard]] — published, draft or hidden — and republish a hidden one yourself once you have corrected it. We do not show reports or the reviewer's reason in the dashboard; write to {{supportEmail}} and we will tell you what was reported and what needs to change.",
        },
      ],
    },
    {
      heading: "What we do not do for you",
      blocks: [
        {
          kind: "paragraph",
          text: "We do not hold money, deliver goods, inspect items, chase a buyer who has not paid, or resolve a dispute between you and a buyer. We publish your listing, count the views and the enquiries, and hand the buyer to your WhatsApp. If you need payment protection or delivery, that is your arrangement to make with the buyer — and the [[terms|/terms]] say plainly that the sale is not ours.",
        },
      ],
    },
  ],
};
