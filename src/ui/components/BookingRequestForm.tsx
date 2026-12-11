import { useState } from "react";

/**
 * "Ask for a time" on a service listing.
 *
 * The seller's inventory is a slot in their week, and the chat is where that
 * conversation currently dies. This asks for the slot in structured form, then
 * opens the same WhatsApp chat with the request written out — so the vendor
 * still confirms in the place they already work, and Bizz has a record it can
 * remind them about.
 *
 * No deposit, no calendar integration, no SMS: the confirmation leaves by email
 * when the vendor accepts, and the phone number is there for the day itself.
 */
export function BookingRequestForm({ productSlug }: { productSlug: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("saving");
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const date = String(form.get("date") ?? "");
    const time = String(form.get("time") ?? "");
    // The input is local wall time; the server stores an instant. `new Date` on
    // `YYYY-MM-DDTHH:mm` uses the device's zone, which is the one the buyer is
    // standing in — and the vendor sees the same wall clock on the confirmation.
    const startsAt = date && time ? new Date(`${date}T${time}`).toISOString() : "";

    try {
      const res = await fetch("/api/v1/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productSlug,
          buyerName: String(form.get("buyerName") ?? ""),
          buyerPhone: String(form.get("buyerPhone") ?? ""),
          buyerEmail: String(form.get("buyerEmail") ?? "") || null,
          startsAt,
          note: String(form.get("note") ?? "") || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        success: boolean;
        data?: { token: string };
        error?: { message?: string };
      } | null;
      if (!body?.success) throw new Error(body?.error?.message ?? "Could not send that request.");
      setState("done");
      setMessage("Request sent. You will get an email when the seller confirms.");
      if (body.data?.token) {
        window.setTimeout(() => {
          window.location.href = `/booking/${body.data!.token}`;
        }, 900);
      }
    } catch (err) {
      setState("error");
      setMessage(err instanceof Error ? err.message : "Could not send that request.");
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="press inline-flex w-full min-h-11 items-center justify-center gap-2 rounded-full border border-line bg-paper px-5 py-3 text-sm font-bold text-ink transition-colors hover:border-green/45 hover:text-green"
      >
        Ask for a time
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-card border border-line bg-card p-4">
      <p className="text-sm font-extrabold">Ask for a time</p>
      <p className="mt-0.5 text-xs text-ink-muted">
        The seller confirms by email. No deposit is taken here.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <label className="text-xs font-bold text-ink-2">
          Date
          <input
            type="date"
            name="date"
            required
            className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-bold text-ink-2">
          Time
          <input
            type="time"
            name="time"
            required
            className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-bold text-ink-2">
          Your name
          <input
            name="buyerName"
            required
            maxLength={120}
            className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-bold text-ink-2">
          Phone (for the day)
          <input
            name="buyerPhone"
            required
            inputMode="tel"
            className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-bold text-ink-2 sm:col-span-2">
          Email for the confirmation
          <input
            name="buyerEmail"
            type="email"
            className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-bold text-ink-2 sm:col-span-2">
          Anything the seller should know
          <textarea
            name="note"
            rows={2}
            maxLength={500}
            className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={state === "saving" || state === "done"}
          className="press rounded-full bg-amber px-4 py-2.5 text-sm font-bold text-amber-ink disabled:opacity-60"
        >
          {state === "done" ? "Sent" : state === "saving" ? "Sending…" : "Send request"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-xs font-semibold text-ink-muted underline"
        >
          Not now
        </button>
      </div>
      {message ? (
        <p
          role="status"
          className={`mt-2 text-xs ${state === "error" ? "text-red-700" : "text-ink-2"}`}
        >
          {message}
        </p>
      ) : null}
    </form>
  );
}
