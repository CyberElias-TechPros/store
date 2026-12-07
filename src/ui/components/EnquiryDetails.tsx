import { useState } from "react";

/**
 * Two optional boxes before the chat: how many, and where.
 *
 * Not a cart. A cart implies a checkout, a total and an order the shop is
 * obliged to honour, and this platform has none of those — the money and the
 * agreement stay in WhatsApp. What it does have is the same round trip repeated
 * in every chat: "how many do you want?" and "where are you?" That is what
 * these two fields remove, and nothing else.
 *
 * Both are optional and both stay collapsed until asked for. A form in front of
 * a chat button is friction, and most buyers want one item going to where they
 * already are — so the button keeps working untouched, and only a buyer with a
 * specific need opens it.
 *
 * The values do not get stored anywhere. They are folded into the message the
 * buyer is about to send, which the buyer can read and edit in WhatsApp, on
 * their own screen, before pressing send. That is the whole privacy story and
 * it is the true one.
 */
export function EnquiryDetails({
  currency: _currency,
  onChange,
  quantityLabel = "How many?",
  addressLabel = "Where is it going?",
}: {
  currency?: string;
  onChange: (details: { quantity: number | null; deliverTo: string | null }) => void;
  quantityLabel?: string;
  addressLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [address, setAddress] = useState("");

  function emit(next: { quantity: string; address: string }) {
    const parsed = Number.parseInt(next.quantity, 10);
    onChange({
      quantity: Number.isFinite(parsed) && parsed > 1 ? Math.min(parsed, 999) : null,
      deliverTo: next.address.trim() || null,
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2.5 text-xs font-bold text-green underline decoration-green/35 underline-offset-4 hover:decoration-green"
      >
        Buying more than one, or sending it somewhere else?
      </button>
    );
  }

  return (
    <div className="mt-3 grid grid-cols-1 gap-2.5 rounded-2xl border border-line bg-card/70 p-3 sm:grid-cols-2">
      <label className="block">
        <span className="mb-1 block text-[11px] font-bold tracking-wide text-ink-2 uppercase">
          {quantityLabel}
        </span>
        <input
          type="number"
          min={1}
          max={999}
          inputMode="numeric"
          value={quantity}
          onChange={(e) => {
            // Digits only, and a leading zero is a typo rather than a quantity.
            const cleaned = e.target.value.replace(/[^\d]/g, "");
            setQuantity(cleaned);
            emit({ quantity: cleaned, address });
          }}
          placeholder="1"
          className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink focus:border-green focus:outline-none"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-[11px] font-bold tracking-wide text-ink-2 uppercase">
          {addressLabel}
        </span>
        <input
          type="text"
          value={address}
          onChange={(e) => {
            const next = e.target.value.slice(0, 80);
            setAddress(next);
            emit({ quantity, address: next });
          }}
          placeholder="City or area"
          className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink focus:border-green focus:outline-none"
        />
      </label>
      <p className="text-[11px] leading-relaxed text-ink-muted sm:col-span-2">
        These are added to the message you send — the seller sees them, this site does not keep
        them.
      </p>
    </div>
  );
}
