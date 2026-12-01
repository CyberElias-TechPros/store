import type { Policy } from "../policy-types";

/**
 * Prohibited items.
 *
 * This is the list a moderator enforces against, so it is written as decisions
 * rather than principles: each entry names what is removed, and the conditional
 * section names what is allowed *with* a requirement attached. Ambiguity here is
 * not a legal nicety — it is the difference between a hide that a merchant
 * accepts and one they appeal for a week.
 *
 * The report reason "prohibited item" on every product page points back here, so
 * the person filing a report and the person acting on it are reading the same
 * document.
 */
export const PROHIBITED_ITEMS: Policy = {
  slug: "prohibited-items",
  path: "/prohibited-items",
  title: "Prohibited and restricted items",
  shortTitle: "Prohibited items",
  description: `What cannot be sold on {{brand}} at all, what is allowed only with conditions, and what happens when we find it.`,
  status: "approved",
  effectiveDate: "2026-11-30",
  sections: [
    {
      heading: "How to read this",
      blocks: [
        {
          kind: "paragraph",
          text: 'Prohibited means it cannot be listed here, and a listing for it will be hidden on sight — including a listing that advertises it indirectly, or that says "DM for details" about it. Restricted means it may be listed if the condition attached to it is met.',
        },
        {
          kind: "paragraph",
          text: "This list is not exhaustive. If an item is illegal to sell in Nigeria, or would put a buyer at risk, it is not allowed here even if no category below names it. If you are unsure, ask at {{supportEmail}} before listing.",
        },
      ],
    },
    {
      heading: "Prohibited",
      blocks: [
        {
          kind: "table",
          head: ["Category", "What it covers", "Why"],
          rows: [
            [
              "Weapons",
              "Firearms, ammunition, parts and conversions; knives sold as weapons; machetes marketed for harm; tasers, pepper spray; explosives, detonators, fireworks above consumer grade",
              "Illegal to sell without a licence that no marketplace listing can demonstrate, and the harm is immediate",
            ],
            [
              "Drugs and unlicensed medicines",
              'Narcotics and controlled substances; anything sold for getting high, including "herbal highs"; prescription medicine without a licence; unregistered slimming, fertility and sexual-performance products',
              "Buyers ingest these on the strength of a photograph and a description",
            ],
            [
              "Stolen goods",
              "Anything you do not own or have no right to sell, including items still under a loan or hire-purchase agreement, and goods with serial numbers removed or filed off",
              "We remove the listing and, where a crime is reported to us, we keep the record and cooperate",
            ],
            [
              "Counterfeits",
              'Replica or "first copy", "original quality", "1:1" goods; fake designer clothing, bags, shoes, watches, perfume; copied media and software; unauthorised use of a brand\'s name or logo to imply authenticity',
              "It is fraud dressed as a discount, and it is the report we receive most often",
            ],
            [
              "Fake documents and money",
              "IDs, passports, driver's licences, certificates, transcripts, registration documents, permits; counterfeit naira or foreign currency; equipment for making it",
              "No legitimate listing looks like this",
            ],
            [
              "People, body parts and wildlife",
              "Any offer involving a person, including marriage, surrogacy or labour brokerage; human remains, organs, blood, bones; ivory, pangolin scales, protected wildlife and their products",
              "Illegal, and in the case of people, indefensible",
            ],
            [
              "Sexual content and services",
              'Pornography; nudity sold as content; sexual services or arrangements, including "runs" and companionship listings; sex toys and enhancement products advertised explicitly',
              "This is a general marketplace that families browse, and the arrangement trade is a vector for exploitation",
            ],
            [
              "Hacking, accounts and data",
              "Stolen or cloned accounts of any service; SIM-swap and OTP services; card details; customer or voter lists; spyware, keyloggers, bulk-scraping tools; fake followers, engagement or reviews",
              "Selling other people's data or access is the harm, regardless of the price",
            ],
            [
              "Unlicensed money and schemes",
              'Loans offered without a licence; forex, crypto or "investment" packages promising returns; Ponzi, pyramid and "bring two people" schemes; gambling and betting services; insurance sold without authorisation',
              "These take money from the people least able to lose it, and no marketplace listing can prove the licence",
            ],
            [
              "Hate and harassment",
              "Anything promoting hatred or violence against people by ethnicity, religion, region, sex, disability or sexuality; items sold to humiliate or threaten; content inciting a crime",
              "Removed on sight, and the store is usually suspended with it",
            ],
            [
              "Unsafe and hazardous goods",
              "Adulterated or expired food and cosmetics; products with dangerous levels of a banned substance, including skin-bleaching products containing hydroquinone or mercury; recalled goods; unlabelled chemicals; substandard electrical goods that present a fire risk",
              "The buyer has no way to test any of this from a photo",
            ],
            [
              "Regulated services",
              "Pre-registered or cloned SIM cards; NIN, BVN or CAC registration services offered on someone else's behalf; exam malpractice services; import permits or clearing services offered fraudulently",
              "These exist to launder a requirement the buyer cannot meet themselves",
            ],
          ],
        },
      ],
    },
    {
      heading: "Restricted — allowed with conditions",
      blocks: [
        {
          kind: "table",
          head: ["Item", "Condition"],
          rows: [
            [
              "Alcohol",
              "The listing must state that the buyer must be 18 or older, and the store city must be one where you are permitted to sell it. No sales marketed to students or minors",
            ],
            [
              "Tobacco and vapes",
              "Age-restricted in the listing text, with no health or lifestyle claim attached. No flavoured products marketed to minors",
            ],
            [
              "Food and groceries",
              "State the expiry or best-before date where there is one, and include the NAFDAC registration number for anything packaged and regulated. Nothing homemade may be sold with a health claim",
            ],
            [
              "Medicines and supplements",
              "Only over-the-counter products you are licensed to sell, with the NAFDAC number in the description. No prescription items, no dosage advice, no claim to treat or cure",
            ],
            [
              "Refurbished, used or ex-foreign items",
              'The condition must be stated in the description, not implied by the price. "Refurbished", "used", "ex-UK" or "factory second" must appear in the listing text',
            ],
            [
              "Electronics and phones",
              "State whether the item is new, refurbished or used, and whether it is unlocked. Do not remove or obscure an IMEI or serial number, and do not list a device you cannot prove you own",
            ],
            [
              "Cosmetics and skincare",
              'List the product name and the manufacturer. No bleaching, lightening or "7-day results" claims, and no product containing a banned substance',
            ],
            [
              "Baby and children's products",
              "New or in safe, clean condition, and never a recalled item. Car seats, cribs and anything a child sleeps in must be sold as safety-compliant and must not be second-hand where a standard forbids it",
            ],
            [
              "Live animals",
              "Only livestock and pets that may lawfully be sold, with the location stated so the buyer can see the animal before paying. No endangered or protected species, and no animal sold for fighting",
            ],
            [
              "Religious and traditional items",
              "Allowed as physical goods. Not allowed where the listing promises a spiritual outcome for money, or involves an animal or a person",
            ],
          ],
        },
      ],
    },
    {
      heading: "What happens when we find one",
      blocks: [
        {
          kind: "list",
          items: [
            "The listing is hidden. It stops resolving publicly at once — it disappears from search, its category, its city page, the store page and the sitemaps without waiting for a cache.",
            "The reason is recorded against the report and in an audit log. It is not shown in your dashboard — write to {{supportEmail}} and we will tell you what was reported.",
            "If the item is on the prohibited list, the store is usually suspended as well, because a merchant who lists a counterfeit or a weapon has told us something about the rest of the catalogue.",
            "For anything illegal, we keep the record of what was published and who published it, and we will cooperate with law enforcement.",
            "Hiding is reversible where the problem was the listing rather than the merchant — correct it, tell us, and it goes back up at the same web address.",
          ],
        },
        {
          kind: "note",
          text: "Reports are reviewed by a person, and every decision is written to an audit log with a reason and a timestamp. We are not able to review every listing before it goes live, so a report from a buyer is often what surfaces a problem — which is why the report button is on every product page and needs no account.",
        },
      ],
    },
    {
      heading: "Report an item",
      blocks: [
        {
          kind: "paragraph",
          text: "Every product page has a report link. Pick the reason — counterfeit, prohibited item, offensive content, wrong category, scam or fraud, or something else — and add a note if you can. You do not need an account, and your note is read by whoever reviews it, so do not put your own contact details in it unless you want them seen.",
        },
        {
          kind: "paragraph",
          text: "For something urgent — a weapon, a child at risk, or a listing that appears to be part of a fraud in progress — email {{supportEmail}} as well.",
        },
      ],
    },
  ],
};
