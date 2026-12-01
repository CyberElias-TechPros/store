/**
 * The sentences that have to travel with every "talk to this seller" button.
 *
 * Bizz hands a buyer to a stranger's WhatsApp chat and then leaves the room.
 * Everything after the tap — the price they settle on, the delivery they agree,
 * the money that moves — happens between two people we cannot see and do not
 * intermediate. That is the whole business model, and it is also the whole risk
 * model: the platform's only defence against an advance-payment scam is telling
 * the buyer, at the moment of the tap, what we are and are not.
 *
 * So these strings are a module, not inline JSX: the product page, the store
 * page, the explanation page, the footer and the buyer-safety policy all render
 * the same words, and launch-bash §22 reads them out of this file and requires
 * each one to appear in the rendered HTML. A notice that drifts off a page is a
 * promise the site stopped making at exactly the moment a buyer needed it.
 *
 * Kept separate from `./platform.ts` (what the platform does) and from the
 * policy documents (the legal position): this module is the operational warning
 * copy, short enough to sit under a button.
 */

/** One line, for the tightest space a warning can live in. */
export const PAYMENT_ROLE_LINE =
  "Bizz never handles your money. You agree payment and delivery with the seller in your own chat — nothing is paid on this site.";

/**
 * The advance-payment warning. Advance payment is how most marketplace fraud
 * actually happens in Nigeria: a transfer before delivery, to a number that
 * disappears. The warning therefore names the behaviour, not just the risk.
 */
export const ADVANCE_PAYMENT_WARNING =
  "Never pay in advance for goods you have not seen. Pay on delivery or in person where you can, and keep the chat as your record of what was promised. A seller who insists on a transfer before delivery and will not meet or show the item is telling you something — walk away and report the listing.";

/** What we cannot do for a buyer, stated before they need to discover it. */
export const PLATFORM_NOT_A_PARTY =
  "Bizz is not a party to any sale. We list shops, make them findable, and hand over the conversation; we do not hold money, arrange delivery, or guarantee any transaction, and we cannot refund you or settle a dispute. What we can do is hide a listing, suspend a store, and keep the record of why.";

/**
 * The trademark position. The product sends buyers to WhatsApp and says so,
 * which is nominative use — naming the destination. What would not be nominative
 * is wearing their glyph as our logo, which is why the brand mark is a shopping
 * bag (scripts/make-logo.py) and this sentence sits in every footer.
 */
export const TRADEMARK_NOTICE =
  "WhatsApp is a trademark of WhatsApp LLC / Meta Platforms, Inc. Bizz is an independent service, not affiliated with, endorsed by, or sponsored by WhatsApp or Meta. The WhatsApp name and symbol appear on this site only to show where a chat will open.";
