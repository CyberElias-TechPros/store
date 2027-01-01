/**
 * Bulk listing import (docs/jiji-feature-gap-analysis.md §2.2 #17).
 *
 * Jiji lets a seller upload a spreadsheet of listings. Bizz had no bulk path at
 * all: a vendor with forty products typed forty forms, and a vendor with four
 * hundred typed four hundred. The gap is not a convenience — it is the
 * difference between a serious shop and a hobby, and a shop that cannot get its
 * catalogue in does not stay.
 *
 * Everything here is pure and synchronous so it can be tested without a
 * database: the parser, the row validation and the per-row error reporting are
 * all functions of the file text.
 */

import { csvCell } from "~/lib/csv";

/** A CSV file larger than this is refused rather than parsed into memory. */
export const BULK_MAX_ROWS = 500;

/** The columns the importer understands, in the order the template writes them. */
export const BULK_COLUMNS = [
  "name",
  "price",
  "currency",
  "category",
  "description",
  "condition",
  "stock_quantity",
] as const;

export type BulkColumn = (typeof BULK_COLUMNS)[number];

export type BulkRow = Record<BulkColumn, string>;

export type BulkRowError = { row: number; field: BulkColumn | "row"; message: string };

export type ParsedBulkRow = {
  /** 1-based row number in the file, header excluded — what the vendor sees. */
  row: number;
  name: string;
  priceMinor: number | null;
  currency: string;
  categorySlug: string | null;
  description: string | null;
  condition: string | null;
  stockQuantity: number | null;
  errors: BulkRowError[];
};

/**
 * Parse CSV into rows of cells.
 *
 * Hand-written rather than pulled in because the cases that matter are the ones
 * a spreadsheet produces: quoted cells containing commas, doubled quotes inside
 * a quoted cell, and CRLF line endings from Excel on Windows. A parser that
 * splits on commas would mangle a description like "Sizes S, M, L" — which is
 * the most common description in a Nigerian clothing catalogue.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  /** Set when a \r just ended a row, so the \n that follows cannot end it again. */
  let justEndedRow = false;
  // A BOM from Excel's "Save as CSV UTF-8" would otherwise become part of the
  // first header name, and every row would fail to find its "name" column.
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        // A doubled quote inside a quoted cell is one literal quote.
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      // A \n immediately after a \r is the second half of a CRLF, which already
      // ended the row. Ending it again would append a phantom empty row to
      // every line of an Excel-on-Windows file.
      if (justEndedRow) {
        justEndedRow = false;
        continue;
      }
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char === "\r") {
      // CRLF: the \r ends the row and the \n that follows is skipped above. A
      // lone \r (old Mac) is treated the same way.
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      justEndedRow = true;
    } else {
      justEndedRow = false;
      cell += char;
    }
  }
  // The last row has no trailing newline.
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * Parse a price written the way a vendor writes it.
 *
 * "₦15,000", "15000", "15,000.50" and " 15000 " all mean the same thing, and a
 * vendor who has to strip the currency symbol to import a file will simply not
 * import the file. Returns null when the value is not a number at all, which
 * the caller turns into a per-row error rather than a silent zero — a ₦0
 * listing is the expensive mistake here.
 */
export function parseBulkPrice(raw: string): number | null {
  const cleaned = raw.replace(/[₦$\s,]/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const minor = Math.round(Number(cleaned) * 100);
  if (!Number.isFinite(minor) || minor < 0) return null;
  return minor;
}

/**
 * Turn a CSV file into rows ready to create, with per-row errors.
 *
 * The header is matched by name and is case- and space-insensitive, because a
 * vendor who exports from Excel gets "Name" and "Price" and will not rename
 * them. A missing required column is an error on the file, not on every row.
 */
export function parseBulkFile(
  text: string,
  opts: { validConditions?: ReadonlySet<string> } = {},
): { columns: BulkColumn[]; rows: ParsedBulkRow[]; fileErrors: string[] } {
  const table = parseCsv(text);
  const fileErrors: string[] = [];
  if (table.length === 0) {
    return { columns: [], rows: [], fileErrors: ["The file is empty."] };
  }

  const header = table[0]!.map((cell) => cell.trim().toLowerCase().replace(/\s+/g, "_"));
  const columns: BulkColumn[] = [];
  const indexOf = new Map<BulkColumn, number>();
  for (const column of BULK_COLUMNS) {
    const index = header.indexOf(column);
    if (index >= 0) {
      columns.push(column);
      indexOf.set(column, index);
    }
  }
  if (!indexOf.has("name")) fileErrors.push('The file needs a "name" column.');
  if (!indexOf.has("price")) fileErrors.push('The file needs a "price" column.');
  if (fileErrors.length > 0) return { columns, rows: [], fileErrors };

  const body = table.slice(1).filter((cells) => cells.some((cell) => cell.trim() !== ""));
  if (body.length === 0) {
    return { columns, rows: [], fileErrors: ["The file has a header but no listings."] };
  }
  if (body.length > BULK_MAX_ROWS) {
    return {
      columns,
      rows: [],
      fileErrors: [`The file has ${body.length} rows; the limit is ${BULK_MAX_ROWS}.`],
    };
  }

  const cell = (cells: string[], column: BulkColumn): string => {
    const index = indexOf.get(column);
    return index === undefined ? "" : (cells[index] ?? "").trim();
  };

  const rows: ParsedBulkRow[] = body.map((cells, position) => {
    const row = position + 1;
    const errors: BulkRowError[] = [];

    const name = cell(cells, "name");
    if (name.length < 2) errors.push({ row, field: "name", message: "Give the listing a name." });
    else if (name.length > 200)
      errors.push({ row, field: "name", message: "The name is over 200 characters." });

    const priceRaw = cell(cells, "price");
    const priceMinor = parseBulkPrice(priceRaw);
    if (priceMinor === null)
      errors.push({
        row,
        field: "price",
        message: `Could not read "${priceRaw}" as a price. Use a number like 15000.`,
      });

    const currency = (cell(cells, "currency") || "NGN").toUpperCase();
    if (currency.length !== 3)
      errors.push({ row, field: "currency", message: "Use a three-letter code like NGN." });

    const conditionRaw = cell(cells, "condition");
    let condition: string | null = null;
    if (conditionRaw) {
      const normalised = conditionRaw.toLowerCase().replace(/\s+/g, "_");
      // An unstated condition stays null rather than becoming "new": a listing
      // nobody described is not a listing in mint condition.
      if (opts.validConditions && !opts.validConditions.has(normalised)) {
        errors.push({
          row,
          field: "condition",
          message: `"${conditionRaw}" is not a condition this category offers.`,
        });
      } else {
        condition = normalised;
      }
    }

    const stockRaw = cell(cells, "stock_quantity");
    let stockQuantity: number | null = null;
    if (stockRaw) {
      const parsed = Number.parseInt(stockRaw, 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        errors.push({
          row,
          field: "stock_quantity",
          message: `"${stockRaw}" is not a whole number.`,
        });
      } else {
        stockQuantity = parsed;
      }
    }

    return {
      row,
      name,
      priceMinor,
      currency,
      categorySlug: cell(cells, "category") || null,
      description: cell(cells, "description") || null,
      condition,
      stockQuantity,
      errors,
    };
  });

  return { columns, rows, fileErrors };
}

/**
 * The template a vendor downloads, with one example row.
 *
 * Every cell goes through `csvCell` rather than being joined raw: the example
 * description contains commas ("Sizes S, M, L"), and an unquoted comma would
 * shift every following column by one. That is a template that fails on the
 * very file it tells the vendor to use.
 */
export function bulkTemplate(): string {
  const example = [
    "Ankara tote bag",
    "15000",
    "NGN",
    "bags",
    "Hand-sewn in Port Harcourt. Sizes S, M, L.",
    "new",
    "12",
  ];
  return [BULK_COLUMNS.map(csvCell).join(","), example.map(csvCell).join(",")].join("\n");
}
