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
 * Duplication is only safe if something checks it, so `scripts/launch-bash.sh`
 * §20 reads the `@theme` block out of `app/app.css` and fails the launch if any
 * hex below disagrees with its token.
 *
 * Market OS colour discipline (docs/design-system.md):
 *
 *   primary  `green` #0e6b4a — the brand and the trust colour. Contained buttons
 *            put white text on it: 6.52:1 on white, AA. `greenDeep` is the hover.
 *   chat     `wa` #25d366 — reserved for "this opens a WhatsApp chat". It is NOT
 *            a palette entry here on purpose: nothing in the dashboard starts a
 *            buyer conversation, so no MUI component should be able to reach for
 *            it. The one exception is the vendor's own store link, which uses it
 *            in `DashboardNav` as a deliberate echo of the storefront.
 *   warning  amber is a sticker colour, so MUI's `warning` uses `amberNote`
 *            (#8a5b12): white text on raw amber is 1.9:1, and warning text has
 *            to be read, not admired.
 *   error    `clayDeep` #a63a24 (6.46:1 on white); raw clay is graphics-only.
 */

const INK = "#0b241c";
const INK_2 = "#33584a";
const INK_MUTED = "#566d61";
const PAPER = "#f2efe6";
const LINE = "#ddd6c6";
const GREEN = "#0e6b4a";
const GREEN_DEEP = "#0b5c40";
const GREEN_SOFT = "#e2efe8";
const CLAY_DEEP = "#a63a24";
const CLAY_SOFT = "#f8ddd4";
const AMBER_NOTE = "#8a5b12";
const AMBER_SOFT = "#fdeccd";
/** `card` in app/app.css — the white a listing sits on, and the text colour MUI
 *  puts on the saturated palette entries (6.52:1 on green, 6.46:1 on clayDeep). */
const CARD = "#ffffff";
/** `text.disabled`. Deliberately below AA: WCAG 2.2 1.4.3 exempts inactive
 *  components, and a control that looks readable while it is disabled is a
 *  control that gets tapped and does nothing. It is a token, not a stray hex. */
const INK_DISABLED = "#8b9a92";
/** `wa` in app/app.css. Not a palette entry on purpose (see the header note):
 *  a named constant keeps the literal single-sourced for `inkPanel` without
 *  handing MUI's `color="wa"` to anyone. */
const WA = "#25d366";

/**
 * The dashboard's ink rail. MUI's palette has no inverse surface, so these are
 * exported rather than inlined in the route: `scripts/launch-bash.sh` §20
 * compares them with the `@theme` block in `app/app.css` and fails the launch if
 * the dashboard's chrome drifts from the storefront's.
 *
 * Contrast on ink #0b241c: paper 14.49:1, wa 8.25:1, paper/72 (#f4f1e8b8 →
 * #929c96 composited) 5.78:1, paper/60 (#f2efe699 → #7f8d86 composited) 5.03:1.
 */
export const inkPanel = {
  bg: INK,
  text: PAPER,
  textSoft: "#f2efe6b8",
  textFaint: "#f2efe699",
  hover: "#ffffff14",
  active: "#ffffff1f",
  chat: WA,
} as const;

const DISPLAY = '"Bricolage Grotesque Variable", "Instrument Sans Variable", sans-serif';
const BODY =
  '"Instrument Sans Variable", "Instrument Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: GREEN, dark: GREEN_DEEP, light: GREEN_SOFT, contrastText: CARD },
    secondary: { main: INK, contrastText: PAPER },
    success: { main: GREEN, light: GREEN_SOFT, contrastText: CARD },
    error: { main: CLAY_DEEP, light: CLAY_SOFT, contrastText: CARD },
    warning: { main: AMBER_NOTE, light: AMBER_SOFT, contrastText: CARD },
    info: { main: INK_2, contrastText: CARD },
    background: { default: PAPER, paper: CARD },
    text: { primary: INK, secondary: INK_MUTED, disabled: INK_DISABLED },
    divider: LINE,
  },
  typography: {
    fontFamily: BODY,
    // The display face carries every heading, exactly as it does on the
    // storefront; MUI's h-variants are the dashboard's headings. The large
    // variants step down on phones (`clamp` tracks the viewport between the
    // two sizes) — MUI's defaults are fixed pixels, and a 2.125rem h4 on a
    // 320px screen is four words to a line.
    h1: {
      fontFamily: DISPLAY,
      fontWeight: 800,
      letterSpacing: "-0.02em",
      fontSize: "clamp(2.25rem, 1.5rem + 3.5vw, 4rem)",
    },
    h2: {
      fontFamily: DISPLAY,
      fontWeight: 800,
      letterSpacing: "-0.02em",
      fontSize: "clamp(1.875rem, 1.3rem + 2.5vw, 3rem)",
    },
    h3: {
      fontFamily: DISPLAY,
      fontWeight: 800,
      letterSpacing: "-0.02em",
      fontSize: "clamp(1.625rem, 1.2rem + 1.8vw, 2.5rem)",
    },
    h4: {
      fontFamily: DISPLAY,
      fontWeight: 800,
      letterSpacing: "-0.02em",
      fontSize: "clamp(1.5rem, 1.2rem + 1.2vw, 2.125rem)",
    },
    h5: {
      fontFamily: DISPLAY,
      fontWeight: 700,
      letterSpacing: "-0.015em",
      fontSize: "clamp(1.25rem, 1.1rem + 0.6vw, 1.5rem)",
    },
    h6: { fontFamily: DISPLAY, fontWeight: 700, letterSpacing: "-0.015em" },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600, color: INK_2 },
    body2: { color: INK_2 },
    button: { textTransform: "none", fontWeight: 700 },
    caption: { color: INK_MUTED, fontWeight: 500 },
  },
  /* Market OS is a round system: cards less round than the pills and bubbles
     inside them, so the hierarchy reads at a glance. */
  shape: { borderRadius: 14 },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          textTransform: "none",
          fontWeight: 700,
          // Pills are the design's CTA shape; a dashboard full of rectangles
          // next to a storefront full of pills reads as two products.
          borderRadius: 999,
          paddingInline: 18,
        },
        sizeSmall: { paddingInline: 14 },
        contained: {
          // 44px minimum tap target. MUI 9 has no `containedPrimary` key — the
          // variant and the colour are separate classes — so the hover green is
          // scoped to the primary colour class. The hover is a darker solid, not
          // an opacity fade: a fading button looks disabled.
          minHeight: 44,
          "&.MuiButton-colorPrimary:hover": { backgroundColor: GREEN_DEEP },
        },
        outlined: {
          borderColor: LINE,
          "&:hover": { borderColor: GREEN, backgroundColor: GREEN_SOFT },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 700, borderRadius: 999 },
        colorPrimary: { backgroundColor: GREEN_SOFT, color: GREEN },
        colorSuccess: { backgroundColor: GREEN_SOFT, color: GREEN },
        colorError: { backgroundColor: CLAY_SOFT, color: CLAY_DEEP },
        colorWarning: { backgroundColor: AMBER_SOFT, color: AMBER_NOTE },
      },
    },
    MuiPaper: {
      styleOverrides: {
        outlined: { borderColor: LINE },
        root: { backgroundImage: "none" },
      },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: {
        root: {
          borderColor: LINE,
          borderRadius: 18,
          boxShadow: "0 1px 2px rgb(11 36 28 / 0.06), 0 8px 24px -12px rgb(11 36 28 / 0.18)",
        },
      },
    },
    /* The dashboard's tables are queues, not spreadsheets: a heavier head, and
       no vertical rules — the row is the unit of work. */
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: LINE },
        head: {
          backgroundColor: PAPER,
          color: INK_MUTED,
          fontSize: 12,
          fontWeight: 800,
          textTransform: "uppercase",
          letterSpacing: "0.07em",
        },
      },
    },
    MuiTextField: {
      defaultProps: { variant: "outlined" },
      styleOverrides: {
        root: { "& .MuiOutlinedInput-root": { borderRadius: 12 } },
      },
    },
    MuiLink: {
      styleOverrides: {
        root: {
          color: GREEN,
          fontWeight: 600,
          textUnderlineOffset: 3,
          "&:hover": { color: GREEN_DEEP },
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        // MUI 9 keys these by colour, not by variant: the soft background plus
        // its AA text pair is what makes a status readable rather than decorative.
        colorSuccess: { backgroundColor: GREEN_SOFT, color: GREEN },
        colorError: { backgroundColor: CLAY_SOFT, color: CLAY_DEEP },
        colorWarning: { backgroundColor: AMBER_SOFT, color: AMBER_NOTE },
        colorInfo: { backgroundColor: PAPER, color: INK_2 },
        icon: { color: "inherit" },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: { backgroundColor: INK, color: PAPER, fontWeight: 600 },
      },
    },
    /* Dialogs are sheets on a phone: nearly edge to edge, pinned to the bottom
       where a thumb is, with the actions stacked when they will not fit. The
       desktop geometry is untouched. */
    MuiDialog: {
      styleOverrides: {
        container: {
          "@media (max-width: 599.95px)": { alignItems: "flex-end" },
        },
        paper: {
          "@media (max-width: 599.95px)": {
            margin: 8,
            width: "calc(100% - 16px)",
            maxWidth: "calc(100% - 16px)",
            maxHeight: "calc(100dvh - 16px)",
            borderRadius: 24,
          },
        },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: {
          flexWrap: "wrap",
          gap: 8,
          padding: "12px 20px 16px",
          "& > :not(style) ~ :not(style)": { marginLeft: 0 },
        },
      },
    },
    /* Tabs are tapped with a thumb far more often than clicked: 44px tall,
       and in the sentence case the rest of the system uses. */
    MuiTab: {
      styleOverrides: {
        root: { textTransform: "none", fontWeight: 700, minHeight: 44 },
      },
    },
  },
});
