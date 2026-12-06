import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizePem, sendEnquiryPush } from "~/modules/enquiries/fcm";
import { importPKCS8 } from "jose";
import type { Database } from "~/lib/db";

/**
 * Pin the FCM push contract without touching Google: the token lookup runs,
 * the OAuth exchange and the `messages:send` POST go through a mocked `fetch`,
 * and every failure path (no tokens, no key, OAuth failure, FCM error) is
 * swallowed rather than thrown. `fcm.ts` is written so a push failure never
 * touches the redirect, so these are the behaviours worth locking.
 */

const OAUTH_URL = "https://oauth2.googleapis.com/token";
const FCM_URL = "https://fcm.googleapis.com/v1/projects/bizz-name-ng/messages:send";

/**
 * A PKCS#8 PEM key, so `importPKCS8` has a real key to sign the auth JWT with.
 * Web Crypto (not `node:crypto`'s callback-only `generateKeyPair`) so the
 * helper runs identically in vitest and in workerd.
 */
async function makeKeyPem(): Promise<string> {
  const { privateKey } = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign"],
  );
  const der = await crypto.subtle.exportKey("pkcs8", privateKey);
  const b64 = Buffer.from(der).toString("base64");
  return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
}

/**
 * The narrow `db` surface `tokensForStore` uses. `where` returns the rows we
 * scripted, so the test decides what the "owner's devices" are.
 */
type Row = { token: string };
function makeDb(rows: Row[]) {
  const where = vi.fn(async () => rows);
  // Mirrors the drizzle chain in `tokensForStore`: select → from → innerJoin ×2 → where.
  const chain = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where,
  };
  const select = vi.fn(() => chain);
  // `unknown` hop: the stub only implements the `select` chain `tokensForStore`
  // uses, so it is not a full `Database` and TS needs the intermediate cast.
  return { db: { select } as unknown as Database, select, where };
}

/** Route the two `fetch` calls in `fcm.ts` by URL. */
function mockFetch(
  handler: (url: string) => { ok: boolean; status?: number; json?: unknown; text?: string },
) {
  const fetchMock = vi.fn(async (input: string | URL | Request, _init?: unknown) => {
    const url = String(input);
    const result = handler(url);
    return {
      ok: result.ok,
      status: result.status ?? 200,
      json: async () => result.json ?? {},
      text: async () => result.text ?? "",
    } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("sendEnquiryPush", () => {
  let keyPem: string;
  let env: Record<string, string>;

  beforeEach(async () => {
    keyPem = await makeKeyPem();
    env = {
      FIREBASE_ADMIN_PRIVATE_KEY: keyPem,
      FIREBASE_PROJECT_ID: "bizz-name-ng",
    };
    vi.unstubAllGlobals();
  });

  it("queries the owner's tokens, exchanges OAuth and POSTs the message", async () => {
    const tokens = ["device-a", "device-b"];
    const { db } = makeDb(tokens.map((token) => ({ token })));

    const fetchMock = mockFetch((url) => {
      if (url === OAUTH_URL) {
        return { ok: true, json: { access_token: "bearer-x", expires_in: 3600 } };
      }
      if (url === FCM_URL) {
        return { ok: true, json: { messageIds: ["id-1", "id-2"], failureCount: 0 } };
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    await sendEnquiryPush(db, env, "store-1", "Leather Bag");

    // Both the OAuth exchange and the FCM send must have happened.
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toContain(OAUTH_URL);
    expect(urls).toContain(FCM_URL);

    // The FCM body names the product and addresses every device of the owner.
    const fcmCall = fetchMock.mock.calls.find((call) => String(call[0]) === FCM_URL)!;
    const init = fcmCall[1] as { body: string };
    const body = JSON.parse(init.body);
    expect(body.notification.title).toBe("New Bizz Enquiry!");
    expect(body.notification.body).toBe("New chat about 'Leather Bag'");
    expect(body.data).toEqual({ store_id: "store-1", product_name: "Leather Bag" });
    expect(body.tokens).toEqual(tokens);

    // The token lookup queried the store we were asked about.
    expect(db.select).toHaveBeenCalled();
  });

  it("skips the FCM send entirely when the owner has no registered tokens", async () => {
    const { db } = makeDb([]);
    const fetchMock = mockFetch(() => {
      throw new Error("no network should be attempted without tokens");
    });

    await sendEnquiryPush(db, env, "store-1", "Leather Bag");

    // No fetch at all: nobody to reach is a no-op, not an error.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("swallows a missing private key instead of throwing", async () => {
    const { db } = makeDb([{ token: "device-a" }]);
    mockFetch(() => ({ ok: true, json: { access_token: "b" } }));

    // No key in env: the push must resolve quietly.
    await expect(
      sendEnquiryPush(db, { FIREBASE_PROJECT_ID: "bizz-name-ng" }, "store-1", "X"),
    ).resolves.toBe(undefined);
  });

  it("swallows an OAuth token-exchange failure", async () => {
    const { db } = makeDb([{ token: "device-a" }]);
    mockFetch((url) => {
      if (url === OAUTH_URL) {
        return { ok: false, status: 400, text: "invalid_grant" };
      }
      return { ok: true, json: {} };
    });

    await expect(sendEnquiryPush(db, env, "store-1", "X")).resolves.toBe(undefined);
  });

  it("warns and resolves when some of the owner's tokens fail at FCM", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { db } = makeDb([{ token: "device-a" }]);
    mockFetch((url) => {
      if (url === OAUTH_URL) return { ok: true, json: { access_token: "b", expires_in: 3600 } };
      return { ok: true, json: { messageIds: [], failureCount: 1 } };
    });

    await expect(sendEnquiryPush(db, env, "store-1", "X")).resolves.toBe(undefined);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("swallows a non-200 FCM response", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = makeDb([{ token: "device-a" }]);
    mockFetch((url) => {
      if (url === OAUTH_URL) return { ok: true, json: { access_token: "b", expires_in: 3600 } };
      return { ok: false, status: 403, text: "PERMISSION_DENIED" };
    });

    await expect(sendEnquiryPush(db, env, "store-1", "X")).resolves.toBe(undefined);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe("jose PKCS8 import", () => {
  it("importPKCS8 accepts a generated RSA key", async () => {
    const pem = await makeKeyPem();
    const key = await importPKCS8(pem, "RS256");
    expect(key).toBeTruthy();
    expect((key as CryptoKey).type).toBe("private");
  });
});

/**
 * The private key arrives from a hosting dashboard, not from a file. Every
 * dashboard mangles it slightly differently, and the failure if it is mangled
 * is a push that silently never sends — so the accepted shapes are pinned here.
 */
describe("normalizePem", () => {
  let realPem: string;
  beforeAll(async () => {
    realPem = await makeKeyPem();
  });

  it("accepts a well-formed PEM unchanged", () => {
    expect(normalizePem(realPem)).toContain("-----BEGIN PRIVATE KEY-----");
    expect(normalizePem(realPem)).toContain("\n");
  });

  it("turns escaped \\n into real newlines", () => {
    const escaped = realPem.replace(/\n/g, "\\n");
    expect(escaped).not.toContain("\n");
    expect(normalizePem(escaped)).toBe(realPem);
  });

  it("strips the quotes a JSON value arrives wrapped in", () => {
    const asInFile = `"${realPem.replace(/\n/g, "\\n")}"`;
    expect(normalizePem(asInFile)).toBe(realPem);
  });

  it("decodes base64 of a whole PEM", () => {
    const b64 = Buffer.from(realPem).toString("base64");
    expect(normalizePem(b64)).toBe(realPem);
  });

  it("returns empty for an empty value", () => {
    expect(normalizePem("")).toBe("");
    expect(normalizePem("   ")).toBe("");
  });
});
