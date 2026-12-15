import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import type { ProductCard } from "~/api";
import { loadSaved, removeSaved } from "~/saved";
import { colors, radius, spacing } from "~/theme";
import { Button, Card, EmptyState, Screen, Text } from "~/ui";

/**
 * Saved listings. Device-local, because Bizz has no buyer account — the same
 * reason the website's enquiry trail lives in a cookie. Opening one re-fetches
 * the live price: a saved price is history.
 */
export default function SavedScreen() {
  const router = useRouter();
  const [items, setItems] = useState<ProductCard[]>([]);

  useFocusEffect(
    useCallback(() => {
      void loadSaved().then(setItems);
    }, []),
  );

  return (
    <Screen>
      <View style={{ gap: spacing.xs }}>
        <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
          ← Back
        </Text>
        <Text variant="h1">Saved</Text>
        <Text variant="body" color={colors.ink2}>
          Kept on this phone. Clearing the app's storage removes them — that is the whole storage
          model, and the privacy policy says so.
        </Text>
      </View>

      {items.length === 0 ? (
        <EmptyState
          title="Nothing saved yet"
          body="Open a listing and tap “Save for later” to keep it here while you compare."
          action={<Button label="Search the market" onPress={() => router.push("/search")} />}
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {items.map((item) => (
            <Card key={item.id} style={{ gap: spacing.sm }}>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({ pathname: "/product/[slug]", params: { slug: item.slug } })
                }
                style={{ gap: 2 }}
              >
                <Text variant="h3" numberOfLines={2}>
                  {item.name}
                </Text>
                <Text variant="small" color={colors.green} style={{ fontWeight: "700" }}>
                  {item.priceLabel}
                </Text>
                <Text variant="tiny" color={colors.muted} numberOfLines={1}>
                  {item.store.title}
                  {item.store.city ? ` · ${item.store.city}` : ""}
                </Text>
              </Pressable>
              <View style={{ flexDirection: "row", gap: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Button
                    label="Open"
                    tone="secondary"
                    onPress={() =>
                      router.push({ pathname: "/product/[slug]", params: { slug: item.slug } })
                    }
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    label="Remove"
                    tone="danger"
                    onPress={async () => setItems(await removeSaved(item.id))}
                  />
                </View>
              </View>
            </Card>
          ))}
          <Text variant="tiny" color={colors.muted} style={{ borderRadius: radius.sm }}>
            {items.length} saved on this phone.
          </Text>
        </View>
      )}
    </Screen>
  );
}
