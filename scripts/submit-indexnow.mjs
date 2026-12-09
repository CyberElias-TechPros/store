// Node 22.18+. Dry-run unless --submit is supplied.
import { BRAND_DOMAIN } from "../src/lib/brand.ts";
import { indexNowPayload, pingIndexNow, verifyIndexNowKey } from "../src/modules/seo/indexnow.ts";

try {
  const args = process.argv.slice(2);
  const submit = args[0] === "--submit";
  const urls = submit ? args.slice(1) : args;
  if (!urls.length || urls.some((value) => value.startsWith("-"))) {
    throw new Error("Usage: node scripts/submit-indexnow.mjs [--submit] <changed HTTPS URL> ...");
  }
  const payload = indexNowPayload(BRAND_DOMAIN, urls);
  if (!submit) {
    console.log(JSON.stringify(payload, null, 2));
    console.log("Dry-run only; no URLs submitted.");
  } else {
    if (!(await verifyIndexNowKey(payload))) {
      throw new Error(`Public key is not verified at ${payload.keyLocation}. No URLs submitted.`);
    }
    const status = await pingIndexNow(payload);
    if (status === 200) {
      console.log(
        `IndexNow accepted ${payload.urlList.length} URL(s). Check Bing Webmaster Tools for receipt.`,
      );
    } else if (status === 202) {
      console.log(
        `IndexNow received ${payload.urlList.length} URL(s); key validation is pending (HTTP 202).`,
      );
    } else {
      const hint =
        {
          400: "Check the request format.",
          403: "Check whether the key is published and matches.",
          422: "Check the host, URLs and key location.",
          429: "Rate limited; wait before retrying.",
        }[status] ?? "Check the service before retrying.";
      throw new Error(`IndexNow returned HTTP ${status}. ${hint}`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
