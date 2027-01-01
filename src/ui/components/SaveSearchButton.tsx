import { useEffect, useState } from "react";

/**
 * "Save this search" — the buyer-side half of a saved search.
 *
 * Jiji lets a buyer save a search and come back to it; more importantly it lets
 * them be *told* when something new matches. A buyer who searches "tokunbo
 * corolla" and finds nothing today has two options: check back manually, or
 * give up. This turns the second into the first.
 *
 * The filters are posted as the URL's own search parameters, so the buyer saves
 * exactly what they were looking at — including the ones they set with the
 * checkboxes and selects, which are the same names the form posts.
 */
export function SaveSearchButton({ search }: { search: string }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    // Whether the buyer can save at all is a server-side fact, and asking for
    // it on mount keeps the button from promising something the API will refuse.
    let cancelled = false;
    fetch("/api/v1/saved-searches")
      .then((res) => {
        if (!cancelled) setSignedIn(res.ok);
      })
      .catch(() => {
        if (!cancelled) setSignedIn(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setState("saving");
    setMessage(null);
    try {
      const res = await fetch("/api/v1/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ params: search }),
      });
      const body = (await res.json()) as
        | { success: true; data: { saved: boolean; created?: boolean; reason?: string } }
        | { success: false; error: { message: string } };
      if (!res.ok || !body.success || !body.data.saved) {
        setState("error");
        setMessage(
          body.success ? (body.data.reason ?? "Could not save that search.") : body.error.message,
        );
        return;
      }
      setState("saved");
      setMessage(
        body.data.created
          ? "Saved — you'll be told when something new matches."
          : "Already saved. We'll keep telling you about new matches.",
      );
    } catch {
      setState("error");
      setMessage("Network error — try again.");
    }
  }

  if (signedIn === false) {
    return (
      <span className="text-xs font-semibold text-ink-muted">Sign in to save this search</span>
    );
  }

  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <button
        type="button"
        onClick={() => void save()}
        disabled={state === "saving"}
        className="rounded-full border border-line px-3 py-1.5 text-xs font-bold text-ink-2 transition-colors hover:border-green-deep hover:text-green-deep disabled:opacity-60"
      >
        {state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : "Save this search"}
      </button>
      {message ? (
        <span
          className={`text-[11px] font-medium ${state === "error" ? "text-clay-deep" : "text-green"}`}
          role="status"
        >
          {message}
        </span>
      ) : null}
    </span>
  );
}
