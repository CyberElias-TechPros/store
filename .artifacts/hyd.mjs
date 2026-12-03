import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
page.on("console", (m) => console.log(`[console.${m.type()}]`, m.text().slice(0, 500)));
page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 500)));
page.on("response", (r) => { if (r.status() >= 400) console.log("[resp]", r.status(), r.url()); });
await page.goto("http://localhost:5199/login", { waitUntil: "networkidle" });
await page.waitForTimeout(3000);
console.log(await page.evaluate(() => ({
  ctx: typeof window.__reactRouterContext,
  modules: Object.keys(window.__reactRouterRouteModules || {}),
  router: typeof window.__reactRouterDataRouter,
  scripts: [...document.scripts].map((s) => (s.src || s.textContent.slice(0, 160)).replace(/\s+/g, " ")),
})));
const html = await (await page.request.get("http://localhost:5199/login")).headers();
console.log("csp:", html["content-security-policy"]);
await browser.close();
