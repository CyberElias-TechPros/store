#!/usr/bin/env node
// Offline only. Trust the provider to take a consistent backup; verify the SQLite
// artifact and the referenced media that will actually be needed after restore.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isVariantKey, variantKey, VARIANTS } from "../src/modules/products/images.ts";

const [intent, database, directory, manifest, ...extra] = process.argv.slice(2);
if (
  !["record", "verify"].includes(intent) ||
  !database ||
  !directory ||
  !manifest ||
  extra.length
) {
  console.error(
    "Usage: npm run recovery:inventory -- record|verify SNAPSHOT.sqlite MEDIA_DIR MANIFEST.json",
  );
  process.exit(2);
}

async function hash(file) {
  const state = createHash("sha256");
  for await (const bytes of createReadStream(file)) state.update(bytes);
  return state.digest("hex");
}

async function inventory() {
  const root = await realpath(directory);
  if (!(await lstat(root)).isDirectory()) throw new Error("Media directory is required.");
  const info = await lstat(database);
  if (!info.isFile() || !info.size) throw new Error("Provide a standalone SQLite backup file.");
  // A raw copy of a live in WAL-mode DB can omit uncheckpointed writes. Require
  // a standalone provider export/SQLite backup, not any database with sidecars.
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (
      await lstat(`${database}${suffix}`).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      })
    )
      throw new Error(
        "SQLite sidecars detected; use a standalone snapshot, not a running database.",
      );
  }
  const digestBefore = await hash(database);
  const db = new DatabaseSync(database, { readOnly: true });
  const keys = new Set();
  let externalPhotos = 0;
  let products;
  let stores;
  try {
    const quick = db.prepare("PRAGMA quick_check").all();
    if (
      quick.length !== 1 ||
      quick[0].quick_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()
    ) {
      throw new Error("Database integrity check failed.");
    }
    products = db.prepare("SELECT count(*) AS n FROM products").get().n;
    stores = db.prepare("SELECT count(*) AS n FROM stores").get().n;
    for (const { key } of db
      .prepare(
        "SELECT DISTINCT logo_key AS key FROM stores WHERE logo_key IS NOT NULL AND logo_key != ''",
      )
      .iterate())
      keys.add(key);
    for (const { key } of db
      .prepare("SELECT DISTINCT r2_key AS key FROM product_images")
      .iterate()) {
      if (/^https?:\/\//i.test(key)) externalPhotos++;
      else if (isVariantKey(key)) keys.add(key);
      else for (const size of VARIANTS) keys.add(variantKey(key, size));
    }
  } finally {
    db.close();
  }
  const media = [];
  let missing = 0;
  for (const key of [...keys].sort()) {
    const segments = key.split("/");
    if (key.includes("\\") || segments.some((part) => part === ".." || part === "." || !part)) {
      throw new Error("A media reference has an invalid path.");
    }
    const file = await realpath(resolve(root, key)).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (file === null) {
      missing++;
      continue;
    }
    const inside = relative(root, file);
    if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
      throw new Error("A media reference resolves outside the restore directory.");
    }
    const entry = await lstat(file);
    if (!entry.isFile() || entry.size === 0) {
      missing++;
      continue;
    }
    media.push({ key, bytes: entry.size, sha256: await hash(file) });
  }
  if (missing) throw new Error(`${missing} referenced media object(s) are missing or empty.`);
  if ((await hash(database)) !== digestBefore)
    throw new Error("The database snapshot changed during verification.");
  return { format: 1, database: { sha256: digestBefore, products, stores }, externalPhotos, media };
}

try {
  const observed = await inventory();
  if (intent === "record") {
    await writeFile(manifest, `${JSON.stringify(observed, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
  } else {
    const expected = JSON.parse(await readFile(manifest, "utf8"));
    if (JSON.stringify(observed) !== JSON.stringify(expected))
      throw new Error("The snapshot or its media differ from the recorded inventory.");
  }
  console.log(
    `${intent === "record" ? "Recorded" : "Verified"} ${observed.database.products} listings, ${observed.database.stores} stores and ${observed.media.length} local media objects. ${observed.externalPhotos} external media URLs not verified.`,
  );
} catch (error) {
  // Do not print DB rows, object keys, credentials or paths into shared logs.
  const expectedFailure = error instanceof Error && error.constructor === Error && !error.code;
  console.error(
    `Recovery inventory failed: ${expectedFailure ? error.message : "could not read or write the supplied backup artifacts"}`,
  );
  process.exitCode = 1;
}
