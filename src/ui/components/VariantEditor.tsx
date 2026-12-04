import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useMemo, useState } from "react";
import { formatMoney, toMinorUnits } from "~/lib/domain/money";
import {
  MAX_VARIANTS,
  MAX_VARIANT_AXES,
  validateVariants,
  type VariantOption,
} from "~/modules/products/variants";
import { useToast } from "./Toast";

type Draft = {
  key: string;
  /** One value per axis, positionally aligned with `axes`. */
  values: string[];
  sku: string;
  /** Empty string means "use the product price" — written as null on save. */
  price: string;
  stockStatus: "in_stock" | "out_of_stock";
};

export type SavedVariant = {
  id: string;
  sku: string | null;
  options: VariantOption[];
  priceMinor: number | null;
  stockStatus: "in_stock" | "out_of_stock";
};

/**
 * Editor for a product's variations.
 *
 * ── Why axes first, combinations second ─────────────────────────────────────
 * The vendor names the axes ("Size, Colour") and the values for each
 * ("S/M/L", "Red/Indigo"), and the editor generates the grid. Asking them to type
 * forty rows by hand is how variations get abandoned halfway and a shop ends up
 * selling "XL" in three colours and "M" in one.
 *
 * The upside is that price and stock are then per generated row, which is the
 * whole point: "XXL costs ₦2,000 more" and "indigo sold out" are the two facts a
 * clothing vendor actually needs to publish.
 *
 * Only shown on edit — a variation needs a product id to hang from, and the
 * create form is judged on publishing in under thirty seconds.
 */
export function VariantEditor({
  productId,
  productPriceMinor,
  currency,
  images,
  initialVariants,
}: {
  productId: string;
  productPriceMinor: number;
  currency: string;
  /** Base storage keys, for choosing a per-variation photo. */
  images: string[];
  initialVariants: SavedVariant[];
}) {
  const { show } = useToast();

  // Reconstruct axes from the saved set: distinct names in first-seen order, and
  // the values seen for each, so reopening the editor shows what was published
  // rather than an empty grid waiting to overwrite it.
  const initialAxes = useMemo(() => {
    const names: string[] = [];
    for (const variant of initialVariants) {
      for (const option of variant.options) {
        if (!names.includes(option.name)) names.push(option.name);
      }
    }
    return names;
  }, [initialVariants]);

  const [axes, setAxes] = useState<string[]>(initialAxes);
  const [axisValues, setAxisValues] = useState<Record<string, string[]>>(() => {
    const map: Record<string, string[]> = {};
    for (const variant of initialVariants) {
      for (const option of variant.options) {
        map[option.name] = map[option.name] ?? [];
        if (!map[option.name].includes(option.value)) map[option.name].push(option.value);
      }
    }
    return map;
  });

  const [drafts, setDrafts] = useState<Draft[]>(() =>
    initialVariants.map((variant, index) => ({
      key: variant.id || `saved-${index}`,
      values: initialAxes.map(
        (axis) => variant.options.find((option) => option.name === axis)?.value ?? "",
      ),
      sku: variant.sku ?? "",
      price: variant.priceMinor === null ? "" : (variant.priceMinor / 100).toString(),
      stockStatus: variant.stockStatus,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Axes that actually have at least one value.
   *
   * Memoised because a bare `axes.filter(...)` returns a **new array on every
   * render**: anything depending on it re-runs every time, and the React
   * Compiler gives up on the whole component ("existing memoization could not
   * be preserved"). It is used by the combinations below and by the header row,
   * so it has to be one stable value rather than inlined twice.
   */
  const usingAxes = useMemo(
    () => axes.filter((axis) => (axisValues[axis] ?? []).length > 0),
    [axes, axisValues],
  );

  /**
   * The cartesian product of the axis values — the combinations that must exist
   * as rows. Generated on demand rather than kept in state so deleting a value
   * cannot leave an orphan draft row behind.
   *
   * Not wrapped in `useMemo`: this project builds under the React Compiler,
   * which memoises this computation itself. The manual wrapper was flagged as
   * unpreservable ("existing memoization could not be preserved") because the
   * dependency list mixed state with a derived array — and it never memoised
   * anything anyway, because `usingAxes` was rebuilt on every render. Dropping
   * it removes an error and lets the compiler do the job properly.
   */
  const combinations = (() => {
    if (usingAxes.length === 0) return [];
    let result: string[][] = [[]];
    for (const axis of usingAxes) {
      const values = axisValues[axis] ?? [];
      if (values.length === 0) return [];
      const next: string[][] = [];
      for (const prefix of result) {
        for (const value of values) next.push([...prefix, value]);
      }
      result = next;
    }
    return result.slice(0, MAX_VARIANTS);
  })();

  // Merge generated combinations with the per-row data the vendor already typed,
  // matched by value list, so adding a colour does not wipe the prices.
  const rows = useMemo(() => {
    return combinations.map((values, index) => {
      const existing = drafts.find((draft) => draft.values.join("|") === values.join("|"));
      return (
        existing ?? {
          key: `new-${index}-${values.join("-")}`,
          values,
          sku: "",
          price: "",
          stockStatus: "in_stock" as const,
        }
      );
    });
  }, [combinations, drafts]);

  function patchRow(key: string, patch: Partial<Draft>) {
    setDrafts((current) => {
      const found = current.find((draft) => draft.key === key);
      if (found)
        return current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft));
      const row = rows.find((candidate) => candidate.key === key);
      return row ? [...current, { ...row, ...patch }] : current;
    });
  }

  function rowValue(key: string, field: "sku" | "price" | "stockStatus", fallback: string) {
    const found = drafts.find((draft) => draft.key === key);
    if (!found) return fallback;
    return field === "sku" ? found.sku : field === "price" ? found.price : found.stockStatus;
  }

  async function save() {
    setError(null);

    const variants = rows.map((row) => {
      const found = drafts.find((draft) => draft.key === row.key);
      const options = usingAxes.map((axis, index) => ({
        name: axis,
        value: row.values[index] ?? "",
      }));
      const priceText = found?.price ?? "";
      return {
        sku: found?.sku?.trim() || null,
        options,
        // Empty means inherit. `toMinorUnits("")` would be 0, which would make a
        // colour-only variation free.
        priceMinor: priceText.trim() === "" ? null : toMinorUnits(priceText, currency),
        stockStatus: found?.stockStatus ?? "in_stock",
        sortOrder: rows.indexOf(row),
      };
    });

    const parsed = validateVariants(variants);
    if (!parsed.ok) {
      setError(parsed.errors[0]?.message ?? "Those variations are not valid.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`/api/v1/products/${productId}/variants`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variants }),
      });
      const body = (await response.json()) as
        { success: true; data: { count: number } } | { success: false; error: { message: string } };
      if (!body.success) {
        setError(body.error.message ?? "Could not save variations.");
        return;
      }
      show(
        body.data.count > 0
          ? `${body.data.count} variation${body.data.count === 1 ? "" : "s"} saved`
          : "Variations removed",
      );
    } catch {
      setError("Network error — try again.");
    } finally {
      setSaving(false);
    }
  }

  function addAxis() {
    if (axes.length >= MAX_VARIANT_AXES) return;
    const name = `Option ${axes.length + 1}`;
    setAxes([...axes, name]);
    setAxisValues({ ...axisValues, [name]: [] });
  }

  function renameAxis(index: number, next: string) {
    const previous = axes[index];
    if (!previous || !next.trim()) return;
    const renamed = axes.map((axis, i) => (i === index ? next : axis));
    const values: Record<string, string[]> = {};
    for (const axis of renamed) {
      values[axis] = axisValues[axis === next ? previous : axis] ?? axisValues[axis] ?? [];
    }
    setAxes(renamed);
    setAxisValues(values);
  }

  function setValuesFor(axis: string, raw: string) {
    const values = raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .slice(0, 30);
    setAxisValues({ ...axisValues, [axis]: values });
  }

  return (
    <Card variant="outlined" sx={{ mt: 3 }}>
      <CardContent>
        <Stack spacing={2}>
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Variations
            </Typography>
            <Typography variant="body2" color="text.secondary">
              If this product comes in sizes, colours or lengths, name the options here and each
              combination gets its own price and stock. Leave a price empty to use{" "}
              {formatMoney(productPriceMinor, currency)}.
            </Typography>
          </Box>

          {error ? <Alert severity="error">{error}</Alert> : null}

          {axes.map((axis, index) => (
            <Stack key={`${axis}-${index}`} direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                label="Option name"
                size="small"
                value={axis}
                onChange={(event) => renameAxis(index, event.target.value)}
                placeholder="Size"
                sx={{ flex: { xs: "1 1 auto", sm: "0 0 180px" }, minWidth: 0 }}
              />
              <TextField
                label="Values, comma separated"
                size="small"
                fullWidth
                value={(axisValues[axis] ?? []).join(", ")}
                onChange={(event) => setValuesFor(axis, event.target.value)}
                placeholder="S, M, L, XL"
                helperText={
                  index === 0
                    ? "The first option is the one shoppers pick first."
                    : "Each value combines with every value of the other options."
                }
              />
              <IconButton
                aria-label={`Remove ${axis}`}
                onClick={() => {
                  const remaining = axes.filter((_, i) => i !== index);
                  setAxes(remaining);
                  setDrafts((current) =>
                    current.map((draft) => ({
                      ...draft,
                      values: draft.values.filter((_, i) => i !== index),
                    })),
                  );
                }}
                sx={{ alignSelf: "center" }}
              >
                ×
              </IconButton>
            </Stack>
          ))}

          <Box>
            <Button onClick={addAxis} disabled={axes.length >= MAX_VARIANT_AXES} size="small">
              Add another option
            </Button>
            {axes.length >= MAX_VARIANT_AXES ? (
              <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                {MAX_VARIANT_AXES} is the limit — beyond that, split the product.
              </Typography>
            ) : null}
          </Box>

          {rows.length > 0 ? (
            <>
              <Divider />
              <Typography variant="subtitle2">
                {rows.length} combination{rows.length === 1 ? "" : "s"}
              </Typography>
              <Stack spacing={1.5}>
                {rows.map((row) => (
                  <Stack
                    key={row.key}
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1.5}
                    sx={{
                      alignItems: { sm: "center" },
                      flexWrap: { sm: "wrap", lg: "nowrap" },
                      rowGap: 1.5,
                      border: 1,
                      borderColor: "divider",
                      borderRadius: 2,
                      p: 1.5,
                    }}
                  >
                    <Box sx={{ flex: "1 1 160px", minWidth: 0 }}>
                      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.5 }}>
                        {usingAxes.map((axis, i) => (
                          <Chip key={axis} size="small" label={`${axis}: ${row.values[i] ?? ""}`} />
                        ))}
                      </Stack>
                    </Box>
                    <TextField
                      label="SKU"
                      size="small"
                      value={rowValue(row.key, "sku", "")}
                      onChange={(event) => patchRow(row.key, { sku: event.target.value })}
                      sx={{
                        flex: { xs: "1 1 auto", sm: "1 1 130px", lg: "0 0 130px" },
                        minWidth: 0,
                      }}
                    />
                    <TextField
                      label="Price"
                      size="small"
                      value={rowValue(row.key, "price", "")}
                      onChange={(event) => patchRow(row.key, { price: event.target.value })}
                      placeholder={(productPriceMinor / 100).toString()}
                      helperText="Blank = product price"
                      sx={{
                        flex: { xs: "1 1 auto", sm: "1 1 150px", lg: "0 0 150px" },
                        minWidth: 0,
                      }}
                    />
                    <TextField
                      select
                      label="Stock"
                      size="small"
                      value={rowValue(row.key, "stockStatus", "in_stock")}
                      onChange={(event) =>
                        patchRow(row.key, {
                          stockStatus: event.target.value as "in_stock" | "out_of_stock",
                        })
                      }
                      sx={{
                        flex: { xs: "1 1 auto", sm: "1 1 130px", lg: "0 0 130px" },
                        minWidth: 0,
                      }}
                    >
                      <MenuItem value="in_stock">In stock</MenuItem>
                      <MenuItem value="out_of_stock">Sold out</MenuItem>
                    </TextField>
                  </Stack>
                ))}
              </Stack>
            </>
          ) : axes.length > 0 ? (
            <Alert severity="info">
              Add at least one value to each option and the combinations will appear here.
            </Alert>
          ) : null}

          <Box>
            <Button variant="contained" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save variations"}
            </Button>
          </Box>

          {images.length > 0 ? (
            <Typography variant="caption" color="text.secondary">
              Photos stay on the product. Picking a variation on the storefront keeps the shopper on
              this listing with that combination&apos;s price and stock.
            </Typography>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}
