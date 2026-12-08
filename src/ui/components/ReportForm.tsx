import { FlagIcon } from "./icons";

export type ReportReasonOption = { value: string; label: string };

/**
 * The abuse intake form, shared by the listing and the store report routes.
 *
 * A plain document POST on purpose: the person reporting a dangerous listing is
 * often in a hurry, possibly on a borrowed phone, and may have JavaScript
 * switched off — a form that needs a bundle to work is a form that silently
 * fails for exactly the reporter you most need. Reasons come from the moderation
 * service, so the choices offered here are the choices the queue can act on.
 */
export function ReportForm({
  reasons,
  targetName,
  targetLine,
  cancelHref,
  notePlaceholder,
}: {
  reasons: ReportReasonOption[];
  targetName: string;
  /** Second line under the name: the selling store for a listing, the city for a store. */
  targetLine?: string | null;
  cancelHref: string;
  notePlaceholder: string;
}) {
  return (
    <div className="mt-6 rounded-card border border-line bg-card p-4 sm:p-6">
      <p className="rounded-card bg-paper px-4 py-3 text-sm">
        <strong className="font-semibold text-ink">{targetName}</strong>
        {targetLine ? <span className="text-ink-muted"> · {targetLine}</span> : null}
      </p>

      <form method="post" className="mt-5">
        <fieldset>
          <legend className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
            What is wrong with it?
          </legend>
          <div className="mt-3 space-y-2">
            {reasons.map((r) => (
              <label
                key={r.value}
                className="flex cursor-pointer items-center gap-3 rounded-card border border-line bg-paper px-4 py-3 text-sm transition-colors has-checked:border-green has-checked:bg-green-soft"
              >
                <input
                  type="radio"
                  name="reason"
                  value={r.value}
                  required
                  className="size-4 accent-green-deep"
                />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-5">
          <label
            htmlFor="note"
            className="mb-1.5 block text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase"
          >
            Anything we should know? (optional)
          </label>
          <textarea
            id="note"
            name="note"
            rows={3}
            maxLength={1000}
            placeholder={notePlaceholder}
            className="w-full rounded-card border border-line bg-paper px-4 py-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-muted focus:border-green focus-visible:outline-2"
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="press inline-flex min-h-11 items-center gap-2 rounded-full bg-clay-deep px-5 py-3 text-sm font-bold text-paper transition-opacity hover:opacity-90"
          >
            <FlagIcon className="size-4" />
            Send report
          </button>
          <a
            href={cancelHref}
            className="press rounded-full px-4 py-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            Cancel
          </a>
        </div>
      </form>
    </div>
  );
}
