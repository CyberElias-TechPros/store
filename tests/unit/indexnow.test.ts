import { afterEach, expect, it, vi } from "vitest";
import { BRAND_DOMAIN } from "~/lib/brand";
import { indexNowPayload, pingIndexNow, verifyIndexNowKey } from "~/modules/seo/indexnow";
import { loader as loadKey } from "../../app/routes/9263fcf2efca49039352610b55367697[.txt]";

afterEach(() => vi.unstubAllGlobals());

const doorUrl = "https://bizz.name.ng/product/door-3";

it("serves and fetches the same UTF-8 root key used in a bulk submission", async () => {
  const payload = indexNowPayload(BRAND_DOMAIN, [doorUrl, doorUrl]);
  expect(payload.keyLocation).toBe("https://bizz.name.ng/9263fcf2efca49039352610b55367697.txt");
  expect(payload.urlList).toEqual([doorUrl]);
  const key = loadKey();
  expect(key.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(key)
    .mockResolvedValueOnce(new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await verifyIndexNowKey(payload)).toBe(true);
  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    payload.keyLocation,
    expect.objectContaining({ redirect: "error" }),
  );
  expect(await pingIndexNow(payload)).toBe(202);
  expect(fetchMock).toHaveBeenNthCalledWith(
    2,
    "https://api.indexnow.org/indexnow",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify(payload),
    }),
  );
});

it("rejects empty batches, foreign origins and noncanonical URLs", () => {
  expect(() => indexNowPayload(BRAND_DOMAIN, [])).toThrow();
  for (const url of [
    "https://other.example/product/door-3",
    `${doorUrl}?variant=1`,
    `${doorUrl}#photos`,
    "http://bizz.name.ng/",
  ]) {
    expect(() => indexNowPayload(BRAND_DOMAIN, [url])).toThrow();
  }
});

it("detects mismatched verification keys and preserves throttling status", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response("other-key"))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetchMock);
  const payload = indexNowPayload(BRAND_DOMAIN, [doorUrl]);
  expect(await verifyIndexNowKey(payload)).toBe(false);
  expect(await pingIndexNow(payload)).toBe(429);
});
