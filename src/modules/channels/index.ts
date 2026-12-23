import { z } from "zod";
import { storeChannels, stores, type StoreChannelRow } from "~/lib/db/schema";
import type { Database } from "~/lib/db";
import { prepared } from "~/lib/db/prepared";
import { and, eq, getTableColumns, sql } from "drizzle-orm";
import { uuidv7 } from "~/lib/domain/ids";

export type { StoreChannelRow } from "~/lib/db/schema";

/**
 * The optional contact channels a vendor can declare for their store, on top
 * of the WhatsApp spine (`stores.whatsapp_e164`, NOT NULL).
 *
 * Two classes, and the class is the whole design:
 *
 * - **Deep-link** (`email`, `telegram`, `phone`): the value becomes a URL the
 *   *buyer* taps; Bizz holds no credentials and sends nothing. A `mailto:`,
 *   `https://t.me/` or `tel:` link is all it takes — and the tracked
 *   `/go/<channel>/<token>` hop is what counts it.
 * - **Presence** (`instagram`, `facebook`, `website`): a read-only link to a
 *   page the vendor already maintains. It builds trust; it is not an enquiry
 *   channel, so it is never tracked and never opens a chat.
 *
 * KingsChat is *not* here: it is a server-sent channel (Bizz calls a third
 * party with the vendor's consent) and keeps its own column + outbox.
 *
 * `tel:` is a presence-grade *phone* channel, deliberately not "SMS": a
 * `tel:` link hands the buyer to their own dialler and Bizz touches no
 * telecom network. The fence (AGENTS.md §4, buyer-support pack) is "no SMS
 * channel", and this obeys it — the buyer types the number themselves, no
 * carrier is invoked by the platform, and nothing is billed to Bizz.
 */

/** The kinds, in the order the storefront and settings should present them. */
export const CHANNEL_KINDS = [
  "email",
  "telegram",
  "phone",
  "instagram",
  "facebook",
  "website",
] as const;

export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/** Deep-link kinds open a conversation; presence kinds only point somewhere. */
export const CHAT_CHANNEL_KINDS = ["email", "telegram", "phone"] as const;
export type ChatChannelKind = (typeof CHAT_CHANNEL_KINDS)[number];

export const PRESENCE_CHANNEL_KINDS = ["instagram", "facebook", "website"] as const;
export type PresenceChannelKind = (typeof PRESENCE_CHANNEL_KINDS)[number];

export function isChatChannel(kind: ChannelKind): kind is ChatChannelKind {
  return (CHAT_CHANNEL_KINDS as readonly string[]).includes(kind);
}

/** Display copy for the settings screen and the contact sheet. */
export const CHANNEL_LABELS: Record<ChannelKind, { title: string; hint: string }> = {
  email: {
    title: "Email",
    hint: "Buyers open their mail app with the message prefilled. Use an address you actually check.",
  },
  telegram: {
    title: "Telegram",
    hint: "Paste your @username or a t.me/ link. Buyers tap and it opens Telegram.",
  },
  phone: {
    title: "Phone",
    hint: "A tap opens the buyer's dialler with your number. Bizz never calls or texts — this is a button for them, not an SMS channel.",
  },
  instagram: {
    title: "Instagram",
    hint: "Your shop's profile. A trust signal, not a chat — buyers still enquire through your chat channels.",
  },
  facebook: {
    title: "Facebook page",
    hint: "The shop's page. A trust signal, not a chat — buyers still enquire through your chat channels.",
  },
  website: {
    title: "Website",
    hint: "Your own site or catalog, if you have one. Shown as a plain link.",
  },
};

// ── per-kind value schemas ──────────────────────────────────────────────────
// Every schema validates the *stored* form: what the vendor typed, cleaned.
// Nothing is invented and nothing is defaulted — an empty field is "no such
// channel", which is what the storefront renders as "not declared".

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const emailValueSchema = z
  .string()
  .trim()
  .max(254)
  .regex(EMAIL_RE, "Enter a valid email address, e.g. shop@example.com");

/**
 * Telegram: a bare @handle or a full link, accepted. Both are normalised to
 * the handle so the builder never has to guess — a vendor pasting
 * `https://t.me/myshop` gets the same result as typing `@myshop`.
 */
export const telegramValueSchema = z
  .string()
  .trim()
  .max(64)
  .transform((raw) =>
    raw
      .replace(/^https?:\/\/t\.me\//i, "")
      .replace(/^@/i, "")
      .replace(/\/+$/i, ""),
  )
  .pipe(
    z
      .string()
      .min(3, "Enter your @username")
      .max(32)
      .regex(/^[a-zA-Z0-9_]+$/, "Telegram usernames are letters, numbers and underscores")
      .refine((value) => value !== "bot", "That is a reserved Telegram handle"),
  );

/**
 * Phone: E.164, same shape as the WhatsApp spine but looser on the top digit
 * (not every country's code starts 1–9 the way US/NG do) and stored with the
 * `+`. The tel: scheme wants it exactly that way.
 */
export const phoneValueSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, "Use international format, e.g. +2348012345678");

const URL_RE = /^https?:\/\/[^\s]+$/i;

/**
 * A presence URL: any http(s) link to a page the vendor maintains.
 * The hostname is checked so `https://` on its own is not stored.
 */
export const presenceUrlValueSchema = z
  .string()
  .trim()
  .max(2000)
  .regex(URL_RE, "Enter a full link starting with https://")
  .refine((url) => {
    try {
      const u = new URL(url);
      return u.hostname.length > 0;
    } catch {
      return false;
    }
  }, "Enter a valid link");

export const instagramValueSchema = z
  .string()
  .trim()
  .max(30)
  .transform((raw) => {
    // Accept "@handle", "handle", or a profile URL; normalise to the handle.
    const fromUrl = raw.match(/^https?:\/\/(www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?$/i);
    if (fromUrl) return fromUrl[2];
    return raw.replace(/^@/i, "").trim();
  })
  .pipe(z.string().min(1, "Enter your Instagram username").max(30));

const FACEBOOK_RE = /^https?:\/\/(www\.)?facebook\.com\/[A-Za-z0-9._-]+\/?$/i;

export const facebookValueSchema = z
  .string()
  .trim()
  .max(200)
  .regex(FACEBOOK_RE, "Enter your shop's Facebook page link");

/**
 * Website: any http(s) URL. The vendor's own domain or catalog — the value is
 * stored verbatim so a `www.` vs `mobile.` subdomain is never rewritten.
 */
export const websiteValueSchema = presenceUrlValueSchema;

/** All channel value schemas, keyed by kind — the settings form and the API
 *  both validate through this one map so they can never drift. */
export const channelValueSchemas: Record<ChannelKind, z.ZodType<string>> = {
  email: emailValueSchema,
  telegram: telegramValueSchema,
  phone: phoneValueSchema,
  instagram: instagramValueSchema,
  facebook: facebookValueSchema,
  website: websiteValueSchema,
};

/**
 * One channel as the API accepts it from the settings form. `active` lets a
 * vendor switch a channel off (kept for re-enabling) without losing the value;
 * an absent/undefined entry means "no row", not "row with empty value".
 */
export const channelEntrySchema = z.object({
  kind: z.enum(CHANNEL_KINDS),
  value: z.string().min(1).max(2000).optional(),
  active: z.boolean().default(true),
});

/**
 * The full patch body: a partial map of kind → entry. `null` or `""` clears
 * the channel (the row is deleted); an entry with a `value` upserts it.
 */
export type ChannelPatch = Partial<Record<ChannelKind, { value: string | null; active?: boolean }>>;

export function parseChannelPatch(raw: unknown): ChannelPatch {
  if (raw == null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("channels must be an object keyed by channel kind");
  }
  const patch: ChannelPatch = {};
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    const kind = key as ChannelKind;
    if (!(CHANNEL_KINDS as readonly string[]).includes(kind)) continue; // unknown keys ignored
    if (entry == null || entry === "") {
      patch[kind] = { value: null };
    } else if (typeof entry === "string") {
      patch[kind] = { value: entry };
    } else if (typeof entry === "object") {
      const e = entry as { value?: string; active?: boolean };
      patch[kind] = { value: e.value ?? null, active: e.active ?? true };
    }
  }
  return patch;
}

// ── per-kind link builders (pure — unit-tested like the WhatsApp ones) ────

export function buildEmailUrl(address: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** A @handle or a bare username both work; the stored form is bare. */
export function buildTelegramUrl(handle: string): string {
  const clean = handle.replace(/^@/i, "").replace(/^https?:\/\/t\.me\//i, "");
  return `https://t.me/${encodeURIComponent(clean)}`;
}

export function buildPhoneUrl(e164: string): string {
  // tel: wants the +234… form; digits-only would dial locally.
  return `tel:${e164.replace(/[^\d+]/g, "")}`;
}

/** Accepts "@handle", "handle", or a profile URL; returns the profile URL. */
export function buildInstagramUrl(handleOrUrl: string): string {
  const m = handleOrUrl.match(/^https?:\/\/(www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})/i);
  if (m) return `https://instagram.com/${m[2]}`;
  return `https://instagram.com/${handleOrUrl.replace(/^@/i, "")}`;
}

export function buildWebsiteUrl(url: string): string {
  return url; // already validated as http(s); stored verbatim.
}

/**
 * Resolve a stored channel row to the URL the storefront renders. Returns null
 * when the value cannot become a link (should not happen for validated rows,
 * but the UI degrades to "not declared" rather than showing a broken href).
 */
export function channelHref(
  row: (Pick<StoreChannelRow, "kind" | "value"> & { active?: boolean }) | null,
): string | null {
  if (!row || row.active === false) return null;
  switch (row.kind) {
    case "email":
      return `mailto:${row.value}`;
    case "telegram":
      return buildTelegramUrl(row.value);
    case "phone":
      return buildPhoneUrl(row.value);
    case "instagram":
      return buildInstagramUrl(row.value);
    case "facebook":
      return row.value;
    case "website":
      return row.value;
    default:
      return null;
  }
}

// ── persistence ─────────────────────────────────────────────────────────────

/**
 * Apply a channel patch for a store: upsert the filled kinds, delete the
 * cleared ones. Returns the store's resulting channel list (all kinds, active
 * and inactive, ordered by CHANNEL_KINDS) so the caller can show the vendor
 * exactly what will render.
 *
 * Each value is run through its kind's schema; an invalid value throws a
 * ZodError the caller maps to a 400. The WhatsApp spine is untouched here —
 * it is a separate, NOT-NULL column with its own rules.
 */
export async function applyChannelPatch(
  db: Database,
  storeId: string,
  patch: ChannelPatch,
): Promise<StoreChannelRow[]> {
  const now = new Date();
  for (const [kind, entry] of Object.entries(patch)) {
    if (!entry || entry.value == null) {
      // Cleared: delete the row (keeps "no row" = "no channel" invariant).
      await db
        .delete(storeChannels)
        .where(
          and(eq(storeChannels.storeId, storeId), eq(storeChannels.kind, kind as ChannelKind)),
        );
      continue;
    }
    const value = await channelValueSchemas[kind as ChannelKind].parseAsync(entry.value);
    const active = entry.active ?? true;
    const existing = await db
      .select({ id: storeChannels.id })
      .from(storeChannels)
      .where(and(eq(storeChannels.storeId, storeId), eq(storeChannels.kind, kind as ChannelKind)))
      .limit(1);
    if (existing[0]) {
      await db
        .update(storeChannels)
        .set({ value, active, updatedAt: now })
        .where(eq(storeChannels.id, existing[0].id));
    } else {
      await db.insert(storeChannels).values({
        id: uuidv7(),
        storeId,
        kind: kind as ChannelKind,
        value,
        active,
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  return listStoreChannels(db, storeId);
}

/** All of a store's channel rows, in CHANNEL_KINDS order (missing kinds absent). */
export async function listStoreChannels(db: Database, storeId: string): Promise<StoreChannelRow[]> {
  const rows = await prepared(db, "store-channels", (db) =>
    db
      .select()
      .from(storeChannels)
      .where(eq(storeChannels.storeId, sql.placeholder("storeId")))
      .prepare(),
  ).all({ storeId });
  return inPresentationOrder(rows);
}

/** The same rows by store slug, for a page that has not looked the store up yet. */
export async function listStoreChannelsBySlug(
  db: Database,
  slug: string,
): Promise<StoreChannelRow[]> {
  const rows = await prepared(db, "store-channels-by-slug", (db) =>
    db
      .select(getTableColumns(storeChannels))
      .from(storeChannels)
      .innerJoin(stores, eq(storeChannels.storeId, stores.id))
      .where(eq(stores.slug, sql.placeholder("slug")))
      .prepare(),
  ).all({ slug });
  return inPresentationOrder(rows);
}

/** Stable whatever order the database returns. */
function inPresentationOrder(rows: StoreChannelRow[]): StoreChannelRow[] {
  const order = new Map(CHANNEL_KINDS.map((k, i) => [k, i]));
  return rows.sort((a, b) => (order.get(a.kind) ?? 99) - (order.get(b.kind) ?? 99));
}

/**
 * A store's *active* deep-link channels, for the storefront contact sheet.
 * The WhatsApp spine is added by the caller from `stores.whatsappE164` — it
 * is never a row in this table.
 */
export async function activeChatChannels(db: Database, storeId: string) {
  const rows = await listStoreChannels(db, storeId);
  return rows.filter((row) => row.active && isChatChannel(row.kind));
}

/**
 * A store's active presence links, for the "elsewhere" row on the store page.
 */
export async function activePresenceChannels(db: Database, storeId: string) {
  const rows = await listStoreChannels(db, storeId);
  return rows.filter((row) => row.active && !isChatChannel(row.kind));
}

/**
 * The shape the app and any self-contained payload wants: for a store's active
 * channels, one row each with the display label, a link that opens on a phone
 * (`mailto:` / `tel:` / `https://`), and whether it is a *chat* channel (opens
 * a conversation the vendor answers) versus a *presence* link (points at a
 * page the vendor already runs). A vendor who declared nothing gets `[]` —
 * the app then shows only its WhatsApp button, exactly as before.
 *
 * The link is built from the stored, validated value; an unrouteable value
 * (should not happen) is skipped rather than rendered as a dead button.
 */
export type MobileChannel = {
  kind: ChannelKind;
  label: string;
  href: string;
  /** True = a conversation the vendor answers; false = a trust-signal link. */
  chat: boolean;
};

export function mobileChannelLinks(
  rows: Array<Pick<StoreChannelRow, "kind" | "value" | "active">>,
): MobileChannel[] {
  const links: MobileChannel[] = [];
  for (const row of rows) {
    if (!row.active) continue;
    const href = channelHref(row);
    if (!href) continue;
    links.push({
      kind: row.kind,
      label: CHANNEL_LABELS[row.kind].title,
      href,
      chat: isChatChannel(row.kind),
    });
  }
  // Chat channels first (the app leads with them), presence after, each in
  // the CHANNEL_KINDS presentation order.
  const order = new Map(CHANNEL_KINDS.map((k, i) => [k, i]));
  return links.sort(
    (a, b) =>
      Number(b.chat) - Number(a.chat) || (order.get(a.kind) ?? 99) - (order.get(b.kind) ?? 99),
  );
}
