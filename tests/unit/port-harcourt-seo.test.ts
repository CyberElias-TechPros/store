import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { stores } from "~/lib/db/schema";
import { resolvePlace } from "~/modules/locations/service";
import { listCityEntries } from "~/modules/seo/service";
import { cloudflareContext } from "../../app/cloudflare";
import { loader } from "../../app/routes/city.$slug";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

let dir: string;
let env: CloudflareEnvironment;
const context = new RouterContextProvider();
const origin = "https://bizz.name.ng";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "port-harcourt-seo-"));
  env = { DB: await openPreviewDatabase(join(dir, "store.db")) } as CloudflareEnvironment;
  context.set(cloudflareContext, { env, ctx: {} as ExecutionContext });
});

afterAll(() => {
  (env?.DB as { close?: () => void } | undefined)?.close?.();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const load = (slug: string) =>
  loader({
    request: new Request(`${origin}/city/${slug}`),
    url: new URL(`${origin}/city/${slug}`),
    params: { slug },
    context,
    pattern: "/city/:slug",
  });

it("consolidates the legacy city without removing its listings or touching another state", async () => {
  const db = getDb(env);
  const stale = "Porthacourt  rivers state";
  await db
    .update(stores)
    .set({ city: stale, cityId: null, state: "Rivers state" })
    .where(eq(stores.slug, "mary-fashion"));
  await db
    .update(stores)
    .set({ city: stale, cityId: null })
    .where(eq(stores.slug, "chidi-electronics"));
  await env.DB.exec(
    readFileSync(
      new URL("../../migrations/0014_canonical_port_harcourt.sql", import.meta.url),
      "utf8",
    ),
  );
  const [unrelated] = await db.select().from(stores).where(eq(stores.slug, "chidi-electronics"));
  expect(unrelated).toMatchObject({ city: stale, cityId: null, state: "Lagos" });
  // Restore the unrelated negative-control fixture before checking sitemap output.
  await db.update(stores).set({ city: "Lagos" }).where(eq(stores.slug, "chidi-electronics"));

  const canonical = await load("port-harcourt");
  expect(canonical.city).toMatchObject({ city: "Port Harcourt", cityId: 148552 });
  expect(canonical.products.map((p) => p.slug)).toContain("leather-handbag-123");
  expect(canonical.stores.map((s) => s.slug)).toContain("mary-fashion");

  const alias = "porthacourt-rivers-state";
  const response = await load(alias).catch((error: unknown) => {
    if (error instanceof Response) return error;
    throw error;
  });
  expect(response).toBeInstanceOf(Response);
  if (!(response instanceof Response)) throw new Error("Expected a redirect");
  expect(response.status).toBe(301);
  expect(response.headers.get("Location")).toBe("/city/port-harcourt");
  const locations = (await listCityEntries(db)).map((it) => it.loc);
  expect(locations.filter((path) => path === "/city/port-harcourt")).toHaveLength(1);
  expect(locations).not.toContain(`/city/${alias}`);
  await expect(resolvePlace(db, { countryCode: "NG", text: stale })).resolves.toMatchObject({
    id: 148552,
    slug: "port-harcourt",
  });
});
