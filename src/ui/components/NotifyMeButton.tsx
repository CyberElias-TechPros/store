import { useState } from "react";

/**
 * "Tell me when it is back" — the shopper's side of a restock watch.
 *
 * Behaviour without an account: the tap sends them to sign in and comes straight
 * back, because the alert has to reach a person, and a person is an email. That
 * is a deliberate trade — the alternative was collecting a phone number and
 * sending an SMS, which costs money per message, fails on DND lines, and cannot
 * carry the link that makes the alert useful.
 *
 * The button never pretends to have saved something it did not: it shows the
 * server's answer, and on a 401 it navigates to sign-in with a return path.
 */
export function NotifyMeButton({
  productId,
  productPath,
  className,
}: {
  productId: string;
  productPath: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    setState("saving");
    setMessage(null);
    try {
      const res = await fetch("/api/v1/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, notifyOnRestock: true }),
      });
      if (res.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent(productPath)}`;
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        success: boolean;
        error?: { message?: string };
      } | null;
      if (!body?.success) throw new Error(body?.error?.message ?? "Could not save that.");
      setState("saved");
      setMessage("Saved. We will notify you here and by email when it is back.");
    } catch (err) {
      setState("error");
      setMessage(err instanceof Error ? err.message : "Could not save that.");
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={save}
        disabled={state === "saving" || state === "saved"}
        className="press inline-flex w-full min-h-11 items-center justify-center gap-2 rounded-full border border-line bg-paper px-5 py-3 text-sm font-bold text-ink transition-colors hover:border-green/45 hover:text-green disabled:opacity-70"
      >
        {state === "saved"
          ? "You will be notified"
          : state === "saving"
            ? "Saving…"
            : "Notify me when it is back"}
      </button>
      {message ? (
        <p
          role="status"
          className={`mt-1.5 text-xs ${state === "error" ? "text-red-700" : "text-ink-muted"}`}
        >
          {message}
        </p>
      ) : (
        <p className="mt-1.5 text-xs text-ink-muted">
          In-app and by email — never SMS. No payment, no obligation.
        </p>
      )}
    </div>
  );
}
