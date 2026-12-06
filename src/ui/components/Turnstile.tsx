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
      "error-callback"?: () => void;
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
        "error-callback": () => {
          onToken(null);
          setFailed(true);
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
        <p className="text-xs leading-relaxed text-ink-muted">
          The human check could not load. Turn off any content blocker for this site and reload, or
          try a different browser.
        </p>
      ) : null}
    </div>
  );
}
