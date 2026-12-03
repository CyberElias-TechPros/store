import { chromium } from "@playwright/test";
const base = "http://localhost:5199";
const path = process.argv[2] || "/login";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
await page.addInitScript(() => {
  window.__commits = [];
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(), supportsFiber: true, isDisabled: false, checkDCE() {},
    inject(r) { this.renderers.set(this.renderers.size + 1, r); window.__rendererVersion = r.version; return this.renderers.size; },
    onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    onCommitFiberRoot(id, root) {
      const c = root.current;
      window.__commits.push({ dehydrated: !!c?.memoizedState?.isDehydrated, childTag: c?.child?.tag, hasChild: !!c?.child });
    },
  };
});
page.on("console", (m) => { if (!["debug", "info"].includes(m.type())) console.log(`[console.${m.type()}]`, m.text().slice(0, 800)); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message.slice(0, 800)));
await page.goto(base + path, { waitUntil: "networkidle" });
await page.waitForTimeout(4000);
console.log(JSON.stringify(await page.evaluate(() => {
  const all = [...document.querySelectorAll("*")];
  const withFiber = all.filter((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber"))).length;
  return { rendererVersion: window.__rendererVersion, renderers: window.__REACT_DEVTOOLS_GLOBAL_HOOK__.renderers.size, commits: window.__commits, elements: all.length, withFiber };
}), null, 1));
await browser.close();
