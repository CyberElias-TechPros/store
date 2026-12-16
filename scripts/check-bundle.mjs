#!/usr/bin/env node
/**
 * A ratchet on what a storefront page costs to download.
 *
 * `docs/codebase-review.md` §4.3 measured ≈140 KB gzipped of component-library
 * and styling runtime reaching every public page because the root layout wraps
 * MUI's theme around all of them. Fixing that is a refactor; keeping it from
 * quietly getting worse is this file.
 *
 * Run after a build:
 *   npm run build:vercel && npm run check:bundle
 *
 * The budget covers the JavaScript a visitor can be asked to download — every
 * chunk except the lazily-loaded heavy payloads listed in `LAZY`, whose sizes are
 * a product decision of their own (a trained OCR model is megabytes by nature)
 * and would otherwise drown out the thing this is watching.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/** Measured 2026-12-11 at 512 KB. Raise it deliberately, in a commit that says why. */
const BUDGET_KB = 565;

/** Dashboard-only payloads: OCR model + wasm core, and the HEIF decoder. */
const LAZY = [/\/ocr\//, /libheif-bundle/];

const ROOT = "build/client/assets";

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

let files;
try {
  files = walk(ROOT);
} catch {
  console.error(`[bundle] no ${ROOT} — run a build first (npm run build:vercel)`);
  process.exit(2);
}

// `walk` yields OS-native separators (forward on Linux, backslash on Windows).
// The LAZY patterns (e.g. `//ocr\//`) are written to match the full forward-slash
// path including the root, so test against the normalised full path and strip the
// root prefix only for display. Without this, on Windows the tesseract wasm stops
// being excluded and the OCR chunks drown out the total the budget watches.
const rootPrefix = `${ROOT.split(/[\\/]/).join("/")}/`;
const chunks = files
  .map((native) => {
    const full = native.split(/[\\/]/).join("/");
    const relative = full.startsWith(rootPrefix) ? full.slice(rootPrefix.length) : full;
    return { full, relative, native };
  })
  .filter(({ full }) => full.endsWith(".js") && !LAZY.some((pattern) => pattern.test(full)))
  .map(({ relative, native }) => ({
    file: relative,
    kb: Math.round(gzipSync(readFileSync(native), { level: 9 }).length / 1024),
  }))
  .sort((a, b) => b.kb - a.kb);

const total = chunks.reduce((sum, chunk) => sum + chunk.kb, 0);
console.log(`[bundle] ${chunks.length} chunks, ${total} KB gzipped (budget ${BUDGET_KB} KB)`);
for (const chunk of chunks.slice(0, 5)) console.log(`[bundle]   ${chunk.kb} KB  ${chunk.file}`);

if (total > BUDGET_KB) {
  console.error(
    `[bundle] over budget by ${total - BUDGET_KB} KB. ` +
      "Find what grew — a component library or a font reaching the storefront is the usual " +
      "answer — and either fix it or raise BUDGET_KB in scripts/check-bundle.mjs with the reason.",
  );
  process.exit(1);
}
