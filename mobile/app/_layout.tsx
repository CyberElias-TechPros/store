import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider } from "~/session";
import { colors } from "~/theme";

/**
 * The app shell.
 *
 * One stack, no tabs: this is a marketplace where the job is "find a thing, chat
 * to the seller", and tabs turn that into three places to look. The header is
 * hidden because every screen draws its own title, which keeps the brand type
 * consistent with the website instead of inheriting a platform default.
 */
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.paper },
            animation: "slide_from_right",
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="search" />
          <Stack.Screen name="product/[slug]" />
          <Stack.Screen name="store/[slug]" />
          <Stack.Screen name="saved" />
          <Stack.Screen name="account" />
          <Stack.Screen name="sign-in" />
          <Stack.Screen name="verify/app" />
          <Stack.Screen name="vendor/index" />
          <Stack.Screen name="vendor/draft/[id]" />
        </Stack>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
