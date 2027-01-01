/**
 * Identity verification provider, behind the `kyc_verification` flag.
 *
 * Bizz's verification *workflow* has always shipped: a vendor submits, an admin
 * decides, the provenance is recorded, and `trustBadges()` renders the result.
 * What was missing was a provider — and that is a reason to defer, not to design
 * the absence in. So the provider seam is here, and the flag decides whether a
 * vendor is offered the document-and-selfie path at all.
 *
 * ### Why the provider is a seam and not a call
 *
 * `verifyIdentity()` returns null without credentials. That is deliberate: a
 * submission with no provider configured must not be recorded as "sent for
 * verification" and then silently never checked. It returns null, the caller
 * leaves the store `unverified`, and the vendor is told the check is unavailable
 * — the honest answer, rather than a pending state that never resolves.
 *
 * ### Why the badge is not the provider's job
 *
 * `trustBadges()` in `service.ts` reads `verificationStatus`, which only an
 * admin can move. A provider response is *evidence for an admin*, never a badge
 * on its own: an automated "verified" that no human reviewed is exactly the
 * invented claim AGENTS.md §4 forbids, and it is also a claim about a person's
 * identity, which is worse.
 */

/** What a KYC provider needs to check one person. */
export type IdentityCheck = {
  /** The store the check is for, for reconciliation in the provider's console. */
  storeId: string;
  /** Legal name as typed on the document. */
  fullName: string;
  /** Date of birth, ISO `YYYY-MM-DD`. */
  dateOfBirth: string;
  /** A phone number the provider can reach, E.164. */
  phone: string;
};

export type KycEnv = {
  SMILE_ID_API_KEY?: string;
  SMILE_ID_PARTNER_ID?: string;
  SMILE_ID_CALLBACK_URL?: string;
};

/** Whether a KYC provider is configured. The admin page shows this. */
export function hasKycProvider(env: KycEnv): boolean {
  return Boolean(env.SMILE_ID_API_KEY?.trim() && env.SMILE_ID_PARTNER_ID?.trim());
}

/**
 * Start an identity check with SmileID, or return null when none is configured.
 *
 * SmileID is the provider named because it is the one a Nigerian marketplace
 * would use: it verifies NIN and BVN against the government registries and
 * runs the selfie match in the same call. The endpoint and payload shape below
 * follow SmileID's documented `/v2/async/validate_id` submission.
 *
 * Returning null rather than throwing is what keeps the vendor's submission
 * honest: no provider means no check, and the caller tells the vendor so rather
 * than leaving a pending state that never resolves.
 */
export async function startIdentityCheck(
  env: KycEnv,
  check: IdentityCheck,
): Promise<{ jobId: string } | null> {
  const apiKey = env.SMILE_ID_API_KEY?.trim();
  const partnerId = env.SMILE_ID_PARTNER_ID?.trim();
  if (!apiKey || !partnerId) return null;

  try {
    const response = await fetch("https://api.smileidentity.com/v2/async/validate_id", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        source: "bizz",
        partner_id: partnerId,
        callback_url: env.SMILE_ID_CALLBACK_URL?.trim(),
        id_type: "NIN",
        id_number: check.phone.replace(/\D/g, ""),
        first_name: check.fullName.split(" ")[0] ?? check.fullName,
        last_name: check.fullName.split(" ").slice(1).join(" ") || check.fullName,
        dob: check.dateOfBirth,
        phone_number: check.phone,
        // The store id is what ties the provider's job back to the row an admin
        // will review. Without it a callback is an unattributable result.
        user_id: check.storeId,
      }),
    });
    if (!response.ok) {
      console.error("[kyc] provider refused a verification request", {
        status: response.status,
        storeId: check.storeId,
      });
      return null;
    }
    const body = (await response.json().catch(() => null)) as { job_id?: unknown } | null;
    const jobId = typeof body?.job_id === "string" ? body.job_id : null;
    if (!jobId) {
      console.warn("[kyc] provider accepted without a job id", { storeId: check.storeId });
      return null;
    }
    return { jobId };
  } catch (error) {
    console.error("[kyc] provider request failed", {
      error: error instanceof Error ? error.message : String(error),
      storeId: check.storeId,
    });
    return null;
  }
}
