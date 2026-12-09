import { BRAND_DOMAIN } from "~/lib/brand";

/**
 * IndexNow protocol (https://www.indexnow.org/) helper.
 * Instantly pings Bing, Yandex, and Naver when a product or store URL is published or updated.
 */

export async function pingIndexNow(urlList: string[], host: String = BRAND_DOMAIN): Promise<boolean> {
  if (urlList.length === 0) return false;
  const key = "bizzindexnowkey2026";
  const payload = {
    host,
    key,
    keyLocation: `https://${host}/${key}.txt`,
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
