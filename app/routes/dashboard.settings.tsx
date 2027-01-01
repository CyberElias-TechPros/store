import { WorkspacePanel } from "~/ui/components/WorkspacePanel";
import { latestAppealStatus } from "~/modules/moderation/appeals";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { QRCodeSVG } from "qrcode.react";
import { DELIVERY_SCOPE_OPTIONS } from "~/modules/stores/delivery";
import { parseReturnDays, RETURN_POLICY_OPTIONS } from "~/modules/stores/returns";
import { useState } from "react";
import { eq } from "drizzle-orm";
import { Form, redirect, redirectDocument, useRevalidator, useRouteLoaderData } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import { toWhatsAppE164 } from "~/lib/location/phone";
import { normalizeWhatsAppNumber } from "~/modules/enquiries/message";
import {
  listStoreChannels,
  CHANNEL_KINDS,
  CHANNEL_LABELS,
  type ChannelKind,
} from "~/modules/channels";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { requireDashboardUser } from "../guards";
import { stores } from "~/lib/db/schema";
import { authoriseDeletion, deleteVendorAccount } from "~/modules/account/service";
import {
  clearSessionCookie,
  listStoresForUser,
  parseSessionCookie,
  revokeSession,
} from "~/modules/auth/session";
import { CopyButton } from "~/ui/components/CopyButton";
import { LocationPicker, type LocationValue } from "~/ui/components/LocationPicker";
import { LOGO_FILE_ACCEPT } from "~/ui/components/accept";
import { useToast } from "~/ui/components/Toast";

export const meta: MetaFunction = () => [
  { title: `Store settings — ${BRAND_NAME}` },
  { name: "robots", content: "noindex,nofollow" },
];

export async function loader(args: LoaderFunctionArgs) {
  const { db, user } = await requireDashboardUser(args);
  const mine = await listStoresForUser(db, user.id);
  if (mine.length === 0) throw redirect("/dashboard/onboarding");
  const rows = await db.select().from(stores).where(eq(stores.id, mine[0].id)).limit(1);
  const store = rows[0];
  if (!store) throw redirect("/dashboard/onboarding");
  // The vendor's declared channels, one row per kind. The form below renders a
  // field per kind in CHANNEL_KINDS order, and save posts them back as a
  // partial map — a cleared field clears that kind's row, nothing else.
  const channels = await listStoreChannels(db, store.id);
  const origin = new URL(args.request.url).origin;
  const error = new URL(args.request.url).searchParams.get("error");
  const storeAppeal = await latestAppealStatus(db, store.id, "store", store.id);
  return { store, channels, origin, error, storeAppeal };
}

/**
 * The only action on this page: deleting the account. Everything else here goes
 * through the JSON API, but this one must not — it ends the session, and a
 * fetch() that clears its own cookie leaves the page in a state React cannot
 * describe. A document-navigation form post redirects instead.
 */
export async function action(args: ActionFunctionArgs) {
  const { env, db, user } = await requireDashboardUser(args);
  const form = await args.request.formData();
  if (form.get("intent") !== "delete-account") {
    throw new Response("Not found", { status: 404 });
  }

  // Refuse first, and say why. Checking the typed confirmation before the role
  // would tell an admin to "type your store slug" when the real answer is that
  // admins cannot self-delete at all.
  if (!authoriseDeletion(user).allowed) {
    return redirect("/dashboard/settings?error=admin");
  }

  // Confirmation is the store slug, typed by hand. A destructive action that
  // deletes a vendor's public catalogue should not be one stray click away, and
  // the slug is the one string they are certain to know.
  const mine = await listStoresForUser(db, user.id);
  const confirm = String(form.get("confirm") ?? "").trim();
  if (!mine[0] || confirm !== mine[0].slug) {
    return redirect("/dashboard/settings?error=confirm");
  }

  const outcome = await deleteVendorAccount({ db, media: env.MEDIA, userId: user.id });
  if (!outcome.ok) {
    return redirect(`/dashboard/settings?error=${outcome.reason}`);
  }

  // Revoke the stored session as well as clearing the cookie: a copy of the
  // cookie taken before this moment must stop working now.
  await revokeSession(db, parseSessionCookie(args.request.headers.get("cookie")));
  const secure = new URL(args.request.url).protocol === "https:";
  return redirectDocument("/login?deleted=1", {
    headers: { "Set-Cookie": clearSessionCookie({ secure }) },
  });
}

type ApiBody = { success: boolean; error?: { message: string } };

export default function Settings() {
  const {
    store,
    channels,
    origin,
    error: actionError,
    storeAppeal,
  } = useRouteLoaderData("routes/dashboard.settings") as {
    store: {
      id: string;
      slug: string;
      status: string;
      title: string;
      description: string | null;
      address: string | null;
      city: string | null;
      state: string | null;
      cityId: number | null;
      stateId: number | null;
      whatsappE164: string;
      country: string;
      logoKey: string | null;
      deliveryTerms: string | null;
      paymentTerms: string | null;
      /**
       * Whether the store accepts payment on delivery (migration 0027). Three
       * states that must stay distinct: null = never asked, true = accepts,
       * false = does not.
       */
      payOnDelivery: boolean | null;
      /** When the shop is open, in the vendor's own words. Null = not said. */
      tradingHours: string | null;
      /** A pasted map link. Null = not said. */
      mapUrl: string | null;
      /** Opt-in: the vendor's KingsChat user id, or null if they have not. */
      kingschatUserId: string | null;
      /** The vendor's own number for a `tel:` link (#26). Null = not published. */
      phoneE164: string | null;
      /**
       * How this vendor takes payment (#43). A statement about the vendor, not
       * a checkout step — Bizz does not hold money.
       */
      paymentMethods: "unknown" | "cash" | "transfer" | "cash_or_transfer";
      /** Structured delivery; all null until the vendor says. */
      deliversTo: "nationwide" | "local" | "pickup" | null;
      deliveryFeeMinor: number | null;
      deliveryEtaDays: number | null;
      deliveryAreas: string | null;
      /** NULL = never asked, 0 = no returns, N = a window in days. */
      returnDays: number | null;
      /** Null for stores created before the clickwrap was recorded. */
      rulesAcceptedAt: Date | null;
    };
    /** The store's declared channel rows; empty for "WhatsApp only". */
    channels: Array<{
      kind: ChannelKind;
      value: string;
      active: boolean;
    }>;
    origin: string;
    error: string | null;
    storeAppeal: import("~/modules/moderation/appeals").AppealStatus | null;
  };
  const revalidator = useRevalidator();
  const { show } = useToast();

  const [title, setTitle] = useState(store.title);
  const [description, setDescription] = useState(store.description ?? "");
  const [location, setLocation] = useState<LocationValue>({
    country: store.country,
    stateId: store.stateId,
    stateName: store.state ?? "",
    cityId: store.cityId,
    cityName: store.city ?? "",
  });
  const [address, setAddress] = useState(store.address ?? "");
  const [deliveryTerms, setDeliveryTerms] = useState(store.deliveryTerms ?? "");
  const [paymentTerms, setPaymentTerms] = useState(store.paymentTerms ?? "");
  // "" = never asked, which is not the same answer as "no" (false). The
  // distinction is why the column is nullable and why the public page stays
  // silent until the vendor picks something.
  const [payOnDelivery, setPayOnDelivery] = useState<"" | "yes" | "no">(
    store.payOnDelivery === null ? "" : store.payOnDelivery ? "yes" : "no",
  );
  const [kingschatUserId, setKingschatUserId] = useState(store.kingschatUserId ?? "");
  const [phoneE164, setPhoneE164] = useState(store.phoneE164 ?? "");
  const [paymentMethods, setPaymentMethods] = useState(store.paymentMethods);
  // The scope is the switch: choosing one reveals the fee and the ETA, because
  // "₦2,500" means nothing until the vendor says where it delivers.
  const [deliversTo, setDeliversTo] = useState<"" | "nationwide" | "local" | "pickup">(
    store.deliversTo ?? "",
  );
  const [deliveryFee, setDeliveryFee] = useState(
    store.deliveryFeeMinor !== null ? (store.deliveryFeeMinor / 100).toString() : "",
  );
  const [deliveryEta, setDeliveryEta] = useState(
    store.deliveryEtaDays !== null ? String(store.deliveryEtaDays) : "",
  );
  const [deliveryAreas, setDeliveryAreas] = useState(store.deliveryAreas ?? "");
  // "" = never asked, which is not the same answer as "no returns" (0). The
  // distinction is why the column is nullable and why the public page stays
  // silent until the vendor picks something.
  const [returnDays, setReturnDays] = useState(
    store.returnDays !== null ? String(store.returnDays) : "",
  );
  const [tradingHours, setOpeningHours] = useState(store.tradingHours ?? "");
  const [mapUrl, setMapUrl] = useState(store.mapUrl ?? "");
  const [whatsapp, setWhatsapp] = useState(store.whatsappE164);

  // The optional channel values. One state entry per kind, keyed so a save
  // posts the whole map back: a value the vendor cleared is sent as `null`
  // and the row is deleted; a value they filled is upserted. Kinds they never
  // touched send nothing, so an untouched page saves nothing new.
  const [channelValues, setChannelValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const row of channels) initial[row.kind] = row.value;
    return initial;
  });
  const setChannelValue = (kind: ChannelKind, value: string) =>
    setChannelValues((prev) => ({ ...prev, [kind]: value }));
  /** The number exactly as it will be saved and as buyers' chats will open it.
   *  National formats (with or without the trunk 0) take the store's own
   *  country code rather than an assumed one — guessing "+234" for a Ghanaian
   *  store would hand the vendor a test link to somebody else's phone. */
  const whatsappE164 = toWhatsAppE164(whatsapp, store.country);
  const whatsappValid = whatsappE164 !== "" && /^\+[1-9]\d{7,14}$/.test(whatsappE164);
  /** Valid international digits for the "test my chat" link, or null while the
   *  field holds something WhatsApp could not route. */
  const testDigits = whatsappValid ? normalizeWhatsAppNumber(whatsappE164) : null;
  const testHref = testDigits
    ? `https://wa.me/${testDigits}?text=${encodeURIComponent("Testing my " + BRAND_NAME + " store link — this is the number buyers will message.")}`
    : null;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const storeUrl = `${origin}/store/${store.slug}`;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const e164 = whatsappE164;
      const res = await fetch(`/api/v1/stores/${store.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          // The place as picked (id) or typed (text); the server derives the
          // canonical names from the id and resolves the text when it can.
          cityId: location.cityId,
          city: location.cityName.trim() || null,
          stateId: location.stateId,
          state: location.stateName.trim() || null,
          address: address.trim() || null,
          deliveryTerms: deliveryTerms.trim() || null,
          paymentTerms: paymentTerms.trim() || null,
          payOnDelivery: payOnDelivery === "" ? null : payOnDelivery === "yes" ? true : false,
          tradingHours: tradingHours.trim() || null,
          // An empty box clears the link; anything else is validated as a full
          // http(s) URL by the server, so a pasted "javascript:" string cannot
          // become a stored XSS on the vendor's own store page.
          mapUrl: mapUrl.trim() || null,
          // Null clears the opt-in. A vendor who removes this stops being
          // messaged there; nothing already queued is affected.
          kingschatUserId: kingschatUserId.trim() || null,
          // The same `+234…` convention as the WhatsApp number: a bare
          // "0803…" is not a phone number a `tel:` link can dial.
          phoneE164: phoneE164.trim() ? phoneE164.trim() : null,
          paymentMethods,
          // Clearing the scope clears the numbers with it: a fee with no scope
          // is a number with no meaning, and the server would store it forever.
          deliversTo: deliversTo || null,
          deliveryFeeMinor:
            deliversTo && deliveryFee.trim()
              ? Math.max(0, Math.round(Number(deliveryFee.replace(/[^\d.]/g, "")) * 100))
              : null,
          deliveryEtaDays:
            deliversTo && deliveryEta.trim()
              ? Math.min(90, Math.max(0, Number.parseInt(deliveryEta, 10)))
              : null,
          deliveryAreas: deliversTo === "local" ? deliveryAreas.trim() || null : null,
          returnDays: parseReturnDays(returnDays),
          whatsappE164: e164,
          // The optional channels, one key per kind. Only send the kinds the
          // form knows about: a cleared field becomes null (delete the row), a
          // filled one upserts. Kinds never rendered send nothing, so saving
          // the page without touching channels leaves them exactly as they were.
          channels: Object.fromEntries(
            CHANNEL_KINDS.filter((k) => channelValues[k] !== undefined).map((k) => [
              k,
              channelValues[k]?.trim() || null,
            ]),
          ),
        }),
      });
      const body = (await res.json()) as ApiBody;
      if (!body.success) {
        setError(body.error?.message ?? "Could not save.");
        return;
      }
      show("Settings saved");
      revalidator.revalidate();
    } catch {
      setError("Network error — try again.");
    } finally {
      setSaving(false);
    }
  }

  const [appealMessage, setAppealMessage] = useState("");
  const [appealBusy, setAppealBusy] = useState(false);
  const [appealError, setAppealError] = useState<string | null>(null);
  async function submitStoreAppeal() {
    if (appealBusy || appealMessage.trim().length < 20) return;
    setAppealBusy(true);
    setAppealError(null);
    try {
      const response = await fetch(`/api/v1/stores/${store.id}/appeal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: appealMessage }),
      });
      const body = (await response.json()) as ApiBody;
      if (!body.success) {
        setAppealError(body.error?.message ?? "Could not send your appeal.");
        if (response.status === 409) revalidator.revalidate();
        return;
      }
      setAppealMessage("");
      show("Appeal submitted for review");
      await revalidator.revalidate();
    } catch {
      setAppealError("Could not reach appeals. Your message is still here; try again.");
    } finally {
      setAppealBusy(false);
    }
  }

  async function uploadLogo(file: File) {
    if (file.size > 2 * 1024 * 1024) {
      show("Logo must be 2 MB or smaller", "error");
      return;
    }
    const form = new FormData();
    form.append("file", file);
    form.append("scope", "logos");
    const res = await fetch("/api/v1/media/uploads", { method: "POST", body: form });
    const body = (await res.json()) as
      { success: true; data: { key: string } } | { success: false; error: { message: string } };
    if (!body.success) {
      show(body.error.message ?? "Upload failed", "error");
      return;
    }
    const patchRes = await fetch(`/api/v1/stores/${store.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ logoKey: body.data.key }),
    });
    const patchBody = (await patchRes.json()) as ApiBody;
    if (!patchBody.success) {
      show("Logo upload failed", "error");
      return;
    }
    show("Logo updated");
    revalidator.revalidate();
  }

  return (
    <Stack spacing={3}>
      <WorkspacePanel eyebrow="Storefront setup">
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800 }}>
          Store settings
        </Typography>
        <Typography variant="body2" color="text.secondary">
          What buyers see on your storefront and WhatsApp enquiries.
        </Typography>
        {/* Clickwrap has a receipt: the date the rules were accepted at store
            creation, so "I never agreed to that" is a question with an
            answer. */}
        {/*
          A null date is not a cosmetic gap. Stores created before the clickwrap
          was recorded — including the seeded demo store — have no row value, and
          calling `.toLocaleDateString()` on it threw, taking the whole settings
          page down with a 500 for every vendor whose store predates it.
        */}
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
          {store.rulesAcceptedAt ? (
            <>
              Merchant rules accepted{" "}
              {store.rulesAcceptedAt.toLocaleDateString("en-NG", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
              , at store creation.
            </>
          ) : (
            <>Merchant rules apply to this store. The acceptance date was not recorded.</>
          )}
        </Typography>
      </WorkspacePanel>

      {store.status === "suspended" || storeAppeal ? (
        <Card variant="outlined">
          <CardContent>
            <Stack spacing={1.5}>
              <Typography component="h2" variant="h6">
                Store moderation
              </Typography>
              {store.status === "suspended" ? (
                <Alert severity="warning">Your store is suspended and buyers cannot see it.</Alert>
              ) : null}
              {storeAppeal ? (
                <Typography role="status">
                  {storeAppeal === "open"
                    ? "Appeal pending review"
                    : storeAppeal === "upheld"
                      ? "Appeal decided: suspension upheld"
                      : "Appeal decided: suspension overturned"}
                </Typography>
              ) : null}
              {appealError ? <Alert severity="error">{appealError}</Alert> : null}
              {store.status === "suspended" && storeAppeal !== "open" ? (
                <>
                  <TextField
                    label="Why should your store be restored?"
                    multiline
                    minRows={3}
                    value={appealMessage}
                    onChange={(event) => setAppealMessage(event.target.value)}
                    helperText="20–2,000 characters. Only the moderation team can see this."
                    slotProps={{ htmlInput: { maxLength: 2000 } }}
                  />
                  <Button
                    onClick={submitStoreAppeal}
                    disabled={appealBusy || appealMessage.trim().length < 20}
                    variant="outlined"
                  >
                    Submit store appeal
                  </Button>
                </>
              ) : null}
            </Stack>
          </CardContent>
        </Card>
      ) : null}
      <Card variant="outlined">
        <CardContent>
          <Stack spacing={2.5}>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <TextField
              label="Business name"
              fullWidth
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <TextField
              label="About your store"
              fullWidth
              multiline
              minRows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              helperText="What you sell and what makes your store distinctive"
            />
            {/* The country stays put: it decides the currency and how the
                WhatsApp number is read. State and city come from the canonical
                place list so this store counts under one spelling of its city. */}
            <LocationPicker
              value={location}
              onChange={setLocation}
              showCountry={false}
              cityRequired={false}
            />
            <TextField
              label="Street address (optional)"
              fullWidth
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              helperText="Shown on your store page under your city."
              slotProps={{ htmlInput: { maxLength: 300 } }}
            />
            {/* The trade terms, editable where everything else about the store
                is editable. They render above the chat button on the store
                page — the place a buyer decides whether a chat is safe. */}
            {/* Structured delivery. The scope is required to reveal the rest:
                a fee with no scope is a number about nothing, and the store
                page refuses to show a delivery line until the vendor says
                where. Empty (the default) means the badge does not appear at
                all, which is honest for a vendor who has not decided. */}
            <TextField
              label="Delivery"
              fullWidth
              select
              value={deliversTo}
              onChange={(e) =>
                setDeliversTo(e.target.value as "" | "nationwide" | "local" | "pickup")
              }
              helperText="Where your buyers are, roughly. Leave blank if you have not decided."
            >
              <MenuItem value="">
                <em>Not saying</em>
              </MenuItem>
              {DELIVERY_SCOPE_OPTIONS.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            {deliversTo ? (
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  label="Delivery fee (₦)"
                  fullWidth
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value.replace(/[^\d.]/g, ""))}
                  helperText="Empty means you agree it in the chat. 0 means free."
                  slotProps={{ htmlInput: { inputMode: "decimal" } }}
                />
                <TextField
                  label="How many days"
                  fullWidth
                  value={deliveryEta}
                  onChange={(e) => setDeliveryEta(e.target.value.replace(/[^\d]/g, ""))}
                  helperText="Buyers plan around this. Empty means you have not said."
                  slotProps={{ htmlInput: { inputMode: "numeric" } }}
                />
              </Stack>
            ) : null}
            {deliversTo === "local" ? (
              <TextField
                label="Which areas"
                fullWidth
                value={deliveryAreas}
                onChange={(e) => setDeliveryAreas(e.target.value)}
                helperText="The towns, areas or estates you actually reach."
                slotProps={{ htmlInput: { maxLength: 200 } }}
              />
            ) : null}
            <TextField
              label="More about delivery (optional)"
              fullWidth
              multiline
              minRows={2}
              value={deliveryTerms}
              onChange={(e) => setDeliveryTerms(e.target.value)}
              helperText="Shown on your store page above the chat button."
              slotProps={{ htmlInput: { maxLength: 400 } }}
            />
            {/* Returns. One question, three honest answers: not saying, no
                returns, or a window. The public page and the merchant-listing
                markup both stay silent until the vendor picks one, because
                "7-day returns" under a marketplace's logo reads as the
                marketplace's promise and this one is the seller's. */}
            <TextField
              label="Returns"
              fullWidth
              select
              value={returnDays}
              onChange={(e) => setReturnDays(e.target.value)}
              helperText="Shown on your listings. Leave blank if you have not decided."
            >
              {RETURN_POLICY_OPTIONS.map((option) => (
                <MenuItem key={option.value || "unset"} value={option.value}>
                  {option.value === "" ? <em>{option.label}</em> : option.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="How you accept payment"
              fullWidth
              multiline
              minRows={2}
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value)}
              helperText="Buyers are warned never to pay in advance for goods they have not seen. Your terms are what they compare a chat against."
              slotProps={{ htmlInput: { maxLength: 400 } }}
            />
            {/*
              Pay on delivery, as a declared answer rather than a sentence.

              "Pay on delivery" is the phrase that reassures a Nigerian buyer
              more than any other, and it is the question asked before almost
              anything else — but as free text inside the payment terms it could
              not be filtered, badged, or prefilled into the chat message that
              asks the question. A select makes it a fact.

              The empty option is deliberate: a vendor who has not decided is
              not the same as a vendor who refuses, and the public page stays
              silent until they pick. Publishing "payment before delivery" for a
              shop that never answered would be a promise the platform is not
              entitled to make.
            */}
            <TextField
              select
              label="Pay on delivery"
              fullWidth
              value={payOnDelivery}
              onChange={(e) => setPayOnDelivery(e.target.value as "" | "yes" | "no")}
              helperText="Buyers filter for this. Leave it unset if you have not decided — the page stays silent rather than guessing."
            >
              <MenuItem value="">
                <em>Not set</em>
              </MenuItem>
              <MenuItem value="yes">Yes — I accept payment on delivery</MenuItem>
              <MenuItem value="no">No — payment before delivery</MenuItem>
            </TextField>

            {/*
              Opening hours and a map link.

              A vendor with a physical shop is asked "are you open now?" and
              "where exactly are you?" before almost anything else, and both
              used to cost a round trip in the chat.

              Hours are prose, not a seven-day grid, deliberately: a Nigerian
              shop's hours are routinely "Mon–Sat 9–7, closed when I travel",
              and forcing a vendor into a grid would make them publish a
              fiction. The buyer reads a sentence; the vendor writes one.
            */}
            <TextField
              label="Opening hours (optional)"
              fullWidth
              value={tradingHours}
              onChange={(e) => setOpeningHours(e.target.value)}
              placeholder="Mon–Sat 9am–7pm, closed Sundays"
              helperText="Write it the way you would say it. Buyers see this before they message you."
              slotProps={{ htmlInput: { maxLength: 300 } }}
            />
            <TextField
              label="Map link (optional)"
              fullWidth
              value={mapUrl}
              onChange={(e) => setMapUrl(e.target.value.trim())}
              placeholder="https://maps.google.com/…"
              helperText="Paste a link from Google Maps or any map app. A pasted link beats a pin we guess from the address — a wrong pin is worse than no pin."
              slotProps={{ htmlInput: { maxLength: 500, type: "url" } }}
            />

            {/*
              KingsChat notifications, opt-in by id.

              The reason this is a box and not a checkbox is that KingsChat's
              send API addresses a *user id*, not a phone number and not an
              email — so there is nothing to switch on until the vendor tells us
              which account to message. "Find your id in your KingsChat profile"
              is the instruction because that is genuinely where it is.

              Empty is the default and means no notifications: a marketplace
              that messages a vendor on a network they never asked for is spam,
              however useful the message.
            */}
            <TextField
              label="KingsChat user id (optional)"
              fullWidth
              value={kingschatUserId}
              onChange={(e) => setKingschatUserId(e.target.value.trim())}
              placeholder="e.g. mary_fashion"
              helperText={
                kingschatUserId
                  ? "You will get a KingsChat message when a buyer enquires. Leave it empty to turn this off."
                  : "Get a KingsChat message when a buyer enquires. Find your id in your KingsChat profile — it is not your phone number."
              }
              slotProps={{
                htmlInput: { maxLength: 64, autoCapitalize: "none", spellCheck: false },
              }}
            />
            {/* A second door, published only when the vendor chooses (#26).
                The WhatsApp number above stays the primary contact: a `tel:`
                link rings the vendor rather than opening a chat, and a phone
                number is theirs to give away. */}
            <TextField
              label="Phone number for calls (optional)"
              fullWidth
              value={phoneE164}
              onChange={(e) => setPhoneE164(e.target.value)}
              placeholder="+2348031234567"
              helperText={
                phoneE164
                  ? "Buyers will see a Call the store button next to the WhatsApp button."
                  : "Leave empty to keep WhatsApp as your only contact channel. Buyers will not see a call button."
              }
              slotProps={{
                htmlInput: { maxLength: 20, inputMode: "tel", spellCheck: false },
              }}
            />
            {/* How the vendor takes payment (#43). A statement about the shop,
                not a checkout step: Bizz never holds the money, so this is the
                vendor telling buyers what to expect when they message. */}
            <TextField
              label="How you take payment"
              fullWidth
              select
              value={paymentMethods}
              onChange={(e) =>
                setPaymentMethods(
                  e.target.value as "unknown" | "cash" | "transfer" | "cash_or_transfer",
                )
              }
              helperText="Shown on your store page. Leave it unstated and buyers see nothing."
            >
              <MenuItem value="unknown">Not stated</MenuItem>
              <MenuItem value="cash">Cash on collection or delivery</MenuItem>
              <MenuItem value="transfer">Bank transfer</MenuItem>
              <MenuItem value="cash_or_transfer">Cash or bank transfer</MenuItem>
            </TextField>
            {/* The single highest-consequence field in the product. Every
                "Chat to buy" bubble on the storefront opens a conversation with
                this number, and a wrong digit loses sales silently — so it gets
                its own heading, the consequence in the helper text, and a test
                link that proves the wiring before a sale depends on it. */}
            <Box sx={{ borderTop: 1, borderColor: "divider", pt: 2.5 }}>
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.75 }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                  Where your chats land
                </Typography>
                <Chip size="small" color="success" label="this is the number buyers message" />
              </Stack>
              <TextField
                label="WhatsApp number"
                fullWidth
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                sx={{ mt: 1.5 }}
                error={whatsapp.trim().length > 0 && !whatsappValid}
                helperText={
                  whatsappValid
                    ? `Buyers' chats will open ${whatsappE164}. A wrong digit does not error — it just sends your buyers to somebody else.`
                    : "Local format (08012345678) or international (+2348012345678)."
                }
              />
              {testHref ? (
                <Button
                  component="a"
                  href={testHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  size="small"
                  variant="outlined"
                  sx={{ mt: 1.5 }}
                >
                  Test my chat — message myself ↗
                </Button>
              ) : null}
            </Box>

            {/*
              The vendor's optional contact channels, on top of the WhatsApp
              spine above. Two groups, matching the storefront's contact sheet:

              "Other ways to reach you" (email, Telegram, phone) — each becomes
              a button a buyer can tap; the value is validated per kind on the
              server so a wrong shape is rejected, not stored.

              "Find you elsewhere" (Instagram, Facebook, website) — plain links
              to a page the vendor maintains. A trust signal, not a chat.

              A field left empty is cleared on save (its row is deleted), so
              the storefront renders exactly what the vendor actually declared.
              Nothing here is defaulted or invented: a channel only shows when
              the vendor filled in its value.
            */}
            <Box sx={{ borderTop: 1, borderColor: "divider", pt: 2.5 }}>
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.75 }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                  Other ways to reach you
                </Typography>
                <Chip size="small" label="optional" />
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
                Each one you fill in shows up on your product and store page. Leave it empty to hide
                it.
              </Typography>
              {(Object.keys(CHANNEL_LABELS) as ChannelKind[])
                .filter((kind) => kind === "email" || kind === "telegram" || kind === "phone")
                .map((kind) => (
                  <TextField
                    key={kind}
                    label={`${CHANNEL_LABELS[kind].title} (optional)`}
                    fullWidth
                    value={channelValues[kind] ?? ""}
                    onChange={(e) => setChannelValue(kind, e.target.value)}
                    placeholder={
                      kind === "email"
                        ? "shop@example.com"
                        : kind === "telegram"
                          ? "@yourshop or t.me/yourshop"
                          : "+2348012345678"
                    }
                    helperText={CHANNEL_LABELS[kind].hint}
                    slotProps={{
                      htmlInput: {
                        maxLength: kind === "phone" ? 16 : 80,
                        autoCapitalize: kind === "telegram" ? "none" : undefined,
                        spellCheck: false,
                      },
                    }}
                    sx={{ mt: 1.5 }}
                  />
                ))}
            </Box>

            <Box sx={{ borderTop: 1, borderColor: "divider", pt: 2.5 }}>
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.75 }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                  Find you elsewhere
                </Typography>
                <Chip size="small" label="links, not chat" />
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
                Pages you already run. Shown to buyers so they can recognise you — they never open a
                chat.
              </Typography>
              {(Object.keys(CHANNEL_LABELS) as ChannelKind[])
                .filter((kind) => kind === "instagram" || kind === "facebook" || kind === "website")
                .map((kind) => (
                  <TextField
                    key={kind}
                    label={`${CHANNEL_LABELS[kind].title} (optional)`}
                    fullWidth
                    value={channelValues[kind] ?? ""}
                    onChange={(e) => setChannelValue(kind, e.target.value)}
                    placeholder={
                      kind === "instagram"
                        ? "@yourshop"
                        : kind === "facebook"
                          ? "https://facebook.com/yourshop"
                          : "https://yourshop.com"
                    }
                    helperText={CHANNEL_LABELS[kind].hint}
                    slotProps={{
                      htmlInput: {
                        maxLength: kind === "website" ? 200 : 200,
                        autoCapitalize: "none",
                        spellCheck: false,
                      },
                    }}
                    sx={{ mt: 1.5 }}
                  />
                ))}
            </Box>
            <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
              {store.logoKey ? (
                <Box
                  component="img"
                  src={`/media/${store.logoKey}`}
                  alt="Store logo"
                  sx={{ width: 56, height: 56, borderRadius: 2, objectFit: "cover" }}
                />
              ) : null}
              <Button variant="outlined" component="label">
                {store.logoKey ? "Change logo" : "Upload logo"}
                <input
                  hidden
                  type="file"
                  accept={LOGO_FILE_ACCEPT}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadLogo(file);
                    e.target.value = "";
                  }}
                />
              </Button>
            </Stack>
            <Box sx={{ textAlign: "right" }}>
              <Button
                variant="contained"
                size="large"
                disabled={saving || title.trim().length < 2 || !whatsappValid}
                onClick={save}
                startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
              >
                {saving ? "Saving…" : "Save settings"}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>

      <Card variant="outlined">
        <CardContent>
          <Typography variant="subtitle2" color="text.secondary" gutterBottom>
            Share your store
          </Typography>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={3}
            sx={{ alignItems: { sm: "center" } }}
          >
            <Box
              sx={{
                bgcolor: "background.default",
                p: 1.5,
                borderRadius: 2,
                display: "inline-block",
              }}
            >
              <QRCodeSVG value={storeUrl} size={132} marginSize={1} />
            </Box>
            <Stack spacing={1.5} sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography
                variant="body1"
                sx={{
                  fontFamily: "monospace",
                  bgcolor: "background.default",
                  px: 1.5,
                  py: 0.75,
                  borderRadius: 1,
                  overflowWrap: "anywhere",
                  fontSize: { xs: 14, sm: 16 },
                }}
              >
                {storeUrl}
              </Typography>
              <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                <CopyButton value={storeUrl}>Copy link</CopyButton>
                <CopyButton value={`Shop with me: ${storeUrl}`}>Copy for Status</CopyButton>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                Print the QR code on packaging and business cards.
              </Typography>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Card variant="outlined" sx={{ borderColor: "error.main" }}>
        <CardContent>
          <Stack spacing={2}>
            <Box>
              <Typography variant="subtitle2" color="error" gutterBottom>
                Delete your account
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Removes your store, every product and all of its photos from the site, then signs
                you out. Your email address is erased. Click counts and any moderation record stay
                as anonymous totals, because those are records about the marketplace rather than
                about you. This cannot be undone.
              </Typography>
            </Box>
            {actionError === "confirm" ? (
              <Alert severity="error">
                Type <strong>{store.slug}</strong> exactly to confirm.
              </Alert>
            ) : null}
            {actionError === "admin" ? (
              <Alert severity="error">
                Admin accounts cannot delete themselves — another admin has to remove yours, so the
                moderation history keeps a valid actor.
              </Alert>
            ) : null}
            <Form method="post">
              <input type="hidden" name="intent" value="delete-account" />
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={2}
                sx={{ alignItems: { sm: "flex-end" } }}
              >
                <TextField
                  name="confirm"
                  label={`Type ${store.slug} to confirm`}
                  size="small"
                  autoComplete="off"
                  sx={{ flexGrow: 1 }}
                />
                <Button type="submit" color="error" variant="outlined">
                  Delete my account
                </Button>
              </Stack>
            </Form>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
