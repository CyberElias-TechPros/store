import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Form, Link as RouterLink, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect } from "react-router";
import { inArray } from "drizzle-orm";
import { BRAND_NAME } from "~/lib/brand";
import { guardLoader, requireDashboardUser } from "../guards";
import { listStoresForUser } from "~/modules/auth/session";
import { listProductsForUser } from "~/modules/products/service";
import { productRatingSummary } from "~/lib/db/schema";
import {
  headlineIssues,
  merchantReadiness,
  summarizeReadiness,
  type ReadinessCode,
} from "~/modules/seo/merchant-readiness";
import {
  readReadinessNudge,
  readinessNudge,
  serializeReadinessNudge,
} from "~/modules/seo/readiness-nudge";

export const meta: MetaFunction = () => [
  { title: `Search listing health — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * "Search listing health" — the Rich Results warnings, written as tasks.
 *
 * Google's report is a list of missing fields; every one of them is a question
 * the seller has not been asked yet. This page asks, per listing, and links to
 * the field that answers it. It reads the same `merchantReadiness` function the
 * API returns, so the dashboard, the mobile app and the JSON-LD cannot drift.
 *
 * The page is honest about what it will not do: it never fills a delivery price,
 * a return window, a brand or a review in for the seller. A green score here
 * means "you answered everything", not "we made something up".
 */
export async function loader(args: LoaderFunctionArgs) {
  return guardLoader(async () => {
    const { db, user } = await requireDashboardUser(args);
    const stores = await listStoresForUser(db, user.id);
    const products = await listProductsForUser(db, user.id);
    const storeById = new Map(stores.map((store) => [store.id, store]));

    const ids = products.map((product) => product.id);
    const ratingRows =
      ids.length > 0
        ? await db
            .select({
              productId: productRatingSummary.productId,
              count: productRatingSummary.ratingCount,
            })
            .from(productRatingSummary)
            .where(inArray(productRatingSummary.productId, ids))
        : [];
    const reviews = new Map(ratingRows.map((row) => [row.productId, row.count]));

    const rows = products.flatMap((product) => {
      const store = storeById.get(product.storeId);
      // A listing whose store is not in the caller's own list is not rendered:
      // `listProductsForUser` already scopes by ownership, this is the belt.
      if (!store) return [];
      const report = merchantReadiness({
        kind: product.listingType,
        name: product.name,
        description: product.description,
        attributes: product.attributes,
        imageCount: product.images.length,
        store: {
          title: store.title,
          deliversTo: store.deliversTo,
          deliveryFeeMinor: store.deliveryFeeMinor,
          returnDays: store.returnDays,
        },
        reviewCount: reviews.get(product.id) ?? 0,
      });
      return [
        {
          id: product.id,
          name: product.name,
          status: product.status,
          storeSlug: store.slug,
          report,
        },
      ];
    });

    const published = rows.filter((row) => row.status === "published");
    const summary = summarizeReadiness(published.map((row) => row.report));
    const store = stores[0];
    return {
      store: store ? { id: store.id, title: store.title, slug: store.slug } : null,
      rows,
      summary,
      publishedCount: published.length,
      // The card is a question, not a badge. Seven days after a dismissal it is
      // allowed to ask again; a complete catalogue is never asked.
      nudge: store
        ? readinessNudge({
            score: summary.score,
            publishedCount: published.length,
            storeId: store.id,
            dismissedStoreIds: readReadinessNudge(args.request.headers.get("cookie")),
          })
        : "complete",
    };
  });
}

/**
 * "I have seen this" — a cookie, not a column.
 *
 * The dismissal is a UI preference; keeping it out of the database means no
 * migration for a banner and no vendor preference in an audit export. It also
 * means a cleared browser asks once more, which is acceptable for a reminder and
 * would not be for a setting.
 */
export async function action(args: ActionFunctionArgs) {
  const { user, db } = await requireDashboardUser(args);
  const stores = await listStoresForUser(db, user.id);
  const store = stores[0];
  const form = await args.request.formData();
  if (!store || String(form.get("intent") ?? "") !== "dismiss") {
    return redirect("/dashboard/readiness");
  }
  return redirect("/dashboard/readiness", {
    headers: {
      "Set-Cookie": serializeReadinessNudge(store.id, {
        secure: new URL(args.request.url).protocol === "https:",
      }),
    },
  });
}

const CODE_LABEL: Record<ReadinessCode, string> = {
  missing_shipping: "Delivery terms",
  missing_returns: "Returns policy",
  missing_identifier: "Brand or barcode",
  no_reviews: "Reviews",
  thin_description: "Description",
  few_photos: "Photos",
};

export default function DashboardReadiness() {
  const data = useLoaderData<typeof loader>();
  const { summary } = data;

  if (!data.store) {
    return (
      <Alert severity="info">
        Open a store first — listing health is measured per shop.{" "}
        <RouterLink to="/dashboard/onboarding">Open a store</RouterLink>
      </Alert>
    );
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5" component="h1" gutterBottom>
          Search listing health
        </Typography>
        <Typography color="text.secondary">
          What Google can and cannot show for your published listings. Every item here is a question
          only you can answer — Bizz will not invent a delivery price, a return window, a brand or a
          review.
        </Typography>
      </Box>

      <Card>
        <CardContent>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={3}
            sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
          >
            <Box>
              <Typography variant="overline" color="text.secondary">
                Completeness across {summary.listings} published listing
                {summary.listings === 1 ? "" : "s"}
              </Typography>
              <Typography variant="h4" component="p">
                {summary.score}%
              </Typography>
            </Box>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
              {headlineIssues(summary).map((issue) => (
                <Chip
                  key={issue.code}
                  color="warning"
                  variant="outlined"
                  label={`${issue.count} × ${CODE_LABEL[issue.code]}`}
                />
              ))}
              {headlineIssues(summary).length === 0 ? (
                <Chip color="success" variant="outlined" label="Nothing outstanding" />
              ) : null}
            </Stack>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={summary.score}
            sx={{ mt: 2, height: 8, borderRadius: 4 }}
            aria-label="Listing completeness"
          />
        </CardContent>
      </Card>

      {data.nudge === "asking" ? (
        <Alert
          severity="info"
          action={
            <Form method="post">
              <input type="hidden" name="intent" value="dismiss" />
              <Button type="submit" size="small" color="inherit">
                Seen it
              </Button>
            </Form>
          }
        >
          Two answers clear most of these warnings: your flat delivery price and your returns
          policy. They apply to every listing, and they take a minute in{" "}
          <RouterLink to="/dashboard/settings#delivery">Shop settings</RouterLink>.
        </Alert>
      ) : null}

      <Card>
        <CardContent>
          <Typography variant="h6" component="h2" gutterBottom>
            By listing
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Listing</TableCell>
                <TableCell align="right">Score</TableCell>
                <TableCell>What is missing</TableCell>
                <TableCell align="right">Fix</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {row.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {row.status === "published" ? "Published" : row.status}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">{row.report.score}%</TableCell>
                  <TableCell>
                    {row.report.issues.length === 0 ? (
                      <Typography variant="caption" color="text.secondary">
                        Nothing outstanding
                      </Typography>
                    ) : (
                      <Stack spacing={0.5}>
                        {row.report.issues.map((issue) => (
                          <Typography key={issue.code} variant="caption" component="div">
                            <strong>{issue.title}.</strong> {issue.detail}
                          </Typography>
                        ))}
                      </Stack>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Stack spacing={0.5} sx={{ alignItems: "flex-end" }}>
                      {Array.from(new Set(row.report.issues.map((issue) => issue.fixHref))).map(
                        (href) => (
                          <Button
                            key={href}
                            component={RouterLink}
                            to={href}
                            size="small"
                            variant="text"
                          >
                            {row.report.issues.find((issue) => issue.fixHref === href)?.fixLabel}
                          </Button>
                        ),
                      )}
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {data.rows.length === 0 ? (
            <Alert severity="info" sx={{ mt: 2 }}>
              No listings yet. <RouterLink to="/dashboard/products/new">Add your first</RouterLink>.
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Alert severity="info">
        Publishing a review, a delivery price and a returns answer is what clears the warnings in
        Google&apos;s Rich Results report. A listing with none of them still works for buyers who
        arrive from WhatsApp — it simply cannot earn a richer place in search.
      </Alert>
    </Stack>
  );
}
