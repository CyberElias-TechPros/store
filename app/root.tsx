import { EnquiryBasketProvider } from "~/ui/components/EnquiryBasket";
import type { ReactNode } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import "@fontsource/alata/latin-400.css";
import "@fontsource-variable/bricolage-grotesque/index.css";
import "@fontsource-variable/instrument-sans/index.css";
import "./app.css";
import { withEmotionCache } from "@emotion/react";
import { CssBaseline, ThemeProvider } from "@mui/material";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteError,
} from "react-router";
import { Analytics } from "@vercel/analytics/react";
import { BRAND_NAME } from "~/lib/brand";
import { siteMeta } from "~/modules/seo/meta";
import { ErrorPage } from "~/ui/components/ErrorPage";
import { ToastProvider } from "~/ui/components/Toast";
import { VisitTracker } from "~/ui/page-visit";
import { theme } from "~/ui/theme";

/** `og:image` must be an absolute URL, and root meta has no loader by default,
 * so expose the origin here. Cheap: it runs once per document request, SSR-side. */
export const loader = ({ request }: LoaderFunctionArgs) => ({
  origin: new URL(request.url).origin,
});

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  ...siteMeta({ origin: loaderData?.origin ?? "" }),
  { title: `${BRAND_NAME} — Global Online Storefronts for WhatsApp Sellers` },
  {
    name: "description",
    content:
      "List once, sell continuously. A permanent, searchable online store for global WhatsApp merchants and local stores worldwide.",
  },
];

export const links = () => [
  // A favicon is a documented Google SERP feature and the first thing a
  // WhatsApp/Facebook link-preview scraper requests. Sizes are multiples of
  // 48px so the icon survives Google's favicon processing.
  { rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48" },
  // 16px gets the bag alone. The full lockup is unreadable at that size — the
  // wordmark collapses into a smear — so each size declares what suits it.
  { rel: "icon", type: "image/png", sizes: "16x16", href: "/icon-16.png" },
  { rel: "icon", type: "image/png", sizes: "32x32", href: "/icon-32.png" },
  { rel: "icon", type: "image/png", sizes: "48x48", href: "/favicon-48.png" },
  { rel: "icon", type: "image/png", sizes: "192x192", href: "/favicon-192.png" },
  { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
  { rel: "manifest", href: "/site.webmanifest" },
  // No logo preload here on purpose: React 19 hoists a <link rel="preload"> for
  // an <img> automatically once it renders, so this manual entry only ever
  // *duplicated* it. The page was carrying two identical preloads for the same
  // file — one from here and one hoisted from the header's <img>. Removing this
  // leaves exactly one, emitted by React at the right moment.
];

/**
 * Document shell. Emotion styles collected during SSR are injected into <head>
 * by entry.server.tsx (extractCritical); on the client emotion inserts via
 * useInsertionEffect as usual.
 *
 * This is the route module's `Layout` export rather than the default component
 * so that the `ErrorBoundary` below renders *inside* it. A root component that
 * owns `<html>` is replaced wholesale when it errors, and the 404 page used to
 * ship without a head — no stylesheet, no viewport meta — which on a phone is
 * an unstyled page laid out at 980px and zoomed out to fit.
 */
export const Layout = withEmotionCache(({ children }: { children: ReactNode }) => {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        {/* `viewport-fit=cover` lets the ink header and the bottom sheets paint
            under a notch instead of leaving a white band beside it; the safe-
            area insets are then honoured in app.css. */}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <script
          async
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9117572925263537"
          crossOrigin="anonymous"
        />
        <Meta />
        <Links />
      </head>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        {/* WCAG 2.4.1 bypass blocks: first focusable element jumps past the
            header straight to the page's primary content. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-5 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-paper"
        >
          Skip to content
        </a>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
        <ScrollRestoration />
        <Scripts />
        {__ON_VERCEL__ && <Analytics />}
      </body>
    </html>
  );
});

import { AppDownloadBanner } from "~/ui/components/AppDownloadBanner";

export default function App() {
  return (
    <EnquiryBasketProvider>
      <Outlet />
      <AppDownloadBanner />
      <VisitTracker />
    </EnquiryBasketProvider>
  );
}

/**
 * Root error boundary — every 404 and every unhandled throw lands here.
 *
 * Without it, react-router renders its own plain-text stack screen, which is the
 * worst possible page to show a shopper who followed a dead link. A route error
 * response (a thrown `new Response(..., { status: 404 })`) carries a real status
 * and message; anything else is a genuine failure and is reported as 500 without
 * leaking the stack to the visitor.
 */
export function ErrorBoundary() {
  const error = useRouteError();

  if (isRouteErrorResponse(error)) {
    // Our own loaders throw a plain sentence ("Product not found"). The router's
    // built-in 404s put "Error: No route matches URL ..." in the same field,
    // which is debugging output a shopper should never have to read.
    const data = typeof error.data === "string" ? error.data : "";
    const message = data && !data.startsWith("Error:") ? data : undefined;

    return <ErrorPage status={error.status} message={message} />;
  }

  const message = error instanceof Error ? error.message : undefined;
  console.error(error);
  return (
    <ErrorPage
      status={500}
      message={
        message
          ? `Something broke on our side (${message}). Nothing you did — try again shortly.`
          : undefined
      }
    />
  );
}
