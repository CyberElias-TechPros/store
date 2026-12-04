import { cx } from "~/ui/cx";

/**
 * Stars, drawn as an SVG path rather than a glyph.
 *
 * `★` renders differently — or not at all — depending on the font stack, and a
 * rating that collapses into a tofu box on an Android WebView is a rating nobody
 * can read. One path, one size, scaled by CSS.
 */
function Star({ filled, size }: { filled: boolean; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={filled ? "text-amber" : "text-ink-muted/30"}
      fill="currentColor"
    >
      <path d="M12 2.6l2.9 6.1 6.7.9-4.9 4.7 1.2 6.7L12 18l-5.9 3 1.2-6.7L2.4 9.6l6.7-.9L12 2.6z" />
    </svg>
  );
}

/**
 * A read-only rating.
 *
 * `aria-label` carries the number, because five SVGs announce as five SVGs. The
 * same label is what the star row is worth to someone using a screen reader, so
 * it is written as a sentence rather than as "4.5/5".
 */
export function StarRating({
  rating,
  count,
  size = 14,
  className,
  showCount = true,
  hiddenCount = 0,
}: {
  rating: number | null;
  count: number;
  size?: number;
  className?: string;
  showCount?: boolean;
  /** Reviews the seller hid after publication — always disclosed when > 0. */
  hiddenCount?: number;
}) {
  if (rating === null || count === 0) return null;

  // Round to the nearest whole star for display: a half star drawn on a 14px
  // icon is a smudge, and the number beside it carries the precision.
  const filled = Math.round(rating);

  return (
    <span className={cx("inline-flex items-center gap-1.5", className)}>
      <span
        className="inline-flex items-center gap-0.5"
        role="img"
        aria-label={`Rated ${rating} out of 5 from ${count} ${count === 1 ? "review" : "reviews"}`}
      >
        {[1, 2, 3, 4, 5].map((star) => (
          <Star key={star} filled={star <= filled} size={size} />
        ))}
      </span>
      <span className="tabular text-xs font-bold text-ink-2">{rating.toFixed(1)}</span>
      {showCount ? (
        <span className="text-xs font-medium text-ink-muted">
          ({count} {count === 1 ? "review" : "reviews"})
        </span>
      ) : null}
      {/* Disclosed rather than concealed. See `RatingSummary.hiddenCount`: a
          seller who can hide a review silently can hide every one-star review
          and show a clean five, which is exactly the manipulation reviews exist
          to prevent. */}
      {hiddenCount > 0 ? (
        <span className="text-xs font-medium text-ink-muted/80">
          · {hiddenCount} hidden by the seller
        </span>
      ) : null}
    </span>
  );
}

/**
 * The rating control in the submit form.
 *
 * A row of `<input type="radio">` hidden behind star labels: keyboard users get
 * arrow keys for free, screen readers announce "3 of 5 stars", and the form
 * still submits without JavaScript. A div with onClick has none of that.
 */
export function StarInput({
  value,
  onChange,
  name = "rating",
}: {
  value: number;
  onChange: (value: number) => void;
  name?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold text-ink">Your rating</legend>
      <div className="flex flex-row-reverse justify-end gap-1">
        {[5, 4, 3, 2, 1].map((star) => (
          <label
            key={star}
            className={cx(
              "cursor-pointer rounded-md p-1 transition-transform hover:scale-110",
              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-green has-[:focus-visible]:ring-offset-2",
            )}
          >
            <input
              type="radio"
              name={name}
              value={star}
              checked={value === star}
              onChange={() => onChange(star)}
              className="sr-only"
            />
            <span className={star <= value ? "block text-amber" : "block text-ink-muted/30"}>
              <Star filled size={28} />
            </span>
            <span className="sr-only">
              {star} {star === 1 ? "star" : "stars"}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
