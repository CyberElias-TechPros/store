import type { ReactNode } from "react";
import { Link } from "react-router";
import { CompanyLine } from "./CompanyLine";
import { Wordmark } from "./SiteHeader";

export const authAction =
  "press inline-flex min-h-11 w-full items-center justify-center rounded-full bg-green px-5 py-2.5 text-center text-sm font-bold text-on-primary hover:bg-green-deep disabled:opacity-50";

export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="market-color-mode flex min-h-dvh flex-col bg-paper px-4 text-ink sm:px-6">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto my-auto w-full max-w-md py-8 sm:py-12"
      >
        <Link reloadDocument to="/" className="mb-5 inline-flex rounded-lg" aria-label="Bizz home">
          <Wordmark tone="system" />
        </Link>
        <div className="overflow-hidden rounded-card border border-line bg-card">
          <header className="border-b border-line bg-green-soft px-5 py-5 sm:px-7">
            <p className="text-xs font-bold tracking-[0.14em] text-green uppercase">
              Your Bizz account
            </p>
            <h1 className="mt-2 font-market-display text-3xl font-normal tracking-tight">
              {title}
            </h1>
          </header>
          <div className="flex flex-col gap-4 p-5 text-sm leading-relaxed sm:p-7">{children}</div>
        </div>
      </main>
      <CompanyLine tone="light" className="pb-6" />
    </div>
  );
}
