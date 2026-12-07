/**
 * The only funnel this platform can honestly draw.
 *
 * It has two true numbers per listing: how many people opened the page, and how
 * many of them tapped through to WhatsApp. Everything after that happens in a
 * conversation the platform cannot see — so there is no "add to cart", no
 * "converted", and no revenue attribution to invent.
 *
 * What the pair does say is useful, and is the thing a vendor can act on:
 *
 * - **Viewed, never tapped.** The page is being found and not convincing. That
 *   is a photograph, a price or a description problem, and every one of those
 *   is fixable in the editor this afternoon.
 * - **Tapped (near) every time.** The listing works; there simply are not
 *   enough of the right people seeing it. That is a promotion problem, not a
 *   listing problem, and telling a vendor to rewrite a good listing wastes
 *   their day.
 * - **No views at all.** Nothing to conclude. A brand-new listing is not
 *   "underperforming"; it is new. Saying anything else is discouragement
 *   dressed as analytics.
 */

export type ListingFunnel = {
  views: number;
  chats: number;
  /** Chats per hundred views, or null when there is nothing to divide by. */
  rate: number | null;
  /** What the vendor should do about it, or null when there is no signal yet. */
  hint: string | null;
};

/**
 * A floor below which a rate is noise.
 *
 * Three views and no chats is not a broken listing — it is three people, one of
 * whom may have been the vendor checking their own page. Rates computed on tiny
 * numbers are how dashboards teach vendors to distrust dashboards.
 */
export const FUNNEL_MIN_VIEWS = 20;

export function listingFunnel(
  input: { viewCount: number; waClicks: number },
  opts: { minViews?: number } = {},
): ListingFunnel {
  const views = Math.max(0, Math.trunc(input.viewCount));
  const chats = Math.max(0, Math.trunc(input.waClicks));
  const minViews = opts.minViews ?? FUNNEL_MIN_VIEWS;

  // A click with no recorded view is real: the view counter skips bots, the
  // click counter does not care who you are. Trusting the larger number keeps
  // the rate from exceeding 100% and looking like a bug.
  const denominator = Math.max(views, chats);
  const rate = denominator > 0 ? Math.round((chats / denominator) * 100) : null;

  if (denominator < minViews) {
    return { views, chats, rate, hint: null };
  }
  if (chats === 0) {
    return {
      views,
      chats,
      rate,
      hint: `Seen ${denominator} times, no chats yet. The photo and the first line of the description are what people decide on.`,
    };
  }
  if (rate !== null && rate >= 25) {
    return {
      views,
      chats,
      rate,
      // High conversion is good news the vendor can act on: the listing does
      // not need rewriting, it needs more people.
      hint: "This listing converts well — more of the same, and consider a boost.",
    };
  }
  return { views, chats, rate, hint: null };
}
