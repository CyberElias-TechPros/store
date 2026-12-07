import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { api } from "~/api/app";
import { establishWebSession } from "../../app/lib/firebase-client";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

// The signature verifier is covered separately. Exercise the real auth API,
// session database and client exchange without contacting Google.
vi.mock("~/modules/auth/firebase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/modules/auth/firebase")>()),
  verifyFirebaseIdToken: async () => ({
    uid: "email-link-test",
    email: "email-link@example.test",
    emailVerified: true,
    signInProvider: "password",
  }),
}));

const token = "test-firebase-identity-token";
const origin = "https://bizz.name.ng";
let dir: string;
let db: Awaited<ReturnType<typeof openPreviewDatabase>>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "firebase-web-session-"));
  db = await openPreviewDatabase(join(dir, "store.db"));
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  (db as { close?: () => void } | undefined)?.close?.();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function browser(acceptCookies: boolean) {
  let cookie = "";
  const cookies: string[] = [];
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (cookie && init?.credentials === "same-origin") headers.set("Cookie", cookie);
    const response = await api.fetch(new Request(new URL(path, origin), { ...init, headers }), {
      DB: db,
    } as unknown as CloudflareEnvironment);
    const setCookie = response.headers.get("Set-Cookie");
    if (setCookie) {
      cookies.push(setCookie);
      if (acceptCookies && init?.credentials === "same-origin") cookie = setCookie.split(";", 1)[0];
    }
    return response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return { cookies, fetchMock };
}

describe("Firebase browser session", () => {
  it("sets an HttpOnly cookie and confirms the same user on the next request", async () => {
    const { cookies, fetchMock } = browser(true);
    await expect(establishWebSession(token)).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      "/api/v1/auth/firebase",
      "/api/v1/auth/me",
    ]);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/^store_session=/);
    expect(cookies[0]).toContain("HttpOnly");
    expect(cookies[0]).toContain("Secure");
  });

  it("does not report success when the browser discards the cookie", async () => {
    const { cookies } = browser(false);
    await expect(establishWebSession(token)).resolves.toMatchObject({
      ok: false,
      code: "SESSION_NOT_CONFIRMED",
    });
    expect(cookies).toHaveLength(1);
  });
});
