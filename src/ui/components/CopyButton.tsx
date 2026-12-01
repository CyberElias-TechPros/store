import type { ReactNode } from "react";
import { cx } from "~/ui/cx";
import { CopyIcon } from "./icons";
import { useToast } from "./Toast";

/**
 * Copy-to-clipboard button with toast feedback.
 *
 * Used for the two things a vendor actually wants to paste somewhere: their store
 * link, and the prefilled WhatsApp Status caption. `navigator.clipboard` is
 * unavailable over plain HTTP and in some in-app browsers, so the failure path
 * tells the person to copy by hand instead of silently doing nothing.
 */
export function CopyButton({
  value,
  children,
  variant = "outline",
  className,
}: {
  value: string;
  children: ReactNode;
  variant?: "outline" | "solid";
  className?: string;
}) {
  const { show } = useToast();

  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          show("Copied to clipboard");
        } catch {
          show("Could not copy — select and copy manually", "error");
        }
      }}
      className={cx(
        "press inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold",
        "transition-colors",
        variant === "solid"
          ? "bg-ink text-paper hover:bg-ink-soft"
          : "border border-line bg-white text-ink hover:border-ink/30",
        className,
      )}
    >
      <CopyIcon className="size-4" />
      {children}
    </button>
  );
}
