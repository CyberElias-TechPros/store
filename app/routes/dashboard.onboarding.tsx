import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  MenuItem,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { redirect, useLoaderData, useNavigate } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";
import { slugify } from "~/lib/domain/slug";
import { useToast } from "~/ui/components/Toast";

export const meta: MetaFunction = () => [
  { title: `Open your store — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const user = await getUserForSession(db, token);
  if (!user) return redirect("/login");
  const stores = await listStoresForUser(db, user.id);
  if (stores.length > 0) return redirect("/dashboard");
  return { userId: user.id };
}

type ApiBody<T> =
  { success: true; data: T } | { success: false; error: { code: string; message: string } };

type Category = { id: string; slug: string; name: string };

const STEPS = ["Business", "Contact & link"];

async function postJson<T>(url: string, payload: unknown): Promise<ApiBody<T>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as ApiBody<T>;
}

export default function Onboarding() {
  useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const { show } = useToast();

  const [step, setStep] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);

  const [businessName, setBusinessName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [city, setCity] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const [slugState, setSlugState] = useState<"idle" | "checking" | "ok" | "taken" | "invalid">(
    "idle",
  );
  const [slugSuggestion, setSlugSuggestion] = useState<string | null>(null);
  const [logoKey, setLogoKey] = useState<string | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Slug derives from the business name until the vendor edits it (render-time
  // derivation — no effect needed).
  const slug = customSlug ?? slugify(businessName);

  // Load categories once.
  useEffect(() => {
    fetch("/api/v1/categories")
      .then((r) => r.json() as Promise<ApiBody<{ categories: Category[] }>>)
      .then((body) => {
        if (body.success) setCategories(body.data.categories);
      })
      .catch(() => {});
  }, []);

  // Debounced slug availability check (only for vendor-edited slugs).
  useEffect(() => {
    if (customSlug === null || slug.length < 3) return;
    const timer = setTimeout(async () => {
      try {
        const body = await postJson<{ available: boolean; suggestion: string | null }>(
          "/api/v1/stores/check-slug",
          { slug },
        );
        if (body.success && body.data.available) {
          setSlugState("ok");
          setSlugSuggestion(null);
        } else if (body.success) {
          setSlugState("taken");
          setSlugSuggestion(body.data.suggestion);
        } else {
          setSlugState("invalid");
        }
      } catch {
        setSlugState("idle");
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [slug, customSlug]);

  const whatsappE164 = useMemo(() => {
    const digits = whatsapp.replace(/[^\d]/g, "");
    return digits.startsWith("0") ? `+234${digits.slice(1)}` : `+${digits}`;
  }, [whatsapp]);

  const whatsappValid = /^\+[1-9]\d{7,14}$/.test(whatsappE164);
  const step0Valid = businessName.trim().length >= 2 && categoryId !== "";
  const step1Valid =
    city.trim().length >= 2 &&
    whatsappValid &&
    slug.length >= 3 &&
    slugState !== "taken" &&
    slugState !== "invalid";

  async function uploadLogo(file: File) {
    if (file.size > 2 * 1024 * 1024) {
      show("Logo must be 2 MB or smaller", "error");
      return;
    }
    const form = new FormData();
    form.append("file", file);
    form.append("scope", "logos");
    try {
      const res = await fetch("/api/v1/media/uploads", { method: "POST", body: form });
      const body = (await res.json()) as ApiBody<{ key: string }>;
      if (!body.success) {
        show(body.error.message ?? "Upload failed", "error");
        return;
      }
      setLogoKey(body.data.key);
      setLogoPreview(URL.createObjectURL(file));
    } catch {
      show("Upload failed — check your connection", "error");
    }
  }

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const body = await postJson<{ store: { id: string; slug: string } }>("/api/v1/stores", {
        businessName: businessName.trim(),
        slug,
        city: city.trim(),
        whatsappE164,
        categoryId,
        ...(logoKey ? { logoKey } : {}),
      });
      if (!body.success) {
        setError(body.error.message ?? "Could not create your store.");
        return;
      }
      show("Your store is live!");
      navigate("/dashboard", { replace: true });
    } catch {
      setError("Network error — try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 800 }}>
          Open your store
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          A permanent link for your WhatsApp bio — free forever on the starter plan.
        </Typography>
      </Box>

      <Stepper activeStep={step} alternativeLabel>
        {STEPS.map((label) => (
          <Step key={label}>
            <StepLabel>{label}</StepLabel>
          </Step>
        ))}
      </Stepper>

      <Card variant="outlined">
        <CardContent>
          {error ? (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          ) : null}

          {step === 0 ? (
            <Stack spacing={2.5}>
              <TextField
                label="Business name"
                required
                fullWidth
                autoFocus
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                helperText="e.g. Mary Fashion Store"
              />
              <TextField
                label="Category"
                required
                fullWidth
                select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <MenuItem value="">
                  <em>Select a category</em>
                </MenuItem>
                {categories.map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.name}
                  </MenuItem>
                ))}
              </TextField>
              <Box sx={{ textAlign: "right" }}>
                <Button
                  variant="contained"
                  size="large"
                  disabled={!step0Valid}
                  onClick={() => setStep(1)}
                >
                  Continue
                </Button>
              </Box>
            </Stack>
          ) : (
            <Stack spacing={2.5}>
              <TextField
                label="City"
                required
                fullWidth
                value={city}
                onChange={(e) => setCity(e.target.value)}
                helperText="e.g. Port Harcourt"
              />
              <TextField
                label="WhatsApp number"
                required
                fullWidth
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="8012345678"
                helperText={
                  whatsappValid
                    ? `Will be saved as ${whatsappE164}`
                    : "Nigerian numbers may start with 0 — we convert to international format"
                }
                error={whatsapp.length > 0 && !whatsappValid}
              />
              <TextField
                label="Store link"
                required
                fullWidth
                value={slug}
                onChange={(e) => {
                  const next = slugify(e.target.value);
                  setCustomSlug(next);
                  setSlugState(next.length >= 3 ? "checking" : "idle");
                  setSlugSuggestion(null);
                }}
                helperText={
                  slugState === "taken" && slugSuggestion
                    ? `Taken — try ${slugSuggestion}`
                    : slugState === "ok"
                      ? `store.com/store/${slug} is available`
                      : "Lowercase letters, numbers and hyphens"
                }
                error={slugState === "taken" || slugState === "invalid"}
                slotProps={{
                  input: {
                    startAdornment: (
                      <Typography component="span" color="text.secondary" sx={{ mr: 0.5 }}>
                        /store/
                      </Typography>
                    ),
                  },
                }}
              />

              <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
                {logoPreview ? (
                  <Box
                    component="img"
                    src={logoPreview}
                    alt="Store logo preview"
                    sx={{ width: 56, height: 56, borderRadius: 2, objectFit: "cover" }}
                  />
                ) : null}
                <Button variant="outlined" component="label">
                  {logoPreview ? "Change logo" : "Upload logo (optional)"}
                  <input
                    hidden
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void uploadLogo(file);
                    }}
                  />
                </Button>
              </Stack>

              <Stack direction="row" spacing={1.5} sx={{ justifyContent: "flex-end" }}>
                <Button variant="text" onClick={() => setStep(0)} disabled={submitting}>
                  Back
                </Button>
                <Button
                  variant="contained"
                  size="large"
                  disabled={!step1Valid || submitting}
                  onClick={submit}
                  startIcon={
                    submitting ? <CircularProgress size={16} color="inherit" /> : undefined
                  }
                >
                  {submitting ? "Creating…" : "Create my store"}
                </Button>
              </Stack>
            </Stack>
          )}
        </CardContent>
      </Card>
    </Stack>
  );
}
