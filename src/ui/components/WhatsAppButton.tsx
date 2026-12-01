import type { ReactNode } from "react";
import { cx } from "~/ui/cx";
import { WhatsAppIcon } from "./icons";

const SIZES = {
  sm: "px-4 py-2 text-sm",
  md: "px-5 py-2.5 text-sm",
  lg: "px-6 py-3.5 text-base",
} as const;

/**
 * The one green CTA (plan §5: WhatsApp green is reserved for "this starts a
 * conversation with the seller").
 *
 * Rendered as a real anchor rather than a button because it navigates away to
 * wa.me, and `rel="noopener noreferrer"` matters: the destination gets a window
 * handle otherwise. The accessible name comes from the children — the e2e spec
 * finds this link by /order on whatsapp/i, so the label is a contract.
 *
 * Minimum height stays at a 44px tap target on the large size.
 */
export function WhatsAppButton({
  href,
  children,
  size = "lg",
  fullWidth,
  className,
}: {
  href: string;
  children: ReactNode;
  size?: keyof typeof SIZES;
  fullWidth?: boolean;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cx(
        "press inline-flex items-center justify-center gap-2.5 rounded-full bg-wa font-bold text-wa-ink",
        "shadow-card transition-colors hover:bg-wa/85",
        SIZES[size],
        fullWidth && "w-full",
        className,
      )}
    >
      <WhatsAppIcon className="size-5 shrink-0" />
      {children}
    </a>
  );
}
