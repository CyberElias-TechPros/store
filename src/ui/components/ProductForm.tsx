import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { slugify } from "~/lib/domain/slug";
import { formatMoney, toMinorUnits } from "~/lib/domain/money";
import { createProductImageVariants } from "~/ui/image-pipeline";
import { HEIC_DECODE_MESSAGE, IMAGE_FILE_ACCEPT, isHeicLike } from "./accept";
import { variantUrl } from "~/modules/products/images";
import { useToast } from "./Toast";

type Category = { id: string; slug: string; name: string };

export type ProductFormInitial = {
  id: string;
  name: string;
  priceMinor: number;
  currency: string;
  categoryId: string | null;
  stockStatus: "in_stock" | "out_of_stock";
  description: string | null;
  images: string[];
};

type Props = {
  mode: "create" | "edit";
  initial?: ProductFormInitial;
  categories: Category[];
  onSaved: (result: { id?: string; slug?: string }) => void;
  onCancel?: () => void;
};

const DRAFT_KEY = "store:draft:product";
const LAST_CATEGORY_KEY = "store:lastCategory";
const MAX_IMAGES = 4;

type Draft = {
  name: string;
  price: string;
  categoryId: string;
  stockStatus: "in_stock" | "out_of_stock";
  description: string;
  images: string[];
};

/** Draft state plus a flag telling the UI it restored an unfinished post. */
type DraftState = Draft & { restored: boolean };

const EMPTY_DRAFT: DraftState = {
  name: "",
  price: "",
  categoryId: "",
  stockStatus: "in_stock",
  description: "",
  images: [],
  restored: false,
};

/** SSR-safe: reads the autosaved draft and last-used category once, on the client. */
function readDraftState(): DraftState {
  if (typeof window === "undefined") return EMPTY_DRAFT;
  try {
    const lastCategory = localStorage.getItem(LAST_CATEGORY_KEY) ?? "";
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return { ...EMPTY_DRAFT, categoryId: lastCategory };
    const parsed = JSON.parse(raw) as Partial<Draft>;
    if (typeof parsed.name !== "string") return { ...EMPTY_DRAFT, categoryId: lastCategory };
    return {
      name: parsed.name,
      price: parsed.price ?? "",
      categoryId: parsed.categoryId || lastCategory,
      stockStatus: parsed.stockStatus === "out_of_stock" ? "out_of_stock" : "in_stock",
      description: parsed.description ?? "",
      images: Array.isArray(parsed.images) ? parsed.images : [],
      restored: true,
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

function saveDraft(draft: Draft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // storage full/blocked — draft persistence is best-effort
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

/**
 * Did the pipeline fail while reading the pixels?
 *
 * `createProductImageVariants` throws plainly when it cannot decode, and a
 * network/Storage failure reaches us as a `TypeError` instead — so anything that
 * is not a `TypeError` is treated as "this browser could not read the file".
 * The distinction only decides which sentence the vendor sees.
 */
function isDecodeFailure(error: unknown): boolean {
  return !(error instanceof TypeError);
}

/**
 * The 30-second posting form (plan §8):
 * name → photo (processed in background while you type) → price → category →
 * stock (defaults ON) → Publish. Drafts persist to localStorage.
 */
export function ProductForm({ mode, initial, categories, onSaved, onCancel }: Props) {
  const { show } = useToast();

  const [name, setName] = useState(initial?.name ?? "");
  const [price, setPrice] = useState(initial ? (initial.priceMinor / 100).toString() : "");
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? "");
  const [stockStatus, setStockStatus] = useState<"in_stock" | "out_of_stock">(
    initial?.stockStatus ?? "in_stock",
  );
  const [description, setDescription] = useState(initial?.description ?? "");
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [uploading, setUploading] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRestored, setShowRestored] = useState(false);

  // M2 acceptance metric: wall-clock time from opening the form to publishing,
  // plus how much of it the device spent encoding/uploading the photo.
  const [openedAt] = useState(() => Date.now());
  const [mediaMs, setMediaMs] = useState(0);

  // Restore the autosaved draft after hydration (localStorage is client-only;
  // reading it during render would mismatch the server markup).
  useEffect(() => {
    if (mode !== "create") return;
    const timer = setTimeout(() => {
      const draft = readDraftState();
      if (draft.restored) {
        setName(draft.name);
        setPrice(draft.price);
        setDescription(draft.description);
        setImages(draft.images);
        setShowRestored(true);
      }
      if (draft.categoryId) setCategoryId(draft.categoryId);
    }, 0);
    return () => clearTimeout(timer);
  }, [mode]);

  // Debounced draft persistence (create mode only; skip empty forms).
  useEffect(() => {
    if (mode !== "create") return;
    if (!name.trim() && !price.trim() && !description.trim() && images.length === 0) return;
    const timer = setTimeout(() => {
      saveDraft({ name, price, categoryId, stockStatus, description, images });
    }, 500);
    return () => clearTimeout(timer);
  }, [mode, name, price, categoryId, stockStatus, description, images]);

  const priceMinor = useMemo(() => {
    try {
      if (!price.trim()) return null;
      return toMinorUnits(price, "NGN");
    } catch {
      return null;
    }
  }, [price]);

  const valid = name.trim().length >= 2 && priceMinor !== null && priceMinor > 0 && uploading === 0;

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const room = MAX_IMAGES - images.length;
    const files = Array.from(fileList).slice(0, Math.max(0, room));
    if (files.length === 0) {
      show(`Maximum ${MAX_IMAGES} photos`, "error");
      return;
    }
    setUploading((n) => n + files.length);
    for (const file of files) {
      const startedAt = performance.now();
      try {
        let variants: Awaited<ReturnType<typeof createProductImageVariants>>;
        try {
          variants = await createProductImageVariants(file);
        } catch (error) {
          // Decoding can fail for a reason the vendor can act on — a HEIC in a
          // browser with no HEVC decoder is the common one on Android — so say
          // that instead of blaming the photo.
          const reason = isHeicLike(file) && isDecodeFailure(error) ? HEIC_DECODE_MESSAGE : null;
          show(reason ?? "Could not read that photo on this device — try a JPG or PNG.", "error");
          continue;
        }
        // Name the parts after the encoding the device actually produced. Asking
        // for WebP is a preference, not a guarantee (Safari answers with PNG),
        // and a `.webp` filename over JPEG bytes is how this used to reach the
        // server as "must be WebP".
        const form = new FormData();
        const { extension, mimeType } = variants;
        for (const variant of ["thumb", "medium", "large"] as const) {
          const blob = variants[variant];
          const typed = blob.type === mimeType ? blob : new Blob([blob], { type: mimeType });
          form.append(variant, typed, `${variant}.${extension}`);
        }
        const res = await fetch("/api/v1/media/product-images", {
          method: "POST",
          body: form,
        });
        const body = (await res.json()) as
          | { success: true; data: { baseKey: string } }
          | { success: false; error: { message: string } };
        if (!body.success) {
          show(body.error.message ?? "Upload failed", "error");
          continue;
        }
        setImages((prev) => [...prev, body.data.baseKey]);
      } catch {
        show("Could not upload that photo — check your connection and try again.", "error");
      } finally {
        setMediaMs((ms) => ms + Math.round(performance.now() - startedAt));
        setUploading((n) => n - 1);
      }
    }
  }

  async function submit() {
    if (!valid || priceMinor === null) return;
    setSubmitting(true);
    setError(null);
    try {
      if (mode === "create") {
        const res = await fetch("/api/v1/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            priceMinor,
            categoryId: categoryId || undefined,
            stockStatus,
            status: "published",
            description: description.trim() || undefined,
            images,
          }),
        });
        const body = (await res.json()) as
          | { success: true; data: { product: { id: string; slug: string } } }
          | { success: false; error: { message: string } };
        if (!body.success) {
          setError(body.error.message ?? "Could not publish.");
          return;
        }
        if (categoryId) localStorage.setItem(LAST_CATEGORY_KEY, categoryId);
        clearDraft();
        const seconds = (Date.now() - openedAt) / 1000;
        // The one metric M2 is judged on (plan §9): vendor login → published product.
        console.info("[publish-timing] seconds", seconds.toFixed(1), "media ms", mediaMs);
        show(`Published in ${seconds.toFixed(1)}s`);
        onSaved(body.data.product);
      } else if (initial) {
        const res = await fetch(`/api/v1/products/${initial.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            priceMinor,
            categoryId: categoryId || null,
            stockStatus,
            description: description.trim() || null,
            images,
          }),
        });
        const body = (await res.json()) as
          { success: true } | { success: false; error: { message: string } };
        if (!body.success) {
          setError(body.error.message ?? "Could not save.");
          return;
        }
        show("Saved");
        onSaved({ id: initial.id });
      }
    } catch {
      setError("Network error — try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const categoryName = categories.find((c) => c.id === categoryId)?.name ?? null;

  return (
    <Grid container spacing={3} sx={{ alignItems: "flex-start" }}>
      <Grid size={{ xs: 12, md: 7.5 }}>
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2.5}>
              {showRestored ? (
                <Alert
                  severity="info"
                  onClose={() => {
                    clearDraft();
                    setShowRestored(false);
                    setName("");
                    setPrice("");
                    setImages([]);
                    setDescription("");
                  }}
                >
                  Draft restored — pick up where you left off.
                </Alert>
              ) : null}
              {error ? <Alert severity="error">{error}</Alert> : null}

              <TextField
                label="Product name"
                required
                fullWidth
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ladies Leather Handbag"
                helperText={
                  name.length >= 2 && mode === "create" ? `store/product/${slugify(name)}` : " "
                }
              />

              {/* Photos */}
              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Photos {uploading > 0 ? `— processing ${uploading}…` : ""}
                </Typography>
                <Stack direction="row" spacing={1.5} sx={{ flexWrap: "wrap", rowGap: 1.5 }}>
                  {images.map((baseKey) => (
                    <Box key={baseKey} sx={{ position: "relative" }}>
                      <Box
                        component="img"
                        src={variantUrl(baseKey, "thumb")}
                        alt=""
                        sx={{ width: 72, height: 72, borderRadius: 1.5, objectFit: "cover" }}
                      />
                      <IconButton
                        size="small"
                        aria-label="Remove photo"
                        onClick={() => setImages((prev) => prev.filter((k) => k !== baseKey))}
                        sx={{
                          position: "absolute",
                          top: -6,
                          right: -6,
                          bgcolor: "background.paper",
                          border: 1,
                          borderColor: "divider",
                          "&:hover": { bgcolor: "grey.100" },
                        }}
                      >
                        <Typography sx={{ fontSize: 12 }}>✕</Typography>
                      </IconButton>
                    </Box>
                  ))}
                  {images.length < MAX_IMAGES ? (
                    <Button
                      component="label"
                      variant="outlined"
                      sx={{
                        width: 72,
                        height: 72,
                        minWidth: 0,
                        fontSize: 24,
                        lineHeight: 1,
                      }}
                      disabled={uploading > 0}
                    >
                      +
                      <input
                        hidden
                        type="file"
                        accept={IMAGE_FILE_ACCEPT}
                        onChange={(e) => {
                          void handleFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </Button>
                  ) : null}
                  {uploading > 0 ? <CircularProgress size={24} /> : null}
                </Stack>
                <Typography variant="caption" color="text.secondary">
                  Camera or gallery · up to {MAX_IMAGES} · auto-compressed to WebP. The first photo
                  is the cover, and the cover is what Google and WhatsApp previews show.
                </Typography>
              </Box>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  label="Price"
                  required
                  fullWidth
                  value={price}
                  onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ""))}
                  placeholder="35000"
                  slotProps={{
                    input: {
                      startAdornment: (
                        <Typography component="span" color="text.secondary" sx={{ mr: 0.5 }}>
                          ₦
                        </Typography>
                      ),
                    },
                  }}
                  helperText={
                    priceMinor !== null && priceMinor > 0
                      ? `Saves as ${priceMinor} minor units`
                      : "Numbers only"
                  }
                />
                <TextField
                  label="Category"
                  required
                  fullWidth
                  select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  slotProps={{
                    select: {
                      MenuProps: {
                        slotProps: {
                          paper: {
                            style: { maxHeight: 280 },
                          },
                        },
                      },
                    },
                  }}
                >
                  <MenuItem value="">
                    <em>Select…</em>
                  </MenuItem>
                  {categories.map((c) => (
                    <MenuItem key={c.id} value={c.id}>
                      {c.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>

              <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
                <Box>
                  <Typography variant="subtitle2">In stock</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Customers see availability instantly
                  </Typography>
                </Box>
                <Switch
                  checked={stockStatus === "in_stock"}
                  onChange={(e) => setStockStatus(e.target.checked ? "in_stock" : "out_of_stock")}
                  slotProps={{ input: { "aria-label": "In stock" } }}
                />
              </Stack>

              <TextField
                label="Description (optional)"
                fullWidth
                multiline
                minRows={2}
                maxRows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                helperText="Size, material, what is included — the questions your chat answers ten times a day."
              />

              {/* Three exits, each labelled with its consequence: a form whose
              buttons all look alike is a form somebody will click twice. */}
              <Stack
                direction={{ xs: "column", sm: "row" }}
                sx={{
                  justifyContent: "space-between",
                  alignItems: { xs: "stretch", sm: "center" },
                  gap: 1.5,
                }}
              >
                <Typography variant="caption" color="text.secondary">
                  {mode === "create"
                    ? "Publishing is instant and can be undone — you can hide it again any time."
                    : "Changes go live on your public page immediately."}
                </Typography>
                <Stack
                  direction="row"
                  spacing={1.5}
                  sx={{ justifyContent: "flex-end", flexShrink: 0 }}
                >
                  {onCancel ? (
                    <Button
                      variant="text"
                      onClick={onCancel}
                      disabled={submitting}
                      sx={{ whiteSpace: "nowrap" }}
                    >
                      Cancel
                    </Button>
                  ) : null}
                  <Button
                    variant="contained"
                    size="large"
                    disabled={!valid || submitting}
                    onClick={submit}
                    sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
                    startIcon={
                      submitting ? <CircularProgress size={16} color="inherit" /> : undefined
                    }
                  >
                    {submitting ? "Saving…" : mode === "create" ? "Publish now" : "Save changes"}
                  </Button>
                </Stack>
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      </Grid>

      {/* Buyer's-eye preview. The vendor's reward for filling a form is seeing
          the thing a shopper will see, so it renders live and says which parts
          are still missing. This is the same card the market renders — same
          sticker, same bubble — because a preview that flatters is worse than
          no preview at all. */}
      <Grid size={{ xs: 12, md: 4.5 }}>
        <Box sx={{ position: { md: "sticky" }, top: { md: 24 } }}>
          <Typography
            variant="caption"
            sx={{ textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 800 }}
            color="text.secondary"
          >
            Buyer&apos;s-eye preview
          </Typography>
          <Card variant="outlined" sx={{ mt: 1, overflow: "hidden" }}>
            <Box
              sx={{
                aspectRatio: "4 / 3",
                bgcolor: "background.default",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                position: "relative",
              }}
            >
              {images[0] ? (
                <Box
                  component="img"
                  src={variantUrl(images[0], "thumb")}
                  alt=""
                  sx={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <Typography variant="caption" color="text.disabled">
                  your first photo goes here
                </Typography>
              )}
              <Box
                sx={{
                  position: "absolute",
                  right: 10,
                  bottom: 10,
                  bgcolor: "#f5b13d",
                  color: "#4a2f05",
                  borderRadius: "10px 14px 12px 16px",
                  transform: "rotate(-1.6deg)",
                  px: 1.25,
                  py: 0.5,
                  fontWeight: 800,
                  fontFamily: (t) => t.typography.h1.fontFamily,
                  boxShadow: "0 2px 10px rgb(11 36 28 / 0.28)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {priceMinor != null ? formatMoney(priceMinor, "NGN") : "₦—"}
              </Box>
            </Box>
            <CardContent sx={{ pb: 1.5 }}>
              <Typography sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                {name.trim() || "Your product name"}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {categoryName ? `${categoryName} · ` : ""}
                {stockStatus === "in_stock" ? "in stock" : "sold out"}
              </Typography>
            </CardContent>
            <Box
              sx={{
                mx: 1.75,
                mb: 1.75,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 1,
                borderRadius: "999px 999px 999px 6px",
                bgcolor: "#25d366",
                color: "#073b2c",
                py: 1,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#073b2cb3" }} />
              Chat to buy
            </Box>
          </Card>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
            This is the card shoppers see on your store, the category shelf and in search — it
            updates as you type.
          </Typography>
        </Box>
      </Grid>
    </Grid>
  );
}
