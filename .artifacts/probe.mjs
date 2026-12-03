import { chromium } from "@playwright/test";
const base = "http://localhost:5199";
const paths = process.argv.slice(2).length ? process.argv.slice(2) : ["/", "/search", "/login", "/how-it-works"];
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) console.log(`[console.${m.type()}]`, m.text().slice(0, 600)); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 600)));
page.on("requestfailed", (r) => console.log("[reqfail]", r.url(), r.failure()?.errorText));
for (const p of paths) {
  console.log("=== ", p);
  const res = await page.goto(base + p, { waitUntil: "networkidle" });
  console.log("status", res?.status());
  await page.waitForTimeout(1500);
  const hydrated = await page.evaluate(() => !!(window).__reactRouterRouteModules && Object.keys(document.querySelector("body")).some(k => k.startsWith("__react")));
  console.log("hydrated?", hydrated);
}
await browser.close();
