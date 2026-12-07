import type { R2S3Config } from "./shims/r2-s3";

// In hosted non-production functions, never read shared production resource
// config. An isolated staging target gets separate, explicitly named settings.
export function runtimeSettings(env: Readonly<Record<string, string | undefined>>) {
  const production = env.VERCEL_ENV === "production";
  const hostedPreview = !production && (Boolean(env.VERCEL_ENV) || env.VERCEL === "1");
  const read = (key: string) => env[key] || undefined;
  const scoped = (key: string) => read(hostedPreview ? `STAGING_${key}` : key);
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
  if (hostedPreview && (databaseUrl || databaseToken)) {
    if (!databaseUrl?.startsWith("libsql://") || !databaseToken) {
      throw new Error("Staging database requires a remote URL and auth token.");
    }
    if (databaseUrl === read("TURSO_DATABASE_URL")) {
      throw new Error("Staging must not use the shared database.");
    }
  }
  if (hostedPreview && Object.values(media).some(Boolean)) {
    if (!mediaComplete) throw new Error("Staging media storage requires all four R2 settings.");
    if (media.accountId === read("R2_ACCOUNT_ID") && media.bucketName === read("R2_BUCKET_NAME")) {
      throw new Error("Staging must not use the shared media bucket.");
    }
  }
  const paystackKey = scoped("PAYSTACK_SECRET_KEY");
  return {
    production,
    paymentKey: !hostedPreview || paystackKey?.startsWith("sk_test_") ? paystackKey : undefined,
    databaseUrl,
    databaseToken,
    media,
    mediaConfig: mediaComplete ? (media as R2S3Config) : undefined,
    mediaPublicUrl: mediaComplete ? scoped("R2_PUBLIC_URL") : undefined,
    scoped,
  };
}
