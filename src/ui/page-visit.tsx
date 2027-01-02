import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { classifyEnquirySource, type EnquirySource } from "~/modules/enquiries/source";
import type { ReviewEligibility } from "~/ui/components/ReviewSection";

/**
 * The per-visitor half of public pages, which are cached and so identical for
 * everyone. See `server/public-cache.ts`.
 */

const NO_ENQUIRY: ReviewEligibility = { eligible: false, reason: "no_enquiry" };

/** The page the browser actually loaded; later pages are in-app navigations. */
const documentPath = typeof window === "undefined" ? null : window.location.pathname;
let documentCounted = false;
/** Visit nonce for this browser's current visit, stamped on every `/go/` link. */
let currentNonce: string | null = null;

/** The nonce assigned to this visit, so post-click contact capture can name the enquiry. */
export function getVisitNonce(): string | null {
  return currentNonce;
}

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Add this visit's nonce, and where the shopper came from, to a tracked link.
 *
 * The nonce is what makes two taps in one visit one enquiry and two visits two.
 * Exported for the unit test.
 */
export function withVisit(href: string, nonce: string, source: EnquirySource): string {
  const url = new URL(href, "https://visit.invalid");
  url.searchParams.set("n", nonce);
  if (source !== "unknown" && source !== "product") url.searchParams.set("src", source);
  return `${url.pathname}${url.search}`;
}

/**
 * Rendered once, in the root. Stamps every `/go/…` link as it is clicked, so no
 * card, button or contact sheet has to know about it. Without JavaScript the
 * link still works and the server mints the nonce instead.
 */
export function VisitTracker() {
  const { pathname, search } = useLocation();
  const visit = useRef<{ nonce: string; source: EnquirySource; url: string } | null>(null);

  useEffect(() => {
    const { origin } = window.location;
    const previous = visit.current;
    // Choosing a size only changes the query, and that is still the same visit.
    if (previous && new URL(previous.url).pathname === pathname) {
      previous.url = `${origin}${pathname}${search}`;
      return;
    }
    currentNonce = randomNonce();
    visit.current = {
      nonce: currentNonce,
      source: classifyEnquirySource(previous?.url ?? (document.referrer || null), origin),
      url: `${origin}${pathname}${search}`,
    };
  }, [pathname, search]);

  useEffect(() => {
    function stamp(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest<HTMLAnchorElement>('a[href^="/go/"]');
      if (!link || !visit.current) return;
      const { nonce, source } = visit.current;
      link.setAttribute("href", withVisit(link.getAttribute("href")!, nonce, source));
    }
    // Capture phase, so the link is stamped before the browser follows it.
    // `auxclick` is the middle button.
    document.addEventListener("click", stamp, true);
    document.addEventListener("auxclick", stamp, true);
    return () => {
      document.removeEventListener("click", stamp, true);
      document.removeEventListener("auxclick", stamp, true);
    };
  }, []);

  return null;
}

/** Count this visit and learn whether this browser may review the product. */
export function useVisit(type: "product" | "store", id: string): ReviewEligibility {
  const [eligibility, setEligibility] = useState(NO_ENQUIRY);

  useEffect(() => {
    const count = !documentCounted && window.location.pathname === documentPath;
    if (count) documentCounted = true;
    let current = true;
    fetch("/api/v1/visits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, id, count }),
      // A shopper who taps straight through to WhatsApp still counts.
      keepalive: true,
    })
      .then((response) => response.json())
      .then((body) => {
        const { data } = body as { data?: { reviewEligibility: ReviewEligibility | null } };
        if (current) setEligibility(data?.reviewEligibility ?? NO_ENQUIRY);
      })
      // Counting is best effort, and "cannot review" is the safe default.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [type, id]);

  return eligibility;
}
