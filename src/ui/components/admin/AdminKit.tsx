import type { ReactNode } from "react";
import { Box, Chip, Stack, Typography } from "@mui/material";
import { WorkspacePanel } from "../WorkspacePanel";

/**
 * The small pieces every admin page needs, in one place.
 *
 * These exist so the console looks like one product rather than six pages that
 * each invented their own table. Nothing here is clever: a heading, a KPI tile,
 * a status pill and a scrollable table wrapper. The value is that the *next*
 * admin page is written by composing, not by copying 40 lines of MUI props —
 * which is how consoles drift into looking like four different apps.
 */

/** A page heading with an optional lead paragraph and right-aligned actions. */
export function AdminPageHeader({
  title,
  lead,
  actions,
}: {
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <WorkspacePanel eyebrow="Administration">
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={2}
        sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between" }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
            {title}
          </Typography>
          {lead ? (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: "68ch" }}>
              {lead}
            </Typography>
          ) : null}
        </Box>
        {actions ? <Box sx={{ flexShrink: 0 }}>{actions}</Box> : null}
      </Stack>
    </WorkspacePanel>
  );
}

/** A single number with a caption, the console's unit of "is anything on fire". */
export function AdminKpi({
  label,
  value,
  hint,
  tone = "normal",
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  /** `alert` is for a number that means work is waiting, not just a total. */
  tone?: "normal" | "alert" | "good";
  href?: string;
}) {
  const color =
    tone === "alert" ? "warning.main" : tone === "good" ? "success.main" : "text.primary";
  return (
    <Box
      component={href ? "a" : "div"}
      {...(href ? { href } : {})}
      sx={{
        display: "block",
        p: 2,
        borderRadius: "12px",
        border: "1px solid",
        borderColor: tone === "alert" ? "warning.main" : "divider",
        bgcolor: "background.paper",
        color: "inherit",
        textDecoration: "none",
        ...(href ? { "&:hover": { borderColor: "primary.main" } } : {}),
      }}
    >
      <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
        {label}
      </Typography>
      <Typography variant="h5" sx={{ fontWeight: 800, color, lineHeight: 1.2 }}>
        {value}
      </Typography>
      {hint ? (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25 }}>
          {hint}
        </Typography>
      ) : null}
    </Box>
  );
}

const STATUS_TONE: Record<string, "default" | "success" | "warning" | "error" | "info"> = {
  // Stores
  published: "success",
  draft: "default",
  suspended: "error",
  // Products
  hidden: "error",
  // Users
  active: "success",
  // Reviews
  pending: "warning",
  rejected: "error",
  // Reports
  open: "warning",
  resolved: "success",
  dismissed: "default",
  // Payments
  succeeded: "success",
  failed: "error",
  // Appeals
  upheld: "default",
  overturned: "info",
};

/** A status pill with one shared vocabulary, so "suspended" is always the same red. */
export function AdminStatus({ status }: { status: string }) {
  return (
    <Chip
      size="small"
      label={status}
      color={STATUS_TONE[status] ?? "default"}
      variant={STATUS_TONE[status] ? "filled" : "outlined"}
      sx={{ textTransform: "capitalize", fontWeight: 600 }}
    />
  );
}

/**
 * Horizontal-scroll wrapper for a wide table.
 *
 * Every admin table has more columns than a phone has width, and a table that
 * squashes its columns is less readable than one that scrolls. The `tabIndex`
 * is there so a keyboard user can reach the scroll region — a scrollable element
 * with no focus target is unreachable without a mouse.
 */
export function AdminTableScroll({ children }: { children: ReactNode }) {
  return (
    <Box
      tabIndex={0}
      role="region"
      aria-label="Scrollable table"
      sx={{
        overflowX: "auto",
        border: "1px solid",
        borderColor: "divider",
        borderRadius: "12px",
        bgcolor: "background.paper",
        "& thead": { bgcolor: "primary.light" },
        "& tbody tr:not(:last-child)": { borderBottom: "1px solid", borderColor: "divider" },
        "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main" },
      }}
    >
      {children}
    </Box>
  );
}

/** The "nothing here" row, so a filtered-empty table still explains itself. */
export function AdminTableEmpty({ colSpan, message }: { colSpan: number; message: string }) {
  return (
    <tr>
      <td colSpan={colSpan} style={{ padding: "24px 16px", textAlign: "center" }}>
        <Typography variant="body2" color="text.secondary">
          {message}
        </Typography>
      </td>
    </tr>
  );
}
