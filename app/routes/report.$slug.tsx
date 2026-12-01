import {
  Alert,
  Box,
  Button,
  Container,
  FormControlLabel,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { eq } from "drizzle-orm";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { products, stores } from "~/lib/db/schema";
import { guardLoader } from "../guards";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import {
  createReport,
  isReportReason,
  REASON_LABELS,
  REPORT_REASONS,
} from "~/modules/moderation/service";
import { ApiError } from "~/lib/http";
import { checkIpLimit } from "~/modules/security/rate-limit";

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  {
    title: loaderData ? `Report ${loaderData.target.name} — Store` : "Report a listing — Store",
  },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * Public abuse intake (M5).
 *
 * No sign-in: the person most likely to spot a counterfeit listing is a buyer
 * who has never heard of the marketplace, and asking them to create an account
 * first would cost most of those reports. Spam is handled by collapsing
 * duplicate open reports per (target, reason) rather than by a login wall.
 */
export async function loader({ params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";

  return guardLoader(async () => {
    // One join for product + owning store. Only a published product can be
    // reported: hiding an already-hidden listing is a no-op that would just
    // pad the queue.
    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        status: products.status,
        storeTitle: stores.title,
        storeSlug: stores.slug,
      })
      .from(products)
      .innerJoin(stores, eq(stores.id, products.storeId))
      .where(eq(products.slug, slug))
      .limit(1);
    const product = rows[0];
    if (!product || product.status !== "published") {
      throw new Response("Not found", { status: 404 });
    }
    return {
      target: { type: "product" as const, id: product.id, name: product.name, slug: product.slug },
      store: { title: product.storeTitle, slug: product.storeSlug },
      reasons: REPORT_REASONS.map((value) => ({ value, label: REASON_LABELS[value] })),
    };
  });
}

export async function action({ request, params, context }: ActionFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const slug = params.slug ?? "";
  const form = await request.formData();
  const reason = form.get("reason");
  const note = form.get("note");

  // The report form is unauthenticated, so it is the cheapest thing on the site
  // to spam. Duplicate reports already collapse per (target, reason); this stops
  // someone scripting the form across many listings.
  const limit = checkIpLimit("reportPerIp", request);
  if (!limit.ok) {
    return redirect(`/report/${slug}?error=slow-down`);
  }

  const target = await guardLoader(async () => {
    const rows = await db
      .select({ id: products.id, status: products.status })
      .from(products)
      .where(eq(products.slug, slug))
      .limit(1);
    if (!rows[0] || rows[0].status !== "published")
      throw new Response("Not found", { status: 404 });
    return rows[0];
  });

  if (!isReportReason(reason)) {
    throw new Response("Pick a reason", { status: 400 });
  }

  try {
    await createReport(db, {
      targetType: "product",
      targetId: target.id,
      reason,
      note: typeof note === "string" ? note : null,
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      throw new Response("Not found", { status: 404 });
    }
    throw err;
  }

  return redirect(`/report/${slug}?sent=1`);
}

export default function ReportPage() {
  const data = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const sent = searchParams.get("sent") === "1";
  const throttled = searchParams.get("error") === "slow-down";

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <SiteHeader />
      <Container maxWidth="sm" sx={{ py: 4 }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 800, mb: 1 }}>
          Report this listing
        </Typography>

        {throttled ? (
          <Alert severity="warning" sx={{ mb: 3 }}>
            That is enough reports for now — please wait an hour. If this listing is genuinely
            dangerous, email us and we will act on it immediately.
          </Alert>
        ) : null}

        {sent ? (
          <Alert severity="success" sx={{ mb: 3 }}>
            Thanks — our team has the report on <strong>{data.target.name}</strong> and will review
            it. If it breaks our rules we hide it, usually within a day.
          </Alert>
        ) : (
          <Paper variant="outlined" sx={{ p: 2.5, mb: 3 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              <strong>{data.target.name}</strong>
              {" · "}
              {data.store.title}
            </Typography>
            <form method="post">
              <RadioGroup name="reason" sx={{ gap: 0.5 }}>
                {data.reasons.map((r) => (
                  <FormControlLabel
                    key={r.value}
                    value={r.value}
                    control={<Radio size="small" />}
                    label={<Typography variant="body2">{r.label}</Typography>}
                  />
                ))}
              </RadioGroup>
              <TextField
                name="note"
                label="Anything we should know? (optional)"
                multiline
                minRows={3}
                slotProps={{ htmlInput: { maxLength: 1000 } }}
                sx={{ mt: 2, width: "100%" }}
              />
              <Stack direction="row" spacing={1.5} sx={{ mt: 2 }}>
                <Button type="submit" variant="contained">
                  Send report
                </Button>
                <Button component="a" href={`/product/${data.target.slug}`} variant="text">
                  Cancel
                </Button>
              </Stack>
            </form>
          </Paper>
        )}

        <Typography variant="caption" color="text.secondary">
          Reports are reviewed by a person, not automatically. Filing a false report against a
          seller can get your own listings removed.
        </Typography>
      </Container>
      <SiteFooter />
    </Box>
  );
}
