import { afterEach, expect, it, vi } from "vitest";
import { INDEXNOW_KEY, pingIndexNow } from "~/modules/seo/indexnow";
import { loader as loadKey } from "../../app/routes/bizzindexnowkey2026[.txt]";

afterEach(() => vi.unstubAllGlobals());

it("serves the same public verification key used for IndexNow requests", async () => {
  const key = loadKey();
  expect(key.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(await key.text()).toBe(INDEXNOW_KEY);

  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", fetchMock);
  const urlList = ["https://bizz.name.ng/product/door-3"];
  expect(await pingIndexNow(urlList)).toBe(true);
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.indexnow.org/indexnow",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        host: "bizz.name.ng",
        key: INDEXNOW_KEY,
        keyLocation: `https://bizz.name.ng/${INDEXNOW_KEY}.txt`,
        urlList,
      }),
    }),
  );
});

it("does not submit an empty batch and does not report rejection as success", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await pingIndexNow([])).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await pingIndexNow(["https://bizz.name.ng/product/door-3"])).toBe(false);
});
