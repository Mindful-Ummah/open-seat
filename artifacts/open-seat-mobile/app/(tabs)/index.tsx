import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  useWindowDimensions,
} from "react-native";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { router, useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming, Easing } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useGetHomeSummary, useListDemoCities, useListMyClaims } from "@workspace/api-client-react";
import { Globe } from "@/components/Globe";
import { LogoMark } from "@/components/LogoMark";
import { Button, Eyebrow, ListGroup, ListRow, Panel } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { useTabTopPadding } from "@/hooks/useTabTopPadding";

const WAYS = [
  { key: "seat", icon: "utensils", title: "Take a seat", line: "Open iftar tables near you tonight, at homes and at the masjid." },
  { key: "host", icon: "home", title: "Set a table", line: "Open a few seats at your own iftar, with a code from your masjid." },
  { key: "give", icon: "heart", title: "Give", line: "Sponsor a night at your masjid, help nearby, or feed someone abroad." },
] as const;

const DEMO = [
  { key: "brother_guest", label: "Brother guest", sub: "Sees Brothers + Family" },
  { key: "sister_guest", label: "Sister guest", sub: "Sees Sisters + Family" },
  { key: "brother_host", label: "Brother host", sub: "Vouched host" },
  { key: "masjid_admin", label: "Masjid admin", sub: "Issues invite codes" },
] as const;

/** Sections rise in one after another on first load, like the website's hero entrance. */
function Rise({
  i,
  children,
  style,
  onLayout,
}: {
  i: number;
  children: React.ReactNode;
  style?: object;
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const reduce = useReducedMotion();
  return (
    <Animated.View entering={reduce ? undefined : FadeIn.delay(i * 40).duration(280)} style={style} onLayout={onLayout}>
      {children}
    </Animated.View>
  );
}

/** The day's progress toward Maghrib, filling in on load. */
function DayBar({ fraction, color, track }: { fraction: number; color: string; track: string }) {
  const w = useSharedValue(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    w.value = reduce ? fraction : withDelay(450, withTiming(fraction, { duration: 1400, easing: Easing.out(Easing.cubic) }));
  }, [fraction, reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  const st = useAnimatedStyle(() => ({ width: `${w.value * 100}%` }));
  return (
    <View style={[styles.track, { backgroundColor: track }]}>
      <Animated.View style={[styles.fill, { backgroundColor: color }, st]} />
    </View>
  );
}

function longDate(iso?: string) {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

export default function TonightScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { user, city, coords, placeName, requestLocation, loginDemo } = useSession();

  // Tonight is about where you are: ask once for location (iOS shows its own prompt only the first time)
  useEffect(() => {
    if (coords) return;
    void (async () => {
      const { status, canAskAgain } = await Location.getForegroundPermissionsAsync().catch(() => ({ status: "denied", canAskAgain: false }));
      if (status === "undetermined" && canAskAgain) await requestLocation();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  const summary = useGetHomeSummary({
    city: coords ? undefined : city,
    lat: coords?.lat,
    lng: coords?.lng,
    tz,
    guestGender: user?.gender ?? undefined,
  });
  const claimsQuery = useListMyClaims({ query: { enabled: Boolean(user), retry: false } });
  const activeClaim = (claimsQuery.data ?? []).find((x) => x.status === "confirmed");
  const cities = useListDemoCities({ query: { staleTime: 60_000 } });
  const lit = (cities.data ?? []).filter((x) => x.openSeats > 0);
  const here = coords ? { lat: coords.lat, lng: coords.lng } : { lat: 43.65, lng: -79.38 };
  // Threads of light from you to tonight's busiest cities further afield
  const threads = [...lit]
    .sort((a, b) => b.openSeats - a.openSeats)
    .filter((x) => Math.abs(x.lat - here.lat) + Math.abs(x.lng - here.lng) > 5)
    .slice(0, 5)
    .map((x) => ({ from: here, to: { lat: x.lat, lng: x.lng, label: x.city } }));
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  // The globe draws every frame, so it rests while the page scrolls, when it's off screen and
  // when another screen (the map, a table) covers Tonight
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const [scrolling, setScrolling] = useState(false);
  const [globeOnScreen, setGlobeOnScreen] = useState(true);
  const globeBox = useRef({ y: 0, h: 0 });
  const settle = (offsetY: number) => {
    setScrolling(false);
    const { y, h } = globeBox.current;
    setGlobeOnScreen(h === 0 || (offsetY < y + h && offsetY + screenHeight > y));
  };
  const globeSize = Math.min(380, screenWidth - 40);

  const data = summary.data;
  const fraction = Math.min(1, Math.max(0, data?.fractionUntilMaghrib ?? 0));
  const topPadding = useTabTopPadding({ scrollRoot: true });
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const onRefresh = async () => {
    await Promise.all([summary.refetch(), user ? claimsQuery.refetch() : Promise.resolve()]);
  };
  const openWay = (key: (typeof WAYS)[number]["key"]) => {
    if (key === "seat") router.push("/(tabs)/seats");
    else if (key === "give") router.push("/(tabs)/give");
    else router.push("/host");
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={[styles.content, { paddingTop: topPadding, paddingBottom: bottomPadding }]}
      refreshControl={<RefreshControl refreshing={summary.isRefetching} onRefresh={onRefresh} tintColor={c.primary} />}
      showsVerticalScrollIndicator={false}
      onScrollBeginDrag={() => setScrolling(true)}
      onScrollEndDrag={(e) => {
        // No fling: the scroll ends here; with one, onMomentumScrollEnd follows
        const v = e.nativeEvent.velocity?.y ?? 0;
        if (Math.abs(v) < 0.05) settle(e.nativeEvent.contentOffset.y);
      }}
      onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
    >
      {/* Header, as the website's phone header */}
      <View style={styles.headerRow}>
        <View style={styles.brandRow}>
          <LogoMark size={26} />
          <Text style={[styles.brand, { color: c.foreground }]}>Open Seat</Text>
        </View>
        {user ? (
          <Text style={[styles.salaam, { color: c.mutedForeground }]}>Salaam, {user.firstName}</Text>
        ) : (
          <Pressable testID="tonight-signin" onPress={() => router.push("/(tabs)/account")} hitSlop={8}>
            <Text style={[styles.signIn, { color: c.primary }]}>Sign in</Text>
          </Pressable>
        )}
      </View>

      {/* Hero */}
      <Rise i={0} style={{ marginTop: 14 }}>
        {summary.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ alignSelf: "flex-start", marginVertical: 6 }} />
        ) : summary.isError ? (
          <Pressable onPress={() => void summary.refetch()}>
            <Text style={[styles.retry, { color: c.primary }]}>Couldn't load tonight. Tap to retry.</Text>
          </Pressable>
        ) : data ? (
          <View style={styles.dateRow}>
            <View style={[styles.sunDot, { backgroundColor: c.sun }]} />
            <Text style={[styles.date, { color: c.accent }]}>
              {longDate(data.date)} · {coords ? placeName ?? data.city : data.city}
            </Text>
          </View>
        ) : null}
        <Text accessibilityRole="header" style={[display(31, 1.06), { color: c.foreground, marginTop: 8 }]}>
          Iftar seats near you, vouched for by your masjid.
        </Text>
        <Text style={[styles.lede, { color: c.mutedForeground }]}>
          Every host has a code from their masjid. The address stays private until your seat is confirmed.
        </Text>
      </Rise>

      {data ? (
        <Rise i={1}>
          <View style={[styles.stats, { backgroundColor: c.card, borderColor: c.border }]}>
            <View style={styles.statsRow}>
              {[
                { label: "Maghrib", value: data.maghribTime, color: c.foreground },
                { label: "Open seats", value: String(data.openSeatsNearby), color: c.primary },
                { label: "Tables", value: String(data.openTablesCount), color: c.foreground },
              ].map((s, i) => (
                <View key={s.label} style={[styles.stat, i > 0 && { borderLeftWidth: 1, borderLeftColor: c.border }]}>
                  <Text style={[styles.statLabel, { color: c.mutedForeground }]}>{s.label}</Text>
                  <Text style={[styles.statValue, { color: s.color }]} numberOfLines={1} adjustsFontSizeToFit>
                    {s.value}
                  </Text>
                </View>
              ))}
            </View>
            <View style={[styles.dayRow, { borderTopColor: c.border }]}>
              <Text style={[styles.dayLabel, { color: c.mutedForeground }]}>Day</Text>
              <DayBar fraction={fraction} color={c.sun} track={c.secondary} />
              <Text style={[styles.dayLabel, { color: c.mutedForeground }]}>Maghrib</Text>
            </View>
          </View>
        </Rise>
      ) : null}

      <Rise i={2} style={styles.ctaRow}>
        <Button
          testID="tonight-find-seat-btn"
          label="Find a seat"
          icon={<Feather name="arrow-right" size={17} color={c.primaryForeground} />}
          onPress={() => router.push("/(tabs)/seats")}
          style={{ flex: 1.3 }}
        />
        <Button testID="tonight-set-table-btn" label="Set a table" variant="ghost" onPress={() => openWay("host")} style={{ flex: 1 }} />
      </Rise>

      {/* Your seat tonight: straight to the ticket */}
      {activeClaim ? (
        <Rise i={3} style={{ marginTop: 12 }}>
          <ListGroup>
            <ListRow
              testID="tonight-active-claim"
              icon={<MaterialCommunityIcons name="ticket-confirmation-outline" size={20} color="#092F34" />}
              tint={c.sun}
              title={`Your seat tonight · ${activeClaim.neighbourhood}`}
              subtitle={`Iftar ${activeClaim.iftarTime} · tap to hold up your seat pass`}
              onPress={() => router.push(`/pass/${activeClaim.id}`)}
            />
          </ListGroup>
        </Rise>
      ) : null}

      {/* The Maghrib wave: tonight's cities on a globe at dusk, as in the website's film */}
      <Rise
        i={4}
        onLayout={(e: LayoutChangeEvent) => {
          globeBox.current = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height };
        }}
      >
        <Pressable
          testID="tonight-globe"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/map?view=globe");
          }}
          accessibilityRole="button"
          accessibilityLabel={`Tonight's map: ${lit.length} cities with open iftar tables. Opens the map as a globe.`}
          style={({ pressed }) => [styles.globeCard, { height: globeSize + 96, transform: [{ scale: pressed ? 0.985 : 1 }] }]}
        >
          <LinearGradient colors={["#06171B", "#0B2A31", "#123E46"]} style={StyleSheet.absoluteFill} />
          <View style={styles.globeTop}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.globeKicker}>The Maghrib wave</Text>
              <Text style={[display(22, 1.12), { color: "#F6FAF8" }]}>
                {lit.length > 0 ? `Lanterns lit in ${lit.length} ${lit.length === 1 ? "city" : "cities"} tonight` : "Tonight, around the world"}
              </Text>
              <Text style={styles.globeFootText}>Gold marks where the sun is setting now. Drag to spin.</Text>
            </View>
            <View style={styles.globeCta}>
              <Feather name="globe" size={14} color="#092F34" />
              <Text style={styles.globeCtaText}>Map</Text>
            </View>
          </View>
          <View style={styles.globeWrap}>
            <Globe
              size={globeSize}
              lanterns={lit.map((x) => ({ lat: x.lat, lng: x.lng, label: x.city }))}
              arcs={threads}
              focus={here}
              interactive
              paused={!focused || scrolling || !globeOnScreen}
            />
          </View>
        </Pressable>
      </Rise>

      {/* Three ways to share iftar, as compact rows */}
      <Rise i={5} style={{ marginTop: 22 }}>
        <ListGroup header="Three ways to share iftar">
          {WAYS.map((w) => (
            <ListRow
              key={w.key}
              testID={`card-way-${w.key}`}
              icon={
                w.icon === "utensils" ? (
                  <MaterialCommunityIcons name="silverware-fork-knife" size={18} color={c.primary} />
                ) : (
                  <Feather name={w.icon} size={18} color={c.primary} />
                )
              }
              title={w.title}
              subtitle={w.line}
              onPress={() => openWay(w.key)}
            />
          ))}
        </ListGroup>
      </Rise>

      {/* Every host is vouched for, in one band */}
      <Rise i={6} style={{ marginTop: 12 }}>
        <View style={[styles.trust, { backgroundColor: c.primary }]}>
          <View style={styles.trustIcon}>
            <Feather name="shield" size={18} color={c.primaryForeground} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.trustTitle, { color: c.primaryForeground }]}>Every host is vouched for</Text>
            <Text style={[styles.small, styles.onPrimary]}>
              {data ? (
                <>
                  <Text style={styles.monoOn}>{data.vouchingMasjidsCount}</Text> masjids vouch for hosts ·{" "}
                  <Text style={styles.monoOn}>{data.guestsWelcomed ?? 0}</Text> guests checked in so far
                </>
              ) : (
                "A single-use code from their masjid. Addresses stay private."
              )}
            </Text>
          </View>
        </View>
      </Rise>

      {/* At maghrib */}
      {data?.approvedVerse ? (
        <Rise i={7} style={{ marginTop: 12 }}>
          <Panel style={{ padding: 16, gap: 6 }}>
            <Eyebrow icon={<Feather name="moon" size={14} color={c.accent} />}>At maghrib</Eyebrow>
            {data.approvedVerse.textArabic ? (
              <Text style={[styles.arabic, { color: c.primary }]}>{data.approvedVerse.textArabic}</Text>
            ) : null}
            <Text style={[styles.verse, { color: c.foreground }]}>“{data.approvedVerse.textTranslation}”</Text>
            <Text style={[styles.tiny, { color: c.mutedForeground }]}>
              {data.approvedVerse.sourceName} · {data.approvedVerse.reference}
              {data.approvedVerse.grading ? ` · ${data.approvedVerse.grading}` : ""}
            </Text>
          </Panel>
        </Rise>
      ) : null}

      {/* Demo accounts, as on the website's sign-in page */}
      {!user ? (
        <View style={{ marginTop: 22 }}>
          <Text style={[styles.groupHeader, { color: c.mutedForeground }]}>Quick demo accounts · for judges</Text>
          <View style={styles.demoGrid}>
            {DEMO.map((p) => (
              <Pressable
                key={p.key}
                testID={`demo-${p.key}`}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  void loginDemo(p.key);
                }}
                style={({ pressed }) => [styles.demoChip, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[styles.link, { color: c.foreground, fontSize: 14 }]}>{p.label}</Text>
                <Text style={[styles.tiny, { color: c.mutedForeground }]}>{p.sub}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  globeCard: { marginTop: 12, borderRadius: 22, overflow: "hidden" },
  globeTop: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 18, paddingTop: 18 },
  globeKicker: { color: "#F3AB3F", fontFamily: fonts.semibold, fontSize: 13 },
  globeWrap: { alignItems: "center", marginTop: -14 },
  globeFoot: { paddingHorizontal: 20, paddingBottom: 18, gap: 12, marginTop: 4 },
  globeFootText: { color: "rgba(246,250,248,0.7)", fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 17 },
  globeCta: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#F3AB3F", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  globeCtaText: { color: "#092F34", fontFamily: fonts.semibold, fontSize: 14 },
  content: { paddingHorizontal: 20 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  brand: { fontFamily: fonts.semibold, fontSize: 18, letterSpacing: -0.5 },
  salaam: { fontFamily: fonts.regular, fontSize: 14 },
  signIn: { fontFamily: fonts.semibold, fontSize: 15 },
  retry: { fontFamily: fonts.semibold, fontSize: 14, textDecorationLine: "underline" },
  dateRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sunDot: { width: 6, height: 6, borderRadius: 3 },
  date: { fontFamily: fonts.semibold, fontSize: 14 },
  lede: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, marginTop: 8 },
  stats: { borderWidth: 1, borderRadius: 16, marginTop: 16, overflow: "hidden" },
  ctaRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  statsRow: { flexDirection: "row" },
  stat: { flex: 1, paddingHorizontal: 14, paddingVertical: 10 },
  statLabel: { fontFamily: fonts.medium, fontSize: 12 },
  statValue: { fontFamily: fonts.mono, fontSize: 19, marginTop: 2, letterSpacing: -0.4 },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 8 },
  dayLabel: { fontFamily: fonts.regular, fontSize: 12 },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  heroImage: { marginTop: 28, aspectRatio: 4 / 3, justifyContent: "flex-end", padding: 14, borderRadius: 24, overflow: "hidden" },
  heroCaption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: "rgba(8,30,34,0.62)",
  },
  heroCaptionText: { color: "#f6f8f7", fontFamily: fonts.medium, fontSize: 13 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  wayIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 23 },
  small: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 20 },
  tiny: { fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
  link: { fontFamily: fonts.semibold, fontSize: 14 },
  arabic: { fontSize: 20, lineHeight: 36, textAlign: "right", writingDirection: "rtl" },
  verse: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  trust: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 },
  trustTitle: { fontFamily: fonts.semibold, fontSize: 15.5 },
  monoOn: { fontFamily: fonts.mono, color: "#f6faf8" },
  groupHeader: { fontFamily: fonts.semibold, fontSize: 13, marginBottom: 8, marginLeft: 4 },
  trustIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  onPrimary: { color: "rgba(246,248,247,0.82)" },
  trustLine: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  giveLink: {
    minHeight: 46,
    borderRadius: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  demoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  demoChip: { width: "48.6%", borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
});
