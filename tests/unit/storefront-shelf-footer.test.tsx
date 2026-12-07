import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ShelfFooter } from "../../src/ui/components/ProductShelf";

/**
 * Page 2 of the live homepage, reached by a shared link rather than by the
 * "Show more" button, rendered fifteen listings and then nothing: no pager, no
 * filters link, no way back to the first twenty-four. Every one of those
 * controls was behind a condition that a fresh page load cannot satisfy —
 * `items.length > 24` is false on page 2 of a 39-item shelf because page 2 only
 * *holds* fifteen rows, and `hasMore` is false because it is the last page.
 *
 * That is the shape of bug that only appears to the person arriving cold:
 * the developer builds it by clicking "Show more", which appends 39 rows, and
 * the footer they see is the one rendered for a shelf that has everything.
 *
 * These tests render the footer for the state a cold arrival actually has.
 */

/** A plain anchor stands in for the router link, which needs router context. */
const StubFiltersLink = ({ to }: { to: string }) => <a href={to}>Browse everything with filters</a>;

function render(props: Partial<React.ComponentProps<typeof ShelfFooter>> = {}) {
  return renderToStaticMarkup(
    <ShelfFooter
      shown={15}
      shownPage={2}
      total={39}
      pageCount={2}
      backHref="/"
      failedHref={null}
      endNote={() => (
        <StubFiltersLink to={(props as { filtersHref?: string }).filtersHref ?? "/search?page=2"} />
      )}
      {...props}
    />,
  );
}

describe("shelf footer on a deep-linked page", () => {
  it("offers a way back to the front of the shelf", () => {
    const html = render();
    expect(html).toContain("Back to the top of the shelf");
    expect(html).toContain('href="/"');
  });

  it("says where the shopper is, rather than pretending the shelf ended", () => {
    const html = render();
    expect(html).toContain("page 2 of 2");
    expect(html).toContain("Showing 15 of 39");
    // The old code said nothing at all here: "that is all" needed more than a
    // page of rows and page 2 only *holds* fifteen.
    expect(html).not.toContain("That is all");
  });

  it("always offers the way out to the real pager", () => {
    // Unconditional: the shelf that most needs a way onward is the last one.
    expect(render()).toContain("Browse everything with filters");
    expect(render({ shownPage: 1, pageCount: 2, shown: 24 })).toContain(
      "Browse everything with filters",
    );
    expect(render({ shownPage: 1, pageCount: 1, shown: 7, total: 7 })).toContain(
      "Browse everything with filters",
    );
  });

  it("keeps the filters link pointing at what the shopper was looking at", () => {
    expect(render({ filtersHref: "/search?city=lagos&page=2" } as never)).toContain(
      'href="/search?city=lagos&amp;page=2"',
    );
  });
});

describe("shelf footer on the front page", () => {
  it("says nothing about paging on page 1 of a single-page shelf", () => {
    const html = render({ shown: 7, shownPage: 1, total: 7, pageCount: 1 });
    expect(html).not.toContain("Back to the top of the shelf");
    expect(html).not.toContain("page 1 of 1");
    expect(html).not.toContain("That is all");
  });

  it("counts the shelf down instead of claiming it ended", () => {
    // Same page count as the dead-end case, but reached by paging through: the
    // shelf on screen holds every row. "Showing 39 of 39" is the news with a
    // number attached, and a back link is still offered, because being at the
    // end is no reason to be stuck at the bottom of a long page.
    const html = render({ shown: 39, shownPage: 2, total: 39, pageCount: 2 });
    expect(html).toContain("Showing 39 of 39");
    expect(html).not.toContain("That is all");
    expect(html).toContain("Back to the top of the shelf");
  });
});

describe("shelf footer when an append fails", () => {
  it("offers the page directly instead of silently doing nothing", () => {
    const html = render({ shownPage: 1, shown: 24, pageCount: 2, failedHref: "/?page=2" });
    expect(html).toContain("Could not load the next page here");
    expect(html).toContain('href="/?page=2"');
    expect(html).toContain("Open it directly");
  });

  it("stays quiet when nothing failed", () => {
    expect(render()).not.toContain("Could not load the next page here");
  });
});

describe("a shop larger than one page", () => {
  /*
   * `/store/:slug` asked for 48 rows and rendered them, with no pager — so a
   * vendor's 49th listing was published, indexed, and unreachable from the one
   * page that holds their stock. The 48 is invisible from either end: the
   * vendor sees a shelf, the buyer sees a shelf, and both assume that is all of
   * it.
   *
   * The store page now asks `listPublishedProductsPage` for page N and renders
   * the shelf with its pager, so the only state that can hide stock is a state
   * that also says so.
   */
  it("counts a deep-linked page of shop stock", () => {
    // `shown` is how many rows are on screen, which after appending page 2 is
    // 48 — the number the "Show more" button already carries. The footer only
    // speaks past page 1, and then it speaks about position, not about size.
    const html = render({ shown: 48, shownPage: 2, total: 61, pageCount: 3 });
    expect(html).toContain("Showing 48 of 61");
    expect(html).toContain("page 2 of 3");
  });

  it("still offers the way back on the last page of a shop", () => {
    const html = render({ shown: 61, shownPage: 3, total: 61, pageCount: 3, backHref: "/store/x" });
    expect(html).toContain("Showing 61 of 61");
    expect(html).toContain('href="/store/x"');
  });
});
