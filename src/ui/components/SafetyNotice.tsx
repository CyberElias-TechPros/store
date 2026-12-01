import { WalletIcon } from "./icons";
import {
  ADVANCE_PAYMENT_WARNING,
  PAYMENT_ROLE_LINE,
  TRADEMARK_NOTICE,
} from "~/modules/content/safety";

/**
 * The payment warning that sits under every "talk to this seller" button.
 *
 * Amber, not clay and not chat-green: in this system amber is the money hue,
 * clay means something already went wrong, and wa-green means "this opens a
 * chat". A buyer about to agree a price with a stranger needs the money hue and
 * a sentence, in that order. `amber-ink` on `amber-soft` measures 5.04:1, so the
 * warning clears AA at body size — a disclaimer nobody can read is decoration.
 *
 * The words come from `src/modules/content/safety`, the same module the
 * buyer-safety policy renders, so the sentence under the button and the page it
 * explains cannot drift apart. §22 of launch-bash reads the module and requires
 * both strings in the rendered product and store pages.
 */
export function PaymentNotice({ className = "" }: { className?: string }) {
  return (
    <aside
      className={`rounded-card border border-amber/50 bg-amber-soft p-3 ${className}`}
      aria-label="Paying safely"
    >
      <p className="flex items-start gap-2 text-sm font-bold text-amber-ink">
        <WalletIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{PAYMENT_ROLE_LINE}</span>
      </p>
      <p className="mt-2 text-sm leading-relaxed text-amber-ink">{ADVANCE_PAYMENT_WARNING}</p>
    </aside>
  );
}

/**
 * Small print for the bottom of a page: who owns the name we keep saying.
 *
 * Naming WhatsApp next to a chat button is nominative use. Wearing their glyph
 * as our logo was not, which is why the mark is now a shopping bag and this
 * sentence exists.
 */
export function TrademarkNotice({
  tone = "light",
  className = "",
}: {
  /** `light` = on paper, `dark` = on the ink footer. */
  tone?: "light" | "dark";
  className?: string;
}) {
  return (
    <p
      className={`text-xs leading-relaxed ${tone === "dark" ? "text-paper/60" : "text-ink-muted"} ${className}`}
    >
      {TRADEMARK_NOTICE}
    </p>
  );
}
