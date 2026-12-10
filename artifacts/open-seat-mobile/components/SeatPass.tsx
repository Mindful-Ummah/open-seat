import React, { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Link } from "expo-router";
import { getGetSeatPassQueryKey, useGetSeatPass, type SeatPass as SeatPassData } from "@workspace/api-client-react";
import { QrCode } from "@/components/QrCode";
import { SUN_INK, TypeBadge } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useColors } from "@/hooks/useColors";
import { checkInUrl } from "@/lib/site";

export function formatCheckInTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** The pass, polled every 10 s until the host checks the guest in. Shared with the full-screen ticket. */
export function useSeatPass(claimId: string) {
  return useGetSeatPass(claimId, {
    query: {
      queryKey: getGetSeatPassQueryKey(claimId),
      refetchInterval: (q) => (q.state.data?.checkedInAt ? false : 10_000),
      retry: false,
    },
  });
}

/**
 * One face of the ticket: the teal seat pass, or the gold "checked in" side.
 * `qrSize` lets the full-screen ticket draw a bigger code.
 */
export function TicketFace({
  p,
  inside,
  qrSize = 208,
  pop,
  bare,
}: {
  p: SeatPassData;
  inside: boolean;
  qrSize?: number;
  pop?: Animated.Value;
  /** Drop the outer border (the full-screen ticket draws its own frame) */
  bare?: boolean;
}) {
  const c = useColors();
  const head = inside ? { bg: c.sun, fg: SUN_INK } : { bg: c.primary, fg: c.primaryForeground };
  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: bare ? "transparent" : c.border }]}>
      <View style={[styles.head, { backgroundColor: head.bg }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.kicker, { color: head.fg }]}>{inside ? "Checked in" : "Seat pass"}</Text>
          <TypeBadge type={p.tableType} />
        </View>
        <Text style={[display(23, 1.2), { color: head.fg, marginTop: 6 }]}>
          {inside ? `Welcome, ${p.guestFirstName}.` : p.placeName}
        </Text>
        <Text style={[styles.meta, { color: head.fg }]}>
          {inside
            ? `Checked in at ${formatCheckInTime(p.checkedInAt!)} · party of ${p.partySize}`
            : `${p.date} · iftar ${p.iftarTime} · party of ${p.partySize}`}
        </Text>
      </View>

      {/* the ticket's tear line */}
      <View style={styles.tear}>
        <View style={[styles.notch, { left: -12, backgroundColor: bare ? "#0b2a31" : c.background, borderColor: bare ? "transparent" : c.border }]} />
        <View style={[styles.dash, { borderColor: c.border }]} />
        <View style={[styles.notch, { right: -12, backgroundColor: bare ? "#0b2a31" : c.background, borderColor: bare ? "transparent" : c.border }]} />
      </View>

      <View style={styles.body}>
        <View>
          <View style={{ opacity: inside ? 0.15 : 1 }}>
            <QrCode value={checkInUrl(p.code)} size={qrSize} darkColor={c.foreground} lightColor="#ffffff" />
          </View>
          {inside ? (
            <Animated.View style={[StyleSheet.absoluteFill, styles.center, pop ? { transform: [{ scale: pop }] } : null]}>
              <View style={[styles.check, { backgroundColor: c.sun }]}>
                <Feather name="check" size={40} color={SUN_INK} />
              </View>
            </Animated.View>
          ) : null}
        </View>
        <Text testID="text-pass-code" selectable style={[styles.code, { color: c.foreground }]}>
          {p.code}
        </Text>
        <View style={[styles.row, { marginTop: 4 }]}>
          {!inside ? <Feather name="maximize" size={13} color={c.mutedForeground} /> : null}
          <Text style={[styles.hint, { color: c.mutedForeground }]}>
            {inside ? "Enjoy your iftar. This pass has done its job." : "Show this at the door. Your host scans it or types the code."}
          </Text>
        </View>
      </View>
    </View>
  );
}

/**
 * The seat pass on the table page, as on the website. Tapping it zooms (iOS 18+) into the
 * full-screen ticket. It turns gold, with a haptic, the moment the host checks the guest in.
 */
export function SeatPass({ claimId }: { claimId: string }) {
  const c = useColors();
  const pass = useSeatPass(claimId);
  const p = pass.data;
  const inside = Boolean(p?.checkedInAt);
  const wasIn = useRef<boolean | null>(null);
  const pop = useRef(new Animated.Value(inside ? 1 : 0)).current;

  useEffect(() => {
    if (!p) return;
    if (wasIn.current === false && inside) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      pop.setValue(0);
    }
    Animated.spring(pop, { toValue: inside ? 1 : 0, useNativeDriver: true, friction: 6 }).start();
    wasIn.current = inside;
  }, [p, inside, pop]);

  if (pass.isLoading) {
    return (
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border, height: 420, justifyContent: "center" }]}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  if (!p || p.status !== "confirmed") return null;

  return (
    <View style={{ gap: 8 }}>
      <Link href={`/pass/${claimId}`} asChild>
          <Pressable
            testID="seat-pass"
            accessibilityRole="button"
            accessibilityLabel={inside ? "Seat pass, checked in. Opens the full-screen ticket" : "Seat pass. Opens the full-screen ticket"}
            onPressIn={() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}
            style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          >
            <TicketFace p={p} inside={inside} pop={pop} />
          </Pressable>
      </Link>
      <Text style={[styles.open, { color: c.mutedForeground }]}>Tap the pass to show it full screen at the door</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 24, overflow: "hidden" },
  head: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  kicker: { fontFamily: fonts.semibold, fontSize: 13, opacity: 0.85 },
  meta: { fontFamily: fonts.regular, fontSize: 14, marginTop: 4, opacity: 0.85 },
  tear: { height: 0, justifyContent: "center" },
  notch: { position: "absolute", top: -12, width: 24, height: 24, borderRadius: 12, borderWidth: 1 },
  dash: { marginHorizontal: 20, borderTopWidth: 2, borderStyle: "dashed" },
  body: { alignItems: "center", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
  center: { alignItems: "center", justifyContent: "center" },
  check: { width: 80, height: 80, borderRadius: 40, alignItems: "center", justifyContent: "center" },
  code: { fontFamily: fonts.mono, fontSize: 30, letterSpacing: 5, marginTop: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  hint: { fontFamily: fonts.regular, fontSize: 13, textAlign: "center", flexShrink: 1 },
  open: { fontFamily: fonts.medium, fontSize: 12, textAlign: "center" },
});
