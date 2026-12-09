import React from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useGetHomeSummary,
  useListMyClaims,
} from "@workspace/api-client-react";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

export default function TonightScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, city, coords, loginDemo } = useSession();

  const tz =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : undefined;

  const summary = useGetHomeSummary({
    city: coords ? undefined : city,
    lat: coords?.lat,
    lng: coords?.lng,
    tz,
  });

  const claimsQuery = useListMyClaims({
    query: {
      enabled: Boolean(user),
      retry: false,
    },
  });

  const activeClaim = (claimsQuery.data ?? []).find(
    (c) => c.status === "confirmed",
  );

  const topPadding = Platform.OS === "web" ? 67 : insets.top + 12;
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const data = summary.data;
  const progress = Math.max(
    0.05,
    Math.min(1, data?.fractionUntilMaghrib ?? 0.5),
  );

  const onRefresh = async () => {
    await Promise.all([summary.refetch(), user ? claimsQuery.refetch() : Promise.resolve()]);
  };

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingTop: topPadding, paddingBottom: bottomPadding },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={summary.isRefetching}
          onRefresh={onRefresh}
          tintColor={colors.primary}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      {/* Top bar */}
      <View style={styles.headerRow}>
        <View style={styles.brandRow}>
          <View style={[styles.brandBadge, { backgroundColor: colors.primary }]}>
            <Ionicons name="moon" size={16} color={colors.primaryForeground} />
          </View>
          <Text style={[styles.brandTitle, { color: colors.foreground }]}>
            Open Seat
          </Text>
        </View>
        <Pressable
          testID="tonight-account-pill"
          onPress={() => router.push("/(tabs)/account")}
          style={({ pressed }) => [
            styles.userPill,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Feather
            name={user ? "user-check" : "log-in"}
            size={14}
            color={colors.primary}
          />
          <Text style={[styles.userPillText, { color: colors.foreground }]}>
            {user ? user.firstName || "Account" : "Sign in"}
          </Text>
        </Pressable>
      </View>

      {/* Dusk Hero Card */}
      <LinearGradient
        colors={[colors.duskStart, colors.duskMid, colors.duskEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.heroCard, { borderRadius: colors.radius + 8 }]}
      >
        <View style={styles.heroDateRow}>
          <View style={[styles.sunDot, { backgroundColor: colors.sun }]} />
          <Text style={styles.heroDateText}>
            {data?.date ?? "Tonight"} · {data?.city ?? city}
          </Text>
        </View>

        <Text style={styles.heroHeadline}>
          Iftar seats near you, vouched for by your masjid.
        </Text>

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>MAGHRIB</Text>
            <Text style={styles.statValue}>{data?.maghribTime ?? "—"}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>OPEN SEATS</Text>
            <Text style={[styles.statValue, { color: colors.sun }]}>
              {data?.openSeatsNearby ?? 0}
            </Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>MASJIDS</Text>
            <Text style={styles.statValue}>
              {data?.vouchingMasjidsCount ?? 0}
            </Text>
          </View>
        </View>

        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: `${Math.round(progress * 100)}%`, backgroundColor: colors.sun },
            ]}
          />
        </View>

        <View style={styles.heroActions}>
          <Pressable
            testID="tonight-find-seat-btn"
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push("/(tabs)/seats");
            }}
            style={({ pressed }) => [
              styles.primaryCta,
              { backgroundColor: colors.sun, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={[styles.primaryCtaText, { color: colors.duskStart }]}>
              Find a seat
            </Text>
            <Feather name="arrow-right" size={16} color={colors.duskStart} />
          </Pressable>

          <Pressable
            testID="tonight-give-btn"
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push("/(tabs)/give");
            }}
            style={({ pressed }) => [
              styles.secondaryCta,
              { opacity: pressed ? 0.75 : 1 },
            ]}
          >
            <Feather name="heart" size={15} color="#f6faf8" />
            <Text style={styles.secondaryCtaText}>Give</Text>
          </Pressable>
        </View>
      </LinearGradient>

      {/* Active Seat Pass Banner */}
      {activeClaim ? (
        <Pressable
          testID="tonight-active-claim"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push(`/table/${activeClaim.tableId}`);
          }}
          style={({ pressed }) => [
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.primary,
              borderRadius: colors.radius + 4,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={[styles.pillTag, { backgroundColor: colors.sunSoft }]}>
              <Feather name="check-circle" size={13} color={colors.sun} />
              <Text style={[styles.pillTagText, { color: colors.foreground }]}>
                Your seat tonight
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.primary} />
          </View>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>
            {activeClaim.neighbourhood} · {activeClaim.iftarTime}
          </Text>
          <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>
            Tap to view private address and your QR door check-in pass.
          </Text>
        </Pressable>
      ) : null}

      {/* Loading / Error State */}
      {summary.isLoading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : summary.isError ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius + 4,
            },
          ]}
        >
          <Text style={[styles.cardTitle, { color: colors.destructive }]}>
            Could not load tonight's summary
          </Text>
          <Pressable
            onPress={() => void summary.refetch()}
            style={[styles.retryBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.retryText, { color: colors.primaryForeground }]}>
              Try again
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Approved Verse Card */}
      {data?.approvedVerse ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius + 4,
            },
          ]}
        >
          <View style={styles.verseHeader}>
            <Ionicons name="sparkles" size={14} color={colors.sun} />
            <Text style={[styles.verseEyebrow, { color: colors.mutedForeground }]}>
              AT MAGHRIB
            </Text>
          </View>
          {data.approvedVerse.textArabic ? (
            <Text style={[styles.arabicText, { color: colors.foreground }]}>
              {data.approvedVerse.textArabic}
            </Text>
          ) : null}
          <Text style={[styles.verseTranslation, { color: colors.foreground }]}>
            "{data.approvedVerse.textTranslation}"
          </Text>
          <Text style={[styles.verseRef, { color: colors.mutedForeground }]}>
            {data.approvedVerse.sourceName} · {data.approvedVerse.reference}
          </Text>
        </View>
      ) : null}

      {/* Privacy & Trust Highlights */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: colors.radius + 4,
          },
        ]}
      >
        <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
          Built on trust and modesty
        </Text>
        <View style={styles.trustRow}>
          <Feather name="shield" size={16} color={colors.primary} />
          <Text style={[styles.trustText, { color: colors.mutedForeground }]}>
            Every home host is vouched for by a verified local masjid.
          </Text>
        </View>
        <View style={styles.trustRow}>
          <Feather name="lock" size={16} color={colors.primary} />
          <Text style={[styles.trustText, { color: colors.mutedForeground }]}>
            Home addresses stay private until your seat is confirmed.
          </Text>
        </View>
        <View style={styles.trustRow}>
          <Feather name="users" size={16} color={colors.primary} />
          <Text style={[styles.trustText, { color: colors.mutedForeground }]}>
            Brothers, Sisters, and Family tables are strictly separated.
          </Text>
        </View>
      </View>

      {/* Quick Demo Sign-in when signed out */}
      {!user ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.secondary,
              borderColor: colors.border,
              borderRadius: colors.radius + 4,
            },
          ]}
        >
          <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
            Try Open Seat right away
          </Text>
          <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>
            Sign in with a demo account to claim a seat or test host door check-in.
          </Text>
          <View style={styles.demoRow}>
            {(
              [
                { key: "brother_guest", label: "Brother guest" },
                { key: "sister_guest", label: "Sister guest" },
                { key: "brother_host", label: "Vouched host" },
              ] as const
            ).map((p) => (
              <Pressable
                key={p.key}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  void loginDemo(p.key);
                }}
                style={({ pressed }) => [
                  styles.demoChip,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Text style={[styles.demoChipText, { color: colors.primary }]}>
                  {p.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 16 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
  },
  userPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  userPillText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  heroCard: { padding: 20, gap: 16 },
  heroDateRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sunDot: { width: 8, height: 8, borderRadius: 4 },
  heroDateText: {
    color: "#d4e6e8",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  heroHeadline: {
    color: "#ffffff",
    fontSize: 26,
    lineHeight: 32,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.6,
  },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  statBox: { flex: 1, alignItems: "center", gap: 2 },
  statDivider: { width: 1, height: 28, backgroundColor: "rgba(255,255,255,0.16)" },
  statLabel: {
    color: "#a7c5c9",
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.6,
  },
  statValue: { color: "#ffffff", fontSize: 18, fontFamily: "Inter_700Bold" },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.16)",
    overflow: "hidden",
  },
  progressFill: { height: 4, borderRadius: 2 },
  heroActions: { flexDirection: "row", gap: 10 },
  primaryCta: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
  },
  primaryCtaText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  secondaryCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  secondaryCtaText: {
    color: "#f6faf8",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  card: { padding: 16, borderWidth: 1, gap: 10 },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pillTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillTagText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  cardTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  cardBody: { fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  centerBox: { paddingVertical: 20, alignItems: "center" },
  retryBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  retryText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  verseHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  verseEyebrow: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
  },
  arabicText: {
    fontSize: 22,
    lineHeight: 36,
    textAlign: "right",
    fontFamily: "Inter_500Medium",
  },
  verseTranslation: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: "Inter_500Medium",
  },
  verseRef: { fontSize: 12, fontFamily: "Inter_500Medium" },
  sectionHeading: { fontSize: 16, fontFamily: "Inter_700Bold" },
  trustRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  trustText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  demoRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  demoChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  demoChipText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
