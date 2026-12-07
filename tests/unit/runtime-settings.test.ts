import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runtimeSettings } from "../../server/runtime-settings";
import { openPreviewBucket } from "../../server/shims/r2-fs";

const shared = {
  TURSO_DATABASE_URL: "libsql://shared.invalid",
  TURSO_AUTH_TOKEN: "fixture",
  R2_ACCOUNT_ID: "some-r2-account",
  R2_ACCESS_KEY_ID: "fixture",
  R2_SECRET_ACCESS_KEY: "fixture",
  R2_BUCKET_NAME: "media-prod",
  TOKEN_SIGNING_KEY: "shared-fixture",
};

it("does not use shared credentials in ordinary or ambiguous hosted previews", () => {
  for (const mode of [{ VERCEL_ENV: "preview" }, { VERCEL: "1" }]) {
    const settings = runtimeSettings({ ...shared, ...mode });
    expect(settings.databaseUrl).toBeUndefined();
    expect(settings.mediaConfig).toBeUndefined();
    expect(settings.scoped("TOKEN_SIGNING_KEY")).toBeUndefined();
  }
});

it("only uses a complete, dedicated set of staging resources", () => {
  const preview = { ...shared, VERCEL_ENV: "preview" };
  expect(() =>
    runtimeSettings({ ...preview, STAGING_TURSO_DATABASE_URL: "libsql://staging.invalid" }),
  ).toThrow("remote URL and auth token");
  expect(() =>
    runtimeSettings({
      ...preview,
      STAGING_TURSO_DATABASE_URL: shared.TURSO_DATABASE_URL,
      STAGING_TURSO_AUTH_TOKEN: "fixture",
    }),
  ).toThrow("shared database");
  expect(() => runtimeSettings({ ...preview, STAGING_R2_ACCOUNT_ID: "some-r2-account" })).toThrow(
    "all four",
  );
  const staging = {
    ...preview,
    STAGING_TURSO_DATABASE_URL: "libsql://staging.invalid",
    STAGING_TURSO_AUTH_TOKEN: "stage-fixture",
    STAGING_R2_ACCOUNT_ID: "some-r2-account",
    STAGING_R2_ACCESS_KEY_ID: "stage-fixture",
    STAGING_R2_SECRET_ACCESS_KEY: "stage-fixture",
    STAGING_R2_BUCKET_NAME: "media-staging",
    STAGING_TOKEN_SIGNING_KEY: "stage-fixture",
  };
  expect(() =>
    runtimeSettings({ ...staging, STAGING_R2_BUCKET_NAME: shared.R2_BUCKET_NAME }),
  ).toThrow("shared media bucket");
  const result = runtimeSettings(staging);
  expect(result.databaseUrl).toBe("libsql://staging.invalid");
  expect(result.mediaConfig?.bucketName).toBe("media-staging");
  expect(result.scoped("TOKEN_SIGNING_KEY")).toBe("stage-fixture");
});

it("requires production DB credentials and never accepts an ephemeral production media upload", async () => {
  expect(() => runtimeSettings({ VERCEL_ENV: "production" })).toThrow("database configuration");
  expect(runtimeSettings({ ...shared, VERCEL_ENV: "production" }).databaseUrl).toBe(
    shared.TURSO_DATABASE_URL,
  );
  const dir = mkdtempSync(join(tmpdir(), "bizz-media-release-policy-"));
  try {
    const bucket = openPreviewBucket(join(dir, "production"), {
      requirePersistent: true,
    }) as R2Bucket;
    await expect(bucket.put("logos/synthetic.png", "fake bytes")).rejects.toThrow(
      "Persistent media storage is required",
    );
    await expect(bucket.get("logos/synthetic.png")).resolves.toBeNull();
    expect(existsSync(join(dir, "production"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
