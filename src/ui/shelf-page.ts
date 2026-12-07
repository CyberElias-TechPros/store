import { UNSAFE_decodeViaTurboStream as decodeViaTurboStream } from "react-router";

/**
 * Reading the next page of a shelf off the wire.
 *
 * "Show more" used to call `fetch(url)` and `res.json()`, and it never worked.
 * React Router answers a plain document request with the whole HTML page, so
 * `res.json()` threw on `<` and the button fell through to its "could not load
 * the next page" message — every time, on every shelf, since the day the pager
 * shipped. The reason nobody caught it is that the failure is *quiet and
 * graceful*: the link is a real `<a href>`, so a browser left alone pages
 * correctly, and the only person who saw the bug was someone watching the
 * button do nothing.
 *
 * The data URL is `?<query>&_routes=<route id>`, answered as turbo-stream
 * rather than JSON — a binary-packed format that can carry `Date`s, `Map`s and
 * `undefined` faithfully, which is why React Router uses it for every
 * client-side navigation. `UNSAFE_decodeViaTurboStream` is the same decoder the
 * router itself uses; the `UNSAFE_` prefix is a stability promise, not a
 * warning about this use, and a unit test asserts that the export still exists
 * so an upgrade fails the build instead of the button.
 *
 * Everything here is a read: a shelf page appends rows to a list the shopper is
 * already looking at. Nothing about a shopper is stored, which is why this can
 * be fetched anonymously like the page it came from.
 */

/** The one shape a paged shelf needs out of a loader. */
export type ShelfPageData = {
  products?: unknown[];
  chatLinks?: Array<{ id: string; href: string | null }>;
};

/**
 * The URL that answers with this page's data instead of its markup.
 *
 * Keeps the query (filters, `?page=`) exactly as the shopper has it, because
 * the loader behind it is the same function that rendered the page — there is
 * no second endpoint to drift out of step with the first.
 */
export function shelfDataUrl(
  location: { pathname: string; search: string },
  routeId: string,
  origin = typeof window === "undefined" ? "https://shelf.invalid" : window.location.origin,
): URL {
  const url = new URL(location.pathname, origin);
  url.search = location.search;
  url.searchParams.set("_routes", routeId);
  // `/` has no filename to sit after, so the path itself becomes the data path.
  url.pathname = url.pathname.endsWith("/") ? `${url.pathname}_.data` : `${url.pathname}.data`;
  return url;
}

/**
 * Decode a turbo-stream body into the loader's return value.
 *
 * The stream arrives as a map of route id → `{ data }`, because a document
 * request can carry several routes. A shelf only asks for one, and takes it by
 * name rather than by position so a second route joining the response cannot
 * hand it the wrong payload.
 */
export async function decodeShelfPage(res: Response, routeId: string): Promise<ShelfPageData> {
  const decoded = (await decodeViaTurboStream(res.body!, globalThis)) as {
    value: Record<string, { data?: unknown } | undefined>;
  };
  const entry = decoded.value?.[routeId];
  // A load that threw answers with an error in place of data. Treating that as
  // "no products" would append nothing and look like an empty page; throwing
  // tells the shopper the truth and leaves the honest link in place.
  if (!entry || !("data" in entry)) throw new Error("No data for route");
  return (entry.data ?? {}) as ShelfPageData;
}
