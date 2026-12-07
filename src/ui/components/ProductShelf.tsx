import { useState } from "react";
import { Link as RouterLink, useLocation } from "react-router";
import type { PublicProductSummary } from "~/modules/storefront/service";
import { ChatCard } from "~/ui/components/ChatCard";
import { ArrowRightIcon } from "~/ui/components/icons";
import { decodeShelfPage, shelfDataUrl } from "~/ui/shelf-page";

/**
 * The shelf, extracted from the homepage so the store page can use it.
 *
 * A shop with more than 24 listings had no way to show them. `/store/:slug`
 * asked for 48 rows and rendered whatever came back, so the 49th listing
 * existed, was indexed, and could not be reached from the page that is meant
 * to hold all of a vendor's stock. A cap nobody can see is worse than a page
 * break: the vendor cannot tell it is there, and the buyer concludes the shop
 * is smaller than it is.
 *
 * One component owns the append state, so both surfaces page identically and
 * the behaviour is tested once.
 */

/** How many listings one page of a shelf holds. */
export const SHELF_PAGE_SIZE = 24;

/** The paged shape `/` and `/store/:slug` both return. */
export type ShelfPage = { page: number; pageCount: number; total: number };

type ShelfProduct = PublicProductSummary;

/**
 * A shelf, with a way to see the rest of it.
 *
 * Paging is a `?page=N` link, so it works while JavaScript is still
 * downloading, for a crawler, and on a connection where the bundle never
 * arrives. When JavaScript *is* there, the click appends instead: the shelf
 * already on screen stays, the new rows land under it, and the scroll position
 * does not move. Paging a browse surface by replacing the page is a
 * search-results idiom — a shopper scrolling a market expects to keep what they
 * have already seen.
 */
export function ProductShelf({
  products,
  page,
  waHrefs,
  routeId,
  endNote,
}: {
  products: ShelfProduct[];
  /** Null when this surface only ever shows one page (a search result set). */
  page: ShelfPage | null;
  /**
   * A tracked chat link per product id. A store page mints one for every card
   * so a tap on "Chat to buy" is counted against *that* listing; the homepage
   * has no per-store WhatsApp number and leaves this out.
   */
  waHrefs?: Record<string, string | null>;
  /**
   * The route whose loader answers for the next page — `routes/_index` on the
   * homepage, `routes/store.$slug` on a shop. Passed in rather than guessed
   * from the pathname, because guessing is how a shelf on a nested route ends
   * up appending another page's rows.
   */
  routeId: string;
  /** Where the shelf ends. The homepage offers its way out to `/search`; a
   *  store page has nowhere wider to point and lets the default stand. */
  endNote?: (state: ShelfFooterState) => React.ReactNode;
}) {
  const location = useLocation();
  const [appended, setAppended] = useState<{
    items: ShelfProduct[];
    links: Record<string, string | null>;
    page: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // A new filter (or a browser Back) must not leave the last query's appended
  // rows bolted onto this one's shelf. Reset during render rather than in an
  // effect: an effect runs after the paint, so one frame would show page 1's
  // header above page 2's grid — and React's lint rule is right that a
  // setState in an effect cascades a second render for no benefit.
  const key = location.search;
  const [appendedFor, setAppendedFor] = useState(key);
  if (appendedFor !== key) {
    setAppendedFor(key);
    setAppended(null);
    setFailed(false);
  }

  if (!page) {
    return (
      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
        {products.map((product, index) => (
          <ChatCard
            key={product.id}
            product={product}
            index={index}
            waHref={waHrefs?.[product.id]}
          />
        ))}
      </div>
    );
  }

  const items = [...products, ...(appended?.items ?? [])];
  const links = appended?.links ? { ...waHrefs, ...appended.links } : waHrefs;
  const shownPage = appended?.page ?? page.page;
  const hasMore = shownPage < page.pageCount;
  // Every page link is built from the same query, so the shelf keeps whatever
  // filters put the shopper here. Page 1 drops the parameter rather than
  // leaving a `?page=1` behind, so the way back to the front of the shelf is
  // the plain URL.
  const hrefFor = (target: number) => {
    const params = new URLSearchParams(location.search);
    if (target <= 1) params.delete("page");
    else params.set("page", String(target));
    const query = params.toString();
    return query ? `?${query}` : location.pathname;
  };
  const nextHref = hrefFor(shownPage + 1);

  async function showMore() {
    setLoading(true);
    setFailed(false);
    try {
      const next = shownPage + 1;
      const url = shelfDataUrl(location, routeId);
      url.searchParams.set("page", String(next));
      // The loader is the same function that renders the page, so this returns
      // only the new rows — no bespoke endpoint, no second source of truth.
      // Read as its data, not its markup: see `shelf-page.ts` for why.
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const data = await decodeShelfPage(res, routeId);
      setAppended((prev) => ({
        items: [...(prev?.items ?? []), ...((data.products ?? []) as ShelfProduct[])],
        // The appended rows are new listings, so their tracked links have to
        // come with them: without this, every card past the first page would
        // fall back to an untracked chat and the vendor's per-listing numbers
        // would stop at page one.
        links: {
          ...(prev?.links ?? {}),
          ...Object.fromEntries((data.chatLinks ?? []).map((link) => [link.id, link.href])),
        },
        page: next,
      }));
    } catch {
      // The link still works: say so rather than silently doing nothing.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
        {items.map((product, index) => (
          <ChatCard key={product.id} product={product} index={index} waHref={links?.[product.id]} />
        ))}
        {loading ? <ShelfSkeleton count={4} /> : null}
      </div>

      <div className="mt-8 flex flex-col items-center gap-3">
        {hasMore ? (
          <a
            href={nextHref}
            onClick={(event) => {
              // Modifier-clicks keep their meaning: open the next page in a new
              // tab, or download it. Only a plain left click appends.
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              if (!loading) void showMore();
            }}
            className="press inline-flex items-center gap-2 rounded-full border border-line bg-card px-6 py-3 text-sm font-bold text-ink shadow-card transition-colors hover:border-ink/30"
          >
            {loading ? "Loading…" : "Show more listings"}
            <span className="tabular text-xs font-semibold text-ink-muted">
              {items.length} of {page.total}
            </span>
          </a>
        ) : null}

        <ShelfFooter
          shown={items.length}
          shownPage={shownPage}
          total={page.total}
          pageCount={page.pageCount}
          backHref={hrefFor(1)}
          failedHref={failed ? nextHref : null}
          endNote={endNote}
        />
      </div>
    </>
  );
}

export type ShelfFooterState = {
  shown: number;
  shownPage: number;
  total: number;
  pageCount: number;
  backHref: string;
  /** Set only when an append failed, so the message never lies. */
  failedHref: string | null;
};

/**
 * Where the shelf ends: how much of it is behind you, the way back to its
 * front, and the way out to the real pager.
 *
 * Split out of `ProductShelf` because this is the part that used to be
 * conditional in a way nobody noticed: a page reached from a shared link, a
 * refresh or a crawler has no append state, so page 2 of a 39-item shelf
 * rendered fifteen listings and then simply stopped — no way back, no way on,
 * and no way to reach the other twenty-four. It is plain markup with no hooks,
 * which means the dead-end case can be asserted directly.
 */
export function ShelfFooter({
  shown,
  shownPage,
  total,
  pageCount,
  backHref,
  failedHref,
  endNote,
}: ShelfFooterState & {
  /** Defaults to the homepage's way out to `/search`; a store page passes one
   *  that points nowhere wider, because there is nowhere wider to go. */
  endNote?: (state: ShelfFooterState) => React.ReactNode;
}) {
  return (
    <>
      {/* On page 1 the grid itself is the answer, so this says nothing. Past it,
          the count and the way back. A separate "that is all" message was here
          and was unreachable: the shelf holds 24 rows a page, so the only state
          that could trigger it was a single page of 24 or fewer. */}
      {shownPage > 1 ? (
        <p className="text-xs font-semibold text-ink-muted">
          Showing {shown} of {total} listings · page {shownPage} of {pageCount}
          {" — "}
          <a href={backHref} className="font-bold text-green underline">
            Back to the top of the shelf
          </a>
        </p>
      ) : null}

      {failedHref ? (
        <p className="max-w-sm text-center text-xs text-ink-2">
          Could not load the next page here.{" "}
          <a href={failedHref} className="font-bold text-green underline">
            Open it directly
          </a>
          .
        </p>
      ) : null}

      {/* Unconditional: the shelf that most needs a way onward is the last one,
          which is exactly where the old condition hid it. */}
      {endNote ? (
        endNote({ shown, shownPage, total, pageCount, backHref, failedHref })
      ) : (
        <ShelfFiltersLink to="/search" />
      )}
    </>
  );
}

/**
 * Sits behind a name so the footer can be rendered outside a router. The
 * assertion that matters is that this link is present at all; a `<Link>` needs
 * router context and would make the dead-end case untestable.
 */
function ShelfFiltersLink({ to }: { to: string }) {
  return (
    <RouterLink
      to={to}
      className="inline-flex items-center gap-1.5 text-xs font-bold text-green hover:underline"
    >
      Browse everything with filters
      <ArrowRightIcon className="size-3.5" />
    </RouterLink>
  );
}

/**
 * Grey cards in the shape of the real ones while more stock loads.
 *
 * `ChatCard` fixes its photo box at 4:3 and its text block at two lines, so a
 * skeleton built to the same shape means nothing moves when the data lands.
 * A spinner in the same space would be smaller, cheaper and worse: it says
 * "waiting", where these say "four more listings are on their way".
 */
export function ShelfSkeleton({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={`skeleton-${i}`}
          aria-hidden="true"
          className="flex animate-pulse flex-col overflow-hidden rounded-card border border-line bg-card"
        >
          <div className="aspect-4/3 bg-paper-dim" />
          <div className="flex flex-col gap-2 p-3.5">
            <div className="h-3 w-4/5 rounded bg-paper-dim" />
            <div className="h-3 w-2/5 rounded bg-paper-dim" />
          </div>
          <div className="mx-3.5 mb-3.5 h-8 rounded-full bg-paper-dim" />
        </div>
      ))}
    </>
  );
}
