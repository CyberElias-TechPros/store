import { chromium } from "@playwright/test";
const base = "http://localhost:5199";
const browser = await chromium.launch({ channel: "msedge" });
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) console.log(`[console.${m.type()}]`, m.text().slice(0, 400)); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 400)));

// Hydration test on home: clicking a client-side link should not do a full document load.
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
console.log("rr ctx present:", await page.evaluate(() => typeof window.__reactRouterContext, ));
console.log("hydrated (router present):", await page.evaluate(() => !!window.__reactRouterDataRouter));

const r = await page.request.post(base + "/api/v1/auth/magic-link", { data: { email: `probe${Date.now()}@example.com` } });
const body = await r.json();
console.log("magic-link:", r.status(), JSON.stringify(body).slice(0, 300));
if (body?.data?.devLink) {
  await page.goto(body.data.devLink, { waitUntil: "networkidle" });
  console.log("after verify url:", page.url());
  await page.goto(base + "/dashboard/onboarding", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  console.log("onboarding url:", page.url());
  console.log("hydrated:", await page.evaluate(() => !!window.__reactRouterDataRouter));
  const sel = page.getByRole("combobox").first();
  console.log("combobox count:", await page.getByRole("combobox").count());
  await sel.click().catch((e) => console.log("click err", e.message));
  await page.waitForTimeout(800);
  const opts = await page.getByRole("option").allInnerTexts();
  console.log("category options:", JSON.stringify(opts));
  await page.screenshot({ path: ".artifacts/onboarding.png", fullPage: false });
  const so = page.getByRole("button", { name: "Sign out" });
  console.log("signout count:", await so.count());
  await page.keyboard.press("Escape");
  await so.click().catch((e) => console.log("signout err", e.message));
  await page.waitForTimeout(2500);
  console.log("after signout url:", page.url());
  const me = await page.request.get(base + "/api/v1/auth/me");
  console.log("me after:", JSON.stringify(await me.json()).slice(0, 200));
}
await browser.close();
