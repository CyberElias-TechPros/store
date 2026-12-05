import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { cx } from "~/ui/cx";
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon } from "./icons";

type Severity = "success" | "error" | "info";
type ToastState = { message: string; severity: Severity } | null;

const ToastContext = createContext<{ show: (message: string, severity?: Severity) => void }>({
  show: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

const TONES: Record<Severity, { className: string; icon: typeof CheckIcon }> = {
  success: { className: "bg-ink text-paper", icon: CheckIcon },
  // `clay-deep`, not `clay`: raw clay is a graphics colour (white on it is
  // 4.21:1) and a toast is nothing but text. launch-bash §20 sweeps every
  // solid surface/text pair in the source for exactly this.
  error: { className: "bg-clay-deep text-paper", icon: AlertIcon },
  info: { className: "bg-ink-2 text-paper", icon: InfoIcon },
};

/**
 * Toast host.
 *
 * `role="status"` rather than `role="alert"`: these confirmations are polite news
 * ("copied", "saved"), and an alert interrupts a screen reader mid-sentence. It
 * also auto-dismisses, which is why the message is never the only place an
 * important state change is recorded.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);

  const show = useCallback((message: string, severity: Severity = "success") => {
    setToast({ message, severity });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const value = useMemo(() => ({ show }), [show]);
  const tone = toast ? TONES[toast.severity] : TONES.info;
  const Icon = tone.icon;

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-safe sm:bottom-2"
      >
        {toast ? (
          <div
            role="status"
            className={cx(
              "fade-up pointer-events-auto flex max-w-sm items-center gap-3 rounded-full py-3 pr-3 pl-5 shadow-lift",
              tone.className,
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span className="text-sm font-medium">{toast.message}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setToast(null)}
              className="press grid size-7 shrink-0 place-items-center rounded-full bg-card/10 hover:bg-card/20"
            >
              <CloseIcon className="size-3.5" />
            </button>
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}
