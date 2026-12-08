import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The verifier is the only thing standing between a forged JWT and a session,
 * so these tests sign real RS256 tokens with a throwaway key and swap out
 * Google's key set. Nothing is stubbed at the function-under-test boundary —
 * `jwtVerify` genuinely runs and genuinely has to reject the bad tokens.
 */

const { verifyMock, testKey } = vi.hoisted(() => ({
  verifyMock: vi.fn(),
  testKey: {} as { privateKey?: CryptoKey; publicKey?: CryptoKey },
}));

vi.mock("jose", async () => {
  const actual = await vi.importActual<typeof import("jose")>("jose");
  return {
    ...actual,
    // The real module fetches keys from Google over the network; tests feed it
    // a local key set instead so they stay hermetic.
    createRemoteJWKSet: () => verifyMock,
  };
});

const { SignJWT, generateKeyPair } = await import("jose");
const { verifyFirebaseIdToken, FirebaseTokenError } = await import("~/modules/auth/firebase");

const PROJECT = "bizz-name-ng";

async function sign(
  claims: Record<string, unknown>,
  opts: { audience?: string; issuer?: string; expiresIn?: string } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setAudience(opts.audience ?? PROJECT)
    .setIssuer(opts.issuer ?? `https://securetoken.google.com/${PROJECT}`)
    .setIssuedAt(now)
    .setExpirationTime(opts.expiresIn ?? "1h")
    .setSubject((claims.sub as string) ?? "uid-1")
    .sign(testKey.privateKey!);
}

beforeEach(async () => {
  if (!testKey.privateKey) {
    const pair = await generateKeyPair("RS256");
    testKey.privateKey = pair.privateKey;
    testKey.publicKey = pair.publicKey;
  }
  verifyMock.mockReset();
  // A JWKS is a key *resolver*: jose calls it with the token's protected
  // header and expects a CryptoKey back. Returning the test public key makes
  // the signature check real while keeping the test offline.
  verifyMock.mockImplementation(async () => testKey.publicKey);
});

describe("verifyFirebaseIdToken", () => {
  it("accepts a well-formed, correctly-signed token and returns the identity", async () => {
    const token = await sign({
      sub: "uid-abc",
      email: "Vendor@Example.com",
      email_verified: true,
      name: "Chidi",
      picture: "https://example.com/p.png",
      firebase: { sign_in_provider: "google.com" },
    });

    const identity = await verifyFirebaseIdToken(token, {});

    expect(identity).toMatchObject({
      uid: "uid-abc",
      // Normalised: the users table keys on lowercase email.
      email: "vendor@example.com",
      emailVerified: true,
      name: "Chidi",
      picture: "https://example.com/p.png",
      signInProvider: "google.com",
    });
  });

  it("reports an unverified email rather than silently trusting it", async () => {
    const token = await sign({ sub: "uid-abc", email: "a@b.com", email_verified: false });
    const identity = await verifyFirebaseIdToken(token, {});
    expect(identity.emailVerified).toBe(false);
  });

  it("rejects a token minted for a different project", async () => {
    const token = await sign({ sub: "uid-abc", email: "a@b.com" }, { audience: "someone-else" });

    await expect(verifyFirebaseIdToken(token, {})).rejects.toMatchObject({
      code: "WRONG_AUDIENCE",
    });
  });

  it("rejects a token with the wrong issuer", async () => {
    const token = await sign(
      { sub: "uid-abc", email: "a@b.com" },
      { issuer: "https://securetoken.google.com/other" },
    );

    await expect(verifyFirebaseIdToken(token, {})).rejects.toBeInstanceOf(FirebaseTokenError);
  });

  it("rejects an expired token with a code the route can distinguish", async () => {
    const token = await sign({ sub: "uid-abc", email: "a@b.com" }, { expiresIn: "-1h" });

    await expect(verifyFirebaseIdToken(token, {})).rejects.toMatchObject({ code: "EXPIRED" });
  });

  it("rejects a token signed by a key that is not Google's", async () => {
    // A token whose signature does not verify against the (test) key set.
    const attacker = (await generateKeyPair("RS256")).privateKey;
    const forged = await new SignJWT({ email: "victim@example.com", email_verified: true })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setAudience(PROJECT)
      .setIssuer(`https://securetoken.google.com/${PROJECT}`)
      .setSubject("uid-forged")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(attacker);

    await expect(verifyFirebaseIdToken(forged, {})).rejects.toBeInstanceOf(FirebaseTokenError);
  });

  it("rejects an unsigned `alg: none` token", async () => {
    const unsigned = [
      Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url"),
      Buffer.from(
        JSON.stringify({
          sub: "uid-abc",
          email: "a@b.com",
          aud: PROJECT,
          iss: `https://securetoken.google.com/${PROJECT}`,
          exp: Math.floor(Date.now() / 1000) + 600,
        }),
      ).toString("base64url"),
      "",
    ].join(".");

    await expect(verifyFirebaseIdToken(unsigned, {})).rejects.toBeInstanceOf(FirebaseTokenError);
  });

  it("refuses a token with no email — no account model exists for it", async () => {
    const token = await sign({ sub: "uid-anon", firebase: { sign_in_provider: "anonymous" } });

    await expect(verifyFirebaseIdToken(token, {})).rejects.toMatchObject({ code: "NO_EMAIL" });
  });

  it("trusts FIREBASE_PROJECT_ID from the environment when set", async () => {
    const token = await sign(
      { sub: "uid-abc", email: "a@b.com" },
      { audience: "other-project", issuer: "https://securetoken.google.com/other-project" },
    );

    const identity = await verifyFirebaseIdToken(token, { FIREBASE_PROJECT_ID: "other-project" });
    expect(identity.uid).toBe("uid-abc");
  });

  it("only enables the Play issuer on the mobile exchange and keeps the Samsung issuer", async () => {
    const project = "bizz-name-ng-play";
    const env = { FIREBASE_PROJECT_ID_2: project };
    const mobile = { allowPlay: true };
    const claims = {
      email: "play@example.com",
      email_verified: true,
      firebase: { sign_in_provider: "google.com" },
    };
    const play = await sign(claims, {
      audience: project,
      issuer: `https://securetoken.google.com/${project}`,
    });
    await expect(verifyFirebaseIdToken(play, env, mobile)).resolves.toMatchObject({
      email: claims.email,
    });
    for (const config of [{}, { FIREBASE_PROJECT_ID_2: "unknown-project" }]) {
      await expect(verifyFirebaseIdToken(play, config, mobile)).rejects.toMatchObject({
        code: "WRONG_AUDIENCE",
      });
    }
    await expect(verifyFirebaseIdToken(play, env)).rejects.toMatchObject({
      code: "WRONG_AUDIENCE",
    });
    await expect(verifyFirebaseIdToken(await sign(claims), env, mobile)).resolves.toMatchObject({
      email: claims.email,
    });
    const crossed = await sign(claims, { audience: project });
    await expect(verifyFirebaseIdToken(crossed, env, mobile)).rejects.toMatchObject({
      code: "WRONG_AUDIENCE",
    });
  });

  it.each([
    ["password", true],
    ["custom", true],
    ["google.com", false],
  ])(
    "does not link a Play identity with provider %s and email_verified=%s",
    async (provider, verified) => {
      const project = "bizz-name-ng-play";
      const token = await sign(
        {
          email: "existing@example.com",
          email_verified: verified,
          firebase: { sign_in_provider: provider },
        },
        { audience: project, issuer: `https://securetoken.google.com/${project}` },
      );
      await expect(
        verifyFirebaseIdToken(token, { FIREBASE_PROJECT_ID_2: project }, { allowPlay: true }),
      ).rejects.toMatchObject({ code: "UNVERIFIED" });
    },
  );
});
