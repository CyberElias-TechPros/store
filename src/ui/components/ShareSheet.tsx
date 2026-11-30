import {
  Box,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Typography,
} from "@mui/material";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { CopyButton } from "./CopyButton";

type Props = {
  /** Absolute URL being shared. */
  url: string;
  /** Prefilled WhatsApp Status caption. */
  statusText: string;
  title: string;
  /** Text handed to the native share sheet. */
  shareText?: string;
};

/**
 * Store/product share sheet (plan M3): native share where available,
 * copy link, copy a prefilled Status caption, and a printable QR code.
 */
export function ShareSheet({ url, statusText, title, shareText }: Props) {
  const [open, setOpen] = useState(false);

  async function nativeShare() {
    const nav = typeof navigator !== "undefined" ? navigator : null;
    if (nav?.share) {
      try {
        await nav.share({ title, text: shareText ?? statusText, url });
        return;
      } catch {
        // dismissed — fall through to the sheet
      }
    }
    setOpen(true);
  }

  return (
    <>
      <Button variant="outlined" onClick={() => void nativeShare()}>
        Share
      </Button>

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 700, pr: 6 }}>
          Share {title}
          <IconButton
            aria-label="Close"
            onClick={() => setOpen(false)}
            sx={{ position: "absolute", right: 8, top: 8 }}
          >
            ✕
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5}>
            <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
              <Box sx={{ bgcolor: "grey.100", p: 1.25, borderRadius: 2, lineHeight: 0 }}>
                <QRCodeSVG value={url} size={112} marginSize={1} />
              </Box>
              <Typography variant="body2" color="text.secondary">
                Print this on packaging, receipts or a shop card — buyers land straight on your
                store.
              </Typography>
            </Stack>

            <Box
              sx={{
                fontFamily: "monospace",
                fontSize: 13,
                bgcolor: "grey.100",
                px: 1.5,
                py: 1,
                borderRadius: 1,
                wordBreak: "break-all",
              }}
            >
              {url}
            </Box>

            <Stack spacing={1}>
              <CopyButton value={url} variant="contained">
                Copy link
              </CopyButton>
              <CopyButton value={statusText}>Copy for WhatsApp Status</CopyButton>
            </Stack>

            <Typography variant="caption" color="text.secondary">
              The Status caption is ready to paste — link included.
            </Typography>
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}
