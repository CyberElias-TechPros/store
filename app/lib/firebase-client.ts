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
  const apiKey = env.VITE_FIREBASE_API_KEY?.trim();
  const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim();
  const appId = env.VITE_FIREBASE_APP_ID?.trim();
  if (!apiKey || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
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
