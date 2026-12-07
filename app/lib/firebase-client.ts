/**
 * Firebase Web SDK, initialised lazily in the browser only.
 *
 * These pages exist for exactly two links Firebase emails out — password reset
 * and email verification. Both land here with an `oobCode`, which can only be
 * redeemed client-side (Firebase rejects it server-side without a session).
 *
 * Everything is imported dynamically: the SSR bundle never executes this, so
 * `firebase/app` stays out of the server render path and off the first paint of
 * every other page.
 */

export type FirebaseWebConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  /** Optional: only feeds Firebase's measurement header, never auth. */
  appId?: string;
};

let loaded: Promise<typeof import("firebase/auth")> | null = null;

/**
 * The web config needs a real `apiKey` and `appId`, which only exist once a
 * *Web* app is registered in the Firebase project. Those two values are not in
 * `google-services.json` (that file describes the Android app), so they come
 * from build-time env vars. Missing ones disable the page rather than throwing
 * a stack trace at a user who just clicked a link in their inbox.
 */
/**
 * Where Firebase serves the popup's `/__/auth/handler`.
 *
 * The value must be a domain Firebase **serves**, which means its own: either
 * `<project>.firebaseapp.com` or a custom domain attached in Firebase Hosting.
 * It is not the domain the app is deployed on — and setting it to that is a
 * mistake with a very confusing symptom, because the URL looks right:
 *
 *     https://bizz.name.ng/__/auth/handler?apiKey=…&providerId=google.com
 *
 * That request looks like ours, so it reaches our router, which has no such
 * route, and the person gets our 404 page inside Google's popup. Nothing in the
 * console says "wrong authDomain".
 *
 * The guard below exists because that is exactly what happened: a stale
 * `FIREBASE_WEB_AUTH_DOMAIN` from an earlier draft pointed at the site itself.
 * Falling back to the project's own domain is always correct when the value
 * names the app's host, so refusing it loses nothing and removes a class of
 * failure that is otherwise debugged from a screenshot.
 */
function authDomainFor(projectId: string, configured: string | undefined): string {
  const fallback = `${projectId}.firebaseapp.com`;
  if (!configured) return fallback;
  const host = configured.trim().toLowerCase();
  // Firebase Hosting serves the handler; our own deployment never does.
  const unusable = ["bizz.name.ng", "www.bizz.name.ng", "localhost"];
  if (unusable.includes(host) || host.endsWith(".vercel.app")) {
    console.warn(
      `[firebase] FIREBASE_WEB_AUTH_DOMAIN is "${configured}", which Firebase does not serve. ` +
        `Using ${fallback}. Fix the variable, or delete it.`,
    );
    return fallback;
  }
  return host;
}

export function firebaseWebConfig(
  env: Record<string, string | undefined>,
): FirebaseWebConfig | null {
  // `FIREBASE_WEB_*` is the current name. `VITE_FIREBASE_*` is still read
  // because it is what earlier deploys and `.dev.vars` files use, and a rename
  // that silently signs nobody in is worse than a slightly odd variable name.
  //
  // The old prefix was a mistake worth naming: it implied Vite inlined these
  // into the bundle, which it never did — nothing reads
  // `import.meta.env.VITE_FIREBASE_*` anywhere. They are read at request time
  // from `process.env` on Vercel and from the Worker's bindings on Cloudflare.
  // Vercel flags `VITE_`-prefixed variables as public framework vars that cannot
  // be marked secret, which is correct, and the honest fix is a name that says
  // what the value is rather than where it came from.
  const read = (suffix: string): string | undefined =>
    (env[`FIREBASE_WEB_${suffix}`] ?? env[`VITE_FIREBASE_${suffix}`])?.trim();

  const apiKey = read("API_KEY");
  const projectId = read("PROJECT_ID");
  // `appId` is deliberately NOT required, though the Firebase config snippet
  // always includes it. In the SDK it is used for exactly one thing — the
  // `X-Firebase-gmpid` measurement header — and it is guarded:
  //
  //     if (this.app.options.appId) headers["X-Firebase-gmpid"] = ...
  //
  // Auth identity is `apiKey` + `projectId`; the auth domain is derivable. So
  // requiring it here made this function stricter than Firebase itself, and the
  // cost of a missing value was total: `null` disables Google sign-in *and* the
  // Firebase mail sender, silently, because the page only knows to hide a
  // button. Missing instrumentation should not switch off authentication.
  if (!apiKey || !projectId) return null;
  return {
    apiKey,
    authDomain: authDomainFor(projectId, read("AUTH_DOMAIN")),
    projectId,
    appId: read("APP_ID"),
  };
}

/**
 * The one place a Firebase app is created.
 *
 * Every browser helper below must come through here before touching `getAuth()`.
 * `getAuth()` does *not* initialise anything — it throws
 * `FirebaseError: No Firebase App '[DEFAULT]' has been created` when no app
 * exists — and the failure is per-page, not per-feature: a route that calls
 * `getAuth()` directly works only if some earlier code on that page happened to
 * call this first. `/sign-in-email-link` is entered from an email client, so
 * nothing had, and every emailed sign-in link died on arrival.
 *
 * That is why this is exported now: a caller that needs the raw SDK should still
 * declare its dependency on initialisation instead of assuming it.
 */
export async function authWith(config: FirebaseWebConfig): Promise<typeof import("firebase/auth")> {
  if (!loaded) {
    loaded = (async () => {
      const [{ initializeApp, getApps }, auth] = await Promise.all([
        import("firebase/app"),
        import("firebase/auth"),
      ]);
      // Idempotent: several links can be opened in one tab session.
      if (getApps().length === 0) initializeApp(config);
      return auth;
    })().catch((error: unknown) => {
      loaded = null;
      throw error;
    });
  }
  return loaded;
}

export type OobCheck =
  { state: "ready"; email: string | null } | { state: "expired" } | { state: "invalid" };

/** Inspect a reset/verify code without consuming it, so we can greet the user by email. */
export async function checkOobCode(
  config: FirebaseWebConfig,
  mode: "resetPassword" | "verifyEmail",
  oobCode: string,
): Promise<OobCheck> {
  const auth = await authWith(config);
  try {
    if (mode === "resetPassword") {
      const info = await auth.verifyPasswordResetCode(auth.getAuth(), oobCode);
      return { state: "ready", email: info };
    }
    const info = await auth.checkActionCode(auth.getAuth(), oobCode);
    return { state: "ready", email: info.data.email ?? null };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? "";
    if (code.includes("expired")) return { state: "expired" };
    return { state: "invalid" };
  }
}

/** Spend the code: set a new password, or confirm the address. */
export async function completeOob(
  config: FirebaseWebConfig,
  mode: "resetPassword" | "verifyEmail",
  oobCode: string,
  newPassword?: string,
): Promise<void> {
  const auth = await authWith(config);
  if (mode === "resetPassword") {
    if (!newPassword) throw new Error("A new password is required.");
    await auth.confirmPasswordReset(auth.getAuth(), oobCode, newPassword);
    return;
  }
  await auth.applyActionCode(auth.getAuth(), oobCode);
}

/**
 * Google sign-in for the browser.
 *
 * Deliberately returns the *server's* answer rather than the Firebase user: the
 * only thing the page needs to know is whether a session cookie was set, and
 * keeping the Firebase object out of component state means nothing downstream
 * can accidentally treat an unverified Firebase account as a signed-in user.
 */
export type WebSignInResult = { ok: true } | { ok: false; code: string; message: string };

export async function signInWithGoogle(config: FirebaseWebConfig): Promise<WebSignInResult> {
  let idToken: string;
  try {
    const { GoogleAuthProvider, getAuth, signInWithPopup } = await authWith(config);
    const provider = new GoogleAuthProvider();
    // Always let the person choose, rather than silently reusing whichever
    // Google account the browser last used — vendors often run two.
    provider.setCustomParameters({ prompt: "select_account" });
    const credential = await signInWithPopup(getAuth(), provider);
    idToken = await credential.user.getIdToken();
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? "";
    // A closed popup is not an error worth shouting about: the person changed
    // their mind. Everything else is.
    if (code.includes("popup-closed-by-user") || code.includes("cancelled-popup-request")) {
      return { ok: false, code: "CANCELLED", message: "" };
    }
    if (code.includes("popup-blocked")) {
      return {
        ok: false,
        code: "POPUP_BLOCKED",
        message:
          "Your browser blocked the sign-in window. Allow pop-ups for this site and try again.",
      };
    }
    if (code.includes("unauthorized-domain")) {
      return {
        ok: false,
        code: "UNAUTHORIZED_DOMAIN",
        message: "Google sign-in is not configured for this address yet. Use the email link below.",
      };
    }
    return {
      ok: false,
      code: "GOOGLE_FAILED",
      message: "Google sign-in did not complete. You can use the email link instead.",
    };
  }

  return establishWebSession(idToken);
}

/**
 * Exchange a Firebase identity for Bizz's HttpOnly cookie. The mobile endpoint
 * returns a bearer token instead, which cannot sign a browser into the dashboard.
 */
export async function establishWebSession(idToken: string): Promise<WebSignInResult> {
  try {
    const response = await fetch("/api/v1/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ idToken }),
    });
    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      data?: { user?: { id?: string } };
      error?: { code?: string; message?: string };
    } | null;
    const userId = payload?.data?.user?.id;
    if (!response.ok || payload?.success !== true || !userId) {
      return {
        ok: false,
        code: payload?.error?.code ?? "EXCHANGE_FAILED",
        message: payload?.error?.message ?? "Could not complete sign-in. Try again.",
      };
    }

    // A successful exchange doesn't prove the browser kept the cookie. Check
    // it on a fresh request before telling the user they're signed in.
    const session = await fetch("/api/v1/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const current = (await session.json().catch(() => null)) as typeof payload;
    if (!session.ok || current?.success !== true || current.data?.user?.id !== userId) {
      return {
        ok: false,
        code: "SESSION_NOT_CONFIRMED",
        message:
          "Bizz couldn’t confirm your sign-in. Open bizz.name.ng in your usual browser, allow cookies, and try again.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      code: "NETWORK",
      message: "Could not reach the server. Check your connection and try again.",
    };
  }
}

/** Where Firebase should send the person after they click the emailed link. */
export const EMAIL_LINK_CONTINUE_PATH = "/sign-in-email-link";

/** Key under which the in-flight address is remembered non-secretly. */
export const EMAIL_FOR_SIGN_IN_KEY = "emailForSignIn";

export type EmailLinkResult =
  { ok: true; email: string } | { ok: false; code: string; message: string };

/**
 * Send the "sign in with email" link through Firebase.
 *
 * Why this rather than our own mailer, which already works:
 *
 * - **No domain verification.** Firebase sends from `noreply@<project>.firebaseapp.com`,
 *   a domain it already owns. A custom sender needs the domain verified with
 *   Resend first, and that is exactly the step that is still outstanding — it is
 *   why the From name is not "Bizz" yet. This route cannot be blocked by it.
 * - **No API key, no quota to watch.** It is not a third provider to configure
 *   or a 100/day budget to spend; `FIREBASE_WEB_*` is already set for Google
 *   sign-in, so this costs no new secrets.
 * - **No server round trip.** Firebase delivers the mail, so the form does not
 *   depend on our Worker reaching Resend during a sign-in attempt.
 *
 * The link lands on `/sign-in-email-link`, which already exchanges the resulting
 * Firebase ID token for a Bizz session. That page is not new code — it was built
 * for the Android flow and is simply the right destination for this one too.
 *
 * Semantics to hold on to: this resolves `ok: true` when Firebase *accepted* the
 * request to send. It cannot know the mail arrived. If the address belongs to no
 * account, the link creates one, exactly as our own magic link does.
 */
export async function sendEmailSignInLink(
  config: FirebaseWebConfig,
  email: string,
  continueUrl: string,
): Promise<EmailLinkResult> {
  const auth = await authWith(config);
  const { getAuth, sendSignInLinkToEmail } = auth;
  try {
    await sendSignInLinkToEmail(getAuth(), email, {
      url: continueUrl,
      handleCodeInApp: true,
      // Kept for the Android flow: same link, and the app claims it before a
      // browser sees it when the click comes from a device with Bizz installed.
      android: { packageName: "ng.name.bizz", installApp: true },
      iOS: { bundleId: "ng.name.bizz" },
    });
    // Firebase's own documented mechanism, and the reason it can be trusted:
    // the address is read back from storage on the other side rather than being
    // carried in a URL parameter, which would allow session injection.
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, email);
    return { ok: true, email };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? "";
    if (code.includes("invalid-email") || code.includes("missing-email")) {
      return { ok: false, code: "INVALID_EMAIL", message: "That email address looks wrong." };
    }
    if (code.includes("quota-exceeded")) {
      return {
        ok: false,
        code: "QUOTA",
        message: "We have sent a lot of links today. Try again in a little while.",
      };
    }
    if (code.includes("unauthorized-continue-uri") || code.includes("invalid-continue-uri")) {
      return {
        ok: false,
        code: "CONTINUE_URL",
        message: "Sign-in is misconfigured for this domain. Please contact support.",
      };
    }
    return {
      ok: false,
      code: "SEND_FAILED",
      message: "Could not send the link. Check your connection and try again.",
    };
  }
}

export type EmailLinkSignInResult =
  | { ok: true; idToken: string }
  | { ok: false; code: "NOT_A_LINK" | "EXPIRED" | "NEEDS_EMAIL" | "FAILED"; message: string };

/**
 * Complete an emailed sign-in link, returning the ID token to exchange.
 *
 * This exists because doing it inline is how the route broke: it called
 * `getAuth()` and `signInWithEmailLink()` directly, so nothing had initialised
 * the app and every link arrived to `app/no-app`. The sequence that must not be
 * split is:
 *
 *  1. `authWith(config)` — initialise (idempotent), and get the SDK;
 *  2. `isSignInWithEmailLink` — is this actually one of our links;
 *  3. `signInWithEmailLink(address, href)` — Firebase verifies the address
 *     against the one the link was minted for;
 *  4. `getIdToken()` — what our server exchanges for a Bizz session.
 *
 * Firebase's link expires after one hour and is single-use, so both failure
 * modes map to the same advice: request a new one.
 */
export async function completeEmailLinkSignIn(
  config: FirebaseWebConfig,
  address: string,
  href: string,
): Promise<EmailLinkSignInResult> {
  let auth: Awaited<ReturnType<typeof authWith>>;
  try {
    auth = await authWith(config);
  } catch {
    // Misconfigured keys, not a bad link — say so rather than blaming the link.
    return {
      ok: false,
      code: "FAILED",
      message: "Sign-in is not configured for this site. Please contact support.",
    };
  }

  try {
    if (!auth.isSignInWithEmailLink(auth.getAuth(), href)) {
      return { ok: false, code: "NOT_A_LINK", message: "That is not a sign-in link." };
    }
    const credential = await auth.signInWithEmailLink(auth.getAuth(), address, href);
    const idToken = await credential.user.getIdToken();
    return { ok: true, idToken };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code ?? "";
    if (code.includes("expired") || code.includes("invalid-action-code")) {
      return {
        ok: false,
        code: "EXPIRED",
        message: "That link has expired or was already used. Request a new one.",
      };
    }
    if (code.includes("missing-email") || code.includes("invalid-email")) {
      return {
        ok: false,
        code: "NEEDS_EMAIL",
        message: "Enter the address this link was sent to.",
      };
    }
    if (code.includes("no-app")) {
      // The exact regression this helper was written for: if it ever comes back,
      // the message names it instead of leaving the page spinning on
      // "Checking your link…" forever.
      return {
        ok: false,
        code: "FAILED",
        message: "Sign-in could not start. Please try again or use email sign-in.",
      };
    }
    return { ok: false, code: "FAILED", message: "Could not complete sign-in. Try again." };
  }
}
