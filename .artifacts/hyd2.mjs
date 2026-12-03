import { chromium } from "@playwright/test";
const base = "http://localhost:5199";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
page.on("console", (m) => { if (m.type() !== "debug") console.log(`[console.${m.type()}]`, m.text().slice(0, 600)); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 600)));
page.on("request", (r) => { if (r.url().includes("/api/")) console.log("[req]", r.method(), r.url()); });
page.on("requestfailed", (r) => console.log("[reqfailed]", r.url(), r.failure()?.errorText));

const r = await page.request.post(base + "/api/v1/auth/magic-link", { data: { email: `probe${Date.now()}@example.com` } });
const { data } = await r.json();
await page.goto(data.devLink, { waitUntil: "networkidle" });
await page.goto(base + "/dashboard/onboarding", { waitUntil: "networkidle" });
await page.waitForTimeout(4000);
console.log(await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Sign out");
  const keys = btn ? Object.keys(btn).filter((k) => k.startsWith("__react")) : null;
  return {
    docKeys: Object.keys(document).filter((k) => k.startsWith("__react")),
    btnKeys: keys,
    ttReady: document.readyState,
  };
}));
await page.getByRole("button", { name: "Sign out" }).click();
await page.waitForTimeout(3000);
console.log("url after:", page.url());
await browser.close();
