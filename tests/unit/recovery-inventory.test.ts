import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

it("verifies an offline backup and detects missing, changed or inconsistent restore artifacts", () => {
  const dir = mkdtempSync(join(tmpdir(), "bizz-recovery-"));
  try {
    const snapshot = join(dir, "snapshot.sqlite");
    const root = join(dir, "media");
    const manifest = join(dir, "recovery.json");
    const db = new DatabaseSync(snapshot);
    db.exec(`CREATE TABLE products (id TEXT PRIMARY KEY);
      CREATE TABLE stores (logo_key TEXT);
      CREATE TABLE product_images (r2_key TEXT);
      INSERT INTO products VALUES ('synthetic');
      INSERT INTO stores VALUES ('logos/demo.jpg');
      INSERT INTO product_images VALUES ('products/demo.jpg'), ('products/import-large.png'), ('https://example.test/photo');`);
    db.close();
    mkdirSync(join(root, "logos"), { recursive: true });
    mkdirSync(join(root, "products"), { recursive: true });
    const logo = join(root, "logos", "demo.jpg");
    for (const file of [
      logo,
      ...["demo-thumb.jpg", "demo-medium.jpg", "demo-large.jpg", "import-large.png"].map((key) =>
        join(root, "products", key),
      ),
    ]) {
      writeFileSync(file, "synthetic media");
    }
    const run = (action: string) =>
      spawnSync(
        process.execPath,
        ["scripts/recovery-inventory.mjs", action, snapshot, root, manifest],
        { encoding: "utf8" },
      );
    expect(run("record")).toMatchObject({
      status: 0,
      stdout: expect.stringContaining("5 local media objects. 1 external media URLs not verified"),
    });
    expect(JSON.parse(readFileSync(manifest, "utf8")).media).toHaveLength(5);
    expect(run("record").status).toBe(1); // Never replace the baseline inventory.
    expect(run("verify").status).toBe(0);
    writeFileSync(logo, "different bytes");
    expect(run("verify")).toMatchObject({
      status: 1,
      stderr: expect.stringContaining("differ from the recorded inventory"),
    });
    unlinkSync(logo);
    expect(run("verify")).toMatchObject({
      status: 1,
      stderr: expect.stringContaining("1 referenced media object(s)"),
    });
    writeFileSync(`${snapshot}-wal`, "placeholder");
    expect(run("verify")).toMatchObject({
      status: 1,
      stderr: expect.stringContaining("sidecars detected"),
    });
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
