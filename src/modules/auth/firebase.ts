/**
 * Verifying Firebase ID tokens, without the Admin SDK.
 *
 * The Admin SDK needs Node built-ins (gRPC, fs, long-lived service-account
 * credentials) and cannot run on Workers, which is where this site actually
 * executes. A Firebase ID token is an ordinary RS256 JWT signed by Google, so
 * it can be checked with WebCrypto via `jose` — the same code path in workerd
 * and in Node, and no private key to store.
 *
 * What is deliberately *not* here: writing sessions. This module only answers
 * "who is this?", so callers keep issuing Bizz's own session token and every
 * existing `requireUserFromRequest` guard keeps working unchanged.
 */

import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTPayload } from "jose";

/** Google publishes rotating public keys for Firebase Auth here. */
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
);

/**
 * The Firebase project this deployment trusts.
 *
 * Every ID token names the project that minted it in `aud`; accepting tokens
 * from a different project would let anyone with a second Firebase app sign in
 * here. Defaults to the project in `android/app/google-services.json`.
 */
const DEFAULT_FIREBASE_PROJECT_ID = "bizz-name-ng";

export type FirebaseIdentity = {
  /** Stable user id, unique within the project. */
  uid: string;
  email: string;
  emailVerified: boolean;
  /** Display name Google or the password screen supplied, if any. */
  name: string | null;
  picture: string | null;
  /** `google.com`, `password`, etc. Useful for analytics, not for authz. */
  signInProvider: string | null;
};

export class FirebaseTokenError extends Error {
  readonly code: "MALFORMED" | "EXPIRED" | "WRONG_AUDIENCE" | "NO_EMAIL" | "UNVERIFIED";

  constructor(code: FirebaseTokenError["code"], message: string) {
    super(message);
    this.name = "FirebaseTokenError";
    this.code = code;
  }
}

/**
 * Env is Cloudflare's generated `Env`, which has no index signature — so it is
 * read through a narrow structural cast rather than being added to that type by
 * hand, which `wrangler types` would overwrite anyway.
 */
type FirebaseEnv = { FIREBASE_PROJECT_ID?: string; FIREBASE_PROJECT_ID_2?: string };
const PLAY_FIREBASE_PROJECT_ID = "bizz-name-ng-play";

function projectId(env: unknown): string {
  return (
    (env as FirebaseEnv | undefined)?.FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID
  );
}

/**
 * Verify an ID token and return the identity it asserts.
 *
 * Throws `FirebaseTokenError` with a specific `code` so callers can keep the
 * API's error style (`INVALID_FIREBASE_TOKEN`, `EMAIL_NOT_VERIFIED`, …) instead
 * of collapsing every failure into a 401.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  env?: unknown,
  options?: { allowPlay?: boolean },
): Promise<FirebaseIdentity> {
  const primary = projectId(env);
  let project = primary;

  let payload: JWTPayload;
  try {
    if (
      options?.allowPlay &&
      (env as FirebaseEnv | undefined)?.FIREBASE_PROJECT_ID_2?.trim() ===
        PLAY_FIREBASE_PROJECT_ID &&
      decodeJwt(idToken).aud === PLAY_FIREBASE_PROJECT_ID
    ) {
      // This unsigned claim only selects an allowlisted project. Verification
      // below still requires its exact audience, issuer and Google's signature.
      project = PLAY_FIREBASE_PROJECT_ID;
    }
    const result = await jwtVerify(idToken, FIREBASE_JWKS, {
      // Firebase sets `aud` to the project id and `iss` to this exact HTTPS URL.
      algorithms: ["RS256"],
      audience: project,
      issuer: `https://securetoken.google.com/${project}`,
      // Tolerate a little clock skew; Firebase tokens live exactly 1 hour.
      clockTolerance: 60,
    });
    payload = result.payload;
  } catch (error) {
    const code =
      error instanceof Error && "code" in error ? String((error as { code: unknown }).code) : "";
    if (code === "ERR_JWT_EXPIRED") {
      throw new FirebaseTokenError("EXPIRED", "This sign-in has expired. Sign in again.");
    }
    if (code === "ERR_JWT_CLAIM_VALIDATION_FAILED") {
      throw new FirebaseTokenError(
        "WRONG_AUDIENCE",
        "This sign-in was issued for another project.",
      );
    }
    throw new FirebaseTokenError("MALFORMED", "Invalid sign-in token.");
  }

  // Firebase puts the uid in `sub` and mirrors it in `user_id`.
  const uid = typeof payload.sub === "string" ? payload.sub : "";
  if (!uid) throw new FirebaseTokenError("MALFORMED", "Invalid sign-in token.");

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email) {
    // A password/Google sign-in always carries an email. Its absence means the
    // user signed in with a provider that does not supply one (anonymous,
    // phone), which this site has no account model for.
    throw new FirebaseTokenError(
      "NO_EMAIL",
      "This sign-in method does not share an email address.",
    );
  }

  const firebase = payload.firebase as { sign_in_provider?: string } | undefined;

  if (
    project !== primary &&
    (firebase?.sign_in_provider !== "google.com" || payload.email_verified !== true)
  ) {
    throw new FirebaseTokenError(
      "UNVERIFIED",
      "Use a verified Google account to sign in to Bizz for Google Play.",
    );
  }
  return {
    uid,
    email,
    // Google Sign-In tokens are verified by Google itself. Firebase email/
    // password users start unverified unless they clicked the link.
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === "string" ? payload.name : null,
    picture: typeof payload.picture === "string" ? payload.picture : null,
    signInProvider: firebase?.sign_in_provider ?? null,
  };
}
