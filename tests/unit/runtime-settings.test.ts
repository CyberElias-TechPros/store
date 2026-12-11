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

it("ignores old staging integrations even if they remain configured on the host", () => {
  const legacy = Object.fromEntries(
    Object.entries(shared).map(([key, value]) => [`STAGING_${key}`, value]),
  );
  for (const mode of ["preview", "development", "staging"]) {
    const settings = runtimeSettings({ ...legacy, VERCEL_ENV: mode });
    expect(settings.databaseUrl).toBeUndefined();
    expect(settings.databaseToken).toBeUndefined();
    expect(settings.mediaConfig).toBeUndefined();
    expect(settings.scoped("TOKEN_SIGNING_KEY")).toBeUndefined();
  }
});

it("keeps the live and local integration settings under their existing names", () => {
  for (const mode of [{}, { VERCEL: "1", VERCEL_ENV: "production" }]) {
    const settings = runtimeSettings({ ...shared, ...mode });
    expect(settings.databaseUrl).toBe(shared.TURSO_DATABASE_URL);
    expect(settings.databaseToken).toBe(shared.TURSO_AUTH_TOKEN);
    expect(settings.mediaConfig?.bucketName).toBe(shared.R2_BUCKET_NAME);
    expect(settings.scoped("TOKEN_SIGNING_KEY")).toBe(shared.TOKEN_SIGNING_KEY);
  }
});

it("only lets a production deploy migrate itself when the break-glass flag is set", () => {
  // The default is what keeps a merge from mutating the database: the deploy
  // verifies the ledger and fails closed instead.
  expect(runtimeSettings({ ...shared, VERCEL_ENV: "production" }).migrateOnBoot).toBe(false);
  expect(
    runtimeSettings({ ...shared, VERCEL_ENV: "production", DB_MIGRATE_ON_BOOT: "1" }).migrateOnBoot,
  ).toBe(true);
  // Anything other than an explicit "1" is off, so a typo cannot arm it.
  expect(
    runtimeSettings({ ...shared, VERCEL_ENV: "production", DB_MIGRATE_ON_BOOT: "true" })
      .migrateOnBoot,
  ).toBe(false);
  // And it is meaningless outside production: previews keep their throwaway DB.
  expect(
    runtimeSettings({ ...shared, VERCEL_ENV: "preview", DB_MIGRATE_ON_BOOT: "1" }).migrateOnBoot,
  ).toBe(false);
  expect(runtimeSettings({ ...shared, DB_MIGRATE_ON_BOOT: "1" }).migrateOnBoot).toBe(false);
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
