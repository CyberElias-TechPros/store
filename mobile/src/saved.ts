/**
 * Saved listings, kept on the device.
 *
 * There is no buyer account on Bizz, so there is no server-side wishlist — the
 * same reason the website keeps the enquiry trail in a cookie. Storing the card
 * itself (name, price label, photo, shop) means the saved screen renders instantly
 * and still works offline; opening one re-fetches the live price, because a saved
 * price is history and the checkout — which is a chat — is today.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ProductCard } from "./api";

const KEY = "bizz.saved.v1";
const LIMIT = 100;

export async function loadSaved(): Promise<ProductCard[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProductCard[]) : [];
  } catch {
    return [];
  }
}

async function write(items: ProductCard[]): Promise<ProductCard[]> {
  const trimmed = items.slice(0, LIMIT);
  await AsyncStorage.setItem(KEY, JSON.stringify(trimmed));
  return trimmed;
}

export async function toggleSaved(
  product: ProductCard,
): Promise<{ saved: boolean; items: ProductCard[] }> {
  const items = await loadSaved();
  const exists = items.some((item) => item.id === product.id);
  const next = exists ? items.filter((item) => item.id !== product.id) : [{ ...product }, ...items];
  await write(next);
  return { saved: !exists, items: next };
}

export async function removeSaved(productId: string): Promise<ProductCard[]> {
  const items = await loadSaved();
  return write(items.filter((item) => item.id !== productId));
}

export async function isSaved(productId: string): Promise<boolean> {
  return (await loadSaved()).some((item) => item.id === productId);
}
