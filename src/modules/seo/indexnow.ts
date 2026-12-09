export const INDEXNOW_KEY = "9263fcf2efca49039352610b55367697";
const ENDPOINT = "https://api.indexnow.org/indexnow";

/** An IndexNow batch describes changed canonical pages on just one host. */
export function indexNowPayload(host: string, urls: readonly string[]) {
  const origin = `https://${host}`;
  if (new URL(origin).origin !== origin) throw new Error("Expected a canonical HTTPS host.");
  const urlList = [
    ...new Set(
      urls.map((value) => {
        const url = new URL(value);
        if (url.origin !== origin || url.username || url.password || url.search || url.hash) {
          throw new Error(
            "Submit only canonical HTTPS URLs on the selected host, without query or fragment.",
          );
        }
        return url.href;
      }),
    ),
  ];
  if (!urlList.length || urlList.length > 10_000) {
    throw new Error("Supply between 1 and 10,000 changed URLs.");
  }
  return { host, key: INDEXNOW_KEY, keyLocation: `${origin}/${INDEXNOW_KEY}.txt`, urlList };
}

type IndexNowPayload = ReturnType<typeof indexNowPayload>;

/** Verify the public root file before sending any URLs. Do not follow redirects. */
export async function verifyIndexNowKey({ key, keyLocation }: IndexNowPayload) {
  const response = await fetch(keyLocation, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  return response.ok && (await response.text()).trim() === key;
}

/** Notify participating search engines. Acceptance is not proof of indexing. */
export async function pingIndexNow(payload: IndexNowPayload) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  return response.status;
}
