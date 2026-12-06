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
  appId: string;
};

let loaded: Promise<typeof import("firebase/auth")> | null = null;

/**
 * The web config needs a real `apiKey` and `appId`, which only exist once a
 * *Web* app is registered in the Firebase project. Those two values are not in
 * `google-services.json` (that file describes the Android app), so they come
 * from build-time env vars. Missing ones disable the page rather than throwing
 * a stack trace at a user who just clicked a link in their inbox.
 */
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
  const appId = read("APP_ID");
  if (!apiKey || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain: read("AUTH_DOMAIN") || `${projectId}.firebaseapp.com`,
    projectId,
    appId,
  };
}

async function authWith(config: FirebaseWebConfig): Promise<typeof import("firebase/auth")> {
  if (!loaded) {
    loaded = (async () => {
      const [{ initializeApp, getApps }, auth] = await Promise.all([
        import("firebase/app"),
        import("firebase/auth"),
      ]);
      // Idempotent: several links can be opened in one tab session.
      if (getApps().length === 0) initializeApp(config);
      return auth;
    })();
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
export type GoogleSignInResult = { ok: true } | { ok: false; code: string; message: string };

export async function signInWithGoogle(config: FirebaseWebConfig): Promise<GoogleSignInResult> {
  const auth = await authWith(config);
  const { GoogleAuthProvider, getAuth, signInWithPopup } = auth;

  let idToken: string;
  try {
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

  // The session is created by our own server, never by Firebase alone: this is
  // the exchange that proves the ID token came from our project and turns it
  // into the same HttpOnly cookie the magic link issues.
  try {
    const response = await fetch("/api/v1/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ idToken }),
    });
    if (response.ok) return { ok: true };

    const payload = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    return {
      ok: false,
      code: payload?.error?.code ?? "EXCHANGE_FAILED",
      message:
        payload?.error?.code === "SUSPENDED"
          ? "This account cannot sign in right now."
          : (payload?.error?.message ?? "Could not complete sign-in. Try the email link below."),
    };
  } catch {
    return {
      ok: false,
      code: "NETWORK",
      message: "Could not reach the server. Check your connection and try again.",
    };
  }
}
