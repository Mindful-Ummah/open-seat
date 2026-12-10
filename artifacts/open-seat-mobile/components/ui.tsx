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

/** Ink on the gold sun colour, as on the web. */
export const SUN_INK = "#092F34";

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
  variant?: "primary" | "ghost" | "sun";
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** The website's buttons: deep teal, a white outlined one, or gold for giving. 48px tall. */
export function Button({ label, variant = "primary", icon, style, onPress, disabled, ...rest }: ButtonProps) {
  const c = useColors();
  const primary = variant === "primary";
  const sun = variant === "sun";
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
          : sun
            ? { backgroundColor: c.sun, borderColor: c.sun }
            : { backgroundColor: c.card, borderColor: c.border },
        { opacity: disabled ? 0.5 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
        style,
      ]}
      {...rest}
    >
      <Text style={[styles.buttonText, { color: primary ? c.primaryForeground : sun ? SUN_INK : c.primary }]}>{label}</Text>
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

export const TYPE_TONE: Record<string, { bg: string; fg: string; label: string }> = {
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

/** An iOS inset-grouped list: one white surface, hairline separators between compact rows. */
export function ListGroup({ children, style, header }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; header?: React.ReactNode }) {
  const c = useColors();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={style}>
      {typeof header === "string" ? (
        <Text style={[listStyles.header, { color: c.mutedForeground }]}>{header}</Text>
      ) : header ? (
        <View style={listStyles.headerRow}>{header}</View>
      ) : null}
      <View style={[listStyles.group, { backgroundColor: c.card, borderColor: c.border }]}>
        {rows.map((row, i) => (
          <View key={i}>
            {row}
            {i < rows.length - 1 ? <View style={[listStyles.sep, { backgroundColor: c.border }]} /> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/** A compact row: icon tile, title, one line of detail, then a value or a chevron. ~60pt tall. */
export function ListRow({
  icon,
  tint,
  title,
  subtitle,
  trailing,
  onPress,
  testID,
  accessibilityLabel,
}: {
  icon?: React.ReactNode;
  tint?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const c = useColors();
  const body = (
    <>
      {icon ? <View style={[listStyles.tile, { backgroundColor: tint ?? c.secondary }]}>{icon}</View> : null}
      <View style={{ flex: 1, gap: 2 }}>
        {typeof title === "string" ? (
          <Text style={[listStyles.title, { color: c.foreground }]} numberOfLines={1}>
            {title}
          </Text>
        ) : (
          title
        )}
        {subtitle ? (
          typeof subtitle === "string" ? (
            <Text style={[listStyles.sub, { color: c.mutedForeground }]} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : (
            subtitle
          )
        ) : null}
      </View>
      {trailing !== undefined ? trailing : onPress ? <Text style={[listStyles.chev, { color: c.mutedForeground }]}>›</Text> : null}
    </>
  );
  if (!onPress) return <View style={listStyles.row}>{body}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [listStyles.row, pressed && { backgroundColor: c.secondary }]}
    >
      {body}
    </Pressable>
  );
}

const listStyles = StyleSheet.create({
  header: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: 0.2, marginBottom: 8, marginLeft: 4 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8, marginLeft: 4 },
  group: { borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 58 },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: 62 },
  tile: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: 15.5 },
  sub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  chev: { fontFamily: fonts.regular, fontSize: 26, marginTop: -3 },
});
