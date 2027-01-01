import { describe, expect, it, vi } from "vitest";
import { hasKycProvider, startIdentityCheck } from "~/modules/trust/kyc";

/**
 * Identity verification provider, behind the `kyc_verification` flag.
 *
 * Bizz's verification workflow has always shipped — submit, admin decides,
 * provenance recorded, badge rendered. What was missing was a provider. This
 * module is the seam, and the rule is that no provider means no check: a
 * submission must never be recorded as "sent for verification" and then
 * silently never looked at.
 */

const check = {
  storeId: "store-1",
  fullName: "Ada Okonkwo",
  dateOfBirth: "1994-03-12",
  phone: "+2348000000000",
};

describe("hasKycProvider", () => {
  it("needs both a key and a partner id", () => {
    expect(hasKycProvider({})).toBe(false);
    expect(hasKycProvider({ SMILE_ID_API_KEY: "k" })).toBe(false);
    expect(hasKycProvider({ SMILE_ID_PARTNER_ID: "p" })).toBe(false);
    expect(hasKycProvider({ SMILE_ID_API_KEY: "k", SMILE_ID_PARTNER_ID: "p" })).toBe(true);
  });

  it("treats whitespace as absent", () => {
    expect(hasKycProvider({ SMILE_ID_API_KEY: "  ", SMILE_ID_PARTNER_ID: " " })).toBe(false);
  });
});

describe("startIdentityCheck", () => {
  it("returns null with no provider rather than pretending to check", async () => {
    // The vendor is told the check is unavailable; the store stays
    // `unverified`. A pending state that never resolves is the failure this
    // refuses to create.
    await expect(startIdentityCheck({}, check)).resolves.toBeNull();
    await expect(startIdentityCheck({ SMILE_ID_API_KEY: "k" }, check)).resolves.toBeNull();
  });

  it("posts the shape SmileID documents and returns the job id", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ job_id: "job-9" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const result = await startIdentityCheck(
        {
          SMILE_ID_API_KEY: "key-1",
          SMILE_ID_PARTNER_ID: "partner-1",
          SMILE_ID_CALLBACK_URL: "https://bizz.name.ng/kyc",
        },
        check,
      );
      expect(result).toEqual({ jobId: "job-9" });
      const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(call[0]).toBe("https://api.smileidentity.com/v2/async/validate_id");
      const body = JSON.parse(String(call[1].body));
      expect(body).toMatchObject({
        source: "bizz",
        partner_id: "partner-1",
        first_name: "Ada",
        last_name: "Okonkwo",
        dob: "1994-03-12",
        phone_number: "+2348000000000",
        // The store id is what ties the provider's job back to the row an admin
        // reviews — without it a callback is an unattributable result.
        user_id: "store-1",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("splits a single-word name rather than sending an empty surname", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ job_id: "job-1" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await startIdentityCheck(
        { SMILE_ID_API_KEY: "k", SMILE_ID_PARTNER_ID: "p" },
        { ...check, fullName: "Cher" },
      );
      const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      const body = JSON.parse(String(call[1].body));
      expect(body.last_name).toBe("Cher");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns null on a provider rejection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 400 })),
    );
    try {
      await expect(
        startIdentityCheck({ SMILE_ID_API_KEY: "k", SMILE_ID_PARTNER_ID: "p" }, check),
      ).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns null when the provider accepts without a job id", async () => {
    // A 200 with no job id means the check cannot be reconciled later, so
    // treating it as started would be inventing a record.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );
    try {
      await expect(
        startIdentityCheck({ SMILE_ID_API_KEY: "k", SMILE_ID_PARTNER_ID: "p" }, check),
      ).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns null on a network failure rather than throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    try {
      await expect(
        startIdentityCheck({ SMILE_ID_API_KEY: "k", SMILE_ID_PARTNER_ID: "p" }, check),
      ).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
