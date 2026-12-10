import React, { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  Urbanist_400Regular,
  Urbanist_500Medium,
  Urbanist_600SemiBold,
  Urbanist_700Bold,
  useFonts,
} from "@expo-google-fonts/urbanist";
import { DMMono_400Regular, DMMono_500Medium } from "@expo-google-fonts/dm-mono";
import { StatusBar } from "expo-status-bar";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Platform } from "react-native";
import { setBaseUrl } from "@workspace/api-client-react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { AnimatedSplash } from "@/components/AnimatedSplash";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { SessionProvider } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { siteBase } from "@/lib/site";

// Configure API base URL once at startup:
// - Locally: set EXPO_PUBLIC_API_URL (e.g. http://localhost:8080 or http://<LAN-IP>:8080)
// - On Replit / Expo Launch: EXPO_PUBLIC_DOMAIN is injected automatically
// - Fallback: https://open-seat.replit.app so native clients never fail on a relative /api URL
setBaseUrl(siteBase());

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

// iOS: headers float over the content. On iOS 26 the system draws Liquid Glass and the scroll-edge
// blur itself; on older iOS a chrome-material blur stands in.
const ios = Platform.OS === "ios";
const glass = ios && isLiquidGlassAvailable();

function RootLayoutNav() {
  const colors = useColors();
  return (
    <Stack
      screenOptions={{
        headerBackTitle: "Back",
        headerTintColor: colors.primary,
        headerTransparent: ios,
        headerBlurEffect: ios && !glass ? "systemChromeMaterialLight" : undefined,
        headerStyle: { backgroundColor: ios ? "transparent" : colors.background },
        headerTitleStyle: {
          color: colors.foreground,
          fontFamily: "Urbanist_600SemiBold",
        },
        headerShadowVisible: false,
        statusBarStyle: "dark",
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="table/[id]"
        options={{ title: "Table" }}
      />
      <Stack.Screen name="door" options={{ title: "At the door" }} />
      <Stack.Screen name="masjid/[id]" options={{ title: "Ramadan calendar" }} />
      <Stack.Screen name="host" options={{ title: "Host" }} />
      <Stack.Screen name="map" options={{ title: "Tables near you", headerLargeTitle: false }} />
      <Stack.Screen
        name="report/[tableId]"
        options={{
          title: "Report a concern",
          presentation: "formSheet",
          sheetAllowedDetents: [0.75, 1],
          sheetGrabberVisible: true,
          sheetCornerRadius: 28,
          headerTransparent: false,
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <Stack.Screen
        name="pass/[claimId]"
        options={{ title: "Seat pass", headerShown: false, animation: "fade", animationDuration: 280 }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Urbanist_400Regular,
    Urbanist_500Medium,
    Urbanist_600SemiBold,
    Urbanist_700Bold,
    DMMono_400Regular,
    DMMono_500Medium,
  });

  // The native splash stays up until fonts load; then AnimatedSplash draws the same door on top
  // of the app, hides the native one and plays its intro
  const [introDone, setIntroDone] = useState(false);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <GestureHandlerRootView style={{ flex: 1 }}>
              <KeyboardProvider>
                <StatusBar style="dark" />
                <RootLayoutNav />
                {!introDone && (
                  <AnimatedSplash onReady={() => SplashScreen.hideAsync()} onDone={() => setIntroDone(true)} />
                )}
              </KeyboardProvider>
            </GestureHandlerRootView>
          </SessionProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
