import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api } from "~/api/app";
import { variantKey } from "~/modules/products/images";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";
import { openPreviewBucket } from "../../server/shims/r2-fs";

/**
 * The product-image upload endpoint, against the real Hono app and the preview
 * R2 shim. The point of these cases is the format handling that used to reject
 * ordinary phone photos: a browser without a WebP encoder uploads JPEG, and the
 * key it gets back has to name those bytes so `/media/*` can serve them.
 */

const ORIGIN = "https://bizz.name.ng";
let dir: string;
let env: CloudflareEnvironment;
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

type Envelope<T> =
  { success: true; data: T } | { success: false; error: { code: string; message: string } };

async function call<T>(
  method: string,
  path: string,
  init: { body?: BodyInit; headers?: Record<string, string> } = {},
) {
  const response = await api.fetch(
    new Request(`${ORIGIN}${path}`, { method, body: init.body, headers: init.headers }),
    env,
    ctx,
  );
  return { status: response.status, json: (await response.json()) as Envelope<T> };
}

/**
 * Sign in through the real magic-link flow and return the bearer header.
 * Cached: magic links are limited to 3 per email per hour, and every case here
 * needs the same vendor.
 */
let cachedBearer: Record<string, string> | null = null;
async function vendorBearer(): Promise<Record<string, string>> {
  if (cachedBearer) return cachedBearer;
  const requested = await call<{ devLink?: string }>("POST", "/api/v1/mobile/auth/magic-link", {
    body: JSON.stringify({ email: "Vendor@Example.com" }),
    headers: { "Content-Type": "application/json" },
  });
  if (!requested.json.success) throw new Error(requested.json.error.message);
  const token = new URL(requested.json.data.devLink!).searchParams.get("token")!;
  const exchanged = await call<{ sessionToken: string }>("POST", "/api/v1/mobile/auth/exchange", {
    body: JSON.stringify({ token }),
    headers: { "Content-Type": "application/json" },
  });
  if (!exchanged.json.success) throw new Error(exchanged.json.error.message);
  cachedBearer = { Authorization: `Bearer ${exchanged.json.data.sessionToken}` };
  return cachedBearer;
}

function variantForm(type: string, ext: string): FormData {
  const form = new FormData();
  for (const variant of ["thumb", "medium", "large"] as const) {
    form.append(variant, new File([new Uint8Array(32)], `${variant}.${ext}`, { type }));
  }
  return form;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "media-upload-"));
  env = {
    TOKEN_SIGNING_KEY: "test-signing-key-0123456789abcdef",
    DB: await openPreviewDatabase(join(dir, "store.db")),
    MEDIA: openPreviewBucket(join(dir, "media")),
  } as unknown as CloudflareEnvironment;
});

afterAll(() => {
  // The preview D1 shim exposes a synchronous close; nothing else needs it.
  const db = env.DB as unknown as { close?: () => void };
  db.close?.();
  rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
});

describe("POST /api/v1/media/product-images", () => {
  it("accepts JPEG variants from a browser that cannot encode WebP", async () => {
    const headers = await vendorBearer();
    const { status, json } = await call<{ baseKey: string }>(
      "POST",
      "/api/v1/media/product-images",
      { body: variantForm("image/jpeg", "jpg"), headers },
    );
    expect(status).toBe(201);
    if (!json.success) throw new Error(json.error.message);
    // The extension rides on the base key, so product_images and /media agree.
    expect(json.data.baseKey).toMatch(/^products\/[0-9a-f-]+\.jpg$/);

    // The three objects landed under the key the API returned — the same key
    // `variantUrl()` and `/media/*` will look for.
    const objectPath = join(dir, "media", variantKey(json.data.baseKey, "medium"));
    expect(readFileSync(objectPath).byteLength).toBe(32);
    expect(JSON.parse(readFileSync(`${objectPath}.meta.json`, "utf8"))).toEqual({
      contentType: "image/jpeg",
    });
  });

  it("still accepts WebP variants and keeps the webp extension", async () => {
    const headers = await vendorBearer();
    const { status, json } = await call<{ baseKey: string }>(
      "POST",
      "/api/v1/media/product-images",
      { body: variantForm("image/webp", "webp"), headers },
    );
    expect(status).toBe(201);
    if (!json.success) throw new Error(json.error.message);
    expect(json.data.baseKey).toMatch(/\.webp$/);
  });

  it("rejects a format no product grid can render, with a message about the format", async () => {
    const headers = await vendorBearer();
    const { status, json } = await call("POST", "/api/v1/media/product-images", {
      body: variantForm("image/gif", "gif"),
      headers,
    });
    expect(status).toBe(415);
    if (json.success) throw new Error("expected a failure envelope");
    expect(json.error.code).toBe("UNSUPPORTED_TYPE");
    expect(json.error.message).not.toMatch(/must be WebP/);
  });

  it("rejects a set whose variants disagree on format", async () => {
    const headers = await vendorBearer();
    const form = new FormData();
    form.append("thumb", new File([new Uint8Array(8)], "t.webp", { type: "image/webp" }));
    form.append("medium", new File([new Uint8Array(8)], "m.jpg", { type: "image/jpeg" }));
    form.append("large", new File([new Uint8Array(8)], "l.jpg", { type: "image/jpeg" }));
    const { status } = await call("POST", "/api/v1/media/product-images", {
      body: form,
      headers,
    });
    expect(status).toBe(400);
  });
});
