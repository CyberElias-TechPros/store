/**
 * Cloudflare Turnstile verification (optional by configuration).
 * When no secret is configured (local dev / pre-provisioning), checks pass
 * so the login flow stays testable — production MUST set TURNSTILE_SECRET_KEY.
 */

export async function verifyTurnstile(
  secret: string | undefined,
  token: string | undefined,
): Promise<boolean> {
  if (!secret) return true; // not configured — dev mode
  if (!token) return false;

  try {
    const form = new FormData();
    form.append("secret", secret);
    form.append("response", token);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (err) {
    console.error("Turnstile verification failed:", err);
    return false;
  }
}
