import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { Box, Button, Card, CardContent, Chip, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData, useRevalidator } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { EmptyState } from "~/ui/components/EmptyState";
import { TimeAgo } from "~/ui/components/TimeAgo";
import { requireDashboardUser } from "../guards";
import { listCustomers } from "~/modules/inbox/service";
import { buildWaMeUrl } from "~/modules/enquiries/message";

export const meta: MetaFunction = () => [
  { title: `Customers — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * Customers — derived from the inbox, not typed into a CRM.
 *
 * A row appears here the first time a vendor records an outcome and names the
 * person. Nothing is imported, nothing is guessed from a phone number the
 * platform never saw, and the counters are recomputed from the enquiry log
 * rather than incremented — so correcting an outcome never drifts the numbers.
 *
 * The tags are the vendor's own WhatsApp vocabulary ("vip", "owes", "lekki"),
 * kept deliberately lowercase and small: a taxonomy somebody invented for them
 * would be ignored.
 */
export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  return { customers: await listCustomers(db, user.id) };
}

export default function Customers() {
  const { customers } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const [editing, setEditing] = useState<string | null>(null);
  const [tagsDraft, setTagsDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function saveTags(customerId: string) {
    setError(null);
    try {
      const res = await fetch(`/api/v1/inbox/customers/${customerId}/tags`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tags: tagsDraft
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        success: boolean;
        error?: { message?: string };
      } | null;
      if (!body?.success) throw new Error(body?.error?.message ?? "Could not save labels.");
      setEditing(null);
      setTagsDraft("");
      revalidator.revalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save labels.");
    }
  }

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="Repeat buyers">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Customers
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Built from the enquiries you recorded — not a form you have to fill in. Name a buyer while
          you record an outcome and they appear here.
        </Typography>
      </WorkspacePanel>

      {error ? <Typography color="error">{error}</Typography> : null}

      {customers.length === 0 ? (
        <EmptyState
          title="No customers yet"
          description="Open Requests, reply to an enquiry, and tap “Sold”. The customer is created from that one action."
        />
      ) : (
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2} divider={<Box sx={{ borderTop: 1, borderColor: "divider" }} />}>
              {customers.map((customer) => {
                // A phone that cannot be normalised has no wa.me link at all;
                // the button then simply is not offered.
                const waHref = customer.phoneE164
                  ? buildWaMeUrl(
                      customer.phoneE164,
                      `Hello ${customer.name ?? ""} — it's ${BRAND_NAME} again.`,
                    )
                  : null;
                return (
                  <Stack key={customer.id} spacing={1} sx={{ pt: 1 }}>
                    <Stack
                      direction={{ xs: "column", sm: "row" }}
                      spacing={1}
                      sx={{ justifyContent: "space-between", alignItems: { sm: "center" } }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
                          {customer.name ?? customer.phoneE164 ?? "Unnamed customer"}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {customer.enquiriesCount} enquir
                          {customer.enquiriesCount === 1 ? "y" : "ies"} · {customer.wonCount} bought
                          {customer.lastEnquiryAt ? (
                            <>
                              {" · last "}
                              <TimeAgo value={customer.lastEnquiryAt} />
                            </>
                          ) : null}
                        </Typography>
                      </Box>
                      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
                        {waHref ? (
                          <Button
                            size="small"
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            sx={{ borderRadius: "999px", textTransform: "none" }}
                          >
                            Message
                          </Button>
                        ) : null}
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => {
                            setEditing(customer.id);
                            setTagsDraft(customer.tags.join(", "));
                          }}
                          sx={{ borderRadius: "999px", textTransform: "none" }}
                        >
                          Labels
                        </Button>
                      </Stack>
                    </Stack>

                    {customer.tags.length > 0 ? (
                      <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", gap: 0.5 }}>
                        {customer.tags.map((tag) => (
                          <Chip key={tag} size="small" label={tag} />
                        ))}
                      </Stack>
                    ) : null}

                    {editing === customer.id ? (
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                        <TextField
                          size="small"
                          fullWidth
                          value={tagsDraft}
                          onChange={(event) => setTagsDraft(event.target.value)}
                          placeholder="vip, owes, lekki"
                          helperText="Comma separated. These are your own words, not ours."
                        />
                        <Button
                          variant="contained"
                          onClick={() => saveTags(customer.id)}
                          sx={{ height: 40 }}
                        >
                          Save
                        </Button>
                      </Stack>
                    ) : null}
                  </Stack>
                );
              })}
            </Stack>
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
