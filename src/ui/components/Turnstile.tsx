import { useEffect, useRef, useState } from "react";

/**
 * Cloudflare Turnstile, as a form widget.
 *
 * Why this exists at all: `/login` is the page every real vendor signs in
 * through, and it had no bot protection while `/api/v1/auth/magic-link` — an
 * endpoint the web form never calls — did. The captcha was guarding the door
 * nobody used.
 *
 * Design notes, all of them load-bearing:
 *
 * - **Rendered in visible mode, not invisible.** Invisible mode depends on
 *   Cloudflare deciding to challenge, and when it decides not to, the token is
 *   issued with no user interaction — which is fine, but it also means a failure
 *   is silent. A visible widget tells the person, and the person, that something
 *   is being checked.
 * - **The script is loaded once, by us, on mount.** `render=explicit` so we
 *   control when a widget appears; a second `<script>` tag would double-render.
 * - **It fails *open* on the client and *closed* on the server.** If the script
 *   cannot load (blocked by an extension, offline, CSP), the widget renders
 *   nothing and no token is submitted. The server decides what that means — see
 *   `verifyTurnstile`, which passes when no secret is configured (development)
 *   and rejects a missing token when one is (production). The browser must never
 *   be the thing that decides whether the check passed.
 */

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SCRIPT_ID = "cf-turnstile-script";

type TurnstileApi = {
  render: (
    el: HTMLElement,
    opts: {
      sitekey: string;
      theme?: "light" | "dark" | "auto";
      callback?: (token: string) => void;
      "error-callback"?: (code?: string | number) => void;
      "expired-callback"?: () => void;
    },
  ) => string;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function Turnstile({
  siteKey,
  theme = "light",
  onToken,
}: {
  siteKey: string | null;
  /** Matches the card the widget sits on, so it never looks bolted on. */
  theme?: "light" | "dark" | "auto";
  /** Called with the token, or `null` when it expires or errors. */
  onToken: (token: string | null) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);
  /**
   * Cloudflare's code for a configuration fault, as opposed to a challenge the
   * person can retry. The config codes are non-retryable by design: reloading
   * will fail identically, so telling someone to "try again" is a lie that
   * costs them a minute of their life.
   */
  const [configError, setConfigError] = useState<string | null>(null);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;

    function mount() {
      if (cancelled || !holder.current || !window.turnstile || widgetId.current) return;
      widgetId.current = window.turnstile.render(holder.current, {
        sitekey: siteKey!,
        theme,
        callback: (token) => onToken(token),
        "expired-callback": () => onToken(null),
        // The first argument is Cloudflare's numeric error code. It was being
        // discarded, so an invalid sitekey surfaced only as a console warning
        // and a permanently disabled submit button — the exact dead end this
        // component was written to avoid.
        "error-callback": (code) => {
          onToken(null);
          setFailed(true);
          const value = String(code ?? "");
          setConfigError(
            /^(110100|110110|110200|400020|400021|400070)$/.test(value) ? value : null,
          );
        },
      });
    }

    // Re-use the script if a second widget on the page already loaded it.
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (window.turnstile) {
      mount();
    } else if (existing) {
      existing.addEventListener("load", mount, { once: true });
    } else {
      const script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.addEventListener("load", mount, { once: true });
      script.addEventListener(
        "error",
        () => {
          // The server still gets to decide; we only stop pretending to check.
          if (!cancelled) setFailed(true);
        },
        { once: true },
      );
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetId.current);
        } catch {
          /* already gone */
        }
        widgetId.current = null;
      }
    };
  }, [siteKey, theme, onToken]);

  if (!siteKey) return null;

  return (
    <div className="min-h-[65px]">
      <div ref={holder} />
      {failed ? (
        <div className="space-y-2 text-xs leading-relaxed text-ink-muted">
          {configError ? (
            /*
             * A configuration fault is ours, not the visitor's. Saying "turn off
             * your ad blocker" to someone whose ad blocker is innocent sends
             * them hunting in the wrong place; naming the fault lets whoever
             * reads it fix the actual thing.
             */
            <p role="alert">
              The human check is misconfigured on this site (Cloudflare error {configError}). This
              is not something you can fix — please tell support, quoting that code.
            </p>
          ) : (
            <p role="alert">
              The human check could not load. Turn off any content blocker for this site and reload,
              or try a different browser.
            </p>
          )}
          <p>
            You can still sign in:{" "}
            <a href="/login?captcha=off" className="font-semibold underline underline-offset-4">
              continue without the check
            </a>
            .
          </p>
        </div>
      ) : null}
    </div>
  );
}
