import { useState } from "react";
import type { PublicReview, RatingSummary } from "~/modules/reviews/service";
import { StarInput, StarRating } from "./StarRating";

export type ReviewEligibility = {
  eligible: boolean;
  reason: "enquiry" | "account" | "already_reviewed" | "no_enquiry";
};

/**
 * Reviews on a product page: the average, the published list, and — only for
 * someone who messaged the seller — the form.
 *
 * The form is rendered client-side rather than server-side on purpose. Rendering
 * it into the HTML for a buyer who is not eligible (a crawler, someone arriving
 * cold from Google) would put "Write a review" in front of people who will only
 * be told no when they press it. The page starts from "not eligible" and
 * `useVisit` corrects it for the few browsers that are.
 */
export function ReviewSection({
  productSlug,
  summary,
  reviews,
  eligibility,
}: {
  productSlug: string;
  summary: RatingSummary;
  reviews: PublicReview[];
  eligibility: ReviewEligibility;
}) {
  const [state, setState] = useState<"idle" | "open" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  // Held here rather than read from the DOM because StarInput is a controlled
  // radio group — the stars a buyer sees and the number we POST must be one value.
  const [rating, setRating] = useState(0);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (rating < 1) {
      setError("Choose a star rating first.");
      return;
    }
    setState("sending");
    setError(null);
    try {
      const response = await fetch(`/api/v1/products/${encodeURIComponent(productSlug)}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating,
          title: form.get("title"),
          body: form.get("body"),
          authorName: form.get("authorName"),
        }),
      });
      const payload = (await response.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!response.ok || !payload.success) {
        setError(payload.error?.message ?? "Something went wrong. Try again.");
        setState("error");
        return;
      }
      setState("sent");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setState("error");
    }
  }

  // A page with no reviews and no eligible reviewer has nothing to say. Rendering
  // an empty "0 reviews" box would suggest the product is unrated, which reads
  // worse than silence.
  if (summary.count === 0 && !eligibility.eligible && state !== "sent") return null;

  return (
    <section className="mt-10 border-t border-line pt-8" id="reviews">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-extrabold tracking-tight text-ink">
          Buyer reviews
        </h2>
        <StarRating
          rating={summary.average}
          count={summary.count}
          hiddenCount={summary.hiddenCount}
          size={18}
        />
      </div>

      {reviews.length > 0 ? (
        <ul className="mt-5 space-y-4">
          {reviews.map((review) => (
            <li key={review.id} className="rounded-card border border-line bg-card p-4 shadow-card">
              <div className="flex flex-wrap items-center gap-2">
                <StarRating rating={review.rating} count={1} showCount={false} />
                {review.title ? (
                  <span className="font-display text-sm font-extrabold text-ink">
                    {review.title}
                  </span>
                ) : null}
                {review.verifiedEnquiry ? (
                  <span className="rounded-full bg-green-soft px-2 py-0.5 text-[11px] font-bold text-green">
                    Messaged the seller
                  </span>
                ) : null}
              </div>
              {review.body ? (
                <p className="mt-2 text-sm leading-relaxed break-words text-ink-2">{review.body}</p>
              ) : null}

              {/* The seller's public answer. Shown on every review, not only the
                  negative ones: a reply that appears only on complaints reads as
                  an admission, while a reply that appears wherever a seller chose
                  to speak reads as a seller who speaks. */}
              {review.vendorReply ? (
                <div className="mt-3 border-l-2 border-green/35 pl-3">
                  <p className="text-[11px] font-bold tracking-wide text-green uppercase">
                    Seller replied
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-2">{review.vendorReply}</p>
                </div>
              ) : null}

              <p className="mt-2 text-xs font-medium text-ink-muted">
                {review.authorName} ·{" "}
                <time dateTime={new Date(review.createdAt).toISOString()}>
                  {new Date(review.createdAt).toLocaleDateString("en-NG", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </time>
              </p>
            </li>
          ))}
        </ul>
      ) : null}

      {/* ── The form ─────────────────────────────────────────── */}
      {state === "sent" ? (
        <p className="mt-6 rounded-card border border-green/30 bg-green-soft p-4 text-sm font-semibold text-green">
          Thank you — your review is waiting for approval and will appear here once it has been
          checked.
        </p>
      ) : !eligibility.eligible ? (
        <p className="mt-6 text-sm text-ink-muted">
          {eligibility.reason === "already_reviewed"
            ? "You have already reviewed this product — thank you."
            : "Reviews here come from buyers who messaged the seller about this item. Open the chat first, then come back to leave one."}
        </p>
      ) : state === "idle" ? (
        <button
          type="button"
          onClick={() => setState("open")}
          className="mt-6 rounded-full border border-line bg-card px-5 py-2.5 text-sm font-bold text-ink underline-offset-4 transition-colors hover:border-green/45 hover:text-green"
        >
          Write a review
        </button>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="mt-6 space-y-4 rounded-card border border-line bg-card p-5 shadow-card"
        >
          <StarInput value={rating} onChange={setRating} />
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-ink">Your name</span>
            <input
              name="authorName"
              maxLength={60}
              placeholder="Optional — shows as “A buyer”"
              className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-green"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-ink">Headline</span>
            <input
              name="title"
              maxLength={120}
              placeholder="Great quality"
              className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-green"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-ink">Your experience</span>
            <textarea
              name="body"
              rows={4}
              maxLength={2000}
              placeholder="What should the next buyer know?"
              className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-green"
            />
          </label>
          {error ? (
            <p role="alert" className="text-sm font-semibold text-red-600">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={state === "sending"}
              className="min-h-11 rounded-full bg-green-deep px-5 py-2.5 text-sm font-bold text-on-primary transition-colors hover:bg-green disabled:opacity-60"
            >
              {state === "sending" ? "Sending…" : "Submit review"}
            </button>
            <button
              type="button"
              onClick={() => {
                setState("idle");
                setError(null);
              }}
              className="min-h-11 rounded-full px-4 py-2.5 text-sm font-semibold text-ink-muted hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
