import { useEffect, useState } from "react";
import { CloseIcon } from "./icons";
import { BRAND_NAME } from "~/lib/brand";

export function AppDownloadBanner() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const lastShown = sessionStorage.getItem("bizz_app_popup_shown");
    if (!lastShown) {
      const timer = setTimeout(() => {
        setIsOpen(true);
        sessionStorage.setItem("bizz_app_popup_shown", "true");
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/70 backdrop-blur-xs animate-fade-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Download Bizz Android App"
        className="relative w-full max-w-md overflow-hidden rounded-sheet border border-line bg-paper p-6 shadow-lift sm:p-8 text-ink"
      >
        <button
          type="button"
          aria-label="Close"
          onClick={() => setIsOpen(false)}
          className="press absolute top-4 right-4 grid size-9 place-items-center rounded-full border border-line bg-card text-ink-muted hover:text-ink"
        >
          <CloseIcon className="size-4" />
        </button>

        <div className="flex flex-col items-center text-center">
          <span className="grid size-16 place-items-center rounded-3xl bg-green-soft text-green shadow-card">
            <svg className="size-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"
              />
            </svg>
          </span>

          <h2 className="mt-5 font-market-display text-2xl font-bold sm:text-3xl leading-tight">
            Get the {BRAND_NAME} Android App! 🚀
          </h2>

          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            Experience lightning-fast browsing, instant push notifications for your store enquiries,
            and biometric security.
          </p>

          <div className="mt-6 flex flex-col w-full gap-3">
            <a
              href="/download/bizz-s.apk"
              className="press inline-flex items-center justify-center gap-2 rounded-full bg-wa px-6 py-4 text-base font-bold text-wa-ink shadow-card transition-colors hover:opacity-95"
            >
              <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
              Download App Now (bizz-s.apk)
            </a>
            <a
              href="/download"
              className="press inline-flex items-center justify-center rounded-full border border-line bg-card px-6 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink/30"
            >
              View Download Page & Info
            </a>
          </div>

          <p className="mt-4 text-xs text-ink-muted">
            Safe & secure APK download · Works on all Android devices
          </p>
        </div>
      </div>
    </div>
  );
}
