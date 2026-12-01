import type { Policy } from "../policy-types";

/**
 * Terms of use.
 *
 * The clause that carries the most weight is the one saying we are not a party
 * to the sale. The marketplace never touches the money: a buyer taps a listing
 * and lands in a WhatsApp chat with the vendor, and everything after that
 * happens between two people who found each other here. That is a product
 * decision made for launch (no payments, no escrow, no delivery), and the terms
 * have to say it in words a buyer will actually understand before they pay a
 * stranger — not bury it in a liability clause.
 */
export const TERMS: Policy = {
  slug: "terms",
  path: "/terms",
  title: "Terms of use",
  shortTitle: "Terms",
  description: `The agreement between you and {{brand}} — what the marketplace is, what it is not, and who is responsible when a sale goes wrong.`,
  status: "draft",
  effectiveDate: null,
  sections: [
    {
      heading: "What {{brand}} is",
      blocks: [
        {
          kind: "paragraph",
          text: "{{brand}} gives Nigerian merchants a permanent public page for the things they sell, so a product posted once keeps being found instead of sinking to the bottom of a WhatsApp Status or an Instagram feed. Buyers browse, search, and tap a listing to open a WhatsApp chat with the merchant.",
        },
        {
          kind: "paragraph",
          text: "By using the site you agree to these terms. If you are using it for a business, you are agreeing on that business's behalf and confirming you can commit it.",
        },
      ],
    },
    {
      heading: "What {{brand}} is not",
      blocks: [
        {
          kind: "list",
          items: [
            "We are not a party to any sale. The contract is between the buyer and the merchant.",
            "We do not hold, move or escrow money. Nothing is paid through this site.",
            "We do not deliver anything, inspect anything, or guarantee the quality, authenticity or availability of a listing.",
            "We do not arbitrate disputes. We can remove a listing or a merchant; we cannot get your money back.",
            "We do not verify merchants. There are no verification badges in this version, and the absence of a warning is not an endorsement.",
          ],
        },
        {
          kind: "note",
          text: "If you are buying: treat this as you would any classifieds site. Ask questions on WhatsApp, confirm the price and the condition, agree how you will pay and collect, and prefer paying on delivery or meeting in person for anything valuable. Nothing about a listing appearing here means we have vouched for it.",
        },
      ],
    },
    {
      heading: "Your account",
      blocks: [
        {
          kind: "list",
          items: [
            "You sign in with an emailed link. There are no passwords, so the security of your account is the security of your email inbox.",
            "One merchant account per person or business, and one store per merchant in this version.",
            "Everything published from your account is your responsibility, including anything published by someone you gave the link to.",
            "Tell us at {{supportEmail}} if your account is being used without your permission.",
            "You must be 18 or older, and you must be legally able to sell what you list.",
          ],
        },
      ],
    },
    {
      heading: "Your listings and your content",
      blocks: [
        {
          kind: "paragraph",
          text: "You own what you publish. To operate the marketplace you grant us a licence to host, display, index, reproduce and distribute your store details, product text and photos — including in search results, sitemaps and category pages — for as long as the content is on the site. That licence ends when you delete the listing or your account.",
        },
        {
          kind: "paragraph",
          text: "You confirm that your photos are yours or that you have the right to use them, that your descriptions are accurate, and that nothing you publish breaks the law or infringes anyone's rights.",
        },
      ],
    },
    {
      heading: "Acceptable use",
      blocks: [
        {
          kind: "paragraph",
          text: "The [[merchant rules|/merchant-rules]] set out how listings must be written, and the [[prohibited items list|/prohibited-items]] sets out what cannot be sold here at all. Both are part of these terms. Do not:",
        },
        {
          kind: "list",
          items: [
            "List anything on the prohibited list, or use a listing to advertise it indirectly.",
            "Publish content that is false, misleading, counterfeit, hateful or sexual.",
            "Impersonate another business, brand or person, or use someone else's name, logo or photos.",
            "Scrape the site, crawl it beyond the published sitemaps, or overload it with automated requests.",
            "Harvest buyers' contact details from enquiries to send unsolicited messages.",
            "Attempt to reach another merchant's account or listings, or to escalate your own privileges.",
            "Resell access to the service or list on someone else's behalf without their agreement.",
          ],
        },
      ],
    },
    {
      heading: "Moderation and enforcement",
      blocks: [
        {
          kind: "paragraph",
          text: "Anyone can report a listing. An administrator reviews reports and may hide a listing, suspend a store, or dismiss the report. Decisions are recorded with a reason and a timestamp, and hiding a listing is reversible — a mistaken report can be undone without the merchant losing anything.",
        },
        {
          kind: "paragraph",
          text: "We do not promise to review every listing before it goes live, and we are not obliged to act on every report. We may remove content or refuse a merchant at our discretion, including for behaviour off the site that we become aware of. Where we can, we will tell you why.",
        },
      ],
    },
    {
      heading: "Fees",
      blocks: [
        {
          kind: "paragraph",
          text: "The marketplace is free during launch. There is no listing fee, no subscription and no commission, because we take no part in the payment. If that changes, we will say so on this page, email you before it takes effect, and no charge will ever apply to a listing you published while the service was free.",
        },
      ],
    },
    {
      heading: "WhatsApp",
      blocks: [
        {
          kind: "paragraph",
          text: "Enquiries are delivered by opening WhatsApp from your own device. We only create click-to-chat links: we never send messages on your behalf, never message your contacts, and never read your chats. Your use of WhatsApp is governed by WhatsApp's own terms, and the number you publish is visible to anyone who views your listing.",
        },
      ],
    },
    {
      heading: "Availability and changes",
      blocks: [
        {
          kind: "paragraph",
          text: "We aim to be available all the time and we monitor the site continuously, but we do not promise uninterrupted service. Features may change, be limited or be withdrawn, particularly while the product is young. We may also stop serving a region or a category. We will keep your data recoverable through the deletion and export routes described in the [[privacy policy|/privacy]].",
        },
      ],
    },
    {
      heading: "Intellectual property",
      blocks: [
        {
          kind: "paragraph",
          text: "The site, its design and its code are ours. Other merchants' names, marks and photos are theirs — do not copy them. If someone has used your photographs or your brand on a listing here, report it from that listing's page and tell us at {{supportEmail}}; counterfeit and infringing listings are removed.",
        },
      ],
    },
    {
      heading: "Liability",
      blocks: [
        {
          kind: "paragraph",
          text: "We provide the marketplace as it is. To the fullest extent permitted by law we are not liable for indirect or consequential loss, for lost profits, or for anything that happens between you and another user of the site — including goods that never arrive, goods that are not as described, and payments you cannot recover. Nothing in these terms limits liability that cannot lawfully be limited, including for fraud, death or personal injury caused by negligence.",
        },
      ],
    },
    {
      heading: "Ending your use of the service",
      blocks: [
        {
          kind: "paragraph",
          text: "You can delete your account at any time from [[your settings page|/dashboard/settings]], which removes your store, listings and photos as described in the [[privacy policy|/privacy]]. We may suspend or close an account that breaks these terms. Both survive the end of your use: your content licence ends, but the moderation record of what was published and why it was removed stays.",
        },
      ],
    },
    {
      heading: "Law and disputes",
      blocks: [
        {
          kind: "paragraph",
          text: "These terms are governed by the laws of the Federal Republic of Nigeria, and the courts of Lagos State have jurisdiction. Before involving a court, write to {{supportEmail}} — most problems here are a listing that should be corrected or removed, which we can fix in a day.",
        },
      ],
    },
    {
      heading: "Contact",
      blocks: [
        {
          kind: "paragraph",
          text: "{{supportEmail}}. We read everything sent there, including abuse reports and requests about your data.",
        },
      ],
    },
  ],
};
