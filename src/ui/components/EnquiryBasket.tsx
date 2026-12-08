import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import { Link } from "react-router";
import {
  addBasketItem,
  basketKey,
  BASKET_LIMIT,
  BASKET_QUANTITY_LIMIT,
  type BasketItem,
} from "~/modules/enquiries/basket";
import { WhatsAppButton } from "./WhatsAppButton";

const STORAGE_KEY = "bizz-enquiry-list-v1";
const savedStores = z.record(
  z.string().min(1).max(100),
  z
    .array(
      z.object({
        slug: z.string().min(1).max(200),
        variant: z.string().min(1).max(250).nullable(),
        title: z.string().min(1).max(1000),
        query: z
          .string()
          .max(1800)
          .regex(/^(?:\?|$)/),
        quantity: z.number().int().min(1).max(BASKET_QUANTITY_LIMIT),
      }),
    )
    .max(BASKET_LIMIT),
);
const Basket = createContext<{
  ready: boolean;
  stores: Record<string, BasketItem[]>;
  update: (store: string, updater: (rows: BasketItem[]) => BasketItem[]) => void;
} | null>(null);

/** Temporary tab state, not an account, order, reservation, or checkout. */
export function EnquiryBasketProvider({ children }: { children: ReactNode }) {
  const [snapshot, setStores] = useState<Record<string, BasketItem[]> | null>(null);
  const ready = snapshot !== null;
  useEffect(() => {
    let initial: Record<string, BasketItem[]> = {};
    try {
      const saved = savedStores.safeParse(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}"));
      if (saved.success) initial = saved.data;
    } catch {
      /* Blocked storage falls back to temporary memory. */
    }
    // This per-tab storage exists only after client hydration. Initialize once
    // and defer opening the add control until the old list has been read.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStores(initial);
  }, []);
  useEffect(() => {
    if (!snapshot) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      /* Memory still works. */
    }
  }, [snapshot]);
  return (
    <Basket.Provider
      value={{
        ready,
        stores: snapshot ?? {},
        update: (store, updater) =>
          setStores((previous) => ({
            ...previous,
            [store]: updater(previous && Object.hasOwn(previous, store) ? previous[store]! : []),
          })),
      }}
    >
      {children}
    </Basket.Provider>
  );
}

function useBasket(store: string) {
  const basket = useContext(Basket);
  if (!basket) throw new Error("Enquiry basket provider missing");
  return {
    ready: basket.ready,
    rows: Object.hasOwn(basket.stores, store) ? basket.stores[store]! : [],
    update: (updater: (rows: BasketItem[]) => BasketItem[]) => basket.update(store, updater),
  };
}

const control =
  "min-h-11 rounded-lg border border-line px-3 py-2 text-sm font-semibold focus-visible:outline-2 disabled:opacity-50";

export function EnquiryBasketPanel({
  store,
  item,
}: {
  store: string;
  item?: Omit<BasketItem, "quantity">;
}) {
  const { ready, rows, update } = useBasket(store);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<{
    href: string;
    message: string;
    rows: BasketItem[];
  } | null>(null);
  const prior = item && rows.find((row) => basketKey(row) === basketKey(item));
  const limit =
    item && (prior ? prior.quantity >= BASKET_QUANTITY_LIMIT : rows.length >= BASKET_LIMIT);

  async function prepare() {
    setBusy(true);
    setPrepared(null);
    setError("");
    try {
      const response = await fetch(`/enquiry-basket/${encodeURIComponent(store)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          rows.map(({ slug, variant, quantity }) => ({ slug, variant, quantity })),
        ),
      });
      const data = (await response.json()) as { message?: string; href?: string };
      if (!response.ok || !data.href?.startsWith("https://wa.me/") || !data.message) {
        setError(!response.ok && data.message ? data.message : "Could not prepare your enquiry.");
        return;
      }
      setPrepared({ href: data.href, message: data.message, rows });
    } catch {
      setError("Could not reach the catalogue. Try again; your list is still here.");
    } finally {
      setBusy(false);
    }
  }

  if (!ready || (!item && !rows.length)) return null;
  return (
    <section
      aria-label="Store enquiry list"
      className="mt-3 space-y-3 rounded-card border border-line bg-paper p-3 text-sm text-ink sm:p-4"
    >
      <h2 className="font-display text-base font-bold">Enquiry list</h2>
      {item ? (
        <button
          className={control}
          type="button"
          disabled={limit || busy}
          onClick={() => {
            setError("");
            update((current) => addBasketItem(current, item));
          }}
        >
          Add to enquiry list
        </button>
      ) : null}
      {limit ? <p>List limit reached: up to 12 different items and 99 of each.</p> : null}
      <p role="status">
        {rows.length
          ? `${rows.length} item option${rows.length === 1 ? "" : "s"} in this store’s enquiry list.`
          : "Your enquiry list is empty."}
      </p>
      {rows.length ? (
        <>
          <ul className="space-y-2" aria-label="Enquiry items">
            {rows.map((row) => (
              <li
                key={basketKey(row)}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-card p-2"
              >
                <Link
                  className="underline"
                  to={`/product/${encodeURIComponent(row.slug)}${row.query}`}
                >
                  {row.title}
                </Link>
                <span>× {row.quantity}</span>
                <button
                  className={control}
                  type="button"
                  disabled={busy}
                  aria-label={`Remove one ${row.title}`}
                  onClick={() => {
                    setError("");
                    update((current) =>
                      current.flatMap((line) =>
                        basketKey(line) !== basketKey(row)
                          ? [line]
                          : line.quantity > 1
                            ? [{ ...line, quantity: line.quantity - 1 }]
                            : [],
                      ),
                    );
                  }}
                >
                  Remove one
                </button>
              </li>
            ))}
          </ul>
          <p>Temporary list for this store only. No payment or stock is reserved.</p>
          <button className={control} type="button" onClick={prepare} disabled={busy}>
            {busy ? "Checking availability…" : "Prepare WhatsApp enquiry"}
          </button>
          {error ? (
            <p className="rounded-lg bg-clay-soft p-3 text-clay-ink" role="alert">
              {error}
            </p>
          ) : null}
          {prepared?.rows === rows ? (
            <>
              <p className="rounded-lg border border-line bg-card p-3 whitespace-pre-line break-words">
                {prepared.message}
              </p>
              <WhatsAppButton href={prepared.href}>Open enquiry in WhatsApp</WhatsAppButton>
            </>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
