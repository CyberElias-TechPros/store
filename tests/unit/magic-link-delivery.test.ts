import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { APP_VERIFY_PATH } from "~/modules/auth/magic-link";
import { sendMagicLink } from "~/modules/auth/magic-link-delivery";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

const origin = "https://bizz.name.ng";
const email = "delivery-test@example.test";
let dir: string;
let env: CloudflareEnvironment;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "magic-link-delivery-"));
  env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
    RESEND_API_KEY: "test-resend",
    BREVO_API_KEY: "test-brevo",
    FIREBASE_WEB_API_KEY: "test-firebase",
  } as CloudflareEnvironment;
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  (env?.DB as { close?: () => void } | undefined)?.close?.();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function providers(...statuses: number[]) {
  const fetchMock = vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response("{}", { status: statuses.shift() ?? 500 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

it("sends a branded App Link and no development token in production", async () => {
  const fetchMock = providers(200);
  const result = await sendMagicLink(env, email, origin, {
    verifyPath: APP_VERIFY_PATH,
    development: false,
  });
  expect(result).toEqual({ ok: true });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const body = String(fetchMock.mock.calls[0]?.[1]?.body);
  expect(body).toContain("signin@bizz.name.ng");
  expect(body).toContain(`${origin}/verify/app?token=`);
});

it("falls back between branded senders without changing the link", async () => {
  const fetchMock = providers(403, 200);
  await expect(sendMagicLink(env, email, origin, { development: false })).resolves.toEqual({
    ok: true,
  });
  const messages = fetchMock.mock.calls.map(([url, init]) => {
    expect(url).toMatch(/^https:\/\/api\.(resend|brevo)\.com\//);
    return String(init?.body).match(/https:\/\/bizz\.name\.ng\/auth\/verify\?token=[\w-]+/)?.[0];
  });
  expect(messages).toEqual([expect.any(String), expect.any(String)]);
  expect(messages[0]).toBe(messages[1]);
});

it("never calls Firebase when configured branded senders refuse", async () => {
  const fetchMock = providers(403, 400, 200);
  await expect(sendMagicLink(env, email, origin, { development: false })).resolves.toEqual({
    ok: false,
    reason: "SEND_FAILED",
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("does not send production links from an alternate host", async () => {
  const fetchMock = providers(200);
  await expect(
    sendMagicLink(env, email, "https://bizz-preview.vercel.app", {
      development: false,
    }),
  ).resolves.toEqual({ ok: false, reason: "WRONG_ORIGIN" });
  expect(fetchMock).not.toHaveBeenCalled();
});
