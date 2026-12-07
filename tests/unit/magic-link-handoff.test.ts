import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api } from "~/api/app";
import { getDb } from "~/lib/db";
import { APP_VERIFY_PATH, requestMagicLink } from "~/modules/auth/magic-link";
import { cloudflareContext } from "../../app/cloudflare";
import { action, loader } from "../../app/routes/verify.app";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

const origin = "https://bizz.name.ng";
let dir: string;
let env: CloudflareEnvironment;
const context = new RouterContextProvider();

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "magic-link-handoff-"));
  env = { DB: await openPreviewDatabase(join(dir, "store.db")) } as CloudflareEnvironment;
  context.set(cloudflareContext, { env, ctx: {} as ExecutionContext });
});

afterAll(() => {
  (env?.DB as { close?: () => void } | undefined)?.close?.();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function issue(email: string) {
  const issued = await requestMagicLink(
    getDb(env),
    email,
    origin,
    { send: async () => true },
    {
      verifyPath: APP_VERIFY_PATH,
      exposeDevLink: true,
    },
  );
  if (!issued.ok || !issued.devLink) throw new Error("Could not issue test link");
  const href = new URL(issued.devLink);
  return { href, token: href.searchParams.get("token")! };
}

function web(token: string, requestOrigin = origin) {
  return action({
    request: new Request(`${origin}${APP_VERIFY_PATH}`, {
      method: "POST",
      headers: { Origin: requestOrigin },
      body: new URLSearchParams({ token }),
    }),
    url: new URL(APP_VERIFY_PATH, origin),
    pattern: APP_VERIFY_PATH,
    context,
    params: {},
  });
}

function mobile(token: string) {
  return api.fetch(
    new Request(`${origin}/api/v1/mobile/auth/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }),
    env,
  );
}

describe("Bizz magic-link handoff", () => {
  it("offers an Android intent without consuming the link; the browser can redeem it without email", async () => {
    const email = "web-handoff@example.test";
    const { href, token } = await issue(email);
    expect(href.pathname).toBe("/verify/app");
    expect([...href.searchParams.keys()]).toEqual(["token"]);
    const landing = loader({
      request: new Request(href),
      url: href,
      pattern: APP_VERIFY_PATH,
      context,
      params: {},
    });
    expect(landing.appLink).toBe(
      `intent://bizz.name.ng/verify/app?token=${token}#Intent;scheme=https;package=ng.name.bizz;end`,
    );
    expect((await web(token, "https://another.example")).status).toBe(403);
    const response = await web(token);
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/dashboard");
    const cookie = response.headers.get("Set-Cookie")!;
    expect(cookie).toContain("HttpOnly");
    const session = await api.fetch(
      new Request(`${origin}/api/v1/auth/me`, {
        headers: { Cookie: cookie.split(";", 1)[0] },
      }),
      env,
    );
    expect(await session.json()).toMatchObject({ success: true, data: { user: { email } } });
    expect((await web(token)).headers.get("Location")).toBe("/login?error=used");
  });

  it("can redeem the same kind of link directly in Android without an email", async () => {
    const email = "android-handoff@example.test";
    const { token } = await issue(email);
    const response = await mobile(token);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: { sessionToken: expect.any(String), user: { email } },
    });
    expect((await web(token)).headers.get("Location")).toBe("/login?error=used");
  });

  it("allows only one of simultaneous web and app redemptions", async () => {
    const { token } = await issue("race-handoff@example.test");
    const [browser, app] = await Promise.all([web(token), mobile(token)]);
    expect(Number(browser.headers.has("Set-Cookie")) + Number(app.ok)).toBe(1);
  });
});
