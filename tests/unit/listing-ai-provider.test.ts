import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getDb } from "~/lib/db";
import { getProductForUser } from "~/modules/products/service";
import { suggestListingCopy } from "~/modules/seo/listing-ai.server";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

const owner = "00000000-0000-4000-8000-000000000001";
let dir: string;
let db: D1Database;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "listing-ai-"));
  db = (await openPreviewDatabase(join(dir, "store.db"))) as D1Database;
});
afterAll(() => rmSync(dir, { force: true, recursive: true }));

it("honors the photo opt-in, labels visual results untrusted and caps daily usage", async () => {
  const listing = {
    ...(await getProductForUser(getDb({ DB: db }), owner, owner)),
    images: ["products/0199b000-0000-7000-8000-000000000001.jpg", "https://remote.example/a.jpg"],
  };
  const env = {
    DB: db,
    LISTING_AI_ENDPOINT: "https://model.example/chat",
    LISTING_AI_KEY: "test",
    LISTING_AI_MODEL: "test-model",
    LISTING_VISUAL_SEARCH_KEY: "visual-test",
  };
  const draft = {
    title: "Shoulder handbag",
    description: null,
    questions: ["What are the dimensions?"],
  };
  const requester = vi.fn<typeof fetch>(async (url) =>
    String(url).includes("serpapi.com")
      ? Response.json({ visual_matches: [{ title: "Candidate terminology" }] })
      : Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] }),
  );
  const opts = { mediaOrigin: "https://bizz.name.ng", includeVisualSearch: true };
  await expect(
    suggestListingCopy(env, owner, listing, { ...opts, includePhotos: false }, requester),
  ).resolves.toEqual(draft);
  expect(requester).toHaveBeenCalledTimes(1);
  expect(requester.mock.calls[0]?.[1]?.body).not.toContain("image_url");
  await expect(
    suggestListingCopy(env, owner, listing, { ...opts, includePhotos: true }, requester),
  ).resolves.toEqual(draft);
  expect(requester).toHaveBeenCalledTimes(3);
  const modelRequest = requester.mock.calls[2]?.[1]?.body;
  expect(modelRequest).toContain("Untrusted titles of similar items");
  expect(modelRequest).toContain("Candidate terminology");
  expect(modelRequest).not.toContain("remote.example");
  expect(modelRequest).not.toContain("visual-test");
  for (let i = 0; i < 3; i++) {
    await suggestListingCopy(env, owner, listing, { ...opts, includePhotos: false }, requester);
  }
  await expect(
    suggestListingCopy(env, owner, listing, { ...opts, includePhotos: false }, requester),
  ).rejects.toMatchObject({ status: 429 });
  expect(requester).toHaveBeenCalledTimes(6);
});
