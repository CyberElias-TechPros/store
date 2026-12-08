import { Link as RouterLink } from "react-router";
import { ArrowLeftIcon, HomeIcon, SearchIcon } from "./icons";
import { Wordmark } from "./SiteHeader";

/**
 * Shared error/404 page.
 *
 * A dead end is the one page guaranteed to be seen by somebody who is annoyed:
 * they followed a link that no longer works, or a listing was hidden by a
 * moderator. So it states what happened in plain words and offers the two exits
 * that actually help — back, or search — rather than an error code and nothing
 * else.
 *
 * Deliberately free of loader data and server imports: this renders while the
 * rest of the app may be broken, so it cannot depend on the thing that broke.
 */
export function ErrorPage({
  status = 404,
  title,
  message,
}: {
  status?: number;
  title?: string;
  message?: string;
}) {
  const notFound = status === 404;

  return (
    <div className="market-color-mode flex min-h-dvh flex-col bg-paper text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-7xl items-center gap-2.5 px-4 py-3 sm:px-6">
          <RouterLink to="/" className="flex items-center gap-2.5">
            {/* The same lockup the header draws, not a second hand-rolled
                wordmark: the error page is exactly where a copied mark drifts
                first, because nobody reviews it. */}
            <Wordmark tone="system" />
          </RouterLink>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-16"
      >
        <div className="flex flex-col items-center rounded-card border border-line bg-card p-5 text-center sm:p-10">
          <span className="grid size-14 place-items-center rounded-2xl bg-green-soft text-green">
            <SearchIcon className="size-7" aria-hidden="true" />
          </span>

          <p className="tabular mt-6 font-display text-sm font-bold tracking-[0.14em] text-ink-muted uppercase">
            {status}
          </p>
          <h1 className="mt-2 font-market-display text-3xl font-normal tracking-tight text-ink sm:text-5xl">
            {title ?? (notFound ? "We couldn't find that page" : "Something went wrong")}
          </h1>
          <p className="mt-4 max-w-md leading-relaxed text-ink-muted">
            {message ??
              (notFound
                ? "The link may be old, or the listing was removed by its seller or by our moderation team."
                : "Try again in a moment.")}
          </p>

          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <RouterLink
              to="/"
              className="press inline-flex items-center gap-2 rounded-full bg-green px-5 py-3 text-sm font-semibold text-on-primary transition-colors hover:bg-green-deep"
            >
              <HomeIcon className="size-4" aria-hidden="true" />
              Back to the marketplace
            </RouterLink>
            <RouterLink
              to="/search"
              className="press inline-flex items-center gap-2 rounded-full border border-line bg-card px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink/30"
            >
              <SearchIcon className="size-4" />
              Search products
            </RouterLink>
          </div>

          <button
            type="button"
            onClick={() => window.history.back()}
            className="press mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted underline-offset-4 hover:text-ink hover:underline"
          >
            <ArrowLeftIcon className="size-3.5" />
            Or go back to where you were
          </button>
        </div>
      </main>
    </div>
  );
}
