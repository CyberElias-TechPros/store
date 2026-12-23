import type { EntryContext } from "react-router";
import { describe, expect, it } from "vitest";
import { drawnPageKey, findDrawnPage, keepDrawnPage } from "../../server/drawn-pages";

const context = (loaderData: unknown, more: object = {}, version = "build-1") =>
  ({
    manifest: { version },
    staticHandlerContext: { loaderData, actionData: null, errors: null, ...more },
  }) as unknown as EntryContext;

const key = (path: string, data: unknown = { price: 1 }, init?: RequestInit, status = 200) =>
  drawnPageKey(new Request(`https://bizz.name.ng${path}`, init), status, context(data));

describe("reusing a drawn page", () => {
  it("finds a page only while its data is the same", async () => {
    const before = (await key("/category/fashion", { products: ["bag", "shoe"] }))!;
    await keepDrawnPage(before, new TextEncoder().encode("<p>bag shoe</p>"));
    const again = (await key("/category/fashion", { products: ["bag", "shoe"] }))!;
    expect(await new Response(await findDrawnPage(again)).text()).toBe("<p>bag shoe</p>");

    // The shoe was hidden.
    const after = (await key("/category/fashion", { products: ["bag"] }))!;
    expect(await findDrawnPage(after)).toBeNull();
  });

  it("tells pages, filters, hosts and builds apart", async () => {
    const request = new Request("https://bizz.name.ng/search");
    const keys = await Promise.all([
      key("/search"),
      key("/search?q=bag"),
      key("/search?q=shoe"),
      key("/requests"),
      drawnPageKey(new Request("https://staging.example/search"), 200, context({ price: 1 })),
      drawnPageKey(request, 200, context({ price: 1 }, {}, "build-2")),
    ]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("treats a link shared from an app as the same page", async () => {
    expect(await key("/product/bag?utm_source=wa&fbclid=x")).toBe(await key("/product/bag"));
    expect(await key("/product/bag?variant=red&fbclid=x")).toBe(
      await key("/product/bag?variant=red"),
    );
  });

  it("never keeps a private page, a form result or a failure", async () => {
    expect(await key("/dashboard")).toBeNull();
    expect(await key("/dashboard/customers")).toBeNull();
    expect(await key("/login")).toBeNull();
    expect(await key("/search", {}, { method: "POST" })).toBeNull();
    expect(await key("/product/gone", {}, undefined, 404)).toBeNull();
    const request = new Request("https://bizz.name.ng/requests");
    expect(await drawnPageKey(request, 200, context({}, { errors: { x: 1 } }))).toBeNull();
    expect(await drawnPageKey(request, 200, context({}, { actionData: { x: 1 } }))).toBeNull();
  });

  it("drops the page asked for least recently", async () => {
    const page = new TextEncoder().encode("x");
    await keepDrawnPage("kept", page);
    for (let i = 0; i < 59; i++) await keepDrawnPage(`old-${i}`, page);
    expect(await findDrawnPage("kept")).not.toBeNull();
    await keepDrawnPage("new", page);
    expect(await findDrawnPage("kept")).not.toBeNull();
    expect(await findDrawnPage("old-0")).toBeNull();
  });
});

describe("what public pages put in their data", () => {
  // A count that rises with every visit would make every visit draw again.
  it.each(["product.$slug", "store.$slug"])("%s leaves the view counter out", async (route) => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(`app/routes/${route}.tsx`, "utf8");
    expect(source).toMatch(/const \{ viewCount: _views,.*\} = found;/);
  });
});
