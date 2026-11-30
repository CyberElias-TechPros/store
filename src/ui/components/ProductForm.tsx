import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { slugify } from "~/lib/domain/slug";
import { toMinorUnits } from "~/lib/domain/money";
import { createProductImageVariants } from "~/ui/image-pipeline";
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
        const variants = await createProductImageVariants(file);
        const form = new FormData();
        form.append("thumb", variants.thumb, "thumb.webp");
        form.append("medium", variants.medium, "medium.webp");
        form.append("large", variants.large, "large.webp");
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
        show("Could not process that photo — try a smaller one", "error");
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

  return (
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
                    accept="image/*"
                    capture="environment"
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
              Camera or gallery · up to {MAX_IMAGES} · auto-compressed to WebP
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
          />

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: "flex-end" }}>
            {onCancel ? (
              <Button variant="text" onClick={onCancel} disabled={submitting}>
                Cancel
              </Button>
            ) : null}
            <Button
              variant="contained"
              size="large"
              disabled={!valid || submitting}
              onClick={submit}
              startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
              {submitting ? "Saving…" : mode === "create" ? "Publish" : "Save changes"}
            </Button>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
