import {
  Alert,
  Box,
  Button,
  Card,
  Checkbox,
  CardContent,
  Chip,
  CircularProgress,
  FormControlLabel,
  Grid,
  ListSubheader,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { Link as RouterLink, redirect, useLoaderData, useNavigate } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { listCategoryOptions } from "~/modules/categories/service";
import { groupCategories } from "~/modules/listings/kinds";
import { COUNTRIES } from "~/lib/location/countries";
import { toWhatsAppE164 } from "~/lib/location/phone";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { getUserForSession, listStoresForUser, parseSessionCookie } from "~/modules/auth/session";
import { slugify } from "~/lib/domain/slug";
import {
  buildStatusText,
  buildStoreWhatsAppMessage,
  normalizeWhatsAppNumber,
} from "~/modules/enquiries/message";
import { listCities } from "~/modules/storefront/service";
import { inkPanel } from "~/ui/theme";
import { useToast } from "~/ui/components/Toast";
import { LOGO_FILE_ACCEPT } from "~/ui/components/accept";

export const meta: MetaFunction = () => [
  { title: `Open your store — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * First run: turn a signed-in person into a merchant.
 *
 * The shape of this screen is the onboarding argument (onboarding-cro: time to
 * value is everything, one goal per session). The goal is stated in the header —
 * a live store link you can put in your Status tonight — and the right-hand
 * column renders that link, the shop card it opens and the exact message a buyer
 * will send, *while the vendor is still typing*. Showing the aha before the work
 * is finished is what makes a two-field form feel like opening a shop rather
 * than filling in a database row.
 *
 * The preview is built by the same functions the storefront uses
 * (`buildStoreWhatsAppMessage`, `buildStatusText`), so it cannot drift into
 * promising a message the product does not send.
 *
 * Two steps, not three: identity and contact are the store, and the first
 * product is a separate screen with its own buyer's-eye preview
 * (`/dashboard/products/new`). Adding a third step here would put two forms on
 * one goal (signup-flow-cro: one friction item per screen).
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const user = await getUserForSession(db, token);
  if (!user) return redirect("/login");
  const stores = await listStoresForUser(db, user.id);
  if (stores.length > 0) return redirect("/dashboard");
  // Suggestions, not a whitelist: a vendor in a city nobody sells in yet has to
  // be able to type it, and that city page is created by their store existing.
  const categoryRows = await listCategoryOptions(db);
  return {
    userId: user.id,
    cities: (await listCities(db)).map((c) => c.city),
    categories: categoryRows,
  };
}

type ApiBody<T> =
  { success: true; data: T } | { success: false; error: { code: string; message: string } };

type Category = {
  id: string;
  slug: string;
  name: string;
  kind?: string | null;
  groupSlug?: string | null;
  groupName?: string | null;
};

const STEPS = [
  { label: "Your business", hint: "the name buyers see in every chat" },
  { label: "Where your chats land", hint: "the number, the city and your address" },
] as const;

async function postJson<T>(url: string, payload: unknown): Promise<ApiBody<T>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as ApiBody<T>;
}

export default function Onboarding() {
  const { cities, categories: initialCategories } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const { show } = useToast();

  const [step, setStep] = useState(0);
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const groupedCategories = useMemo(() => groupCategories(categories), [categories]);

  const [businessName, setBusinessName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [country, setCountry] = useState("NG");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const [slugState, setSlugState] = useState<"idle" | "checking" | "ok" | "taken" | "invalid">(
    "idle",
  );
  const [slugSuggestion, setSlugSuggestion] = useState<string | null>(null);
  const [logoKey, setLogoKey] = useState<string | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deliveryTerms, setDeliveryTerms] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  // Clickwrap: the store cannot be created until this is ticked, and the API
  // refuses too — a client-side gate alone is a suggestion.
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Slug derives from the business name until the vendor edits it (render-time
  // derivation — no effect needed).
  const slug = customSlug ?? slugify(businessName);
  const storeUrl = `https://${BRAND_DOMAIN}/store/${slug}`;

  useEffect(() => {
    fetch("/api/v1/categories")
      .then((r) => r.json() as Promise<ApiBody<{ categories: Category[] }>>)
      .then((body) => {
        if (body.success) setCategories(body.data.categories);
      })
      .catch(() => {});
  }, []);

  // Debounced availability check, only once the vendor has taken the slug into
  // their own hands: a derived slug is checked when it is submitted.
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

  // The same conversion the settings page uses, so the number saved here is
  // the number a buyer's chat opens. National numbers — with or without the
  // trunk 0 — take the dial code of the country chosen above.
  const whatsappE164 = useMemo(() => toWhatsAppE164(whatsapp, country), [whatsapp, country]);
  const whatsappValid =
    whatsappE164 !== "" &&
    normalizeWhatsAppNumber(whatsappE164) !== null &&
    /^\+[1-9]\d{7,14}$/.test(whatsappE164);

  const step0Valid = businessName.trim().length >= 2 && categoryId !== "";
  const step1Valid =
    city.trim().length >= 2 &&
    whatsappValid &&
    slug.length >= 3 &&
    slugState !== "taken" &&
    slugState !== "invalid";

  // The preview's copy: real functions, real domain, the name they typed.
  const previewName = businessName.trim() || "Your shop name";
  const previewMessage = buildStoreWhatsAppMessage({
    storeTitle: previewName,
    storeUrl,
  });
  const previewStatus = buildStatusText({ storeTitle: previewName, storeUrl });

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
        country,
        state: state.trim() || undefined,
        city: city.trim(),
        address: address.trim() || undefined,
        postalCode: postalCode.trim() || undefined,
        whatsappE164,
        categoryId,
        ...(logoKey ? { logoKey } : {}),
        rulesAccepted,
        ...(deliveryTerms.trim() ? { deliveryTerms: deliveryTerms.trim() } : {}),
        ...(paymentTerms.trim() ? { paymentTerms: paymentTerms.trim() } : {}),
      });
      if (!body.success) {
        setError(body.error.message ?? "Could not create your store.");
        return;
      }
      show("Your store is live — next, add the first item");
      // Straight to the first product, not to an overview of an empty shop: the
      // store is not worth anything to the vendor until there is something on
      // the shelf to share (onboarding-cro: reach the aha moment).
      navigate("/dashboard/products/new", { replace: true });
    } catch {
      setError("Network error — try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Box>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Set up my store
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          One goal: a live link you can put in your Status tonight. Two steps, nothing to pay, no
          card details — free during launch.
        </Typography>
      </Box>

      {/* Progress in words. A stepper widget with two dots asks the vendor to
          interpret a diagram; "Step 1 of 2" and the name of the step do not. */}
      <Box sx={{ mb: 3 }}>
        <Stack
          direction="row"
          spacing={1.5}
          sx={{ alignItems: "center", mb: 1, flexWrap: "wrap", rowGap: 0.5 }}
        >
          <Chip
            size="small"
            color="primary"
            label={`Step ${step + 1} of ${STEPS.length}`}
            sx={{ fontWeight: 800 }}
          />
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {STEPS[step].label}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            — {STEPS[step].hint}
          </Typography>
        </Stack>
        <Box
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={step + 1}
          aria-label="Setup progress"
          sx={{
            height: 6,
            borderRadius: 999,
            bgcolor: "action.hover",
            overflow: "hidden",
          }}
        >
          <Box
            sx={{
              height: "100%",
              width: `${((step + 1) / STEPS.length) * 100}%`,
              borderRadius: 999,
              bgcolor: "primary.main",
              transition: "width 220ms cubic-bezier(.22,1,.36,1)",
            }}
          />
        </Box>
      </Box>

      <Grid container spacing={3} sx={{ alignItems: "flex-start" }}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Card variant="outlined" sx={{ borderRadius: "18px" }}>
            <CardContent sx={{ p: 3 }}>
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
                    slotProps={{ inputLabel: { shrink: true } }}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    helperText="This is the name buyers see in the chat message, and the one on your shop card. You can change it later; the link follows you."
                  />
                  <TextField
                    label="What do you sell or offer?"
                    required
                    fullWidth
                    select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    helperText="Goods, a vehicle, property, a service or a job — one category now; every listing picks its own."
                    slotProps={{
                      select: {
                        MenuProps: {
                          slotProps: {
                            paper: {
                              style: { maxHeight: 320 },
                            },
                          },
                        },
                      },
                    }}
                  >
                    <MenuItem value="">
                      <em>Select a category</em>
                    </MenuItem>
                    {groupedCategories.flatMap(({ group, categories: members }) => [
                      <ListSubheader
                        key={`group-${group.slug}`}
                        sx={{
                          fontWeight: 800,
                          letterSpacing: "0.06em",
                          textTransform: "uppercase",
                        }}
                      >
                        {group.name}
                      </ListSubheader>,
                      ...members.map((c) => (
                        <MenuItem key={c.id} value={c.id}>
                          {c.name}
                        </MenuItem>
                      )),
                    ])}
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
                    select
                    label="Country"
                    required
                    fullWidth
                    value={country}
                    onChange={(e) => {
                      setCountry(e.target.value);
                      setState("");
                    }}
                  >
                    {COUNTRIES.map((c) => (
                      <MenuItem key={c.code} value={c.code}>
                        {c.flag} {c.name} ({c.currency})
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    label="State / Province"
                    fullWidth
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    placeholder="e.g. Lagos, California, Greater London"
                  />
                  <TextField
                    label="City"
                    required
                    fullWidth
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Lagos"
                    helperText="Shoppers filter by city. Type your own if it is not listed — your store creates that city page."
                    slotProps={{
                      htmlInput: { list: "onboarding-cities" },
                    }}
                  />
                  <datalist id="onboarding-cities">
                    {cities.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <TextField
                    label="Street Address (optional)"
                    fullWidth
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="15 Commerce Street"
                  />
                  <TextField
                    label="Postal Code (optional)"
                    fullWidth
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="100001"
                  />
                  <TextField
                    label="WhatsApp number"
                    required
                    fullWidth
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="08012345678"
                    helperText={
                      whatsappValid
                        ? `Buyers' chats will open ${whatsappE164} with the item and price already typed.`
                        : "Your local number (08012345678) or international (+2348012345678)."
                    }
                    error={whatsapp.length > 0 && !whatsappValid}
                  />
                  <TextField
                    label="Your store address"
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
                          ? `${BRAND_DOMAIN}/store/${slug} is available`
                          : "Lowercase letters, numbers and hyphens. This is the link for your bio."
                    }
                    error={slugState === "taken" || slugState === "invalid"}
                    slotProps={{
                      input: {
                        startAdornment: (
                          <Typography
                            component="span"
                            color="text.secondary"
                            sx={{
                              mr: 0.5,
                              whiteSpace: "nowrap",
                              // Inside the field from `sm`; on a phone the
                              // prefix would leave ~90px to type in, so the
                              // helper text carries the full address instead.
                              display: { xs: "none", sm: "inline" },
                            }}
                          >
                            {BRAND_DOMAIN}/store/
                          </Typography>
                        ),
                      },
                    }}
                  />

                  {/* The store's own trade terms, offered at the moment the
                      merchant is thinking about how they sell. Optional: an
                      empty field renders nothing on the store page. */}
                  <TextField
                    label="How you deliver (optional)"
                    fullWidth
                    multiline
                    minRows={2}
                    value={deliveryTerms}
                    onChange={(e) => setDeliveryTerms(e.target.value)}
                    placeholder="e.g. Same-day within Lagos by bike, ₦2,000; nationwide in 2–4 days."
                    helperText="Shown on your store page above the chat button, where a buyer reads it before agreeing to anything."
                    slotProps={{ htmlInput: { maxLength: 400 } }}
                  />
                  <TextField
                    label="How you accept payment (optional)"
                    fullWidth
                    multiline
                    minRows={2}
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="e.g. Cash on delivery inside Lagos; transfer only for out-of-state orders, posted the same day."
                    helperText="Buyers are warned never to pay in advance for goods they have not seen. Your terms are what they compare a chat against."
                    slotProps={{ htmlInput: { maxLength: 400 } }}
                  />
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={rulesAccepted}
                        onChange={(e) => setRulesAccepted(e.target.checked)}
                        required
                      />
                    }
                    label={
                      <Typography component="span" variant="body2">
                        I have read and agree to the{" "}
                        <RouterLink to="/merchant-rules" style={{ fontWeight: 700 }}>
                          merchant rules
                        </RouterLink>
                        , including that {BRAND_NAME} never handles payments, and that listings or
                        stores which break the rules are hidden or suspended with the reason on
                        record.
                      </Typography>
                    }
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
                        accept={LOGO_FILE_ACCEPT}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void uploadLogo(file);
                        }}
                      />
                    </Button>
                  </Stack>

                  <Stack
                    direction="row"
                    spacing={1.5}
                    sx={{ justifyContent: "space-between", flexWrap: "wrap", rowGap: 1 }}
                  >
                    <Button variant="text" onClick={() => setStep(0)} disabled={submitting}>
                      ← Back
                    </Button>
                    <Button
                      variant="contained"
                      size="large"
                      disabled={!step1Valid || !rulesAccepted || submitting}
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

          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
            Nothing is saved until you press “Create my store”. If you close this page, ask for a
            new sign-in link from your email — it takes ten seconds, and there is no password to
            remember.
          </Typography>
        </Grid>

        {/* ── The aha, rendered early ─────────────────────────────── */}
        <Grid size={{ xs: 12, md: 5 }}>
          <Box sx={{ position: { md: "sticky" }, top: { md: 24 } }}>
            <Typography
              variant="overline"
              sx={{ fontWeight: 800, letterSpacing: ".14em", color: "text.secondary" }}
            >
              Live preview
            </Typography>

            {/* The shop card, on the ink panel the storefront's own chrome uses,
                so what the vendor sees here is what a buyer sees there. */}
            <Box
              sx={{
                mt: 1,
                p: 2,
                borderRadius: "18px",
                bgcolor: inkPanel.bg,
                color: inkPanel.text,
              }}
            >
              <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                {logoPreview ? (
                  <Box
                    component="img"
                    src={logoPreview}
                    alt=""
                    sx={{ width: 40, height: 40, borderRadius: "12px", objectFit: "cover" }}
                  />
                ) : (
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: "12px",
                      display: "grid",
                      placeItems: "center",
                      bgcolor: inkPanel.chat,
                      color: inkPanel.bg,
                      fontWeight: 800,
                      fontFamily: "var(--font-display, inherit)",
                    }}
                  >
                    {previewName.slice(0, 1).toUpperCase()}
                  </Box>
                )}
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
                    {previewName}
                  </Typography>
                  <Typography variant="caption" sx={{ color: inkPanel.textSoft }} noWrap>
                    {BRAND_DOMAIN}/store/{slug || "your-shop"}
                    {city.trim() ? ` · ${city.trim()}` : ""}
                  </Typography>
                </Box>
              </Stack>

              {/* The message a buyer will send. Built by the storefront's own
                  function, so this cannot promise wording the product does not
                  send. */}
              <Box
                sx={{
                  mt: 2,
                  p: 1.5,
                  borderRadius: "14px 14px 14px 6px",
                  bgcolor: "background.paper",
                  color: "text.primary",
                }}
              >
                <Typography
                  variant="caption"
                  sx={{ display: "block", fontWeight: 800, color: "text.secondary", mb: 0.5 }}
                >
                  What a buyer&apos;s chat will open with
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ whiteSpace: "pre-line", fontSize: "0.8rem", lineHeight: 1.5 }}
                >
                  {previewMessage}
                </Typography>
              </Box>

              <Box
                sx={{
                  mt: 1.5,
                  p: 1.5,
                  borderRadius: "14px",
                  bgcolor: inkPanel.hover,
                }}
              >
                <Typography
                  variant="caption"
                  sx={{ display: "block", fontWeight: 800, color: inkPanel.textSoft, mb: 0.5 }}
                >
                  And the Status you can post the moment it is live
                </Typography>
                <Typography
                  variant="body2"
                  sx={{ fontSize: "0.8rem", lineHeight: 1.5, color: inkPanel.text }}
                >
                  {previewStatus}
                </Typography>
              </Box>
            </Box>

            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
              Exactly what a buyer will see, built by the same code the storefront uses — not a
              drawing. After “Create my store” you go straight to adding your first item, because a
              link to an empty shelf is not worth posting yet.
            </Typography>
          </Box>
        </Grid>
      </Grid>
    </Box>
  );
}
