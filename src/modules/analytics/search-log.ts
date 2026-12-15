/**
 * The search-zero log: what buyers looked for and did not find.
 *
 * A marketplace can measure everything except the thing it most needs. A listing
 * that sold tells you nothing about the shopper who typed "school bag" and left;
 * that shopper is the whole opportunity, and they leave no account behind.
 *
 * The log answers one question — "which terms returned nothing, most often?" —
 * and is built to be incapable of answering any other. There is no user, session,
 * IP, cookie or filter column. A row is a term, a UTC day and a result count, so
 * it cannot be joined back to anybody even if later code tried.
 *
 * Three more choices worth stating:
 *
 *   - **Page one only.** Page two of the same search is not evidence of demand,
 *     it is evidence of scrolling; counting it would double every popular query.
 *   - **Two characters minimum.** A single letter is a keystroke, not an
 *     intention, and the tail of a live-typed box is noise.
 *   - **Thirty days.** Long enough to see a weekly cycle, short enough that the
 *     table is a working note rather than an archive. The purge runs on the
 *     scheduled handler, not on trust.
 */

import { desc, gte, lt } from "drizzle-orm";
import { uuidv7 } from "~/lib/domain/ids";
import type { Database } from "~/lib/db";
import { searchQueries } from "~/lib/db/schema";

export const SEARCH_LOG_RETENTION_DAYS = 30;
export const SEARCH_TERM_MAX_LENGTH = 80;
export const SEARCH_LOG_MIN_TERM_LENGTH = 2;

/** Lowercase, single-spaced, control characters removed, capped. */
export function normaliseSearchTerm(raw: string): string {
  // A character loop rather than a regex class: lint forbids control characters
  // in a pattern, and the range is clearer written as a predicate anyway.
  const printable = [...raw.normalize("NFKC")]
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code < 32 || code === 127 ? " " : char;
    })
    .join("");
  return printable
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .slice(0, SEARCH_TERM_MAX_LENGTH)
    .trim();
}

/** UTC day bucket. Every read and every delete is a range over this column. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Whether this request is worth a row.
 *
 * Deliberately conservative: the goal is a clean signal for the operator, and a
 * log that records every pagination click and every one-letter prefix is a table
 * of noise that costs D1 writes on the hottest path in the app.
 */
export function shouldRecordSearch(input: { term: string; page: number }): boolean {
  if (input.page !== 1) return false;
  return normaliseSearchTerm(input.term).length >= SEARCH_LOG_MIN_TERM_LENGTH;
}

/**
 * Record one search. Never throws: a logging failure must not be able to break
 * the page a shopper is trying to read.
 *
 * `day` and `created_at` both come from one timestamp so a row cannot straddle
 * two days, which would make the daily series disagree with itself.
 */
export async function recordSearch(
  db: Database,
  input: { term: string; resultCount: number; now?: Date },
): Promise<boolean> {
  const term = normaliseSearchTerm(input.term);
  if (term.length < SEARCH_LOG_MIN_TERM_LENGTH) return false;
  const now = input.now ?? new Date();
  try {
    await db.insert(searchQueries).values({
      id: uuidv7(),
      term,
      day: utcDay(now),
      resultCount: Math.max(0, Math.floor(input.resultCount)),
      createdAt: now,
    });
    return true;
  } catch (error) {
    console.error("[search-log] write failed:", error);
    return false;
  }
}

/** Drop rows older than the retention window. Returns the number of days pruned. */
export async function purgeOldSearches(db: Database, opts: { now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const cutoff = utcDay(new Date(now.getTime() - SEARCH_LOG_RETENTION_DAYS * 86_400_000));
  await db.delete(searchQueries).where(lt(searchQueries.day, cutoff));
  return SEARCH_LOG_RETENTION_DAYS;
}

export type SearchGapRow = {
  term: string;
  /** How many times the term was searched in the window. */
  searches: number;
  /** How many of those returned nothing at all. */
  zeroSearches: number;
  /** The most recent zero-result day, so the operator can tell a dead term from a typo. */
  lastZeroDay: string | null;
};

export type SearchGapReport = {
  days: number;
  totalSearches: number;
  zeroSearches: number;
  /** Share of searches that found nothing, as a percentage with one decimal. */
  zeroRate: number;
  /** Terms that returned nothing, most frequent first. */
  gaps: SearchGapRow[];
  /** Every term, most searched first — the demand list, not just the gaps. */
  terms: Array<{ term: string; searches: number }>;
};

type RawRow = { term: string; day: string; resultCount: number };

/**
 * Aggregate rows into the report. Pure, so the arithmetic is testable without a
 * database and the ranking rules are readable in one screen.
 */
export function summariseSearchGaps(rows: RawRow[]): Omit<SearchGapReport, "days"> {
  const byTerm = new Map<string, { searches: number; zeroSearches: number; lastZeroDay: string }>();
  let totalSearches = 0;
  let zeroSearches = 0;

  for (const row of rows) {
    const term = normaliseSearchTerm(row.term);
    if (!term) continue;
    totalSearches += 1;
    const entry = byTerm.get(term) ?? { searches: 0, zeroSearches: 0, lastZeroDay: "" };
    entry.searches += 1;
    if (row.resultCount === 0) {
      entry.zeroSearches += 1;
      zeroSearches += 1;
      if (row.day > entry.lastZeroDay) entry.lastZeroDay = row.day;
    }
    byTerm.set(term, entry);
  }

  const gaps = [...byTerm.entries()]
    .filter(([, entry]) => entry.zeroSearches > 0)
    .map(([term, entry]) => ({
      term,
      searches: entry.searches,
      zeroSearches: entry.zeroSearches,
      lastZeroDay: entry.lastZeroDay || null,
    }))
    .sort(
      (a, b) =>
        b.zeroSearches - a.zeroSearches ||
        b.lastZeroDay?.localeCompare(a.lastZeroDay ?? "") ||
        a.term.localeCompare(b.term),
    );

  const terms = [...byTerm.entries()]
    .map(([term, entry]) => ({ term, searches: entry.searches }))
    .sort((a, b) => b.searches - a.searches || a.term.localeCompare(b.term));

  return {
    totalSearches,
    zeroSearches,
    zeroRate: totalSearches === 0 ? 0 : Math.round((zeroSearches / totalSearches) * 1000) / 10,
    gaps,
    terms,
  };
}

export async function searchZeroReport(
  db: Database,
  opts: { days?: number; limit?: number; now?: Date } = {},
): Promise<SearchGapReport> {
  const days = Math.min(Math.max(opts.days ?? 7, 1), SEARCH_LOG_RETENTION_DAYS);
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const now = opts.now ?? new Date();
  const from = utcDay(new Date(now.getTime() - (days - 1) * 86_400_000));

  const rows = await db
    .select({
      term: searchQueries.term,
      day: searchQueries.day,
      resultCount: searchQueries.resultCount,
    })
    .from(searchQueries)
    .where(gte(searchQueries.day, from))
    .orderBy(desc(searchQueries.day))
    .limit(5_000);

  const summary = summariseSearchGaps(rows);
  return {
    days,
    ...summary,
    gaps: summary.gaps.slice(0, limit),
    terms: summary.terms.slice(0, limit),
  };
}

/** A one-line headline for the ops dashboard. */
export function searchZeroHeadline(report: SearchGapReport): string {
  if (report.totalSearches === 0) {
    return "No searches recorded yet — the log starts filling on the next search.";
  }
  const worst = report.gaps[0];
  const shape = `${report.zeroRate}% of ${report.totalSearches} searches found nothing`;
  return worst ? `${shape}; most often “${worst.term}” (${worst.zeroSearches}×).` : `${shape}.`;
}

/**
 * Kept for the report route: whether a term is a real gap or a typo of a term
 * that does return results. Cheap edit distance, capped, no dependency.
 */
export function looksLikeTypo(term: string, knownTerms: string[]): string | null {
  for (const known of knownTerms) {
    if (known === term) continue;
    if (Math.abs(known.length - term.length) > 2) continue;
    if (editDistanceAtMost(term, known, 2)) return known;
  }
  return null;
}

function editDistanceAtMost(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current.push(value);
      if (value < best) best = value;
    }
    if (best > max) return false;
    previous = current;
  }
  return previous[b.length] <= max;
}
