import type { R2S3Config } from "./shims/r2-s3";

export function runtimeSettings(env: Readonly<Record<string, string | undefined>>) {
  // Render has no production/preview variable: everything it runs is the live
  // service except a pull-request preview.
  const onRender = env.RENDER === "true";
  const production = onRender ? env.IS_PULL_REQUEST !== "true" : env.VERCEL_ENV === "production";
  const hostedNonProduction =
    !production && (onRender || Boolean(env.VERCEL_ENV) || env.VERCEL === "1");
  // No hosted staging integrations. Incidental non-production builds use only
  // disposable data, even if the project accidentally exposes live variables.
  const scoped = (key: string) => (hostedNonProduction ? undefined : env[key] || undefined);
  const databaseUrl = scoped("TURSO_DATABASE_URL");
  const databaseToken = scoped("TURSO_AUTH_TOKEN");
  const media = {
    accountId: scoped("R2_ACCOUNT_ID"),
    accessKeyId: scoped("R2_ACCESS_KEY_ID"),
    secretAccessKey: scoped("R2_SECRET_ACCESS_KEY"),
    bucketName: scoped("R2_BUCKET_NAME"),
  };
  const mediaComplete = Boolean(
    media.accountId && media.accessKeyId && media.secretAccessKey && media.bucketName,
  );
  if (production && (!databaseUrl?.startsWith("libsql://") || !databaseToken)) {
    throw new Error("Persistent database configuration is required in production.");
  }
  // Break-glass only. Production normally refuses to serve with a pending
  // migration (server/shims/d1-libsql.ts `verifyMigrations`), which is what
  // turns "merged before migrated" into a 503 on every page. For one release
  // an operator can opt the deploy into applying its own migrations instead —
  // see docs/production-database.md §"Break glass". Ignored outside production
  // so a leaked flag can never touch a throwaway preview database.
  const migrateOnBoot = production && env.DB_MIGRATE_ON_BOOT === "1";
  return {
    production,
    migrateOnBoot,
    paymentKey: scoped("PAYSTACK_SECRET_KEY"),
    databaseUrl,
    databaseToken,
    media,
    mediaConfig: mediaComplete ? (media as R2S3Config) : undefined,
    mediaPublicUrl: scoped("R2_PUBLIC_URL"),
    scoped,
  };
}
