import { useState } from "react";
import {
  normaliseBuyerContact,
  type BuyerContact as ContactFields,
} from "~/modules/enquiries/contact-format";
import { getVisitNonce } from "~/ui/page-visit";

/**
 * Optional callback number on the product page.
 *
 * The button below this is still a one-tap handoff to WhatsApp: nothing here
 * is required, and the form stays closed until a buyer asks for it. Filling it
 * in adds `name`, `phone` and `note` to the tracked link, so the seller gets
 * the number with the enquiry — and can call or WhatsApp them back even if the
 * chat is lost, busy, or was never sent.
 *
 * "Save my number" handles the buyer who already tapped, came back, and now
 * wants to attach a number to the enquiry this visit already created. It never
 * creates a new enquiry or counts a new lead.
 */
export function BuyerContact({
  token,
  channel = "whatsapp",
  onChange,
}: {
  /** The signed token from the tracked link, without query parameters. */
  token: string;
  channel?: "whatsapp" | "email" | "telegram" | "phone";
  onChange: (contact: ContactFields) => void;
}) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  function emit(next: { phone: string; name: string; note: string }) {
    onChange(normaliseBuyerContact({ phone: next.phone, name: next.name, note: next.note }));
    setStatus("idle");
  }

  async function save() {
    const nonce = getVisitNonce();
    if (!nonce) {
      setStatus("error");
      return;
    }
    setStatus("saving");
    try {
      const response = await fetch("/api/v1/enquiries/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          channel,
          nonce,
          phone,
          name,
          note,
        }),
      });
      const body = (await response.json().catch(() => null)) as { success?: boolean } | null;
      setStatus(body?.success ? "saved" : "error");
    } catch {
      setStatus("error");
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2.5 text-xs font-bold text-green underline decoration-green/35 underline-offset-4 hover:decoration-green"
      >
        Want the seller to call you back? Leave your number (optional)
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-line bg-card/70 p-3">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold tracking-wide text-ink-2 uppercase">
            Your phone number
          </span>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => {
              const next = { phone: e.target.value.slice(0, 40), name, note };
              setPhone(next.phone);
              emit(next);
            }}
            placeholder="0803 123 4567"
            className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink focus:border-green focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold tracking-wide text-ink-2 uppercase">
            Your name
          </span>
          <input
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => {
              const next = { phone, name: e.target.value.slice(0, 80), note };
              setName(next.name);
              emit(next);
            }}
            placeholder="Optional"
            className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink focus:border-green focus:outline-none"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-[11px] font-bold tracking-wide text-ink-2 uppercase">
            Anything the seller should know?
          </span>
          <input
            type="text"
            value={note}
            onChange={(e) => {
              const next = { phone, name, note: e.target.value.slice(0, 200) };
              setNote(next.note);
              emit(next);
            }}
            placeholder="Optional"
            className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink focus:border-green focus:outline-none"
          />
        </label>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
        Optional. These travel with your chat link so the seller can follow up if the chat is lost —
        only this seller sees them. You can still chat without leaving a number.
      </p>
      <button
        type="button"
        onClick={() => void save()}
        disabled={status === "saving"}
        className="mt-2 rounded-full border border-green/40 px-3 py-1.5 text-xs font-bold text-green hover:bg-green-soft disabled:opacity-60"
      >
        {status === "saving"
          ? "Saving…"
          : status === "saved"
            ? "Number saved for this enquiry"
            : "Save my number for this enquiry"}
      </button>
      {status === "error" ? (
        <p className="mt-1 text-[11px] text-red-700">
          Tap the chat button first, then save your number so we know which enquiry to attach it to.
        </p>
      ) : null}
    </div>
  );
}
