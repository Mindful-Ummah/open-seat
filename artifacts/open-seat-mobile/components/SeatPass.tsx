import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Link } from "expo-router";
import Reanimated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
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

      <TicketBody p={p} inside={inside} qrSize={qrSize} pop={pop} bare={bare} />
    </View>
  );
}

/** The tear line, QR code and door code: the part of the ticket that folds away on the table page. */
function TicketBody({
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
  bare?: boolean;
}) {
  const c = useColors();
  return (
    <>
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
    </>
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
  // Folded to its header by default; the QR button opens the full-screen pass for the door
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!p) return;
    if (wasIn.current === false && inside) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      pop.setValue(0);
      setOpen(true);
    }
    Animated.spring(pop, { toValue: inside ? 1 : 0, useNativeDriver: true, friction: 6 }).start();
    wasIn.current = inside;
  }, [p, inside, pop]);

  if (pass.isLoading) {
    return (
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border, height: 132, justifyContent: "center" }]}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  if (!p || p.status !== "confirmed") return null;

  const head = inside ? { bg: c.sun, fg: SUN_INK } : { bg: c.primary, fg: c.primaryForeground };

  return (
    <Reanimated.View layout={LinearTransition.duration(220)} style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
      <View style={[styles.head, styles.headRow, { backgroundColor: head.bg }]}>
        <Pressable
          testID="seat-pass-toggle"
          onPress={() => {
            void Haptics.selectionAsync();
            setOpen((v) => !v);
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${inside ? "Seat pass, checked in" : "Seat pass"}, ${p.placeName}, iftar ${p.iftarTime}, party of ${p.partySize}`}
          accessibilityHint={open ? "Hides the QR code" : "Shows the QR code and door code"}
          style={{ flex: 1 }}
        >
          <View style={[styles.row, { gap: 8 }]}>
            <Text style={[styles.kicker, { color: head.fg }]}>{inside ? "Checked in" : "Seat pass"}</Text>
            <TypeBadge type={p.tableType} />
          </View>
          <Text numberOfLines={2} style={[display(20, 1.2), { color: head.fg, marginTop: 6 }]}>
            {inside ? `Welcome, ${p.guestFirstName}.` : p.placeName}
          </Text>
          <Text style={[styles.meta, { color: head.fg }]}>
            {inside ? `Checked in at ${formatCheckInTime(p.checkedInAt!)}` : `Iftar ${p.iftarTime}`} · party of {p.partySize}
          </Text>
          <View style={[styles.row, { marginTop: 10 }]}>
            <Feather name={open ? "chevron-up" : "chevron-down"} size={15} color={head.fg} style={{ opacity: 0.85 }} />
            <Text style={[styles.toggleText, { color: head.fg }]}>{open ? "Hide code" : "Show code"}</Text>
          </View>
        </Pressable>
        <Link href={`/pass/${claimId}`} asChild>
          <Pressable
            testID="seat-pass"
            accessibilityRole="button"
            accessibilityLabel="Open the full-screen seat pass to show at the door"
            onPressIn={() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}
            hitSlop={6}
          >
            <View style={styles.qrButton}>
              <MaterialCommunityIcons name="qrcode" size={34} color={c.foreground} />
            </View>
          </Pressable>
        </Link>
      </View>

      {open ? (
        <Reanimated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(120)}>
          <Link href={`/pass/${claimId}`} asChild>
            <Pressable
              testID="seat-pass-body"
              accessibilityRole="button"
              accessibilityLabel={`Door code ${p.code}. Opens the full-screen pass`}
              style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1 })}
            >
              <TicketBody p={p} inside={inside} pop={pop} qrSize={188} />
            </Pressable>
          </Link>
        </Reanimated.View>
      ) : null}
    </Reanimated.View>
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
  headRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  toggleText: { fontFamily: fonts.medium, fontSize: 13, opacity: 0.85 },
  qrButton: { width: 64, height: 64, borderRadius: 16, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
});
