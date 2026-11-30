import type { MetaFunction } from "react-router";
import { withEmotionCache } from "@emotion/react";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import { ToastProvider } from "~/ui/components/Toast";
import { theme } from "~/ui/theme";

export const meta: MetaFunction = () => [
  { title: "Store — permanent online shops for WhatsApp sellers" },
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
      <body>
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
