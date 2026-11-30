import { createTheme } from "@mui/material/styles";

/**
 * Design tokens (docs/implementation-plan.md §5).
 * Light theme by default; WhatsApp green (#25D366) is reserved exclusively
 * for WhatsApp CTAs — never used as the general brand primary.
 */
export const theme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: "#4f46e5", // indigo — brand accent
    },
    background: {
      default: "#fafafa",
    },
  },
  typography: {
    fontFamily:
      '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    h2: { fontWeight: 800 },
    h6: { fontWeight: 600 },
  },
  shape: {
    borderRadius: 10,
  },
  components: {
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          textTransform: "none",
          fontWeight: 600,
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 500,
        },
      },
    },
  },
});
