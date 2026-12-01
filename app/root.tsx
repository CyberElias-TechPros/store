import type { MetaFunction } from "react-router";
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
import { ErrorPage } from "~/ui/components/ErrorPage";
import { ToastProvider } from "~/ui/components/Toast";
import { theme } from "~/ui/theme";

export const meta: MetaFunction = () => [
  { title: "Store — permanent online shops for WhatsApp sellers" },
  // Browser chrome takes the ink colour; the reference design sets the same.
  { name: "theme-color", content: "#0a1f1a" },
  {
    name: "description",
    content:
      "List once, sell continuously. A permanent, searchable online store for WhatsApp vendors.",
  },
];

export const links = () => [];

/**
 * Root layout. Emotion styles collected during SSR are injected into <head>
 * by entry.server.tsx (extractCritical); on the client emotion inserts via
 * useInsertionEffect as usual.
 */
export const App = withEmotionCache(() => {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        </ThemeProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
});

export default App;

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
