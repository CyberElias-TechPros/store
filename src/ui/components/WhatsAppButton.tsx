import { Button } from "@mui/material";
import type { ButtonProps } from "@mui/material";

/** The one green CTA in the product (plan §5: WhatsApp green is reserved). */
export const WHATSAPP_GREEN = "#25D366";

type Props = {
  href: string;
  children: React.ReactNode;
  size?: ButtonProps["size"];
  fullWidth?: boolean;
};

export function WhatsAppButton({ href, children, size = "large", fullWidth }: Props) {
  return (
    <Button
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      variant="contained"
      size={size}
      fullWidth={fullWidth}
      sx={{
        bgcolor: WHATSAPP_GREEN,
        color: "#fff",
        fontWeight: 700,
        "&:hover": { bgcolor: "#1fbe5a" },
        minHeight: 44, // tap target (Soueidan baseline)
      }}
    >
      {children}
    </Button>
  );
}
