#!/usr/bin/env node
/**
 * The HTML of a page after the browser has drawn it, for scripts that read pages
 * with curl. The dashboard needs it: the server sends only its frame.
 *
 *   node scripts/drawn-page.mjs <url> <curl cookie jar> [user agent]
 *
 * Uses Playwright's Chromium (`npx playwright install chromium`), or the one at
 * CHROMIUM_PATH.
 */
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [url, jar, userAgent] = process.argv.slice(2);
const cookies = readFileSync(jar, "utf8")
  .split("\n")
  .map((line) => line.replace(/^#HttpOnly_/, "").split("\t"))
  .filter((fields) => fields.length === 7)
  .map(([domain, , path, , , name, value]) => ({ domain, path, name, value }));

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: process.env.CHROMIUM_PATH ? ["--no-sandbox"] : [],
});
try {
  const context = await browser.newContext({ userAgent });
  await context.addCookies(cookies);
  const page = await context.newPage();
  await page.goto(url);
  // `aria-busy` marks the frame. A page that never draws fails here, so a check
  // that something is absent cannot pass on an empty page.
  await page.locator("main[aria-busy]").waitFor({ state: "detached", timeout: 15_000 });
  process.stdout.write(await page.content());
} catch (error) {
  process.stdout.write(`NOT DRAWN: ${error}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
