import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { CopyButton } from "./CopyButton";
import { CloseIcon, ShareIcon } from "./icons";

type Props = {
  /** Absolute URL being shared. */
  url: string;
  /** Prefilled WhatsApp Status caption. */
  statusText: string;
  title: string;
  /** Text handed to the native share sheet. */
  shareText?: string;
  kind: "product" | "store";
};

/**
 * Store/product share sheet (plan M3): native share where available, copy link,
 * copy a prefilled Status caption, and a printable QR code.
 *
 * The QR is the part that matters offline: a vendor can print it on a shop card
 * or a receipt, and a buyer who scans it lands on the store without typing a URL
 * on a phone keyboard.
 */
export function ShareSheet({ url, statusText, title, shareText, kind }: Props) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // A modal that cannot be escaped with the keyboard is a trap, literally.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function nativeShare() {
    const nav = typeof navigator !== "undefined" ? navigator : null;
    if (nav?.share) {
      try {
        await nav.share({ title, text: shareText ?? title, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        // If native sharing is unavailable, offer copy and QR instead.
      }
    }
    setOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void nativeShare()}
        className="press inline-flex items-center justify-center gap-2 rounded-full border border-line bg-card px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink/30"
      >
        <ShareIcon className="size-4" />
        {`Share ${kind} link`}
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-3 pb-safe sm:items-center sm:p-4">
          <button
            type="button"
            aria-label="Close overlay"
            tabIndex={-1}
            onClick={() => setOpen(false)}
            className="absolute inset-0 cursor-default bg-ink/55"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Share ${title}`}
            className="fade-up relative max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto rounded-sheet border border-line bg-paper p-5 shadow-lift sm:p-6"
          >
            <button
              ref={closeRef}
              type="button"
              aria-label="Close"
              onClick={() => setOpen(false)}
              className="press absolute top-4 right-4 grid size-8 place-items-center rounded-full border border-line bg-card text-ink-muted hover:text-ink"
            >
              <CloseIcon className="size-4" />
            </button>

            <h2 className="pr-10 font-display text-xl font-extrabold">Share {title}</h2>

            <div className="mt-5 flex items-center gap-4">
              <span className="grid shrink-0 place-items-center rounded-2xl bg-card p-2 shadow-card sm:p-2.5">
                <QRCodeSVG value={url} size={96} marginSize={1} className="size-24 sm:size-28" />
              </span>
              <p className="text-sm leading-relaxed text-ink-muted">
                {`Scan this code to open the ${kind}, or copy the link for messages, social posts or email.`}
              </p>
            </div>

            <p className="mt-4 rounded-xl bg-paper-dim px-3 py-2 font-mono text-xs break-all text-ink-2">
              {url}
            </p>

            <div className="mt-4 grid grid-cols-1 gap-2">
              <CopyButton value={url} variant="solid" className="w-full">
                Copy link
              </CopyButton>
              <CopyButton value={statusText} className="w-full">
                Copy for WhatsApp Status
              </CopyButton>
            </div>

            <p className="mt-3 text-xs text-ink-muted">
              The Status caption is ready to paste — link included.
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
