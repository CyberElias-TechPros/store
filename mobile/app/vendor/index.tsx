import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { View } from "react-native";
import { api, ApiError, type VendorProduct } from "~/api";
import { useSession } from "~/session";
import { colors, spacing } from "~/theme";
import { Badge, Button, Card, EmptyState, ErrorState, Loading, Screen, Text } from "~/ui";

/**
 * The seller's listings, on the phone.
 *
 * Each row opens the AI draft screen — the useful thing a seller does in a queue,
 * on a phone, in one hand. Everything that needs a keyboard and a preview (new
 * listing, photos, publish) stays on the website for now; see `mobile/README.md`
 * for exactly what is ported.
 */
export default function VendorScreen() {
  const router = useRouter();
  const { token, me, ready } = useSession();
  const [products, setProducts] = useState<VendorProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      setProducts(await api.myProducts(token));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        setError("Your session ended. Sign in again to see your listings.");
      } else {
        setError(failure instanceof Error ? failure.message : "Your listings did not load.");
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (ready && !token) {
    return (
      <Screen>
        <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
          ← Back
        </Text>
        <Text variant="h1">Selling</Text>
        <EmptyState
          title="Sign in to see your listings"
          body="Your shop, your listings and the AI draft tool all live behind the same email link."
          action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
        ← Back
      </Text>
      <View style={{ gap: spacing.xs }}>
        <Text variant="h1">Selling</Text>
        <Text variant="body" color={colors.ink2}>
          {me
            ? `${me.totals.publishedCount} live · ${me.totals.viewCount} views · ${me.totals.waClicks} chats`
            : "Your listings and their performance."}
        </Text>
      </View>

      {me && me.totals.nextMoves.length > 0 ? (
        <Card style={{ gap: spacing.sm }}>
          <Text variant="h3">Next moves</Text>
          {me.totals.nextMoves.slice(0, 4).map((move) => (
            <Text key={move.id} variant="small" color={colors.ink2}>
              {move.name} — {move.detail}
            </Text>
          ))}
        </Card>
      ) : null}

      {loading && !products ? <Loading label="Loading your listings…" /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {products && products.length === 0 ? (
        <EmptyState
          title="No listings yet"
          body="Add one on the website — photo, price, condition — and it will appear here for the AI draft tool."
          action={<Button label="Open the dashboard" onPress={() => router.push("/account")} />}
        />
      ) : null}

      {products && products.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          {products.map((product) => (
            <Card key={product.id} style={{ gap: spacing.sm }}>
              <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="h3" numberOfLines={2}>
                    {product.name}
                  </Text>
                  <Text variant="tiny" color={colors.muted}>
                    {product.status} · {product.viewCount} views · {product.waClicks} chats
                  </Text>
                </View>
                <Badge
                  label={product.status === "published" ? "Live" : product.status}
                  tone={product.status === "published" ? "good" : "neutral"}
                />
              </View>
              <Button
                label="Improve this listing"
                tone="secondary"
                onPress={() =>
                  router.push({ pathname: "/vendor/draft/[id]", params: { id: product.id } })
                }
              />
            </Card>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}
