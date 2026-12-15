import { useRouter } from "expo-router";
import { Button, EmptyState, Screen, Text } from "~/ui";
import { colors, spacing } from "~/theme";

export default function NotFound() {
  const router = useRouter();
  return (
    <Screen>
      <Text variant="h1">That page does not exist</Text>
      <EmptyState
        title="Nothing here"
        body="The link may be old, or the listing may have been taken down. The market is where everything live starts."
        action={<Button label="Back to the market" onPress={() => router.replace("/")} />}
      />
      <Text variant="tiny" color={colors.muted} style={{ marginTop: spacing.md }}>
        If you followed a seller's link and landed here, ask them for a fresh one.
      </Text>
    </Screen>
  );
}
