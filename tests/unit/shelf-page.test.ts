import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The decoder is stubbed, not the shelf. Turbo-stream is React Router's own
 * format and its bytes are already covered by the router's tests; what is worth
 * pinning here is that the shelf asks for the *right* route's entry and treats a
 * missing one as a failure rather than as an empty page.
 */
const decodeMock = vi.hoisted(() => vi.fn());
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  UNSAFE_decodeViaTurboStream: decodeMock,
}));

const { decodeShelfPage, shelfDataUrl } = await import("../../src/ui/shelf-page");

/**
 * "Show more" shipped broken and looked fine for months.
 *
 * It called `fetch(url)` then `res.json()`. React Router answers a plain
 * document request with the page's HTML, so the parse threw every single time
 * and the button fell through to "Could not load the next page here" — a
 * graceful, deliberately-written failure that reads like a flaky network rather
 * than a bug. The `<a href>` around it still worked, so a browser left alone
 * paged correctly and nobody reported it.
 *
 * These tests pin the two halves: the URL asks for data rather than markup, and
 * the decoder takes the route's own entry out of the envelope. The third test
 * is a tripwire on the `UNSAFE_` export the fix leans on — if React Router ever
 * drops it, this fails in CI instead of the button failing in front of a
 * shopper.
 */

/** Any body; the decoder is stubbed, so only its presence matters. */
const body = () => new Response("irrelevant");

describe("the shelf's data URL", () => {
  it("asks for .data, not the page", () => {
    // The original bug in one line: a plain document URL returns HTML.
    const url = shelfDataUrl(
      { pathname: "/store/ada-thrifts", search: "?page=2" },
      "routes/store.$slug",
    );
    expect(url.pathname).toBe("/store/ada-thrifts.data");
    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("_routes")).toBe("routes/store.$slug");
  });

  it("keeps the shopper's filters, so page 3 is page 3 of the same shelf", () => {
    const url = shelfDataUrl({ pathname: "/", search: "?q=thrift&city=lagos" }, "routes/_index");
    expect(url.searchParams.get("q")).toBe("thrift");
    expect(url.searchParams.get("city")).toBe("lagos");
  });

  it("turns the root into a data path rather than /.data on a file", () => {
    // `/` has no filename to put `.data` after; it becomes a path segment.
    expect(shelfDataUrl({ pathname: "/", search: "" }, "routes/_index").pathname).toBe("/_.data");
  });
});

describe("decoding the next page", () => {
  beforeEach(() => decodeMock.mockReset());

  it("takes the shelf's own route out of the envelope", async () => {
    // A document request can carry several routes; picking by position would
    // eventually hand the shelf another route's payload.
    decodeMock.mockResolvedValue({
      value: {
        root: { data: { user: null } },
        "routes/_index": {
          data: { products: [{ id: "p1" }], chatLinks: [{ id: "p1", href: "/wa/1" }] },
        },
      },
    });
    const data = await decodeShelfPage(body(), "routes/_index");
    expect(data.products).toEqual([{ id: "p1" }]);
    expect(data.chatLinks?.[0].href).toBe("/wa/1");
  });

  it("throws when the loader answered with an error instead of data", async () => {
    // Appending nothing would look like an empty page and leave the shopper
    // scrolling a shelf that silently ended. The caller shows the honest link.
    decodeMock.mockResolvedValue({ value: { "routes/_index": { error: new Error("boom") } } });
    await expect(decodeShelfPage(body(), "routes/_index")).rejects.toThrow();
  });

  it("throws when the route is missing from the envelope entirely", async () => {
    decodeMock.mockResolvedValue({ value: { "routes/other": { data: { products: [] } } } });
    await expect(decodeShelfPage(body(), "routes/_index")).rejects.toThrow();
  });

  it("still has the router export the whole fix depends on", async () => {
    // A tripwire, not a style preference: `UNSAFE_` exports can move, and if
    // this one does the failure must be here, in CI, and not in a shopper's
    // browser where it degrades into "could not load". Read from the real
    // module, not the mock above.
    const real = await vi.importActual<typeof import("react-router")>("react-router");
    expect(typeof real.UNSAFE_decodeViaTurboStream).toBe("function");
  });
});
