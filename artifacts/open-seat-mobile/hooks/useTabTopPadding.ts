import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Space above a tab screen's content.
 * - A screen whose root is a ScrollView sets contentInsetAdjustmentBehavior="automatic", so on iOS
 *   UIKit itself keeps the content clear of the status bar; we only add a little breathing room.
 * - A screen with a fixed header (a plain View root) pads by the safe-area inset itself, as does
 *   everything on Android.
 */
export function useTabTopPadding({ scrollRoot }: { scrollRoot: boolean }, extra = 8): number {
  const insets = useSafeAreaInsets();
  if (Platform.OS === "web") return 24;
  return scrollRoot && Platform.OS === "ios" ? extra : insets.top + extra;
}
