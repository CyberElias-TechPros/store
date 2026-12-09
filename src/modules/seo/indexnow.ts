import { BRAND_DOMAIN } from "~/lib/brand";

export const INDEXNOW_KEY = "bizzindexnowkey2026";

/**
 * IndexNow protocol (https://www.indexnow.org/) helper.
 * Notifies participating engines about changed URLs when explicitly called.
 * An accepted request does not guarantee indexing or a ranking change.
 */

export async function pingIndexNow(
  urlList: string[],
  host: string = BRAND_DOMAIN,
): Promise<boolean> {
  if (urlList.length === 0) return false;
  const payload = {
    host,
    key: INDEXNOW_KEY,
    keyLocation: `https://${host}/${INDEXNOW_KEY}.txt`,
    urlList,
  };

  try {
    const response = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
    });
    return response.ok;
  } catch (error) {
    console.error("[IndexNow] Ping failed:", error);
    return false;
  }
}
