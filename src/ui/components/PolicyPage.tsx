import { Link as RouterLink } from "react-router";
import {
  parseInlineLinks,
  REVIEW_BANNER,
  type Policy,
  type PolicyBlock,
} from "~/modules/content/policy";
import { cx } from "~/ui/cx";
import { AlertIcon, InfoIcon } from "./icons";
import { SiteFooter, SiteHeader } from "./SiteHeader";

/**
 * Shared renderer for the policy pages.
 *
 * The copy lives in `src/modules/content/policies/` as data, which keeps the
 * claims it makes testable; this file only turns that data into markup.
 *
 * Three details are load-bearing for a page that is meant to be *read*:
 *   - the prose sits in a narrow measure (max-w-3xl), because a full-width line
 *     of body text is unreadable on a desktop;
 *   - tables degrade to a horizontal scroll rather than squeezing their cells,
 *     since the prohibited-items table is wide and it is the one merchants
 *     actually consult;
 *   - the section list is real navigation, so a person can jump to "What we
 *     prohibit" without scrolling through eight sections on a phone.
 *
 * The status line is a gate contract, not decoration: `launch-bash.sh` reads the
 * declared `status`/`effectiveDate` from the source file and asserts the rendered
 * page agrees — a draft must show "Draft for review" and must not print an
 * "Effective 2…" date.
 */

/** Prose with `[[label|/path]]` tokens turned into real links. */
function RichText({ text }: { text: string }) {
  const parts = parseInlineLinks(text);
  return (
    <>
      {parts.map((part, index) =>
        part.kind === "link" ? (
          <RouterLink
            key={`${part.href}-${index}`}
            to={part.href}
            className="font-medium text-green underline decoration-green/40 underline-offset-2 hover:decoration-green-deep"
          >
            {part.label}
          </RouterLink>
        ) : (
          <span key={`t-${index}`}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Block({ block }: { block: PolicyBlock }) {
  if (block.kind === "paragraph") {
    return (
      <p className="mb-4 leading-relaxed text-ink-2">
        <RichText text={block.text} />
      </p>
    );
  }

  if (block.kind === "note") {
    return (
      <div className="mb-5 flex gap-3 rounded-2xl border border-green/25 bg-green-soft p-4">
        <InfoIcon className="mt-0.5 size-4 shrink-0 text-green" />
        <p className="text-sm leading-relaxed text-ink-2">
          <RichText text={block.text} />
        </p>
      </div>
    );
  }

  if (block.kind === "list") {
    return (
      <ul className="mb-5 space-y-2">
        {block.items.map((item) => (
          <li key={item.slice(0, 48)} className="flex gap-3 leading-relaxed text-ink-2">
            <span
              className="mt-2 size-1.5 shrink-0 rounded-full bg-green-deep"
              aria-hidden="true"
            />
            <span>
              <RichText text={item} />
            </span>
          </li>
        ))}
      </ul>
    );
  }

  // A policy table is prose in a grid: it has to stay readable, so it scrolls
  // rather than crushing its columns.
  return (
    <div className="mb-6">
      {/* The table is wider than a phone on purpose (see the file comment), so
          say so: a clipped column with no hint reads as a broken page. */}
      <p className="mb-2 text-xs font-bold text-ink-muted md:hidden" aria-hidden="true">
        Swipe sideways to see the whole table →
      </p>
      <div className="overflow-x-auto rounded-2xl border border-line bg-card shadow-card">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead className="bg-paper text-xs tracking-[0.08em] text-ink-muted uppercase">
            <tr>
              {block.head.map((cell) => (
                <th key={cell} scope="col" className="px-4 py-3 font-semibold">
                  <RichText text={cell} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row) => (
              <tr key={row[0]?.slice(0, 48)} className="border-t border-line/70 align-top">
                {row.map((cell, index) => (
                  <td
                    key={`${index}-${cell.slice(0, 32)}`}
                    className={cx(
                      "px-4 py-3 leading-relaxed text-ink-2",
                      index === 0 && "font-semibold text-ink",
                    )}
                  >
                    <RichText text={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Stable anchor for the section nav: the heading text, lowercased and dashed. */
function sectionId(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function PolicyPage({ policy }: { policy: Policy }) {
  const draft = policy.status === "draft";

  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 text-ink sm:px-6"
      >
        <header className="rounded-card border border-line bg-green-soft p-5 sm:p-8">
          <p className="text-xs font-semibold tracking-[0.14em] text-green uppercase">Policies</p>
          {/* Exactly one h1 — the gate counts them, and a page needs one anyway. */}
          <h1 className="mt-3 font-market-display text-4xl font-normal tracking-tight sm:text-5xl">
            {policy.title}
          </h1>
          <p className="tabular mt-3 text-sm text-ink-2">
            {draft
              ? "Not yet in force — see the notice below"
              : `Effective ${policy.effectiveDate ?? ""}`}
          </p>
        </header>

        {draft ? (
          <div
            className="mt-6 flex max-w-3xl gap-3 rounded-2xl border border-amber/40 bg-amber-soft p-4"
            role="note"
          >
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-amber-note" />
            <p className="text-sm leading-relaxed text-amber-ink">{REVIEW_BANNER}</p>
          </div>
        ) : null}

        <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[14rem_minmax(0,1fr)]">
          {/* Sticky section nav. `no-scrollbar` because an overflowing sidebar
              showing a thin grey scrollbar looks like a rendering bug. */}
          <nav aria-label="Sections" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
            <ol className="no-scrollbar flex gap-2 overflow-x-auto lg:flex-col lg:gap-1 lg:overflow-visible">
              {policy.sections.map((section, index) => (
                <li key={section.heading} className="shrink-0">
                  <a
                    href={`#${sectionId(section.heading)}`}
                    className="flex items-center gap-2.5 rounded-full px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-muted transition-colors hover:bg-card hover:text-ink lg:rounded-xl"
                  >
                    <span className="tabular font-display text-xs font-bold text-green">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {section.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          {/* `max-w-3xl` is the reading measure: wider than this and a line runs
              past the point where an eye can find the next one. */}
          <div className="max-w-3xl min-w-0">
            {policy.sections.map((section) => (
              <section
                key={section.heading}
                id={sectionId(section.heading)}
                className="scroll-mt-24 border-t border-line pt-8 first:border-0 first:pt-0"
              >
                <h2 className="mb-4 font-display text-2xl font-extrabold tracking-tight">
                  {section.heading}
                </h2>
                {section.blocks.map((block, index) => (
                  <Block key={`${section.heading}-${index}`} block={block} />
                ))}
              </section>
            ))}
          </div>
        </div>
      </main>

      <SiteFooter flush />
    </div>
  );
}
