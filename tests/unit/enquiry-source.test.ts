import { expect, it } from "vitest";
import { classifyEnquirySource } from "~/modules/enquiries/source";
import { signEnquiryToken, verifyEnquiryToken } from "~/modules/enquiries/token";

it("classifies discovery surfaces without storing paths or search terms", () => {
  const origin = "https://bizz.name.ng";
  expect(classifyEnquirySource(`${origin}/search?q=buyer%20details`, origin)).toBe("search");
  expect(classifyEnquirySource(`${origin}/category/clothing`, origin)).toBe("category");
  expect(classifyEnquirySource(`${origin}/city/enugu`, origin)).toBe("city");
  expect(classifyEnquirySource("https://elsewhere.test/store/shop", origin)).toBe("external");
  expect(classifyEnquirySource(null, origin)).toBe("unknown");
});

it("authenticates source labels without breaking earlier tracked links", async () => {
  const key = "test signing key";
  const payload = { productId: "00000000-0000-4000-8000-000000000001", nonce: "abcde" };
  expect(await verifyEnquiryToken(await signEnquiryToken(payload, key), key)).toEqual(payload);
  const tracked = { ...payload, source: "search" as const };
  const token = await signEnquiryToken(tracked, key);
  expect(await verifyEnquiryToken(token, key)).toEqual(tracked);
  await expect(verifyEnquiryToken(token.replace(".search.", ".android."), key)).rejects.toThrow();
});
