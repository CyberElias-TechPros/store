import { Link as RouterLink, useLoaderData } from "react-router";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { BRAND_DOMAIN, BRAND_NAME } from "~/lib/brand";
import { formatMoney } from "~/lib/domain/money";
import { siteMeta } from "~/modules/seo/meta";
import { getReceiptByToken } from "~/modules/records/service";
import { buildWaMeUrl } from "~/modules/enquiries/message";
import { Breadcrumbs } from "~/ui/components/Breadcrumbs";
import { SiteFooter, SiteHeader } from "~/ui/components/SiteHeader";
import { CheckIcon, ShieldIcon, WhatsAppIcon } from "~/ui/components/icons";

/**
 * `/receipt/:token` — the buyer's copy of a sale.
 *
 * Three jobs, in order: prove what was agreed, carry the shop's identity, and
 * be printable. It is deliberately *not* a tax invoice and says so, because the
 * NRS e-invoicing system requires an IRN and a QR code that only an approved
 * Access Point Provider can issue — and an invoice that looks compliant without
 * one is worse than no invoice at all.
 *
 * The token is the credential. It is unguessable, it is only ever shown to the
 * vendor and to whoever they send it to, and it exposes nothing else: no
 * customer list, no other receipts, no store email.
 */
export async function loader({ params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const receipt = await getReceiptByToken(db, params.token ?? "");
  if (!receipt) throw new Response("Receipt not found", { status: 404, statusText: "Not Found" });
  return { receipt };
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => {
  if (!loaderData) return [{ title: `Receipt not found — ${BRAND_NAME}` }];
  return [
    { title: `Receipt ${loaderData.receipt.number} — ${loaderData.receipt.store.title}` },
    // A receipt is private. It must never be indexed, even by its token.
    { name: "robots", content: "noindex,nofollow" },
    ...siteMeta({ origin: `https://${BRAND_DOMAIN}` }),
  ];
};

export default function ReceiptPage() {
  const { receipt } = useLoaderData<typeof loader>();
  const issued = receipt.issuedAt.toLocaleDateString("en-NG", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <>
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="market-color-mode flex-1 bg-paper text-ink">
        <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
          <Breadcrumbs
            items={[
              { label: "Home", to: "/" },
              { label: receipt.store.title, to: `/store/${receipt.store.slug}` },
              { label: `Receipt ${receipt.number}` },
            ]}
          />

          <article className="mt-4 overflow-hidden rounded-card border border-line bg-card shadow-card print:border-0 print:shadow-none">
            <header className="border-b border-line bg-green-soft px-5 py-5 sm:px-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-[11px] font-extrabold tracking-[0.14em] text-green uppercase">
                    <CheckIcon className="size-3.5" aria-hidden="true" />
                    Payment received · {receipt.status === "void" ? "VOID" : "Issued"}
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight">
                    {receipt.store.title}
                  </h1>
                  <p className="text-xs text-ink-muted">
                    {BRAND_DOMAIN}/store/{receipt.store.slug}
                  </p>
                </div>
                <div className="text-right">
                  <p className="tabular text-xs font-bold text-ink-muted">{receipt.number}</p>
                  <p className="text-xs text-ink-muted">{issued}</p>
                </div>
              </div>
              {receipt.store.verified ? (
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-paper px-3 py-1 text-[11px] font-bold text-green">
                  <ShieldIcon className="size-3.5" aria-hidden="true" />
                  Verified seller
                </p>
              ) : null}
            </header>

            <div className="px-5 py-5 sm:px-7">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-[11px] font-bold tracking-wide text-ink-muted uppercase">
                    Buyer
                  </dt>
                  <dd className="font-semibold">{receipt.buyerName ?? "Walk-in customer"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold tracking-wide text-ink-muted uppercase">
                    Receipt
                  </dt>
                  <dd className="tabular font-semibold">{receipt.number}</dd>
                </div>
              </dl>

              <table className="mt-5 w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] tracking-wide text-ink-muted uppercase">
                    <th className="pb-2 font-bold">Item</th>
                    <th className="pb-2 text-right font-bold">Qty</th>
                    <th className="pb-2 text-right font-bold">Unit</th>
                    <th className="pb-2 text-right font-bold">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {receipt.items.map((item, index) => (
                    <tr key={`${item.name}-${index}`} className="border-b border-line/60">
                      <td className="py-2.5 pr-2 font-medium">{item.name}</td>
                      <td className="tabular py-2.5 text-right">{item.quantity}</td>
                      <td className="tabular py-2.5 text-right">
                        {formatMoney(item.unitMinor, receipt.currency)}
                      </td>
                      <td className="tabular py-2.5 text-right font-semibold">
                        {formatMoney(item.unitMinor * item.quantity, receipt.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <dl className="mt-4 space-y-1.5 text-sm">
                <div className="flex justify-between text-ink-2">
                  <dt>Subtotal</dt>
                  <dd className="tabular">
                    {formatMoney(receipt.subtotalMinor, receipt.currency)}
                  </dd>
                </div>
                <div className="flex justify-between text-ink-2">
                  <dt>Delivery</dt>
                  <dd className="tabular">
                    {receipt.deliveryMinor > 0
                      ? formatMoney(receipt.deliveryMinor, receipt.currency)
                      : "—"}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-line pt-2 font-display text-lg font-extrabold">
                  <dt>Total</dt>
                  <dd className="tabular">{formatMoney(receipt.totalMinor, receipt.currency)}</dd>
                </div>
              </dl>

              {receipt.note ? (
                <p className="mt-4 rounded-card border border-dashed border-line bg-paper px-3 py-2 text-xs text-ink-2">
                  {receipt.note}
                </p>
              ) : null}

              <div className="mt-5 flex flex-wrap gap-3 print:hidden">
                <a
                  href={
                    buildWaMeUrl(
                      receipt.store.whatsappE164,
                      `Hello — I have receipt ${receipt.number}. I would like to ask about it.`,
                    ) ?? "/go/whatsapp/unavailable"
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="press inline-flex items-center gap-2 rounded-full bg-wa px-4 py-2.5 text-sm font-bold text-wa-ink"
                >
                  <WhatsAppIcon className="size-4" aria-hidden="true" />
                  Message the seller
                </a>
                <RouterLink
                  to={`/verify/${receipt.store.slug}`}
                  className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-ink-2 hover:border-green/45 hover:text-green"
                >
                  <ShieldIcon className="size-4" aria-hidden="true" />
                  See the shop&apos;s record
                </RouterLink>
              </div>
            </div>

            <footer className="border-t border-line bg-paper px-5 py-4 text-[11px] leading-relaxed text-ink-muted sm:px-7">
              <p>
                This receipt was issued by the seller through {BRAND_NAME}. {BRAND_NAME} does not
                take payment, hold funds or deliver goods between a seller and a buyer — the sale
                happened directly between them.
              </p>
              <p className="mt-1.5">
                Not a VAT invoice. Nigerian e-invoicing requires an Invoice Reference Number and QR
                code from an approved Access Point Provider; this document does not carry one.
              </p>
            </footer>
          </article>

          <p className="mt-4 text-center text-xs text-ink-muted print:hidden">
            Keep this link — it is the only copy that cannot be edited by anyone.
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
