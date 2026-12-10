import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Button } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useColors } from "@/hooks/useColors";

/**
 * The map uses Apple Maps (react-native-maps), which only runs in the iOS and Android apps.
 * This web version keeps the web preview working and points to the list instead.
 */
export default function MapWebScreen() {
  const c = useColors();
  return (
    <View style={[styles.screen, { backgroundColor: c.background }]}>
      <Text accessibilityRole="header" style={[display(28), { color: c.foreground, textAlign: "center" }]}>
        The map lives in the app
      </Text>
      <Text style={[styles.body, { color: c.mutedForeground }]}>
        Open Open Seat on your phone to see tonight&apos;s tables on the map. Here, the list shows the same tables.
      </Text>
      <Button label="See tonight's seats" onPress={() => router.replace("/(tabs)/seats")} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 16 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, textAlign: "center", maxWidth: 420 },
});
