import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import { fonts } from "@/constants/fonts";
import { useColors } from "@/hooks/useColors";

/** The website's Panel: white card, hairline border, 16px corners. */
export function Panel({
  children,
  style,
  tone = "card",
  testID,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: "card" | "primary" | "secondary";
  testID?: string;
}) {
  const c = useColors();
  const bg = tone === "primary" ? c.primary : tone === "secondary" ? c.secondary : c.card;
  const border = tone === "primary" ? c.primary : c.border;
  return (
    <View testID={testID} style={[styles.panel, { backgroundColor: bg, borderColor: border }, style]}>
      {children}
    </View>
  );
}

type ButtonProps = Omit<PressableProps, "style" | "children"> & {
  label: string;
  variant?: "primary" | "ghost";
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** The website's two buttons: deep teal, or a white outlined one. 48px tall. */
export function Button({ label, variant = "primary", icon, style, onPress, disabled, ...rest }: ButtonProps) {
  const c = useColors();
  const primary = variant === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={(e) => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.(e);
      }}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: c.primary, borderColor: c.primary }
          : { backgroundColor: c.card, borderColor: c.border },
        { opacity: disabled ? 0.5 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
        style,
      ]}
      {...rest}
    >
      <Text style={[styles.buttonText, { color: primary ? c.primaryForeground : c.primary }]}>{label}</Text>
      {icon}
    </Pressable>
  );
}

/** Small teal label above a heading, as on the website ("At maghrib", "Seat pass"). */
export function Eyebrow({ children, icon, color }: { children: React.ReactNode; icon?: React.ReactNode; color?: string }) {
  const c = useColors();
  return (
    <View style={styles.eyebrowRow}>
      {icon}
      <Text style={[styles.eyebrow, { color: color ?? c.accent }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 16, padding: 20 },
  button: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  buttonText: { fontFamily: fonts.semibold, fontSize: 16 },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  eyebrow: { fontFamily: fonts.semibold, fontSize: 13 },
});

const TYPE_TONE: Record<string, { bg: string; fg: string; label: string }> = {
  sisters: { bg: "#F7E9EC", fg: "#762D3F", label: "Sisters" },
  brothers: { bg: "#E4EFF6", fg: "#204E6F", label: "Brothers" },
  family: { bg: "#F8EDD8", fg: "#72471D", label: "Family" },
};

/** The website's table-type badge: Brothers blue, Sisters rose, Family sand. */
export function TypeBadge({ type }: { type: string }) {
  const t = TYPE_TONE[type] ?? { bg: "#EBF0EE", fg: "#0C3A41", label: type };
  return (
    <View style={{ backgroundColor: t.bg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start" }}>
      <Text style={{ color: t.fg, fontFamily: fonts.semibold, fontSize: 12 }}>{t.label}</Text>
    </View>
  );
}
