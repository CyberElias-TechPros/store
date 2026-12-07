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

function providers(bizzStatus: number, firebaseStatus: number) {
  const fetchMock = vi.fn(
    async (url: string, _init?: RequestInit) =>
      new Response("{}", { status: url.includes("identitytoolkit") ? firebaseStatus : bizzStatus }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

it("keeps the Bizz App Link when a primary sender accepts it", async () => {
  const fetchMock = providers(200, 200);
  const result = await sendMagicLink(env, email, origin, {
    verifyPath: APP_VERIFY_PATH,
    development: false,
  });
  expect(result).toEqual({ ok: true, delivery: "bizz" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0]?.[1]?.body).toContain(`${origin}/verify/app?token=`);
});

it("tries Firebase after both primary senders fail, without passing the Bizz token or email in the URL", async () => {
  const fetchMock = providers(403, 200);
  const result = await sendMagicLink(env, email, origin, { development: false, android: true });
  expect(result).toEqual({ ok: true, delivery: "firebase" });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  const [url, init] = fetchMock.mock.calls[2]!;
  expect(url).toContain("identitytoolkit.googleapis.com/v1/accounts:sendOobCode");
  expect(JSON.parse(String(init?.body))).toEqual({
    requestType: "EMAIL_SIGNIN",
    email,
    continueUrl: `${origin}/sign-in-email-link`,
    canHandleCodeInApp: true,
    androidPackageName: "ng.name.bizz",
  });
});

it("can deliver through Firebase when no primary is configured in production", async () => {
  const fetchMock = providers(403, 200);
  const firebaseOnly = { ...env, RESEND_API_KEY: undefined, BREVO_API_KEY: undefined };
  await expect(sendMagicLink(firebaseOnly, email, origin, { development: false })).resolves.toEqual(
    {
      ok: true,
      delivery: "firebase",
    },
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("never reports success when all senders refuse", async () => {
  providers(403, 400);
  await expect(sendMagicLink(env, email, origin, { development: false })).resolves.toEqual({
    ok: false,
  });
});
