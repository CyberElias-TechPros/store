/**
 * Rebuild the favicon set from a square source lockup.
 *
 *   node scripts/build-icons.mjs path/to/lockup.png
 *
 * Two rules are encoded here, both learned the hard way:
 *
 * 1. Small sizes get the mark alone. A wordmark is unreadable at 16px, and a
 *    tab icon that reads as "a smear" is worse than no icon.
 * 2. The maskable icon is a separate file. `purpose: "maskable"` on a full-bleed
 *    lockup means the launcher crops it to a circle and eats the wordmark, so
 *    the maskable variant keeps the art inside the safe zone.
 */
import sharp from "sharp";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const source = process.argv[2];
if (!source) {
  console.error("usage: node scripts/build-icons.mjs <lockup.png>");
  process.exit(1);
}

// The bag occupies the left ~42% of the supplied lockup; everything right of it
// is the wordmark. Expressed as fractions so a differently sized source works.
const BAG = { leftPct: 0.027, topPct: 0.102, widthPct: 0.402, heightPct: 0.695 };

const meta = await sharp(source).metadata();
const box = {
  left: Math.round(meta.width * BAG.leftPct),
  top: Math.round(meta.height * BAG.topPct),
  width: Math.round(meta.width * BAG.widthPct),
  height: Math.round(meta.height * BAG.heightPct),
};

const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const square = (buf, size) =>
  sharp(buf).resize(size, size, { fit: "contain", background: transparent });

const mark = await square(await sharp(source).extract(box).toBuffer(), 512).toBuffer();
const lockup = await square(await sharp(source).toBuffer(), 512).toBuffer();

mkdirSync("design", { recursive: true });
writeFileSync("design/bizz-mark.png", mark);

for (const [size, file] of [
  [16, "public/icon-16.png"],
  [32, "public/icon-32.png"],
  [48, "public/favicon-48.png"],
]) {
  await square(mark, size).toFile(file);
}

await square(lockup, 180).toFile("public/apple-touch-icon.png");
await square(lockup, 192).toFile("public/favicon-192.png");
await square(lockup, 512).toFile("public/favicon-512.png");

// Maskable: art inside the safe zone, on the site's paper colour.
const safe = await square(mark, Math.round(512 * 0.64)).toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: "#f2efe6" } })
  .composite([{ input: safe, gravity: "centre" }])
  .png()
  .toFile("public/icon-maskable-512.png");

execFileSync("convert", [
  "public/icon-16.png",
  "public/icon-32.png",
  "public/favicon-48.png",
  "public/favicon.ico",
]);

console.log("icons rebuilt from", source);
