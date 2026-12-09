import type { MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { SiteHeader } from "~/ui/components/SiteHeader";

export const meta: MetaFunction = () => [
  { title: `Download the ${BRAND_NAME} Android App` },
  {
    name: "description",
    content: `Get the official ${BRAND_NAME} Android app for Samsung Galaxy Store and Google Play. Manage your WhatsApp shop on the go.`,
  },
];

export default function DownloadPage() {
  return (
    <div className="market-shell flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto max-w-4xl flex-1 px-4 py-12 text-ink sm:px-6 sm:py-16">
        <div className="rounded-card border border-line bg-card p-6 shadow-card sm:p-10">
          <div className="flex flex-col items-center text-center">
            <span className="grid size-16 place-items-center rounded-3xl bg-green-soft text-green shadow-card">
              <svg className="size-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"
                />
              </svg>
            </span>
            <h1 className="mt-5 font-market-display text-3xl font-normal sm:text-4xl">
              Get the {BRAND_NAME} Android App
            </h1>
            <p className="mt-3 max-w-lg text-base leading-relaxed text-ink-2">
              Manage your permanent online shop, receive instant push notifications for enquiries,
              and chat with buyers faster.
            </p>

            <div className="mt-8 flex flex-col w-full max-w-xs gap-3">
              <a
                href="/download/bizz-samsung.apk"
                className="press inline-flex items-center justify-center gap-2 rounded-full bg-wa px-6 py-4 text-base font-bold text-wa-ink shadow-card transition-colors hover:opacity-95"
              >
                <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                  />
                </svg>
                Download Samsung App (APK)
              </a>
              <a
                href="https://galaxystore.samsung.com/detail/ng.name.bizz"
                target="_blank"
                rel="noopener noreferrer"
                className="press inline-flex items-center justify-center gap-2 rounded-full border border-line bg-paper px-6 py-3.5 text-sm font-semibold text-ink transition-colors hover:border-ink/30"
              >
                View on Samsung Galaxy Store
              </a>
            </div>

            <div className="mt-10 border-t border-line pt-8 text-left w-full max-w-xl">
              <h2 className="font-display text-lg font-bold">App Features</h2>
              <ul className="mt-3 space-y-2 text-sm text-ink-2">
                <li>
                  ✨ <strong>Instant Push Notifications</strong>: Never miss a buyer enquiry with
                  real-time FCM alerts.
                </li>
                <li>
                  🔒 <strong>Biometric Dashboard Lock</strong>: Secure your store with
                  fingerprint/face unlock.
                </li>
                <li>
                  📱 <strong>Home Screen Widget</strong>: Glanceable store status and live quick
                  stats.
                </li>
                <li>
                  🌍 <strong>Multi-Currency Support</strong>: Price and trade in your preferred
                  global currency.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
