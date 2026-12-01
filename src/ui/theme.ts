import { createTheme } from "@mui/material/styles";

/**
 * Design tokens for the MUI half of the app — the dashboard and admin console.
 *
 * These are the same colours and typefaces the Tailwind design system declares in
 * `app/app.css`, so a vendor moving from their public store page to their
 * dashboard does not feel like they changed products. The two files are the one
 * place where a token is written twice; that duplication is deliberate and the
 * reason both are short: a dashboard that pulls Tailwind's CSS variables into an
 * MUI theme at runtime would have to ship a mapping layer to save six hex values.
 *
 * WhatsApp green (#25d366) stays reserved for "this starts a conversation with a
 * seller" and is never the general brand primary — `wa-dark` is (docs §5).
 * Amended 2026-12-01 for WCAG 2.2 AA: contained buttons put white text on the
 * primary, and white-on-wa-deep is 3.9:1 (fails AA normal text); white-on-
 * wa-dark is 7.7:1. `wa-deep` remains for success states and graphics.
 */

const INK = "#0a1f1a";
const INK_SOFT = "#16352c";
const INK_MUTED = "#4c6b62";
const PAPER = "#f7f4ec";
const LINE = "#ddd6c4";
const WA_DEEP = "#128c7e";
const WA_DARK = "#075e54";
const CLAY = "#d94f36";
const AMBER = "#eda02c";

export const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: WA_DARK, dark: "#054a42", contrastText: "#ffffff" },
    secondary: { main: INK, contrastText: PAPER },
    success: { main: WA_DEEP },
    error: { main: CLAY },
    warning: { main: AMBER },
    background: { default: PAPER, paper: "#ffffff" },
    text: { primary: INK, secondary: INK_MUTED, disabled: "#8a9a94" },
    divider: LINE,
  },
  typography: {
    fontFamily:
      '"Instrument Sans Variable", "Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    // The display face carries every heading, exactly as it does on the
    // storefront; MUI's h-variants are the dashboard's headings.
    h1: {
      fontFamily: '"Bricolage Grotesque Variable", "Instrument Sans Variable", sans-serif',
      fontWeight: 800,
      letterSpacing: "-0.02em",
    },
    h2: {
      fontFamily: '"Bricolage Grotesque Variable", "Instrument Sans Variable", sans-serif',
      fontWeight: 800,
      letterSpacing: "-0.02em",
    },
    h3: {
      fontFamily: '"Bricolage Grotesque Variable", "Instrument Sans Variable", sans-serif',
      fontWeight: 800,
      letterSpacing: "-0.02em",
    },
    h4: {
      fontFamily: '"Bricolage Grotesque Variable", "Instrument Sans Variable", sans-serif',
      fontWeight: 800,
      letterSpacing: "-0.02em",
    },
    h5: {
      fontFamily: '"Bricolage Grotesque Variable", "Instrument Sans Variable", sans-serif',
      fontWeight: 700,
      letterSpacing: "-0.015em",
    },
    h6: {
      fontFamily: '"Bricolage Grotesque Variable", "Instrument Sans Variable", sans-serif',
      fontWeight: 700,
      letterSpacing: "-0.015em",
    },
    subtitle1: { fontWeight: 600 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  shape: { borderRadius: 12 },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          textTransform: "none",
          fontWeight: 600,
          // Pills are the design's CTA shape; a dashboard full of rectangles
          // next to a storefront full of pills reads as two products.
          borderRadius: 999,
          paddingInline: 18,
        },
        sizeSmall: { paddingInline: 14 },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 500, borderRadius: 999 },
      },
    },
    MuiPaper: {
      styleOverrides: {
        outlined: { borderColor: LINE },
      },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: {
        root: { borderColor: LINE, boxShadow: "0 1px 2px rgb(10 31 26 / 0.05)" },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: LINE },
      },
    },
    MuiTextField: {
      defaultProps: { variant: "outlined" },
    },
    MuiLink: {
      styleOverrides: {
        root: { color: INK_SOFT, fontWeight: 500, textUnderlineOffset: 3 },
      },
    },
  },
});
