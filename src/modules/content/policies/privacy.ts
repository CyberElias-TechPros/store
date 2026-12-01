import type { Policy } from "../policy-types";

/**
 * Privacy policy.
 *
 * Every claim here is a claim about code that exists. Where the software does
 * not do something a policy would normally promise — there is no data-export
 * button, no cookie banner because there are no non-essential cookies, no
 * IP-address logging — the copy says so plainly instead of implying a capability
 * we would then have to build under pressure.
 */
export const PRIVACY: Policy = {
  slug: "privacy",
  path: "/privacy",
  title: "Privacy policy",
  shortTitle: "Privacy",
  description: `What {{brand}} collects from merchants and shoppers, why, how long we keep it, and how to delete it.`,
  status: "approved",
  effectiveDate: "2026-11-30",
  sections: [
    {
      heading: "In short",
      blocks: [
        {
          kind: "list",
          items: [
            "We ask merchants for an email address and the details of what they sell. That is the whole account.",
            "There are no passwords. Sign-in is a single-use link emailed to you.",
            "Shoppers are never asked to register, and we do not record their names, email addresses, IP addresses or devices.",
            "A product view or a WhatsApp click is counted, not attributed. We know that it happened, not who did it.",
            "We do not run advertising trackers, we do not sell data, and we do not send marketing mail.",
            "You can delete your account yourself from [[your settings|/dashboard/settings]]. Listings and photos go immediately.",
          ],
        },
      ],
    },
    {
      heading: "What we collect from merchants",
      blocks: [
        {
          kind: "table",
          head: ["Data", "Why we hold it"],
          rows: [
            [
              "Email address",
              "The only sign-in credential, and how we contact you about your account",
            ],
            [
              "Business name and city",
              "Shown on your public store page so buyers know who and where you are",
            ],
            ["Store slug", "Your permanent web address, e.g. /store/mary-fashion"],
            [
              "WhatsApp number",
              "Buyers use it to message you. It is public on your listings by design",
            ],
            [
              "Product name, description, price, category, stock status",
              "The listing itself. Public and searchable",
            ],
            [
              "Product photos",
              "Stored as WebP images in three sizes so pages load on a slow connection",
            ],
            [
              "Sign-in and session records",
              "Hashed, so we can tell that you are you without holding a secret",
            ],
            ["Views and WhatsApp clicks per product per day", "Your dashboard analytics"],
          ],
        },
        {
          kind: "paragraph",
          text: "We do not ask for your BVN, bank account, NIN, national ID, or any government identification. We do not process payments, so we never hold card or transfer details.",
        },
      ],
    },
    {
      heading: "How sign-in works",
      blocks: [
        {
          kind: "paragraph",
          text: "You request a link by email. The link works once, expires after 30 minutes, and we store only its SHA-256 hash — so even someone with full access to our database cannot sign in as you from what is kept there. After that you hold a session cookie for 30 days, which is also stored on our side as a hash and can be revoked. Signing out, and deleting your account, both revoke it.",
        },
        {
          kind: "note",
          text: "Because there are no passwords, there is nothing to reuse from another site and nothing for us to leak. The trade-off is that you need access to your email address to sign in — keep it one you actually use.",
        },
      ],
    },
    {
      heading: "What we record about shoppers",
      blocks: [
        {
          kind: "paragraph",
          text: "A shopper can browse the whole marketplace and message a vendor without an account, and that is deliberate: most people in Nigeria will not create an account to buy a handbag. The cost is that we keep almost nothing about them.",
        },
        {
          kind: "table",
          head: ["Recorded", "Not recorded"],
          rows: [
            ["Product views, counted per day", "IP address"],
            ["WhatsApp clicks, counted per day", "Device or browser fingerprint"],
            [
              "For a tracked click: which product, which store, when, and the host of the page it came from (for example facebook.com)",
              "Name, email address or phone number",
            ],
            ["Search terms, to return results", "Search history tied to any person"],
          ],
        },
        {
          kind: "paragraph",
          text: "The referring host is the only trace of where a click came from, and it is stored as a hostname with no identifier attached — we can tell that clicks arrive from Facebook without being able to tell that two clicks came from the same person.",
        },
      ],
    },
    {
      heading: "Reports and abuse complaints",
      blocks: [
        {
          kind: "paragraph",
          text: "Anyone can report a listing without signing in. We store the reason you pick, any note you write (up to 1,000 characters), and the time. We do not store your email address or IP address with the report — so do not put contact details in the note unless you want them seen by the person reviewing it. Reports are rate limited to stop automated flooding.",
        },
      ],
    },
    {
      heading: "Cookies",
      blocks: [
        {
          kind: "table",
          head: ["Cookie", "Purpose", "Lifetime"],
          rows: [
            [
              "store_session",
              "Keeps you signed in. Essential; the site cannot work for merchants without it",
              "30 days, or until you sign out",
            ],
          ],
        },
        {
          kind: "paragraph",
          text: "That is the complete list. There are no advertising cookies, no analytics cookies and no third-party tracking pixels, which is why there is no cookie banner: the only cookie we set is the one you need to use the service. It is sent only over HTTPS, is not readable by scripts on the page, and is not shared with sub-domains.",
        },
        {
          kind: "note",
          text: "If bot protection is switched on, the public report form may load Cloudflare Turnstile, which sets its own cookies in your browser as part of proving you are human. It is not currently enabled.",
        },
      ],
    },
    {
      heading: "Who processes this data",
      blocks: [
        {
          kind: "table",
          head: ["Provider", "What they handle"],
          rows: [
            [
              "Cloudflare (Workers, D1, R2)",
              "Runs the application and stores the database and product photos. All merchant and listing data",
            ],
            ["Our email provider", "Delivers the sign-in link. Receives your email address"],
            [
              "WhatsApp (Meta)",
              "Nothing from us directly. When a buyer taps a listing, their own browser opens WhatsApp with the vendor's number and the product name in the message",
            ],
            ["Cloudflare Turnstile", "Only if enabled: proves a report came from a human"],
            [
              "{{brand}} administrators",
              "Listings, reports, and the moderation history needed to act on them",
            ],
          ],
        },
        {
          kind: "paragraph",
          text: "We do not sell, rent or trade personal data with anyone. We do not share data with advertisers, because we have no advertisers.",
        },
      ],
    },
    {
      heading: "How long we keep it",
      blocks: [
        {
          kind: "table",
          head: ["Data", "Retention"],
          rows: [
            ["Your account and listings", "Until you delete your account"],
            ["Sign-in links", "Hashed, and unusable after 30 minutes"],
            ["Sessions", "30 days, or until revoked"],
            ["View and click counts", "Indefinitely, aggregated per product per day"],
            [
              "Reports and moderation decisions",
              "Kept, with the listing reference removed if the listing is deleted",
            ],
            [
              "Encrypted backups",
              "Nightly. Backup files are deleted after 14 days; their checksums after 90 days",
            ],
          ],
        },
        {
          kind: "paragraph",
          text: "The backup window matters and we would rather say it than hide it: if you delete your account, your data can remain inside an encrypted backup for up to 14 days, after which that backup is destroyed. Restoring from such a backup is a rare, deliberate act, and the restore is rehearsed by an automated drill rather than attempted for the first time under pressure; it is not a way we would resurrect a deleted account.",
        },
      ],
    },
    {
      heading: "Deleting your account",
      blocks: [
        {
          kind: "paragraph",
          text: "From [[your settings page|/dashboard/settings]], type your store address to confirm. Then:",
        },
        {
          kind: "list",
          items: [
            "Your store and every product in it are removed, and your photos are deleted from image storage.",
            "Your public pages stop resolving immediately — no waiting for a cache to expire.",
            "You are signed out everywhere, and your session cannot be reused.",
            "Your email address is replaced with a placeholder of the form deleted-<your account id>@deleted.invalid — a domain reserved by internet standard so that it can never receive mail — and the account is marked suspended.",
          ],
        },
        {
          kind: "paragraph",
          text: "We keep the shell of the account rather than the row disappearing entirely, because moderation history and abuse reports reference it, and because the database holds foreign keys to it that would otherwise break. If an administrator hid one of your listings and recorded why, that record has to outlive the account — otherwise deleting an account would erase the evidence of what it did. The record no longer contains your email address, your store, your products or your photos.",
        },
        {
          kind: "paragraph",
          text: "Analytics counters stay, and reports stay with the listing reference removed, for the same reason. Signing up again with the same email creates a brand new, empty account.",
        },
        {
          kind: "note",
          text: "Administrator accounts cannot be deleted from the site, because this deployment has exactly one and removing it would leave nobody able to act on an abuse report. If you are that person and want the data gone, write to {{supportEmail}}.",
        },
      ],
    },
    {
      heading: "Security",
      blocks: [
        {
          kind: "list",
          items: [
            "HTTPS everywhere, with headers that block clickjacking, mixed content and script injection.",
            "Secrets and session tokens are stored as hashes, never in a form we can read back.",
            "Rate limits on sign-in requests, photo uploads and public reports.",
            "Backups are encrypted with AES-256 before they leave our database, and every backup is checksummed.",
            "Merchants can only read and change their own listings; the administration area is not reachable by a merchant at all.",
          ],
        },
        {
          kind: "paragraph",
          text: "No system is unbreakable. If we become aware of a breach affecting your personal data we will tell you at the address on your account and notify the Nigerian Data Protection Commission where the law requires it.",
        },
      ],
    },
    {
      heading: "Children",
      blocks: [
        {
          kind: "paragraph",
          text: "{{brand}} is for adults running a business. You must be 18 or older to create a merchant account. The marketplace is not directed at children and we do not knowingly collect data from anyone under 18.",
        },
      ],
    },
    {
      heading: "Your rights",
      blocks: [
        {
          kind: "paragraph",
          text: "Under the Nigeria Data Protection Act 2023 you can ask us about the data we hold on you, correct it, object to how it is used, ask us to move it elsewhere, and ask us to delete it. In practice:",
        },
        {
          kind: "list",
          items: [
            "See and correct your data: your [[dashboard|/dashboard]] shows every listing, and you can edit any of it yourself.",
            "Delete it: [[your settings page|/dashboard/settings]], described above.",
            "Ask us for a copy: write to {{supportEmail}}. There is no download button yet, so we will produce the export by hand and send it to you within 30 days.",
            "Complain: write to us first at {{supportEmail}}. If we do not resolve it, you can complain to the Nigeria Data Protection Commission.",
          ],
        },
      ],
    },
    {
      heading: "Where your data is processed",
      blocks: [
        {
          kind: "paragraph",
          text: "The service runs on Cloudflare's global network, so your data may be processed and stored outside Nigeria, including in jurisdictions with different data-protection laws. We keep the amount of data small enough that this is a fact worth stating rather than a risk worth hedging: an email address, a business name, a WhatsApp number, and the listings you publish yourself.",
        },
      ],
    },
    {
      heading: "Changes",
      blocks: [
        {
          kind: "paragraph",
          text: "When this page changes we update the effective date below and, if the change affects how your data is used, we email you at the address on your account before it takes effect.",
        },
      ],
    },
  ],
};
