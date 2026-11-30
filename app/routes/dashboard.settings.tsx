import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { eq } from "drizzle-orm";
import { redirect, useRevalidator, useRouteLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { requireDashboardUser } from "../guards";
import { stores } from "~/lib/db/schema";
import { listStoresForUser } from "~/modules/auth/session";
import { CopyButton } from "~/ui/components/CopyButton";
import { useToast } from "~/ui/components/Toast";

export const meta: MetaFunction = () => [{ title: "Store settings — Store" }];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const mine = await listStoresForUser(db, user.id);
  if (mine.length === 0) throw redirect("/dashboard/onboarding");
  const rows = await db.select().from(stores).where(eq(stores.id, mine[0].id)).limit(1);
  const store = rows[0];
  if (!store) throw redirect("/dashboard/onboarding");
  const origin = new URL(args.request.url).origin;
  return { store, origin };
}

type ApiBody = { success: boolean; error?: { message: string } };

export default function Settings() {
  const { store, origin } = useRouteLoaderData("routes/dashboard.settings") as {
    store: {
      id: string;
      slug: string;
      title: string;
      description: string | null;
      city: string | null;
      whatsappE164: string;
      logoKey: string | null;
    };
    origin: string;
  };
  const revalidator = useRevalidator();
  const { show } = useToast();

  const [title, setTitle] = useState(store.title);
  const [description, setDescription] = useState(store.description ?? "");
  const [city, setCity] = useState(store.city ?? "");
  const [whatsapp, setWhatsapp] = useState(store.whatsappE164.replace(/^\+/, ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const storeUrl = `${origin}/store/${store.slug}`;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const digits = whatsapp.replace(/[^\d]/g, "");
      const e164 = digits.startsWith("0") ? `+234${digits.slice(1)}` : `+${digits}`;
      const res = await fetch(`/api/v1/stores/${store.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          city: city.trim() || null,
          whatsappE164: e164,
        }),
      });
      const body = (await res.json()) as ApiBody;
      if (!body.success) {
        setError(body.error?.message ?? "Could not save.");
        return;
      }
      show("Settings saved");
      revalidator.revalidate();
    } catch {
      setError("Network error — try again.");
    } finally {
      setSaving(false);
    }
  }

  async function uploadLogo(file: File) {
    if (file.size > 2 * 1024 * 1024) {
      show("Logo must be 2 MB or smaller", "error");
      return;
    }
    const form = new FormData();
    form.append("file", file);
    form.append("scope", "logos");
    const res = await fetch("/api/v1/media/uploads", { method: "POST", body: form });
    const body = (await res.json()) as
      { success: true; data: { key: string } } | { success: false; error: { message: string } };
    if (!body.success) {
      show(body.error.message ?? "Upload failed", "error");
      return;
    }
    const patchRes = await fetch(`/api/v1/stores/${store.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ logoKey: body.data.key }),
    });
    const patchBody = (await patchRes.json()) as ApiBody;
    if (!patchBody.success) {
      show("Logo upload failed", "error");
      return;
    }
    show("Logo updated");
    revalidator.revalidate();
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 800 }}>
          Store settings
        </Typography>
        <Typography variant="body2" color="text.secondary">
          What buyers see on your storefront and WhatsApp enquiries.
        </Typography>
      </Box>

      <Card variant="outlined">
        <CardContent>
          <Stack spacing={2.5}>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <TextField
              label="Business name"
              fullWidth
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <TextField
              label="About your store"
              fullWidth
              multiline
              minRows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              helperText="What you sell, delivery areas, opening hours"
            />
            <TextField
              label="City"
              fullWidth
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
            <TextField
              label="WhatsApp number"
              fullWidth
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              helperText="Digits only, local format (0…) or international (+…)"
            />
            <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
              {store.logoKey ? (
                <Box
                  component="img"
                  src={`/media/${store.logoKey}`}
                  alt="Store logo"
                  sx={{ width: 56, height: 56, borderRadius: 2, objectFit: "cover" }}
                />
              ) : null}
              <Button variant="outlined" component="label">
                {store.logoKey ? "Change logo" : "Upload logo"}
                <input
                  hidden
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadLogo(file);
                    e.target.value = "";
                  }}
                />
              </Button>
            </Stack>
            <Box sx={{ textAlign: "right" }}>
              <Button
                variant="contained"
                size="large"
                disabled={saving || title.trim().length < 2}
                onClick={save}
                startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
              >
                {saving ? "Saving…" : "Save settings"}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>

      <Card variant="outlined">
        <CardContent>
          <Typography variant="subtitle2" color="text.secondary" gutterBottom>
            Share your store
          </Typography>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={3}
            sx={{ alignItems: { sm: "center" } }}
          >
            <Box sx={{ bgcolor: "grey.100", p: 1.5, borderRadius: 2, display: "inline-block" }}>
              <QRCodeSVG value={storeUrl} size={132} marginSize={1} />
            </Box>
            <Stack spacing={1.5} sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography
                variant="body1"
                sx={{
                  fontFamily: "monospace",
                  bgcolor: "grey.100",
                  px: 1.5,
                  py: 0.75,
                  borderRadius: 1,
                  wordBreak: "break-all",
                }}
              >
                {storeUrl}
              </Typography>
              <Stack direction="row" spacing={1}>
                <CopyButton value={storeUrl}>Copy link</CopyButton>
                <CopyButton value={`Shop with me: ${storeUrl}`}>Copy for Status</CopyButton>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                Print the QR code on packaging and business cards.
              </Typography>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
