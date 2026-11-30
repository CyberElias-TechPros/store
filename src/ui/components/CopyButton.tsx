import { Button } from "@mui/material";
import type { ButtonProps } from "@mui/material";
import { useToast } from "./Toast";

/** Copy-to-clipboard button with toast feedback (shareable store links). */
export function CopyButton({
  value,
  children,
  variant = "outlined",
}: {
  value: string;
  children: React.ReactNode;
  variant?: ButtonProps["variant"];
}) {
  const { show } = useToast();
  return (
    <Button
      variant={variant}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          show("Copied to clipboard");
        } catch {
          show("Could not copy — select and copy manually", "error");
        }
      }}
    >
      {children}
    </Button>
  );
}
