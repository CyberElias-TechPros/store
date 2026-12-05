import { COMPANY_NAME, COMPANY_RC, COMPANY_URL, MINISTRY_NAME } from "~/lib/brand";
import { LoveWorldFirstMark } from "./icons";

/**
 * The company line: who operates this site, and the ministry it belongs to.
 *
 * It appears on **every** page, which is the whole point — a trading name is not
 * a legal entity, and `RC 8413776` is the only text on the site that lets a
 * buyer, a regulator or a payment processor confirm that the website belongs to
 * a company that exists. Before this existed the company appeared only in the
 * terms page, which is a document people read *after* something has gone wrong.
 *
 * Deliberately small and quiet. The requirement was that it "blends in": this is
 * a footer, not a masthead, and a shopkeeper's storefront should never be
 * shouted over by the platform's ownership. So it renders at the smallest
 * legible size, in the tone's muted colour, with the ministry mark taken to
 * 14px — present, readable, and never the first thing the eye lands on.
 *
 * One row that wraps, rather than three stacked lines: on a desktop it reads as
 * a single sentence, and on a phone `flex-wrap` turns it into centred lines
 * without a media query or a layout shift.
 */
export function CompanyLine({
  /** `dark` = on the ink footer, `light` = on paper, `bare` = inherits colour. */
  tone = "dark",
  className = "",
}: {
  tone?: "dark" | "light" | "bare";
  className?: string;
}) {
  const muted =
    tone === "dark" ? "text-paper/60" : tone === "light" ? "text-ink-muted" : "text-current";
  const strong =
    tone === "dark" ? "text-paper/75" : tone === "light" ? "text-ink-2" : "text-current";

  return (
    <p
      className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[0.6875rem] leading-relaxed ${muted} ${className}`}
    >
      <span className="inline-flex items-center gap-1.5">
        <LoveWorldFirstMark className="size-3.5 shrink-0 opacity-80" />
        <span className={`font-semibold ${strong}`}>{MINISTRY_NAME}</span>
      </span>
      <span aria-hidden className="opacity-40">
        ·
      </span>
      <span>
        © {new Date().getFullYear()} {COMPANY_NAME} · {COMPANY_RC}
      </span>
      <span aria-hidden className="opacity-40">
        ·
      </span>
      <a
        href={COMPANY_URL}
        rel="noopener noreferrer"
        target="_blank"
        className={`font-semibold underline underline-offset-4 transition-colors hover:text-wa ${strong}`}
      >
        cea.ng
      </a>
    </p>
  );
}
