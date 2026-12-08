import { useEffect, useState } from "react";
import { CloseIcon } from "./icons";

export function AppDownloadBanner() {
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const isDismissed = localStorage.getItem("bizz_app_banner_dismissed") === "true";
    setDismissed(isDismissed);
  }, []);

  function dismiss() {
    setDismissed(true);
    localStorage.setItem("bizz_app_banner_dismissed", "true");
  }

  if (dismissed) return null;

  return (
    <aside
      aria-label="Download Bizz Android App"
      className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-2xl rounded-sheet border border-line bg-card p-4 shadow-lift sm:bottom-6 sm:left-6 sm:right-6"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-green-soft text-green shadow-card">
            <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold sm:text-base">Get the Bizz Android App</h2>
            <p className="text-xs text-ink-muted sm:text-sm">
              Instant enquiry notifications, biometric security, and offline mode.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href="/download"
            className="press inline-flex items-center justify-center rounded-full bg-wa px-4 py-2 text-xs font-bold text-wa-ink shadow-card transition-colors hover:opacity-95 sm:text-sm"
          >
            Download
          </a>
          <button
            type="button"
            aria-label="Dismiss banner"
            onClick={dismiss}
            className="press grid size-8 place-items-center rounded-full border border-line bg-paper text-ink-muted hover:text-ink"
          >
            <CloseIcon className="size-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
