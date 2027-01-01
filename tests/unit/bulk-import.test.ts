import { describe, expect, it } from "vitest";
import {
  BULK_COLUMNS,
  BULK_MAX_ROWS,
  bulkTemplate,
  parseBulkFile,
  parseBulkPrice,
  parseCsv,
} from "~/modules/products/bulk";

/**
 * Bulk listing import (docs/jiji-feature-gap-analysis.md §2.2 #17).
 *
 * Jiji lets a seller upload a spreadsheet of listings. Bizz had no bulk path at
 * all: a vendor with forty products typed forty forms. The gap is not a
 * convenience — it is the difference between a serious shop and a hobby, and a
 * shop that cannot get its catalogue in does not stay.
 *
 * The cases that matter are the ones a spreadsheet actually produces, so these
 * are written against real Excel output rather than tidy examples.
 */

describe("parseCsv", () => {
  it("splits plain rows on commas and newlines", () => {
    expect(parseCsv("name,price\nAnkara,15000")).toEqual([
      ["name", "price"],
      ["Ankara", "15000"],
    ]);
  });

  it("keeps commas inside quoted cells", () => {
    // "Sizes S, M, L" is the most common description in a Nigerian clothing
    // catalogue, and a parser that splits on commas mangles it.
    expect(parseCsv('name,description\nTote,"Sizes S, M, L"')).toEqual([
      ["name", "description"],
      ["Tote", "Sizes S, M, L"],
    ]);
  });

  it("unescapes a doubled quote inside a quoted cell", () => {
    expect(parseCsv('name\n"He said ""hello"""')).toEqual([["name"], ['He said "hello"']]);
  });

  it("handles CRLF, which is what Excel on Windows writes", () => {
    expect(parseCsv("name,price\r\nAnkara,15000\r\n")).toEqual([
      ["name", "price"],
      ["Ankara", "15000"],
    ]);
  });

  it("drops the BOM Excel prepends to a UTF-8 file", () => {
    // Without this the first header becomes "\uFEFFname", no row finds its
    // "name" column, and every import fails on a file that looks correct.
    expect(parseCsv("\uFEFFname,price\nAnkara,15000")).toEqual([
      ["name", "price"],
      ["Ankara", "15000"],
    ]);
  });

  it("keeps newlines inside a quoted cell", () => {
    expect(parseCsv('name,description\nTote,"line one\nline two"')).toEqual([
      ["name", "description"],
      ["Tote", "line one\nline two"],
    ]);
  });
});

describe("parseBulkPrice", () => {
  it("reads the way a vendor writes a price", () => {
    expect(parseBulkPrice("15000")).toBe(1_500_000);
    expect(parseBulkPrice("₦15,000")).toBe(1_500_000);
    expect(parseBulkPrice("15,000.50")).toBe(1_500_050);
    expect(parseBulkPrice(" 15000 ")).toBe(1_500_000);
    expect(parseBulkPrice("$15000")).toBe(1_500_000);
  });

  it("refuses a value that is not a number rather than storing a zero", () => {
    // A ₦0 listing is the expensive mistake here: it publishes, and a buyer
    // opens a chat about a free product.
    expect(parseBulkPrice("fifteen thousand")).toBeNull();
    expect(parseBulkPrice("")).toBeNull();
    expect(parseBulkPrice("-15000")).toBeNull();
    expect(parseBulkPrice("1.999")).toBeNull();
  });
});

describe("parseBulkFile", () => {
  const header = BULK_COLUMNS.join(",");

  it("requires the columns it cannot work without", () => {
    const result = parseBulkFile("title,cost\nAnkara,15000");
    expect(result.fileErrors).toContain('The file needs a "name" column.');
    expect(result.fileErrors).toContain('The file needs a "price" column.');
    expect(result.rows).toEqual([]);
  });

  it("matches the header case- and space-insensitively", () => {
    // A vendor who exports from Excel gets "Name" and "Price" and will not
    // rename them.
    const result = parseBulkFile("Name, Price\nAnkara,15000");
    expect(result.fileErrors).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.name).toBe("Ankara");
  });

  it("reads a full row into the shape the product service expects", () => {
    const result = parseBulkFile(
      `${header}\nAnkara tote bag,15000,NGN,bags,Hand-sewn in PH,new,12`,
    );
    expect(result.fileErrors).toEqual([]);
    const [row] = result.rows;
    expect(row!.name).toBe("Ankara tote bag");
    expect(row!.priceMinor).toBe(1_500_000);
    expect(row!.currency).toBe("NGN");
    expect(row!.categorySlug).toBe("bags");
    expect(row!.condition).toBe("new");
    expect(row!.stockQuantity).toBe(12);
    expect(row!.errors).toEqual([]);
  });

  it("defaults the currency to NGN, because that is nearly every row", () => {
    const result = parseBulkFile("name,price\nAnkara,15000");
    expect(result.rows[0]!.currency).toBe("NGN");
  });

  it("leaves an unstated condition null rather than making it new", () => {
    const result = parseBulkFile(`${header}\nAnkara,15000`);
    expect(result.rows[0]!.condition).toBeNull();
  });

  it("normalises a condition written the way a vendor writes it", () => {
    const result = parseBulkFile(`${header}\nAnkara,15000,,,,Foreign Used`);
    expect(result.rows[0]!.condition).toBe("foreign_used");
  });

  it("reports an unrecognised condition against the row once the category is known", () => {
    // Without a category there is nothing to check the condition against, so
    // the importer takes it at face value and leaves the per-category
    // vocabulary to the row-level check the caller runs with the real
    // categories loaded.
    const unchecked = parseBulkFile(`${header}\nAnkara,15000,,,,nonsense`);
    expect(unchecked.rows[0]!.errors).toEqual([]);

    const checked = parseBulkFile(`${header}\nAnkara,15000,,,,nonsense`, {
      validConditions: new Set(["new", "used_good"]),
    });
    expect(checked.rows[0]!.errors[0]!.field).toBe("condition");
    expect(checked.rows[0]!.condition).toBeNull();
  });

  it("refuses a condition the category does not offer", () => {
    const result = parseBulkFile(`${header}\nAnkara,15000,,,,used_fair`, {
      validConditions: new Set(["new", "used_good"]),
    });
    expect(result.rows[0]!.errors[0]!.field).toBe("condition");
  });

  it("reports a bad price against the row, so the rest of the file still imports", () => {
    // A vendor with 300 rows must not lose the whole import to one typo.
    const result = parseBulkFile(`${header}\nGood,15000\nBad,fifteen thousand\nAlso good,20000`);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]!.errors).toEqual([]);
    expect(result.rows[1]!.errors[0]!.field).toBe("price");
    expect(result.rows[2]!.errors).toEqual([]);
  });

  it("skips blank lines rather than importing an empty listing", () => {
    const result = parseBulkFile(`${header}\nAnkara,15000\n\n\nTote,20000\n`);
    expect(result.rows).toHaveLength(2);
  });

  it("numbers rows from 1 after the header, which is what the vendor counts", () => {
    const result = parseBulkFile(`${header}\nAnkara,15000\nTote,oops`);
    expect(result.rows[0]!.row).toBe(1);
    expect(result.rows[1]!.row).toBe(2);
    expect(result.rows[1]!.errors[0]!.row).toBe(2);
  });

  it("refuses a file over the row limit rather than parsing it into memory", () => {
    const rows = Array.from({ length: BULK_MAX_ROWS + 1 }, (_, i) => `Item ${i},15000`).join("\n");
    const result = parseBulkFile(`${header}\n${rows}`);
    expect(result.rows).toEqual([]);
    expect(result.fileErrors[0]).toMatch(/limit is/);
  });

  it("says when a file has a header but no listings", () => {
    const result = parseBulkFile(header);
    expect(result.rows).toEqual([]);
    expect(result.fileErrors).toEqual(["The file has a header but no listings."]);
  });
});

describe("bulkTemplate", () => {
  it("is a file the importer accepts", () => {
    // The template has to round-trip, or a vendor who fills it in gets errors
    // on a file they were told to use.
    const result = parseBulkFile(bulkTemplate());
    expect(result.fileErrors).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.errors).toEqual([]);
    expect(result.rows[0]!.priceMinor).toBe(1_500_000);
  });
});
