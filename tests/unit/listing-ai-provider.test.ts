import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getDb } from "~/lib/db";
import { getProductForUser } from "~/modules/products/service";
import {
  KILO_DRAFT_ENDPOINT,
  OVH_DRAFT_ENDPOINT,
  suggestListingCopy,
} from "~/modules/seo/listing-ai.server";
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

it("allows only explicit free Kilo text requests for live public listings", async () => {
  const listing = await getProductForUser(getDb({ DB: db }), owner, owner);
  const otherOwner = "00000000-0000-4000-8000-000000000002";
  const env = {
    DB: db,
    LISTING_AI_ENDPOINT: "https://ai-gateway.kilo.ai/api/v1/chat/completions",
    LISTING_AI_TEXT_MODEL: "sample/text:free",
    LISTING_AI_KEYLESS_KILO: "true",
  };
  const draft = { title: null, description: null, questions: ["What type of bag is it?"] };
  const requester = vi.fn<typeof fetch>(async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] }),
  );
  const opts = {
    mediaOrigin: "https://bizz.name.ng",
    includePhotos: false,
    publicEvidence: { ...listing, name: "Public shoulder bag" },
  };
  await expect(
    suggestListingCopy(env, otherOwner, listing, { ...opts, publicEvidence: undefined }, requester),
  ).rejects.toMatchObject({ status: 503 });
  await expect(
    suggestListingCopy(env, otherOwner, listing, { ...opts, includePhotos: true }, requester),
  ).rejects.toMatchObject({ status: 503 });
  await expect(
    suggestListingCopy(
      { ...env, LISTING_AI_TEXT_MODEL: "sample/paid" },
      otherOwner,
      listing,
      opts,
      requester,
    ),
  ).rejects.toMatchObject({ status: 503 });
  await expect(
    suggestListingCopy(
      { ...env, LISTING_AI_ENDPOINT: "https://example.test/chat" },
      otherOwner,
      listing,
      opts,
      requester,
    ),
  ).rejects.toMatchObject({ status: 503 });
  await expect(suggestListingCopy(env, otherOwner, listing, opts, requester)).resolves.toEqual(
    draft,
  );
  expect(requester).toHaveBeenCalledTimes(1);
  const init = requester.mock.calls[0]?.[1];
  expect(new Headers(init?.headers).has("Authorization")).toBe(false);
  const body = JSON.parse(String(init?.body));
  expect(body).toMatchObject({ model: "sample/text:free", max_tokens: 768 });
  expect(body.messages[1].content).toContain("Public shoulder bag");
  expect(body.messages[1].content).not.toContain(listing.name);
});

it("uses only one anonymous OVH attempt after a Kilo quota response", async () => {
  const listing = await getProductForUser(getDb({ DB: db }), owner, owner);
  const thirdOwner = "00000000-0000-4000-8000-000000000003";
  const env = {
    DB: db,
    LISTING_AI_ENDPOINT: KILO_DRAFT_ENDPOINT,
    LISTING_AI_TEXT_MODEL: "sample/text:free",
    LISTING_AI_KEYLESS_KILO: "true",
    LISTING_AI_KEYLESS_OVH_MODEL: "Olala-v1.0-mini-7A1B",
  };
  const draft = { title: null, description: null, questions: ["What is the exact size?"] };
  const requester = vi.fn<typeof fetch>(async (url) =>
    url === KILO_DRAFT_ENDPOINT
      ? new Response(null, { status: 429 })
      : Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] }),
  );
  const opts = {
    mediaOrigin: "https://bizz.name.ng",
    includePhotos: false,
    publicEvidence: { ...listing, name: "Public shoulder bag" },
  };
  await expect(suggestListingCopy(env, thirdOwner, listing, opts, requester)).resolves.toEqual(
    draft,
  );
  expect(requester.mock.calls.map(([url]) => url)).toEqual([
    KILO_DRAFT_ENDPOINT,
    OVH_DRAFT_ENDPOINT,
  ]);
  expect(
    requester.mock.calls.every(([, init]) => !new Headers(init?.headers).has("Authorization")),
  ).toBe(true);
  requester.mockClear().mockResolvedValue(new Response(null, { status: 401 }));
  await expect(suggestListingCopy(env, thirdOwner, listing, opts, requester)).rejects.toMatchObject(
    { status: 502 },
  );
  expect(requester).toHaveBeenCalledTimes(1);
  requester.mockClear();
  await expect(
    suggestListingCopy(env, thirdOwner, listing, { ...opts, publicEvidence: undefined }, requester),
  ).rejects.toMatchObject({ status: 503 });
  expect(requester).not.toHaveBeenCalled();
  requester.mockResolvedValue(new Response(null, { status: 429 }));
  await expect(suggestListingCopy(env, thirdOwner, listing, opts, requester)).rejects.toMatchObject(
    {
      status: 502,
      message: expect.stringContaining("copyable prompt"),
    },
  );
  expect(requester.mock.calls.map(([url]) => url)).toEqual([
    KILO_DRAFT_ENDPOINT,
    OVH_DRAFT_ENDPOINT,
  ]);
  requester.mockClear();
  await expect(
    suggestListingCopy(
      { ...env, LISTING_AI_KEYLESS_OVH_MODEL: "gpt-oss-120b" },
      thirdOwner,
      listing,
      opts,
      requester,
    ),
  ).rejects.toMatchObject({ status: 502 });
  expect(requester.mock.calls.map(([url]) => url)).toEqual([KILO_DRAFT_ENDPOINT]);
});
