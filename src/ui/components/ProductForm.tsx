import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Grid,
  IconButton,
  ListSubheader,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { slugify } from "~/lib/domain/slug";
import { toMinorUnits } from "~/lib/domain/money";
import {
  PERIOD_LABELS,
  availabilityLabel,
  groupCategories,
  isListingKind,
  isPricePeriod,
  isPriceType,
  kindCopy,
  listingPriceParts,
  sanitizeAttributes,
  toListingKind,
  type AttributeSpec,
  type Attributes,
  type ListingKind,
  type PricePeriod,
  type PriceType,
} from "~/modules/listings/kinds";
import { createProductImageVariants } from "~/ui/image-pipeline";
import { HEIC_DECODE_MESSAGE, IMAGE_FILE_ACCEPT, isHeicLike } from "./accept";
import { variantUrl } from "~/modules/products/images";
import { useToast } from "./Toast";
import { ListingCopyAssist } from "./ListingCopyAssist";

type Category = {
  id: string;
  slug: string;
  name: string;
  /** goods | vehicle | property | service | job — decides the form's words and fields. */
  kind?: string | null;
  groupSlug?: string | null;
  groupName?: string | null;
};

export type ProductFormInitial = {
  id: string;
  name: string;
  priceMinor: number;
  currency: string;
  categoryId: string | null;
  stockStatus: "in_stock" | "out_of_stock";
  /** How many are left, or null when the vendor is not counting. */
  stockQuantity?: number | null;
  /** Pre-discount price, or null for no sale. */
  compareAtPriceMinor?: number | null;
  /** The stored clip's R2 key, when the listing already has one. */
  videoKey?: string | null;
  description: string | null;
  images: string[];
  listingType?: string | null;
  priceType?: PriceType | null;
  pricePeriod?: PricePeriod | null;
  attributes?: Attributes | null;
};

const PRICE_TYPE_OPTIONS: ReadonlyArray<{ value: PriceType; label: string }> = [
  { value: "fixed", label: "Exact price" },
  { value: "from", label: "Starting from" },
  { value: "negotiable", label: "Negotiable" },
];

type Props = {
  mode: "create" | "edit";
  draftScope?: string;
  initial?: ProductFormInitial;
  categories: Category[];
  onSaved: (result: { id?: string; slug?: string; status?: "published" | "draft" }) => void;
  onCancel?: () => void;
};

const DRAFT_KEY = "store:draft:product:v2";
const LAST_CATEGORY_KEY = "store:lastCategory";
const MAX_IMAGES = 4;

type Draft = {
  name: string;
  price: string;
  priceType: PriceType;
  pricePeriod: PricePeriod | "";
  categoryId: string;
  stockStatus: "in_stock" | "out_of_stock";
  /** Free text, not a number: an empty box means "not counting", and a number
   *  typed into a `number` input that is then cleared is indistinguishable
   *  from one that was never touched. */
  stockQuantity: string;
  compareAtPrice: string;
  description: string;
  images: string[];
  /**
   * The listing's short clip, as the R2 key the upload route returned. Part of
   * the draft like a photo is: a vendor who uploads a clip and then loses
   * connection should not have to record it again.
   */
  videoKey: string | null;
  attributes: Attributes;
};

/** Draft state plus a flag telling the UI it restored an unfinished post. */
type DraftState = Draft & { restored: boolean };

const EMPTY_DRAFT: DraftState = {
  name: "",
  price: "",
  priceType: "fixed",
  pricePeriod: "",
  categoryId: "",
  stockStatus: "in_stock",
  stockQuantity: "",
  compareAtPrice: "",
  description: "",
  images: [],
  videoKey: null,
  attributes: {},
  restored: false,
};

function draftAttributes(value: unknown): Attributes {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Attributes = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "string") out[key] = raw;
  }
  return out;
}

/** SSR-safe: reads the autosaved draft and last-used category once, on the client. */
function readDraftState(scope: string): DraftState {
  if (typeof window === "undefined") return EMPTY_DRAFT;
  try {
    const lastCategory = localStorage.getItem(`${LAST_CATEGORY_KEY}:${scope}`) ?? "";
    const raw = localStorage.getItem(`${DRAFT_KEY}:${scope}`);
    if (!raw) return { ...EMPTY_DRAFT, categoryId: lastCategory };
    const parsed = JSON.parse(raw) as Partial<Draft>;
    if (typeof parsed.name !== "string") return { ...EMPTY_DRAFT, categoryId: lastCategory };
    return {
      name: parsed.name,
      price: parsed.price ?? "",
      priceType: isPriceType(parsed.priceType) ? parsed.priceType : "fixed",
      pricePeriod: isPricePeriod(parsed.pricePeriod) ? parsed.pricePeriod : "",
      categoryId: parsed.categoryId || lastCategory,
      stockStatus: parsed.stockStatus === "out_of_stock" ? "out_of_stock" : "in_stock",
      stockQuantity: parsed.stockQuantity ?? "",
      compareAtPrice: parsed.compareAtPrice ?? "",
      description: parsed.description ?? "",
      images: Array.isArray(parsed.images) ? parsed.images : [],
      videoKey: typeof parsed.videoKey === "string" ? parsed.videoKey : null,
      attributes: draftAttributes(parsed.attributes),
      restored: true,
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

function saveDraft(scope: string, draft: Draft) {
  try {
    localStorage.setItem(`${DRAFT_KEY}:${scope}`, JSON.stringify(draft));
  } catch {
    // storage full/blocked — draft persistence is best-effort
  }
}

function clearDraft(scope: string) {
  try {
    localStorage.removeItem(`${DRAFT_KEY}:${scope}`);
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
 * One field of a kind's details — a select, a number with its unit, a date or
 * free text — driven entirely by the `AttributeSpec` so a new kind is a data
 * change, not a form change.
 */
function AttributeField({
  spec,
  value,
  onChange,
}: {
  spec: AttributeSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  if (spec.type === "select") {
    return (
      <TextField
        label={spec.label}
        select
        fullWidth
        value={value}
        onChange={(e) => onChange(e.target.value)}
        helperText={spec.hint ?? " "}
      >
        <MenuItem value="">
          <em>Not stated</em>
        </MenuItem>
        {(spec.options ?? []).map((option) => (
          <MenuItem key={option.value} value={option.value}>
            {option.label}
          </MenuItem>
        ))}
      </TextField>
    );
  }
  if (spec.type === "date") {
    return (
      <TextField
        label={spec.label}
        type="date"
        fullWidth
        value={value}
        onChange={(e) => onChange(e.target.value)}
        helperText={spec.hint ?? " "}
        slotProps={{ inputLabel: { shrink: true } }}
      />
    );
  }
  const numeric = spec.type === "number";
  return (
    <TextField
      label={spec.label}
      fullWidth
      value={value}
      onChange={(e) => onChange(numeric ? e.target.value.replace(/\D/g, "") : e.target.value)}
      placeholder={spec.placeholder}
      helperText={spec.hint ?? " "}
      slotProps={{
        htmlInput: numeric ? { inputMode: "numeric", maxLength: 9 } : { maxLength: 120 },
        input: spec.unit
          ? {
              endAdornment: (
                <Typography component="span" color="text.secondary" sx={{ ml: 0.5 }}>
                  {spec.unit}
                </Typography>
              ),
            }
          : undefined,
      }}
    />
  );
}

/**
 * The 30-second posting form (plan §8):
 * name → photo (processed in background while you type) → price → category →
 * stock (defaults ON) → Publish. Drafts persist to localStorage.
 *
 * The same form posts a handbag, a Corolla, a two-bedroom flat, a plumber's
 * call-out or a cashier vacancy: the chosen category decides the listing's
 * kind, and the kind (see `kindCopy`) decides the labels, the price controls
 * and which detail fields appear. Nothing here is per-kind except the data.
 */
export function ProductForm({ mode, draftScope, initial, categories, onSaved, onCancel }: Props) {
  const { show } = useToast();

  const [name, setName] = useState(initial?.name ?? "");
  const [price, setPrice] = useState(
    initial && initial.priceMinor > 0 ? (initial.priceMinor / 100).toString() : "",
  );
  const [priceType, setPriceType] = useState<PriceType>(initial?.priceType ?? "fixed");
  const [pricePeriod, setPricePeriod] = useState<PricePeriod | "">(initial?.pricePeriod ?? "");
  const [attributes, setAttributes] = useState<Attributes>(initial?.attributes ?? {});
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? "");
  const [stockStatus, setStockStatus] = useState<"in_stock" | "out_of_stock">(
    initial?.stockStatus ?? "in_stock",
  );
  // Both boxes are strings and both are optional. Empty is the ordinary case
  // and is not the same as zero: "not counting" must survive a round trip
  // through the form, or every edit would turn an uncounted listing into one
  // claiming it has none left.
  const [stockQuantity, setStockQuantity] = useState(
    initial?.stockQuantity != null ? String(initial.stockQuantity) : "",
  );
  const [compareAtPrice, setCompareAtPrice] = useState(
    initial?.compareAtPriceMinor != null && initial.compareAtPriceMinor > 0
      ? (initial.compareAtPriceMinor / 100).toString()
      : "",
  );
  const [description, setDescription] = useState(initial?.description ?? "");
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [videoKey, setVideoKey] = useState<string | null>(initial?.videoKey ?? null);
  const [videoUploading, setVideoUploading] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftReady, setDraftReady] = useState(false);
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
      const draft = draftScope ? readDraftState(draftScope) : EMPTY_DRAFT;
      setDraftReady(true);
      if (draft.restored) {
        setName(draft.name);
        setPrice(draft.price);
        setPriceType(draft.priceType);
        setPricePeriod(draft.pricePeriod);
        setStockStatus(draft.stockStatus);
        setStockQuantity(draft.stockQuantity);
        setCompareAtPrice(draft.compareAtPrice);
        setAttributes(draft.attributes);
        setDescription(draft.description);
        setImages(draft.images);
        setShowRestored(true);
      }
      if (draft.categoryId) setCategoryId(draft.categoryId);
    }, 0);
    return () => clearTimeout(timer);
  }, [mode, draftScope]);

  // Persist a committed change before the next paint/navigation.
  useLayoutEffect(() => {
    if (mode !== "create" || !draftScope || !draftReady || submitting) return;
    if (
      !name.trim() &&
      !price.trim() &&
      !description.trim() &&
      images.length === 0 &&
      !compareAtPrice &&
      !stockQuantity &&
      stockStatus === "in_stock" &&
      priceType === "fixed" &&
      !Object.keys(attributes).length
    ) {
      clearDraft(draftScope);
      return;
    }
    saveDraft(draftScope, {
      name,
      price,
      priceType,
      pricePeriod,
      categoryId,
      stockStatus,
      stockQuantity,
      compareAtPrice,
      description,
      images,
      videoKey,
      attributes,
    });
  }, [
    mode,
    draftScope,
    draftReady,
    submitting,
    name,
    price,
    priceType,
    pricePeriod,
    categoryId,
    stockStatus,
    stockQuantity,
    compareAtPrice,
    description,
    images,
    videoKey,
    attributes,
  ]);

  // The category decides what this listing is; an edit of an uncategorised row
  // keeps the kind it was saved with.
  const selectedCategory = categories.find((c) => c.id === categoryId) ?? null;
  // Narrowed with a type guard rather than `toListingKind()` on purpose: the
  // result then aliases a prop (or a literal), which the React Compiler knows is
  // immutable. A value returned from an opaque call is assumed mutable, and a
  // handler that passes it on reads as "mutates render state" to the linter.
  const rawKind = selectedCategory?.kind ?? (categoryId ? "goods" : initial?.listingType);
  const kind: ListingKind = isListingKind(rawKind) ? rawKind : "goods";
  const copy = kindCopy(kind);
  const groupedCategories = useMemo(() => groupCategories(categories), [categories]);

  // A period only means something for kinds that quote one, and only one of
  // that kind's own periods.
  const effectivePeriod: PricePeriod | null =
    pricePeriod && copy.periods.includes(pricePeriod) ? pricePeriod : null;

  function changeCategory(nextId: string) {
    const nextKind = toListingKind(
      categories.find((c) => c.id === nextId)?.kind ?? (nextId ? "goods" : kind),
    );
    setCategoryId(nextId);
    if (nextKind !== kind) {
      // A different kind quotes prices differently and has different details;
      // what was typed for a handbag does not describe a flat.
      setPricePeriod(kindCopy(nextKind).defaultPeriod ?? "");
      setAttributes({});
    }
  }

  const priceMinor = useMemo(() => {
    try {
      if (!price.trim()) return null;
      return toMinorUnits(price, "NGN");
    } catch {
      return null;
    }
  }, [price]);

  const priceOk =
    priceType === "negotiable"
      ? priceMinor === null || priceMinor >= 0
      : priceMinor !== null && priceMinor > 0;
  const valid =
    (mode !== "create" || draftReady) && name.trim().length >= 2 && priceOk && uploading === 0;
  const priceMinorToSave = priceMinor ?? 0;

  // A count only means something for goods the vendor actually holds. A
  // vacancy is not "3 left", and "9 left" on a gas-fitter's listing is a
  // promise about a calendar, not a shelf.
  const countsStock = kind === "goods";
  // Empty is null and stays null — that is the whole difference between "not
  // counting" and "sold out". A zero that was typed is kept.
  const stockQuantityToSave =
    countsStock && stockQuantity.trim() !== ""
      ? Math.max(0, Math.trunc(Number(stockQuantity.replace(/[^\d]/g, ""))))
      : null;
  // A "was" price is only a sale against a fixed, single price. "From" and
  // "negotiable" listings have nothing to strike through, so the field is not
  // offered for them and any value typed before switching is dropped here
  // rather than saved into a column nothing will read.
  const compareAtMinorToSave = (() => {
    if (priceType !== "fixed" || !compareAtPrice.trim()) return null;
    try {
      const minor = toMinorUnits(compareAtPrice, "NGN");
      return minor > priceMinorToSave && priceMinorToSave > 0 ? minor : null;
    } catch {
      return null;
    }
  })();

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

  /**
   * Upload the listing's clip.
   *
   * One file, sent whole: a photo is resized into three variants because it is
   * painted at three sizes, but a clip is streamed once by a `<video>` and
   * transcoding it would need a pipeline this platform does not have. The
   * server picks the extension from the bytes, so the client does not have to
   * guess what the phone produced.
   */
  async function handleVideo(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;
    setVideoUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/v1/media/product-video", {
        method: "POST",
        body: form,
      });
      const body = (await res.json()) as
        { success: true; data: { key: string } } | { success: false; error: { message: string } };
      if (!body.success) {
        show(body.error.message ?? "Could not upload that clip.", "error");
        return;
      }
      setVideoKey(body.data.key);
      show("Clip added");
    } catch {
      show("Could not upload that clip — check your connection and try again.", "error");
    } finally {
      setVideoUploading(false);
    }
  }

  async function submit(status: "published" | "draft" = "published") {
    if (!valid) return;
    setSubmitting(true);
    setError(null);
    const details = sanitizeAttributes(kind, attributes);
    try {
      if (mode === "create") {
        const res = await fetch("/api/v1/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            priceMinor: priceMinorToSave,
            priceType,
            pricePeriod: effectivePeriod ?? undefined,
            listingType: kind,
            attributes: details,
            categoryId: categoryId || undefined,
            stockStatus,
            stockQuantity: stockQuantityToSave,
            compareAtPriceMinor: compareAtMinorToSave,
            status,
            description: description.trim() || undefined,
            images,
            videoKey,
          }),
        });
        const body = (await res.json()) as
          | { success: true; data: { product: { id: string; slug: string } } }
          | { success: false; error: { message: string } };
        if (!body.success) {
          setError(body.error.message ?? "Could not publish.");
          return;
        }
        if (draftScope) {
          clearDraft(draftScope);
          try {
            if (categoryId) localStorage.setItem(`${LAST_CATEGORY_KEY}:${draftScope}`, categoryId);
          } catch {
            // Storage access must not turn an acknowledged save into a failure.
          }
        }
        setDraftReady(false);
        const seconds = (Date.now() - openedAt) / 1000;
        // The one metric M2 is judged on (plan §9): vendor login → published product.
        console.info("[publish-timing] seconds", seconds.toFixed(1), "media ms", mediaMs);
        show(
          status === "published" ? `Published in ${seconds.toFixed(1)}s` : "Private draft saved",
        );
        onSaved({ ...body.data.product, status });
      } else if (initial) {
        const res = await fetch(`/api/v1/products/${initial.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            priceMinor: priceMinorToSave,
            priceType,
            pricePeriod: effectivePeriod,
            listingType: kind,
            attributes: details,
            categoryId: categoryId || null,
            stockStatus,
            stockQuantity: stockQuantityToSave,
            compareAtPriceMinor: compareAtMinorToSave,
            description: description.trim() || null,
            images,
            videoKey,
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
      setError(
        mode === "create"
          ? "We couldn’t confirm the save. Check your catalogue before trying again so you don’t create a duplicate."
          : "Network error — try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const categoryName = selectedCategory?.name ?? null;
  const previewPrice = listingPriceParts({
    priceMinor: priceMinorToSave,
    currency: "NGN",
    priceType,
    pricePeriod: effectivePeriod,
  });
  const available = stockStatus === "in_stock";

  // Do not let people type into a server-rendered form before hydration
  // restores their local draft.
  if (mode === "create" && !draftReady) {
    return (
      <Alert severity="info" role="status">
        {submitting ? "Saving listing…" : "Loading listing editor…"}
      </Alert>
    );
  }

  return (
    <Grid container spacing={3} sx={{ alignItems: "flex-start" }}>
      <Grid size={{ xs: 12, md: 7.5 }}>
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2.5}>
              <Typography variant="h6" component="h2">
                Listing details
              </Typography>
              {showRestored ? (
                <Alert severity="info" onClose={() => setShowRestored(false)}>
                  Draft restored on this device.{" "}
                  <Button
                    size="small"
                    color="inherit"
                    disabled={submitting || uploading > 0}
                    onClick={() => {
                      if (draftScope) clearDraft(draftScope);
                      setShowRestored(false);
                      setName("");
                      setPrice("");
                      setImages([]);
                      setDescription("");
                      setCategoryId("");
                      setAttributes({});
                      setPriceType("fixed");
                      setPricePeriod("");
                      setStockStatus("in_stock");
                      setStockQuantity("");
                      setCompareAtPrice("");
                    }}
                  >
                    Discard draft
                  </Button>
                </Alert>
              ) : null}
              {error ? <Alert severity="error">{error}</Alert> : null}

              <TextField
                label={copy.nameLabel}
                required
                fullWidth
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={copy.namePlaceholder}
                helperText={
                  mode === "edit"
                    ? "Use a specific name buyers would search for. Editing the name keeps the existing link."
                    : name.length >= 2
                      ? `Listing link: /product/${slugify(name)}`
                      : "Use a specific name buyers would search for."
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
                  Camera or gallery · up to {MAX_IMAGES} · auto-compressed to WebP.{" "}
                  {copy.photosHint}
                </Typography>
              </Box>

              {/* Clip. Optional, and deliberately separate from the photos: a
                  photo is scanned, a clip is watched, and mixing the two in one
                  strip would make a buyer guess which thumbnail moves. */}
              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Short video{" "}
                  <Typography component="span" variant="caption" color="text.secondary">
                    (optional)
                  </Typography>
                </Typography>
                {videoKey ? (
                  <Box sx={{ position: "relative", maxWidth: 320 }}>
                    <Box
                      component="video"
                      src={`/media/${videoKey}`}
                      controls
                      preload="metadata"
                      playsInline
                      sx={{
                        width: "100%",
                        borderRadius: 1.5,
                        border: 1,
                        borderColor: "divider",
                        bgcolor: "action.hover",
                      }}
                    />
                    <IconButton
                      size="small"
                      aria-label="Remove video"
                      onClick={() => setVideoKey(null)}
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
                ) : (
                  <Button
                    component="label"
                    variant="outlined"
                    disabled={videoUploading}
                    startIcon={videoUploading ? <CircularProgress size={16} /> : null}
                  >
                    {videoUploading ? "Uploading…" : "Add a 10-second clip"}
                    <input
                      hidden
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,video/*"
                      onChange={(e) => {
                        void handleVideo(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </Button>
                )}
                <Typography
                  component="span"
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block", mt: 0.5 }}
                >
                  A walkaround answers more questions than three photos · MP4, WebM or MOV · up to 8
                  MB
                </Typography>
              </Box>

              {/* The category comes before the price: it decides what the
                  listing is, and therefore how the price is asked for. */}
              <TextField
                label="Category"
                required
                fullWidth
                select
                value={categoryId}
                onChange={(e) => changeCategory(e.target.value)}
                helperText={
                  selectedCategory
                    ? `Listed as a ${copy.noun} under ${selectedCategory.groupName ?? "Shop"}`
                    : "Pick the shelf this belongs on — it decides the fields below"
                }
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
                  <em>Select…</em>
                </MenuItem>
                {groupedCategories.flatMap(({ group, categories: members }) => [
                  <ListSubheader
                    key={`group-${group.slug}`}
                    sx={{ fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" }}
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

              <Box>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                  <TextField
                    label={copy.priceLabel}
                    required={priceType !== "negotiable"}
                    fullWidth
                    value={price}
                    onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ""))}
                    placeholder={copy.pricePlaceholder}
                    slotProps={{
                      htmlInput: { inputMode: "decimal", "aria-describedby": "price-hint" },
                      input: {
                        startAdornment: (
                          <Typography component="span" color="text.secondary" sx={{ mr: 0.5 }}>
                            ₦
                          </Typography>
                        ),
                      },
                    }}
                  />
                  <TextField
                    label="Price is"
                    fullWidth
                    select
                    value={priceType}
                    onChange={(e) => setPriceType(e.target.value as PriceType)}
                  >
                    {PRICE_TYPE_OPTIONS.map((option) => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                  {copy.periods.length > 0 ? (
                    <TextField
                      label="Quoted"
                      fullWidth
                      select
                      value={effectivePeriod ?? ""}
                      onChange={(e) => setPricePeriod(e.target.value as PricePeriod | "")}
                    >
                      <MenuItem value="">One-off / total</MenuItem>
                      {copy.periods.map((period) => (
                        <MenuItem key={period} value={period}>
                          {PERIOD_LABELS[period]}
                        </MenuItem>
                      ))}
                    </TextField>
                  ) : null}
                </Stack>
                {/* One hint for the whole pricing row instead of a cramped
                    three-line caption squeezed under the narrow amount field. */}
                <Typography
                  id="price-hint"
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block", mt: 0.75, mx: 1.75 }}
                >
                  {priceType === "negotiable"
                    ? "Optional — an asking price helps buyers decide to chat"
                    : copy.priceHint}
                </Typography>
              </Box>

              {/* The "was" price, offered only where a single price exists to
                  discount. It is checked against the price in `compareAtMinorToSave`,
                  so a vendor who raises the price and forgets this box gets no
                  discount rather than a fake one. */}
              {priceType === "fixed" ? (
                <TextField
                  label="Was (optional)"
                  fullWidth
                  value={compareAtPrice}
                  onChange={(e) => setCompareAtPrice(e.target.value.replace(/[^\d.,]/g, ""))}
                  placeholder={
                    priceMinorToSave > 0
                      ? `Anything above ₦${(priceMinorToSave / 100).toLocaleString("en-NG")} shows a discount`
                      : "The old price, before the discount"
                  }
                  helperText={
                    compareAtMinorToSave !== null
                      ? `Buyers see ₦${(compareAtMinorToSave / 100).toLocaleString("en-NG")} struck through and a -${Math.floor(((compareAtMinorToSave - priceMinorToSave) / compareAtMinorToSave) * 100)}% badge`
                      : "Leave empty for no sale"
                  }
                  slotProps={{ htmlInput: { inputMode: "decimal" } }}
                />
              ) : null}

              <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
                <Box>
                  <Typography variant="subtitle2">{copy.availableLabel}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {copy.availabilityHint}
                  </Typography>
                </Box>
                <Switch
                  checked={available}
                  onChange={(e) => setStockStatus(e.target.checked ? "in_stock" : "out_of_stock")}
                  slotProps={{ input: { "aria-label": copy.availableLabel } }}
                />
              </Stack>

              {/* The count, for goods only. Empty means "not counting", which is
                  what every listing did before this field existed and what most
                  still do — the badge saying "Only N left" is a promise, so it
                  is only made when the vendor typed the number. */}
              {countsStock ? (
                <TextField
                  label="How many left (optional)"
                  fullWidth
                  value={stockQuantity}
                  onChange={(e) => setStockQuantity(e.target.value.replace(/[^\d]/g, ""))}
                  helperText={
                    stockQuantity === ""
                      ? "Leave empty if you are not counting — buyers will not see a number"
                      : stockQuantityToSave === 0
                        ? 'Zero means sold out: it comes off the shelf and the page offers "ask about restock"'
                        : stockQuantityToSave !== null && stockQuantityToSave <= 5
                          ? `Buyers will see "Only ${stockQuantityToSave} left"`
                          : 'Buyers see this as just "In stock" — the count is only shown when it is low'
                  }
                  slotProps={{ htmlInput: { inputMode: "numeric", min: 0, max: 1000000 } }}
                />
              ) : null}

              {copy.attributes.length > 0 ? (
                <Box>
                  <Typography variant="subtitle2" gutterBottom>
                    {copy.detailsHeading}
                  </Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block", mb: 1.5 }}
                  >
                    All optional — every one you fill in is a question nobody has to ask in the
                    chat.
                  </Typography>
                  <Grid container spacing={2}>
                    {copy.attributes.map((spec) => (
                      <Grid key={spec.key} size={{ xs: 12, sm: 6 }}>
                        <AttributeField
                          spec={spec}
                          value={attributes[spec.key] ?? ""}
                          onChange={(value) =>
                            setAttributes((prev) => {
                              const next = { ...prev };
                              if (value) next[spec.key] = value;
                              else delete next[spec.key];
                              return next;
                            })
                          }
                        />
                      </Grid>
                    ))}
                  </Grid>
                </Box>
              ) : null}

              <TextField
                label={copy.descriptionLabel}
                fullWidth
                multiline
                minRows={2}
                maxRows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                helperText={copy.descriptionHint}
              />

              <ListingCopyAssist
                productId={initial?.id}
                evidence={{
                  title: name,
                  description,
                  kind,
                  category: categoryName,
                  details: Object.fromEntries(
                    copy.attributes.flatMap(({ key, label, options }) => {
                      const value = attributes[key]?.trim();
                      return value
                        ? [
                            [
                              label,
                              options?.find((option) => option.value === value)?.label ?? value,
                            ],
                          ]
                        : [];
                    }),
                  ),
                }}
                onApply={(draft) => {
                  if (draft.title !== null) setName(draft.title);
                  if (draft.description !== null) setDescription(draft.description);
                }}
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
                  {mode === "create" && (
                    <Button disabled={!valid || submitting} onClick={() => void submit("draft")}>
                      Save private draft
                    </Button>
                  )}
                  <Button
                    variant="contained"
                    size="large"
                    disabled={!valid || submitting}
                    onClick={() => void submit()}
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
                  textAlign: "right",
                  lineHeight: 1.15,
                }}
              >
                {previewPrice.amount ? (
                  <>
                    {previewPrice.prefix ? (
                      <Box component="span" sx={{ fontSize: "0.7em", mr: 0.5 }}>
                        {previewPrice.prefix}
                      </Box>
                    ) : null}
                    {previewPrice.amount}
                    {previewPrice.suffix ? (
                      <Box component="span" sx={{ fontSize: "0.7em" }}>
                        {previewPrice.suffix}
                      </Box>
                    ) : null}
                    {previewPrice.negotiable ? (
                      <Box
                        component="span"
                        sx={{ display: "block", fontSize: "0.62em", opacity: 0.85 }}
                      >
                        negotiable
                      </Box>
                    ) : null}
                  </>
                ) : priceType === "negotiable" ? (
                  "Negotiable"
                ) : (
                  "₦—"
                )}
              </Box>
            </Box>
            <CardContent sx={{ pb: 1.5 }}>
              <Typography sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                {name.trim() || `Your ${copy.noun} name`}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {categoryName ? `${categoryName} · ` : ""}
                {availabilityLabel(kind, available).toLowerCase()}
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
              {available ? copy.shortCta : copy.unavailableCta}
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
