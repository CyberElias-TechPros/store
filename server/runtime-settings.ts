import type { R2S3Config } from "./shims/r2-s3";

export function runtimeSettings(env: Readonly<Record<string, string | undefined>>) {
  const production = env.VERCEL_ENV === "production";
  const hostedNonProduction = !production && (Boolean(env.VERCEL_ENV) || env.VERCEL === "1");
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
  return {
    production,
    paymentKey: scoped("PAYSTACK_SECRET_KEY"),
    databaseUrl,
    databaseToken,
    media,
    mediaConfig: mediaComplete ? (media as R2S3Config) : undefined,
    mediaPublicUrl: scoped("R2_PUBLIC_URL"),
    scoped,
  };
}
