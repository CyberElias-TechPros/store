/**
 * What the platform is, as data.
 *
 * The homepage summarises this and `/how-it-works` explains it in full. Both
 * read the same arrays, because the one thing an explanation must not do is
 * contradict itself two pages later: a buyer who reads "we never touch the
 * money" on the homepage and finds a checkout on the explainer has been lied
 * to by the marketing, not by the product.
 *
 * Every claim here is a description of code that exists — see the note on each
 * block for the file that makes it true. `scripts/launch-bash.sh` §21 renders
 * `/how-it-works` and asserts the load-bearing strings are present, so a claim
 * that stops being true fails a gate rather than shipping.
 */

/** How a seller gets to a live shop. Rendered as an ordered list on both pages. */
export const VENDOR_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "Open your store with your WhatsApp number",
    body: "No app to install, no card details, no developer. Business name, number, city — done in under a minute.",
  },
  {
    title: "List each item once",
    body: "Photo, name, price. It stays live until you change it, and it gets a web address that Google can find.",
  },
  {
    title: "Share one link, answer on WhatsApp",
    body: "One link in your bio or Status replaces twenty images. Buyers tap and land in your chat with the item and price already typed.",
  },
];

/** How a buyer gets from browsing to a conversation. */
export const BUYER_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "Search or browse the market",
    body: "Filter by category, city or price. Everything listed is published by a real vendor with a real WhatsApp number.",
  },
  {
    title: "Tap Order on WhatsApp",
    body: "The message is already written with the item and the price, so you skip the awkward “is this still available?”.",
  },
  {
    title: "Agree payment and delivery in chat",
    body: "Transfer, cash on delivery, pickup — however you and the vendor already do it. We never hold your money.",
  },
];

/**
 * WhatsApp Status against a permanent store. The right-hand column is the
 * product; the left is what it replaces. No row may claim something the code
 * does not do — "Found on Google" is true because the sitemaps, canonicals and
 * indexable meta are real (`src/modules/seo`).
 */
export const STATUS_VS_STORE: ReadonlyArray<
  readonly [label: string, status: string, store: string]
> = [
  ["Lifespan of a post", "24 hours", "Permanent"],
  ["Who can see it", "Saved contacts only", "Anyone on the internet"],
  ["Daily effort", "Repost everything", "Nothing, or one new item"],
  ["Found on Google", "No", "Yes"],
  ["Searchable by buyers", "No", "Yes"],
  ["One link for your bio", "No", "Yes"],
];

/**
 * The boundaries of the product, stated as plainly as the promises.
 *
 * Each line names the file that enforces it, so the copy is reviewable against
 * the code rather than against somebody's memory:
 *   money     — there is no payment integration anywhere in `src/`
 *   chats     — `go.whatsapp.$token.tsx` 302s to wa.me and records a count only
 *   messages  — `enquiries/message.ts` builds the text; WhatsApp sends it
 *   commission— README: free during launch, no entitlement checks (gate §13)
 */
export const WHAT_BIZZ_NEVER_DOES: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "It never touches the money",
    body: "There is no checkout and no payment integration — the platform holds nothing. You and the buyer agree transfer, cash on delivery or pickup in your own chat, and the buyer can still ask about several items in one message. What the site does now is count stock and show a sale price honestly; it still does not take a payment.",
  },
  {
    title: "It never reads the chat",
    body: "The button hands the buyer to WhatsApp and records that a hand-off happened — one row with a timestamp. The conversation itself never passes through this site.",
  },
  {
    title: "It never takes a cut of a sale",
    body: "There is no commission and no checkout: the price the buyer agrees in the chat is the price the seller keeps, whatever plan the shop is on. Optional plans (Starter is free; Pro and Business add more listings, video and a verified badge) and optional product boosts are charged as a flat monthly or one-off fee — never as a percentage of anything sold.",
  },
  {
    title: "It never owns your customers",
    body: "Buyers message your WhatsApp number directly. There is no in-app inbox that would let anyone — including us — insert themselves between you and a repeat customer.",
  },
];

/** What the site does do, so the boundaries above do not read as "nothing happens". */
export const WHAT_BIZZ_DOES: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "Keeps your listings alive",
    body: "Every item has its own address that does not expire, so a link you posted three months ago still opens the same product.",
  },
  {
    title: "Puts you in front of strangers",
    body: "Published listings, storefronts, populated categories and cities are listed in sitemaps so search engines can discover them. Bizz search results are for browsing within the site, not for search engine indexing.",
  },
  {
    title: "Pre-writes the first message",
    body: "The hand-off opens WhatsApp with the item, the price and your store link already typed, so a buyer does not have to compose anything.",
  },
  {
    title: "Counts what happens",
    body: "Product views and chat hand-offs, per item, in your dashboard. That is the whole analytics story — no ad pixels, no third-party trackers.",
  },
];

/**
 * Questions a person actually asks before trusting a marketplace with their
 * WhatsApp number. Rendered as native `<details>` elements: they work with
 * JavaScript disabled and they are keyboard-operable without any script.
 *
 * The answers describe behaviour that exists. Where an answer points at a rule,
 * it links the page that carries the rule rather than paraphrasing it, so there
 * is one source of truth for each promise.
 */
export const PLATFORM_FAQ: ReadonlyArray<{
  question: string;
  answer: string;
  link?: { to: string; label: string };
}> = [
  {
    question: "Do I need a website, a domain or a developer?",
    answer:
      "No. You sign in with an email link, open a store with your business name, city and WhatsApp number, and your shop is published at its own address. There is nothing to install and nothing to host.",
  },
  {
    question: "How do buyers pay me?",
    answer:
      "However they pay you now. The button opens a WhatsApp chat with your number and the message pre-written; payment and delivery are agreed between the two of you. This site has no checkout and holds no money.",
  },
  {
    question: "What does the site record about a click?",
    answer:
      "That a hand-off happened: the item, the time, and whether the visitor arrived from a link preview or a real browser. Bots and link previews are redirected but not counted. The contents of the chat are never visible to us.",
  },
  {
    question: "What happens when something sells out?",
    answer:
      "Mark it sold out and it stays on the shelf with an “Ask about restock” button instead of disappearing — buyers keep asking about it, and a hidden item cannot be found on Google either. You can restock or archive it from the same screen.",
  },
  {
    question: "Can I change my WhatsApp number later?",
    answer:
      "Yes, in your dashboard settings. There is a “Test my chat” link next to the field so you can confirm the new number opens the right conversation before any buyer uses it.",
    link: { to: "/dashboard/settings", label: "Open dashboard settings" },
  },
  {
    question: "How do I delete my account?",
    answer:
      "Dashboard settings, at the bottom: type your store's address to confirm and the account, the store and its listings are removed. Admin accounts cannot delete themselves, so moderation history always keeps a valid actor.",
    link: { to: "/dashboard/settings", label: "Open dashboard settings" },
  },
  {
    question: "What data do you keep about me?",
    answer:
      "The minimum a marketplace needs: your email, your store details, your listings, and the hand-off counts. The privacy policy lists every field, the legal basis, your rights under the Nigeria Data Protection Act 2023 and how to complain to the NDPC.",
    link: { to: "/privacy", label: "Read the privacy policy" },
  },
  {
    question: "What am I not allowed to sell?",
    answer:
      "The prohibited list is short and explicit — among other things weapons, drugs, stolen goods, counterfeit items, live animals and anything requiring a licence you do not hold. Listings are reviewed by a person, not only by a filter.",
    link: { to: "/prohibited-items", label: "Read the prohibited items list" },
  },
  {
    question: "Somebody listed something against the rules. What happens?",
    answer:
      "Report it from the listing. A report commits us to a first human look within 24 hours, and a listing that breaks the merchant rules is hidden while the seller is told why.",
    link: { to: "/merchant-rules", label: "Read the merchant rules" },
  },
];

/**
 * The three moves that make the product work, for the explainer's opening.
 * Kept separate from the step lists because these describe the mechanism, not
 * the to-do list.
 */
export const HOW_A_SALE_WORKS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "A listing is a page, not a post",
    body: "Each item gets its own address with its photo, price, stock state and the seller behind it. It stays there until the seller changes it, which is the whole difference from a Status that expires at midnight.",
  },
  {
    title: "The button is a signed hand-off",
    body: "“Order on WhatsApp” does not link to wa.me directly. It links to a one-time signed address on this site, which records the click and then redirects to the seller's WhatsApp with the message already written. Tamper with the signature and it 404s instead of opening somebody else's chat.",
  },
  {
    title: "The seller sees the numbers, not the messages",
    body: "Views and hand-offs per item land in the dashboard, which is enough to know what to restock, rewrite or photograph again — and stops short of anything resembling reading a private conversation.",
  },
];
