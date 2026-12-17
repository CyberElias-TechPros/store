import { cx } from "~/ui/cx";
import type { ContactLink } from "~/modules/channels/links";

/**
 * The store's declared contact channels, rendered under the primary WhatsApp
 * CTA on the product and store pages.
 *
 * WhatsApp is never in this list — it is the green button above, by theme
 * rule. What lands here is everything else the vendor declared, in two rows:
 *
 *   "Or reach the seller on"   — email, Telegram, phone: the links the
 *                                 loader built, each mints the same prefilled
 *                                 handoff as the WhatsApp button, and on the
 *                                 product page each tap goes through the
 *                                 tracked `/go/<channel>/<token>` hop that
 *                                 attributes the enquiry to the vendor.
 *   "Also find them at"        — Instagram, Facebook, own website: plain
 *                                 links to a page the vendor maintains. They
 *                                 build trust; they never open a chat, so
 *                                 they are never tracked.
 *
 * A store that declared nothing renders nothing — the caller passes an empty
 * list and the page looks exactly like it did before this feature. The
 * "seller-declared values only" fence is obeyed at the data layer (a channel
 * row only exists because the vendor saved it, validated), so there is
 * nothing here to default or invent.
 */
export function ContactSheet({
  links,
  className,
}: {
  links: ContactLink[];
  className?: string;
}) {
  if (links.length === 0) return null;
  const chat = links.filter((link) => link.grouped === "chat");
  const presence = links.filter((link) => link.grouped === "presence");
  if (chat.length === 0 && presence.length === 0) return null;

  const iconFor = (kind: string) =>
    kind === "email" ? "✉" : kind === "phone" ? "📞" : kind === "telegram" ? "✈" : "↗";

  return (
    <div className={cx("mt-3 flex flex-col gap-2", className)}>
      {chat.length > 0 ? (
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-muted">
            Or reach the seller on
          </p>
          <div className="flex flex-wrap gap-2">
            {chat.map((link) => (
              <a
                key={link.kind}
                href={link.href}
                target={link.target}
                rel={link.target ? "noopener noreferrer" : undefined}
                className="press inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3.5 py-2 text-[13px] font-bold text-ink transition-colors hover:border-green/45 hover:text-green"
              >
                <span aria-hidden="true">{iconFor(link.kind)}</span>
                {link.label}
              </a>
            ))}
          </div>
        </div>
      ) : null}
      {presence.length > 0 ? (
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-muted">
            Also find them at
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {presence.map((link) => (
              <a
                key={link.kind}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] font-semibold text-ink-2 underline decoration-line underline-offset-2 transition-colors hover:text-green"
              >
                {link.label}
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
