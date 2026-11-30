import { Box, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <Stack spacing={1.5} sx={{ py: 6, px: 2, alignItems: "center", textAlign: "center" }}>
      {icon ? (
        <Box sx={{ color: "text.disabled", fontSize: 40, lineHeight: 1 }} aria-hidden>
          {icon}
        </Box>
      ) : null}
      <Typography variant="h6">{title}</Typography>
      {description ? (
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
          {description}
        </Typography>
      ) : null}
      {action}
    </Stack>
  );
}
