import { useState } from "react";
import { useRouter } from "expo-router";
import { Linking, View } from "react-native";
import { API_BASE_URL } from "~/api";
import { useSession } from "~/session";
import { colors, spacing } from "~/theme";
import { Badge, Button, Card, Divider, Screen, Text } from "~/ui";

/**
 * The account, which for a seller means their shops and their numbers.
 *
 * Data rights live here as plain links, not as a support email: the export is
 * self-service (`GET /api/v1/account/export`) and the deletion policy is a page
 * an app can open. An app that hides those behind "contact us" is telling the
 * truth about its priorities.
 */
export default function AccountScreen() {
  const router = useRouter();
  const { user, me, token, signOut, refresh, ready } = useSession();
  const [signingOut, setSigningOut] = useState(false);

  if (ready && !token) {
    return (
      <Screen>
        <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
          ← Back
        </Text>
        <Text variant="h1">Account</Text>
        <Card style={{ gap: spacing.md }}>
          <Text variant="h2">Not signed in</Text>
          <Text variant="body" color={colors.ink2}>
            Sign in to manage your listings and shop settings. Buyers do not need an account.
          </Text>
          <Button label="Sign in" onPress={() => router.push("/sign-in")} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Text variant="tiny" color={colors.muted} onPress={() => router.back()}>
        ← Back
      </Text>
      <Text variant="h1">Account</Text>

      <Card style={{ gap: spacing.sm }}>
        <Text variant="h3">{user?.email ?? "Signed in"}</Text>
        <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
          <Badge label={user?.role === "admin" ? "Administrator" : "Seller"} tone="good" />
          {me ? <Badge label={`${me.totals.publishedCount} live listings`} /> : null}
          {me ? <Badge label={`${me.totals.waClicks} chats opened`} /> : null}
        </View>
        <Divider />
        <Button label="Refresh" tone="secondary" onPress={() => void refresh()} />
      </Card>

      {me && me.stores.length > 0 ? (
        <Card style={{ gap: spacing.sm }}>
          <Text variant="h3">My shops</Text>
          {me.stores.map((store) => (
            <Text
              key={store.id}
              variant="body"
              color={colors.ink2}
              onPress={() =>
                router.push({ pathname: "/store/[slug]", params: { slug: store.slug } })
              }
            >
              {store.title} · {store.status}
            </Text>
          ))}
        </Card>
      ) : null}

      <Card style={{ gap: spacing.sm }}>
        <Text variant="h3">Your data</Text>
        <Text
          variant="body"
          color={colors.green}
          onPress={() => void Linking.openURL(`${API_BASE_URL}/api/v1/account/export`)}
        >
          Download everything we hold about you
        </Text>
        <Text
          variant="body"
          color={colors.green}
          onPress={() => void Linking.openURL(`${API_BASE_URL}/privacy`)}
        >
          Privacy policy and deletion
        </Text>
        <Text variant="tiny" color={colors.muted}>
          The export needs a signed-in browser; open it on the website if this app cannot sign you
          in to it.
        </Text>
      </Card>

      <Button
        label="Sign out"
        tone="danger"
        loading={signingOut}
        onPress={async () => {
          setSigningOut(true);
          await signOut();
          setSigningOut(false);
          router.replace("/");
        }}
      />
      <Text variant="tiny" color={colors.muted}>
        Signing out removes the session token from this phone. It does not delete your shop.
      </Text>
    </Screen>
  );
}
