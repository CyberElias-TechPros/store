import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  redirects: Array<{
    source: string;
    has: Array<{ type: string; value: string }>;
    destination: string;
    permanent: boolean;
  }>;
};

describe("production media redirects", () => {
  it.each(["logos", "products"])("redirects %s without involving the media function", (prefix) => {
    expect(config.redirects).toContainEqual({
      source: `/media/${prefix}/:path*`,
      has: [{ type: "host", value: "bizz.name.ng" }],
      destination: `https://media.bizz.name.ng/${prefix}/:path*`,
      permanent: false,
    });
  });
});
