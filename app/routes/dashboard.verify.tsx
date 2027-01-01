import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  Form,
  Link as RouterLink,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { cloudflareContext } from "../cloudflare";
import { requireDashboardUser } from "../guards";
import { listStoresForUser } from "~/modules/auth/session";
import {
  getStoreTrust,
  requestVerification,
  trustBadges,
  formatTenure,
} from "~/modules/trust/service";
import { humaniseResponse } from "~/modules/inbox/service";
import { readFlag } from "~/modules/platform/flags";
import { hasKycProvider, type KycEnv } from "~/modules/trust/kyc";
import { CopyButton } from "~/ui/components/CopyButton";

export const meta: MetaFunction = () => [
  { title: `Trust record — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

/**
 * The vendor's side of the Trust Passport.
 *
 * Two things a vendor can do here: see exactly what a stranger sees, and ask to
 * be verified. The page is deliberately blunt about what verification is — a
 * human checking an identity or a registration — because a badge whose meaning
 * is vague is worth less than no badge.
 *
 * When a KYC provider is chosen (the open decision in feature-roadmap §5.5) the
 * same button starts an automated check; until then it opens a queue an admin
 * works through, and every decision leaves an audit row.
 */
export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const mine = await listStoresForUser(db, user.id);
  const trust = mine[0] ? await getStoreTrust(db, mine[0].id) : null;
  const { env } = args.context.get(cloudflareContext) as {
    env: CloudflareEnvironment;
    ctx: ExecutionContext;
  };
  // The document-and-selfie path exists only when the admin has switched it on
  // *and* a provider is configured. The CAC route above it stays available
  // either way: a registered-business check needs no provider, and gating it
  // would take away something that works today.
  const kycOn = await readFlag(db, "kyc_verification");
  return {
    origin: new URL(args.request.url).origin,
    trust,
    badges: trust ? trustBadges(trust) : [],
    responseNote: trust ? humaniseResponse(trust.responseMinutes) : null,
    kycOn,
    kycProviderConfigured: hasKycProvider(env as KycEnv),
  };
}

export async function action(args: ActionFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const form = await args.request.formData();
  if (String(form.get("intent") ?? "") !== "request") return redirect("/dashboard/verify");
  try {
    await requestVerification(db, user.id, {
      storeId: String(form.get("storeId") ?? ""),
      cacNumber: String(form.get("cacNumber") ?? "") || null,
      note: String(form.get("note") ?? "") || null,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not submit that request." };
  }
  return redirect("/dashboard/verify?requested=1");
}

export default function VerifyDashboard() {
  const { origin, trust, badges, responseNote, kycOn, kycProviderConfigured } =
    useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submitting = useNavigation().state === "submitting";

  if (!trust) {
    return (
      <Alert severity="info">
        Open a shop first, then your trust record starts building itself.
      </Alert>
    );
  }

  const statusCopy: Record<string, string> = {
    none: "Not verified. You can ask us to check your identity or your CAC registration.",
    pending: "Your request is with us. A human reviews it, usually within two working days.",
    verified: "Verified. The badge appears on your store, listings and receipts.",
    rejected: "The last check did not pass. You can submit again with a clearer document.",
  };

  return (
    <Stack spacing={2}>
      <WorkspacePanel eyebrow="Trust Passport">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          What buyers see
        </Typography>
        <Typography variant="body2" color="text.secondary">
          This is generated from your shop&apos;s activity, not typed in. It is the page a buyer
          checks before sending money — share it in your bio, your chats and on receipts.
        </Typography>
      </WorkspacePanel>

      {result?.error ? <Alert severity="error">{result.error}</Alert> : null}

      <Card variant="outlined">
        <CardContent>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", mb: 1 }}>
            <Chip
              label={trust.verificationStatus}
              color={
                trust.verificationStatus === "verified"
                  ? "success"
                  : trust.verificationStatus === "rejected"
                    ? "error"
                    : trust.verificationStatus === "pending"
                      ? "warning"
                      : "default"
              }
            />
            {badges.map((badge) => (
              <Chip key={badge.id} size="small" variant="outlined" label={badge.label} />
            ))}
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {statusCopy[trust.verificationStatus] ?? ""}
          </Typography>

          <Box
            sx={{
              mt: 2,
              display: "grid",
              gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(4, 1fr)" },
              gap: 1.5,
            }}
          >
            {[
              { label: "On Bizz", value: formatTenure(trust.daysOnBizz) },
              { label: "Live listings", value: String(trust.listings) },
              { label: "Enquiries (30d)", value: String(trust.enquiries30d) },
              {
                label: "Reply speed",
                value: responseNote
                  ? responseNote.replace("usually replies ", "")
                  : "not measured yet",
              },
            ].map((item) => (
              <Box key={item.label}>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ textTransform: "uppercase", letterSpacing: "0.08em" }}
                >
                  {item.label}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 800 }}>
                  {item.value}
                </Typography>
              </Box>
            ))}
          </Box>

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 2 }}>
            <Button
              component={RouterLink}
              to={`/verify/${trust.slug}`}
              variant="outlined"
              sx={{ borderRadius: "999px" }}
            >
              Open my public page
            </Button>
            <CopyButton value={`${origin}/verify/${trust.slug}`}>Copy the link</CopyButton>
          </Stack>
        </CardContent>
      </Card>

      {trust.verificationStatus === "none" || trust.verificationStatus === "rejected" ? (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
              Ask to be verified
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              Tell us your CAC number if you have one, and what to check. We store the decision and
              a reference — never your documents.
            </Typography>
            <Box
              component={Form}
              method="post"
              sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}
            >
              <input type="hidden" name="intent" value="request" />
              <input type="hidden" name="storeId" value={trust.storeId} />
              <TextField name="cacNumber" label="CAC / RC number (optional)" size="small" />
              <TextField
                name="note"
                label="What should we check?"
                size="small"
                placeholder="My shop name matches RC 1234567"
              />
              <Box sx={{ gridColumn: { sm: "1 / -1" } }}>
                <Button
                  type="submit"
                  variant="contained"
                  disabled={submitting}
                  sx={{ borderRadius: "999px" }}
                >
                  {submitting ? "Submitting…" : "Request verification"}
                </Button>
              </Box>
            </Box>
            {/* The document-and-selfie path. Offered only when the admin has
                switched it on *and* a provider is configured: without both, the
                honest thing is to say the check is unavailable rather than take
                a document nobody will look at. The CAC route above stays
                available either way — it needs no provider. */}
            {kycOn ? (
              <Box sx={{ mt: 2 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
                  Verified ID
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {kycProviderConfigured
                    ? "Send a photo of your ID and a selfie for an automated match against the national registry. The result goes to a human reviewer before the badge appears — an automated check is evidence, never the badge itself."
                    : "The identity check is not available right now. Ask to be verified with your CAC number above instead — that route is always open."}
                </Typography>
              </Box>
            ) : null}
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
              A verified badge says an identity or registration was checked. It is not a guarantee
              of any transaction, and we never claim otherwise.
            </Typography>
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}
