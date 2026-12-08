import type { ReactNode } from "react";
import { Box, type SxProps, type Theme } from "@mui/material";

/** The working header for a seller task or an operator queue. */
export function WorkspacePanel({
  eyebrow,
  children,
  sx,
}: {
  eyebrow: string;
  children: ReactNode;
  sx?: SxProps<Theme>;
}) {
  return (
    <Box
      component="header"
      sx={[
        {
          minWidth: 0,
          p: { xs: 2, sm: 3 },
          border: "1px solid",
          borderColor: "divider",
          borderRadius: "12px",
          bgcolor: "primary.light",
          "& :is(h1, h2)": {
            fontFamily: 'Alata, "Instrument Sans Variable", sans-serif',
            fontSize: { xs: "1.65rem", sm: "2.15rem" },
            fontWeight: 400,
            lineHeight: 1.15,
            overflowWrap: "anywhere",
          },
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      <p className="mb-2 text-xs font-bold tracking-[0.14em] text-green uppercase">{eyebrow}</p>
      {children}
    </Box>
  );
}
