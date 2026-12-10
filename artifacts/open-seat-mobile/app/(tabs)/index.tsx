import React from "react";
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
} from "react-native";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useGetHomeSummary, useListMyClaims } from "@workspace/api-client-react";
import { LogoMark } from "@/components/LogoMark";
import { Button, Eyebrow, Panel } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { siteUrl } from "@/lib/site";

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

function longDate(iso?: string) {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

export default function TonightScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { user, city, coords, loginDemo } = useSession();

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

  const data = summary.data;
  const fraction = Math.min(1, Math.max(0, data?.fractionUntilMaghrib ?? 0));
  const topPadding = Platform.OS === "web" ? 24 : insets.top + 8;
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const onRefresh = async () => {
    await Promise.all([summary.refetch(), user ? claimsQuery.refetch() : Promise.resolve()]);
  };
  const openWay = (key: (typeof WAYS)[number]["key"]) => {
    if (key === "seat") router.push("/(tabs)/seats");
    else if (key === "give") router.push("/(tabs)/give");
    else void WebBrowser.openBrowserAsync(siteUrl("/host"));
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="never"
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={[styles.content, { paddingTop: topPadding, paddingBottom: bottomPadding }]}
      refreshControl={<RefreshControl refreshing={summary.isRefetching} onRefresh={onRefresh} tintColor={c.primary} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Header, as the website's phone header */}
      <View style={styles.headerRow}>
        <View style={styles.brandRow}>
          <LogoMark size={28} />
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
      <View style={{ marginTop: 20 }}>
        {summary.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ alignSelf: "flex-start", marginVertical: 12 }} />
        ) : summary.isError ? (
          <Pressable onPress={() => void summary.refetch()}>
            <Text style={[styles.retry, { color: c.primary }]}>Couldn't load tonight. Tap to retry.</Text>
          </Pressable>
        ) : data ? (
          <View style={styles.dateRow}>
            <View style={[styles.sunDot, { backgroundColor: c.sun }]} />
            <Text style={[styles.date, { color: c.accent }]}>
              {longDate(data.date)} · {data.city}
            </Text>
          </View>
        ) : null}
        <Text accessibilityRole="header" style={[display(40, 1.04), { color: c.foreground, marginTop: 12 }]}>
          Iftar seats near you, vouched for by your masjid.
        </Text>
        <Text style={[styles.lede, { color: c.mutedForeground }]}>
          Take a seat at someone's table or open one at yours. Every host has a code from their masjid, and the address
          stays private until your seat is confirmed.
        </Text>
      </View>

      {data ? (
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
            <View style={[styles.track, { backgroundColor: c.secondary }]}>
              <View style={[styles.fill, { width: `${fraction * 100}%`, backgroundColor: c.sun }]} />
            </View>
            <Text style={[styles.dayLabel, { color: c.mutedForeground }]}>Maghrib</Text>
          </View>
        </View>
      ) : null}

      <View style={{ gap: 10, marginTop: 22 }}>
        <Button
          testID="tonight-find-seat-btn"
          label="Find a seat"
          icon={<Feather name="arrow-right" size={17} color={c.primaryForeground} />}
          onPress={() => router.push("/(tabs)/seats")}
        />
        <Button testID="tonight-set-table-btn" label="Set a table" variant="ghost" onPress={() => openWay("host")} />
      </View>

      {/* The table at dusk, as the website's hero picture */}
      <View style={styles.heroImage}>
        <Image
          source={require("@/assets/images/table-at-dusk.jpg")}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityLabel="Lanterns on an iftar table at dusk"
        />
        {data ? (
          <View style={styles.heroCaption}>
            <Text style={styles.heroCaptionText}>Tonight in {data.city}</Text>
            <Text style={[styles.heroCaptionText, { fontFamily: fonts.mono }]}>
              {data.openSeatsNearby} lanterns lit
            </Text>
          </View>
        ) : null}
      </View>

      {/* Your seat tonight */}
      {activeClaim ? (
        <Pressable
          testID="tonight-active-claim"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push(`/table/${activeClaim.tableId}`);
          }}
          style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1, marginTop: 16 }]}
        >
          <Panel style={{ borderColor: c.primary }}>
            <View style={styles.rowBetween}>
              <Eyebrow icon={<Feather name="check-circle" size={14} color={c.accent} />}>Your seat tonight</Eyebrow>
              <Feather name="chevron-right" size={18} color={c.primary} />
            </View>
            <Text style={[display(22, 1.2), { color: c.foreground, marginTop: 8 }]}>{activeClaim.neighbourhood}</Text>
            <Text style={[styles.body, { color: c.mutedForeground, marginTop: 4 }]}>
              Iftar at <Text style={{ fontFamily: fonts.mono, color: c.foreground }}>{activeClaim.iftarTime}</Text>. Open your
              seat pass for the address and the code for the door.
            </Text>
          </Panel>
        </Pressable>
      ) : null}

      {/* Three ways to share iftar */}
      <Text accessibilityRole="header" style={[display(27, 1.15), { color: c.foreground, marginTop: 40 }]}>
        Three ways to share iftar
      </Text>
      <View style={{ gap: 12, marginTop: 16 }}>
        {WAYS.map((w) => (
          <Pressable
            key={w.key}
            testID={`card-way-${w.key}`}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              openWay(w.key);
            }}
            style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
          >
            <Panel>
              <View style={[styles.wayIcon, { backgroundColor: c.secondary }]}>
                {w.icon === "utensils" ? (
                  <MaterialCommunityIcons name="silverware-fork-knife" size={20} color={c.primary} />
                ) : (
                  <Feather name={w.icon} size={20} color={c.primary} />
                )}
              </View>
              <Text style={[display(22, 1.2), { color: c.foreground, marginTop: 18 }]}>{w.title}</Text>
              <Text style={[styles.body, { color: c.mutedForeground, marginTop: 6 }]}>{w.line}</Text>
              <View style={[styles.dateRow, { marginTop: 14, gap: 4 }]}>
                <Text style={[styles.link, { color: c.primary }]}>Open</Text>
                <Feather name="arrow-right" size={15} color={c.primary} />
              </View>
            </Panel>
          </Pressable>
        ))}
      </View>

      {/* At maghrib */}
      {data?.approvedVerse ? (
        <Panel style={{ marginTop: 16 }}>
          <Eyebrow icon={<Feather name="moon" size={15} color={c.accent} />}>At maghrib</Eyebrow>
          {data.approvedVerse.textArabic ? (
            <Text style={[styles.arabic, { color: c.primary }]}>{data.approvedVerse.textArabic}</Text>
          ) : null}
          <Text style={[display(20, 1.3), { color: c.foreground, marginTop: 12 }]}>
            "{data.approvedVerse.textTranslation}"
          </Text>
          <Text style={[styles.small, { color: c.mutedForeground, marginTop: 12 }]}>
            {data.approvedVerse.sourceName} · {data.approvedVerse.reference}
            {data.approvedVerse.grading ? ` · ${data.approvedVerse.grading}` : ""}
          </Text>
        </Panel>
      ) : null}

      {/* Every host is vouched for */}
      <Panel tone="primary" style={{ marginTop: 12 }}>
        <View style={[styles.dateRow, { gap: 12 }]}>
          <View style={styles.trustIcon}>
            <Feather name="shield" size={20} color={c.primaryForeground} />
          </View>
          <Text style={[display(21, 1.2), { color: c.primaryForeground }]}>Every host is vouched for</Text>
        </View>
        <Text style={[styles.body, styles.onPrimary, { marginTop: 12 }]}>
          A host can only set a table with a single-use code from their masjid.
          {data ? (
            <>
              {" "}
              <Text style={{ fontFamily: fonts.mono, color: c.primaryForeground }}>{data.vouchingMasjidsCount}</Text> masjids
              vouch for hosts today.
            </>
          ) : null}
        </Text>
        <View style={[styles.trustLine, { marginTop: 12 }]}>
          <Feather name="lock" size={15} color="rgba(246,248,247,0.8)" />
          <Text style={[styles.small, styles.onPrimary, { flex: 1 }]}>Addresses stay private until a seat is confirmed.</Text>
        </View>
        {data ? (
          <View style={[styles.trustLine, { marginTop: 8 }]}>
            <Feather name="maximize" size={15} color="rgba(246,248,247,0.8)" />
            <Text style={[styles.small, styles.onPrimary, { flex: 1 }]}>
              {data.guestsWelcomed ? (
                <>
                  <Text style={{ fontFamily: fonts.mono, color: c.primaryForeground }}>{data.guestsWelcomed}</Text>{" "}
                  {data.guestsWelcomed === 1 ? "guest" : "guests"} checked in at the door so far.
                </>
              ) : (
                "A meal counts only when the host checks the guest in at the door."
              )}
            </Text>
          </View>
        ) : null}
      </Panel>

      {/* Give, near and far */}
      <Panel style={{ marginTop: 12 }}>
        <Text style={[display(21, 1.2), { color: c.foreground }]}>Give, near and far</Text>
        <View style={{ gap: 8, marginTop: 12 }}>
          {["See what’s needed near you", "Sponsor a seat abroad"].map((label) => (
            <Pressable
              key={label}
              onPress={() => router.push("/(tabs)/give")}
              style={({ pressed }) => [styles.giveLink, { backgroundColor: c.secondary, opacity: pressed ? 0.8 : 1 }]}
            >
              <Text style={[styles.link, { color: c.primary, fontSize: 15 }]}>{label}</Text>
              <Feather name="arrow-right" size={16} color={c.primary} />
            </Pressable>
          ))}
        </View>
      </Panel>

      {/* Demo accounts, as on the website's sign-in page */}
      {!user ? (
        <Panel tone="secondary" style={{ marginTop: 12 }}>
          <Text style={[styles.link, { color: c.accent, fontSize: 13 }]}>Quick Demo Accounts</Text>
          <Text style={[styles.small, { color: c.mutedForeground, marginTop: 4 }]}>
            For judges and testers. One tap to switch role and check that brothers and sisters only see their own tables.
          </Text>
          <View style={styles.demoGrid}>
            {DEMO.map((p) => (
              <Pressable
                key={p.key}
                testID={`demo-${p.key}`}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  void loginDemo(p.key);
                }}
                style={({ pressed }) => [
                  styles.demoChip,
                  { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={[styles.link, { color: c.foreground, fontSize: 14 }]}>{p.label}</Text>
                <Text style={[styles.tiny, { color: c.mutedForeground }]}>{p.sub}</Text>
              </Pressable>
            ))}
          </View>
        </Panel>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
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
  lede: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 25, marginTop: 14 },
  stats: { borderWidth: 1, borderRadius: 16, marginTop: 26, overflow: "hidden" },
  statsRow: { flexDirection: "row" },
  stat: { flex: 1, paddingHorizontal: 14, paddingVertical: 13 },
  statLabel: { fontFamily: fonts.medium, fontSize: 12 },
  statValue: { fontFamily: fonts.mono, fontSize: 19, marginTop: 2, letterSpacing: -0.4 },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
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
  arabic: { fontSize: 24, lineHeight: 46, textAlign: "right", writingDirection: "rtl", marginTop: 14 },
  trustIcon: {
    width: 40,
    height: 40,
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
  demoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  demoChip: { width: "48.5%", borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
});
