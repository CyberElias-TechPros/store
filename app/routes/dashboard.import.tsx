import { Box, Button, Card, CardContent, Stack, Typography } from "@mui/material";
import { useRevalidator } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { requireDashboardUser } from "../guards";
import { BULK_MAX_ROWS } from "~/modules/products/bulk";
import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { useState } from "react";

/**
 * Bulk listing import (docs/jiji-feature-gap-analysis.md §2.2 #17).
 *
 * A vendor with forty products typed forty forms, and a vendor with four
 * hundred typed four hundred. The gap is not a convenience — it is the
 * difference between a serious shop and a hobby, and a shop that cannot get its
 * catalogue in does not stay.
 *
 * The results are reported per row rather than as one verdict, because a vendor
 * with 300 rows must not lose the whole file to one typo: they fix the two bad
 * rows instead of re-uploading 298 good ones.
 */

export const meta: MetaFunction = () => [
  { title: `Bulk import — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

type ImportResult = {
  created: { row: number; slug: string }[];
  failures: { row: number; errors: string[] }[];
  total: number;
};

export async function loader(args: LoaderFunctionArgs) {
  await requireDashboardUser(args);
  return { maxRows: BULK_MAX_ROWS };
}

export default function ImportListingsPage() {
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // The raw file goes up as the body. Asking a vendor to base64 it into
      // JSON is asking them to do the work the import was meant to save.
      const text = await file.text();
      const response = await fetch("/api/v1/products/import", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "text/csv" },
        body: text,
      });
      const payload = (await response.json()) as {
        data?: ImportResult;
        error?: { message?: string };
      };
      if (!response.ok) {
        setError(payload?.error?.message ?? "That file could not be imported.");
        return;
      }
      setResult(payload.data as ImportResult);
      await revalidator.revalidate();
    } catch {
      setError("The import could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <WorkspacePanel eyebrow="Catalogue">
          <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>
            Bulk import
          </Typography>
          <Typography color="text.secondary">
            Upload a spreadsheet of up to {BULK_MAX_ROWS} listings. Rows that cannot be read are
            reported by row number, and the rest still import.
          </Typography>
        </WorkspacePanel>

        <Card variant="outlined" sx={{ mt: 3 }}>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                1. Get the template
              </Typography>
              <Typography color="text.secondary">
                The columns are{" "}
                <code>name, price, currency, category, description, condition, stock_quantity</code>
                . Only <code>name</code> and <code>price</code> are required; leave a cell empty to
                use the default.
              </Typography>
              <Box>
                <Button
                  variant="outlined"
                  component="a"
                  href="/api/v1/products/import/template.csv"
                >
                  Download the CSV template
                </Button>
              </Box>

              <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                2. Upload the filled-in file
              </Typography>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void onFile(file);
                  // Let the same file be re-selected after fixing it.
                  event.target.value = "";
                }}
              />
            </Stack>
          </CardContent>
        </Card>

        {busy ? (
          <Typography sx={{ mt: 2 }} color="text.secondary">
            Importing…
          </Typography>
        ) : null}
        {error ? (
          <Typography sx={{ mt: 2 }} color="error">
            {error}
          </Typography>
        ) : null}

        {result ? (
          <Card variant="outlined" sx={{ mt: 3 }} role="status">
            <CardContent>
              <Stack spacing={1}>
                <Typography>
                  <strong>{result.created.length}</strong> of {result.total} rows imported.
                  {result.failures.length > 0
                    ? ` ${result.failures.length} need fixing — fix the rows below and upload the file again.`
                    : " Every row imported."}
                </Typography>
                {result.created.length > 0 ? (
                  <Box component="ul" sx={{ m: 0, pl: 3 }}>
                    {result.created.map((item) => (
                      <Box component="li" key={item.row}>
                        Row {item.row}: {item.slug}
                      </Box>
                    ))}
                  </Box>
                ) : null}
                {result.failures.length > 0 ? (
                  <Card
                    variant="outlined"
                    sx={{ borderLeft: "4px solid", borderColor: "error.main" }}
                  >
                    <CardContent>
                      <Typography variant="subtitle2" gutterBottom>
                        Rows that need fixing
                      </Typography>
                      <Box component="ul" sx={{ m: 0, pl: 3 }}>
                        {result.failures.map((failure) => (
                          <Box component="li" key={failure.row}>
                            Row {failure.row}: {failure.errors.join(" ")}
                          </Box>
                        ))}
                      </Box>
                    </CardContent>
                  </Card>
                ) : null}
              </Stack>
            </CardContent>
          </Card>
        ) : null}
      </main>
      <SiteFooter />
    </div>
  );
}
