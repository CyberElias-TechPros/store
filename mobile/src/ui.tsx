/**
 * The smallest set of components this app needs, with the same rules as the web
 * design system: one primary action per screen, an empty state that offers a way
 * out, and text that says what happened rather than "Oops".
 *
 * Deliberately not a component library. Every extra abstraction is another thing
 * that can disagree with `app/app.css`, and the phone app is meant to look like
 * the website, not like a parallel product.
 */

import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { colors, radius, spacing, type } from "./theme";
import type { ProductCard } from "./api";

export function Text({
  children,
  variant = "body",
  color = colors.ink,
  style,
  numberOfLines,
  onPress,
  accessibilityRole,
}: {
  children: ReactNode;
  variant?: keyof typeof type;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  onPress?: () => void;
  accessibilityRole?: "link" | "button";
}) {
  return (
    <RNText
      numberOfLines={numberOfLines}
      onPress={onPress}
      accessibilityRole={accessibilityRole ?? (onPress ? "link" : undefined)}
      style={[type[variant], { color }, style]}
      // Android's default font padding makes headings sit low next to icons.
      allowFontScaling
    >
      {children}
    </RNText>
  );
}

export function Screen({
  children,
  scroll = true,
  padded = true,
  footer,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const content = (
    <View style={[styles.screen, padded && { paddingHorizontal: spacing.lg }, { gap: spacing.lg }]}>
      {children}
    </View>
  );
  return (
    <View style={[styles.flex, { backgroundColor: colors.paper }]}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{
            paddingTop: insets.top + spacing.md,
            paddingBottom: (footer ? spacing.lg : insets.bottom) + spacing.xxl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {content}
        </ScrollView>
      ) : (
        <View
          style={[
            styles.flex,
            { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom },
          ]}
        >
          {content}
        </View>
      )}
      {footer ? <View style={{ paddingBottom: insets.bottom }}>{footer}</View> : null}
    </View>
  );
}

export function Button({
  label,
  onPress,
  tone = "primary",
  disabled = false,
  loading = false,
  style,
}: {
  label: string;
  onPress: () => void;
  tone?: "primary" | "secondary" | "whatsapp" | "danger";
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const background =
    tone === "primary"
      ? colors.green
      : tone === "whatsapp"
        ? colors.wa
        : tone === "danger"
          ? colors.claySoft
          : colors.card;
  const textColor =
    tone === "primary"
      ? "#ffffff"
      : tone === "whatsapp"
        ? colors.waInk
        : tone === "danger"
          ? colors.clayInk
          : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: background,
          borderColor: tone === "secondary" ? colors.line : background,
          opacity: disabled ? 0.55 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <RNText style={[type.h3, { color: textColor }]}>{label}</RNText>
      )}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Badge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "good" | "warn" | "busy";
}) {
  const palette =
    tone === "good"
      ? { bg: colors.greenSoft, fg: colors.green }
      : tone === "warn"
        ? { bg: colors.claySoft, fg: colors.clayInk }
        : tone === "busy"
          ? { bg: colors.paperDim, fg: colors.muted }
          : { bg: colors.paperDim, fg: colors.ink2 };
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      <RNText style={[type.tiny, { color: palette.fg, fontWeight: "700" }]}>{label}</RNText>
    </View>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.green} />
      <Text variant="small" color={colors.muted}>
        {label}
      </Text>
    </View>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <Card style={{ gap: spacing.sm, alignItems: "flex-start" }}>
      <Text variant="h2">{title}</Text>
      <Text variant="body" color={colors.ink2}>
        {body}
      </Text>
      {action}
    </Card>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={{ gap: spacing.md }}>
      <Text variant="h3">That did not load</Text>
      <Text variant="body" color={colors.ink2}>
        {message}
      </Text>
      {onRetry ? <Button label="Try again" onPress={onRetry} tone="secondary" /> : null}
    </Card>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line }} />;
}

export function ProductTile({ product, onPress }: { product: ProductCard; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${product.name}, ${product.priceLabel}, sold by ${product.store.title}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        { borderColor: colors.line, backgroundColor: colors.card, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      <View style={styles.tileImage}>
        {product.image.thumb ? (
          <Image
            source={{ uri: product.image.thumb }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={120}
            // Cached in the app's own directory: browsing on a metered connection
            // should not re-download the same thumbnail every time.
            cachePolicy="disk"
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View style={styles.tilePlaceholder}>
            <Text variant="tiny" color={colors.muted}>
              No photo
            </Text>
          </View>
        )}
        {product.percentOff ? (
          <View style={styles.discount}>
            <RNText style={[type.tiny, { color: "#ffffff", fontWeight: "800" }]}>
              −{product.percentOff}%
            </RNText>
          </View>
        ) : null}
      </View>
      <View style={{ padding: spacing.md, gap: 3 }}>
        <Text variant="small" numberOfLines={2} style={{ fontWeight: "600" }}>
          {product.name}
        </Text>
        <Text variant="h3" style={{ color: colors.green }}>
          {product.priceLabel}
        </Text>
        {product.compareAtPriceLabel ? (
          <Text variant="tiny" color={colors.muted} style={{ textDecorationLine: "line-through" }}>
            {product.compareAtPriceLabel}
          </Text>
        ) : null}
        <Text variant="tiny" color={colors.ink2} numberOfLines={1}>
          {product.store.title}
          {product.store.city ? ` · ${product.store.city}` : ""}
        </Text>
        {product.availabilityLabel ? (
          <Text
            variant="tiny"
            color={product.stockStatus === "in_stock" ? colors.green : colors.clayInk}
            numberOfLines={1}
          >
            {product.availabilityLabel}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function TileGrid({
  products,
  onOpen,
}: {
  products: ProductCard[];
  onOpen: (slug: string) => void;
}) {
  return (
    <View style={styles.grid}>
      {products.map((product) => (
        <View key={product.id} style={styles.gridCell}>
          <ProductTile product={product} onPress={() => onOpen(product.slug)} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { gap: spacing.lg },
  button: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
  },
  badge: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  center: { alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.xl },
  tile: {
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: "hidden",
  },
  tileImage: { aspectRatio: 1.05, backgroundColor: colors.paperDim },
  tilePlaceholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  discount: {
    position: "absolute",
    top: spacing.sm,
    left: spacing.sm,
    backgroundColor: colors.clay,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -spacing.xs,
    rowGap: spacing.md,
  },
  gridCell: { width: "50%", paddingHorizontal: spacing.xs },
});
