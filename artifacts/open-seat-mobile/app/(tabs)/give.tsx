import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  getPledge,
  useCreateVirtualSeatPledge,
  useListCampaignsNearby,
  useListIftarCalendars,
  useListVirtualSeatPartners,
  type VirtualSeatPartner,
} from "@workspace/api-client-react";
import { LaunchGoodLogo } from "@/components/LaunchGoodLogo";
import { ListGroup, ListRow, SUN_INK } from "@/components/ui";
import { useSession } from "@/context/SessionContext";
import { closeInAppBrowser, openInApp } from "@/lib/browser";
import { formatMoney } from "@/lib/money";
import { useColors } from "@/hooks/useColors";
import { useTabTopPadding } from "@/hooks/useTabTopPadding";

type GiveTab = "virtual" | "calendars" | "nearby";

export default function GiveScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, coords, locationLoading, requestLocation } = useSession();

  const [tab, setTab] = useState<GiveTab>("virtual");
  const [pledgingPartnerId, setPledgingPartnerId] = useState<string | null>(
    null,
  );

  const partnersQuery = useListVirtualSeatPartners();
  const calendarsQuery = useListIftarCalendars();
  const nearbyQuery = useListCampaignsNearby(
    {
      lat: coords?.lat ?? 43.65,
      lng: coords?.lng ?? -79.38,
      km: 50,
    },
    {
      query: { enabled: tab === "nearby" },
    },
  );

  const pledgeMutation = useCreateVirtualSeatPledge();

  const topPadding = useTabTopPadding({ scrollRoot: false });
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const handleSponsorSeat = async (partner: VirtualSeatPartner) => {
    if (!user) {
      Alert.alert(
        "Sign in required",
        "Sign in from the Account tab to sponsor a virtual iftar seat.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Go to Account", onPress: () => router.push("/(tabs)/account") },
        ],
      );
      return;
    }

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setPledgingPartnerId(partner.id);
    try {
      const pledge = await pledgeMutation.mutateAsync({
        data: {
          partnerMasjidId: partner.id,
          seats: 1,
        },
      });

      const checkoutUrl =
        pledge.checkoutUrl || partner.campaignUrl || null;
      if (checkoutUrl && checkoutUrl.startsWith("http")) {
        // PayGood's page has no "back to the app" link: watch the pledge and close the sheet once it's paid
        let settled: string | null = null;
        const watch = pledge.checkoutUrl
          ? setInterval(() => {
              getPledge(pledge.id)
                .then((p) => {
                  if (p.status === "pending_payment" || p.status === "awaiting_donation" || settled) return;
                  settled = p.status;
                  closeInAppBrowser();
                })
                .catch(() => undefined);
            }, 5000)
          : null;
        await openInApp(checkoutUrl);
        if (watch) clearInterval(watch);
        if (settled && settled !== "failed" && settled !== "expired") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          Alert.alert("Thank you", `Your seat at ${partner.name} is paid. The masjid confirms it once the meal is served.`);
        }
      } else {
        Alert.alert(
          "Pledge created",
          `Your pledge for 1 seat at ${partner.name} has been recorded.`,
        );
      }
      await partnersQuery.refetch();
    } catch (err) {
      Alert.alert(
        "Could not start checkout",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setPledgingPartnerId(null);
    }
  };

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: colors.background, paddingTop: topPadding },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.eyebrowRow}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>VIRTUAL SEATS · WITH</Text>
          <LaunchGoodLogo height={11} color={colors.foreground} />
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>
          Give, near and far
        </Text>

        {/* Segmented Control */}
        <View
          style={[
            styles.segmentBar,
            { backgroundColor: colors.secondary, borderColor: colors.border },
          ]}
        >
          {(
            [
              { key: "virtual", label: "Virtual seats" },
              { key: "calendars", label: "Masjids" },
              { key: "nearby", label: "Near you" },
            ] as const
          ).map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setTab(item.key);
                }}
                style={[
                  styles.segmentBtn,
                  active && { backgroundColor: colors.primary },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    {
                      color: active
                        ? colors.primaryForeground
                        : colors.foreground,
                    },
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView

        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomPadding },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={
              partnersQuery.isRefetching ||
              calendarsQuery.isRefetching ||
              nearbyQuery.isRefetching
            }
            onRefresh={() => {
              void partnersQuery.refetch();
              void calendarsQuery.refetch();
              if (tab === "nearby") void nearbyQuery.refetch();
            }}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* TAB 1: Virtual Seat Partners */}
        {tab === "virtual" ? (
          partnersQuery.isLoading ? (
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          ) : (partnersQuery.data ?? []).length === 0 ? (
            <View style={styles.emptyBox}>
              <Feather name="heart" size={28} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                No partner campaigns active right now
              </Text>
            </View>
          ) : (
            <>
              <Text style={[styles.lede, { color: colors.mutedForeground }]}>
                Feed someone breaking their fast abroad. One seat is one meal, served by a partner masjid.
              </Text>
              <ListGroup>
                {(partnersQuery.data ?? []).map((partner) => {
                  const price = formatMoney(partner.costPerMealMinor, partner.currency);
                  const busy = pledgingPartnerId === partner.id;
                  return (
                    <ListRow
                      key={partner.id}
                      icon={<LaunchGoodLogo markOnly height={17} color={SUN_INK} />}
                      tint={colors.sunSoft}
                      title={partner.name}
                      subtitle={
                        <View style={{ gap: 1 }}>
                          <View style={styles.liveLine}>
                            <Text style={[styles.rowSub, { color: colors.mutedForeground, flexShrink: 1 }]} numberOfLines={1}>
                              {partner.city}, {partner.country}
                            </Text>
                            {/^\d+$/.test(partner.launchgoodCampaignId) ? (
                              <View style={styles.liveBadge} accessibilityLabel="Live on LaunchGood">
                                <View style={styles.liveDot} />
                                <LaunchGoodLogo height={8} color="#047857" />
                              </View>
                            ) : (
                              <Text style={[styles.sample, { color: colors.mutedForeground, borderColor: colors.border }]}>Sample</Text>
                            )}
                          </View>
                          <Text style={[styles.rowMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                            <Text style={{ color: colors.foreground }}>{partner.pledgedTonight}</Text> pledged ·{" "}
                            <Text style={{ color: colors.primary }}>{partner.servedTonight}</Text> served tonight
                          </Text>
                        </View>
                      }
                      trailing={
                        <Pressable
                          testID={`sponsor-btn-${partner.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Sponsor 1 iftar seat at ${partner.name}, ${price}`}
                          disabled={busy}
                          hitSlop={6}
                          onPress={() => void handleSponsorSeat(partner)}
                          style={({ pressed }) => [
                            styles.givePill,
                            { backgroundColor: colors.sun, opacity: busy || pressed ? 0.7 : 1 },
                          ]}
                        >
                          {busy ? (
                            <ActivityIndicator size="small" color={SUN_INK} />
                          ) : (
                            <>
                              <Feather name="heart" size={13} color={SUN_INK} />
                              <Text style={styles.givePillText}>{price}</Text>
                            </>
                          )}
                        </Pressable>
                      }
                    />
                  );
                })}
              </ListGroup>
              <View style={styles.footRow}>
                <Text style={[styles.footnote, { color: colors.mutedForeground, marginHorizontal: 0 }]}>Each partner&apos;s iftar campaign is on</Text>
                <LaunchGoodLogo height={10} color={colors.mutedForeground} />
              </View>
              <Text style={[styles.footnote, { color: colors.mutedForeground }]}>
                Checkout opens with PayGood. The masjid confirms each meal once it has been served.
              </Text>
            </>
          )
        ) : null}

        {/* TAB 2: Masjid Ramadan Calendars */}
        {tab === "calendars" ? (
          calendarsQuery.isLoading ? (
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          ) : (calendarsQuery.data ?? []).length === 0 ? (
            <View style={styles.emptyBox}>
              <Feather name="calendar" size={28} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                No masjid calendars published yet
              </Text>
            </View>
          ) : (
            <>
              <Text style={[styles.lede, { color: colors.mutedForeground }]}>
                Sponsor a whole iftar night at a masjid, or give a share of one.
              </Text>
              <ListGroup>
                {(calendarsQuery.data ?? []).map((cal) => (
                  <ListRow
                    key={cal.masjidId}
                    testID={`calendar-${cal.masjidId}`}
                    accessibilityLabel={`${cal.name}, ${cal.city}. ${cal.nightsOpen} nights open, ${cal.nightsSponsored} covered. Opens the Ramadan calendar`}
                    icon={<Feather name="calendar" size={17} color={colors.primaryForeground} />}
                    tint={colors.primary}
                    title={cal.name}
                    subtitle={
                      <View style={{ gap: 1 }}>
                        <Text style={[styles.rowSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                          {cal.city}, {cal.country}
                        </Text>
                        <Text style={[styles.rowMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                          <Text style={{ color: colors.foreground }}>{cal.nightsOpen}</Text>{" "}
                          {cal.nightsOpen === 1 ? "night" : "nights"} open ·{" "}
                          <Text style={{ color: colors.primary }}>{cal.nightsSponsored}</Text> covered
                        </Text>
                      </View>
                    }
                    onPress={() => router.push(`/masjid/${cal.masjidId}`)}
                  />
                ))}
              </ListGroup>
            </>
          )
        ) : null}

        {/* TAB 3: Give Local Nearby Campaigns */}
        {tab === "nearby" ? (
          <>
            <ListGroup>
              <ListRow
                testID="give-use-location"
                icon={
                  locationLoading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Feather name="navigation" size={16} color={colors.primary} />
                  )
                }
                title={coords ? "Near your location" : "Use my location"}
                subtitle={
                  locationLoading
                    ? "Finding your location…"
                    : coords
                      ? "LaunchGood campaigns within 50 km"
                      : "Rounded to about 1 km and never stored"
                }
                trailing={null}
                onPress={() => void requestLocation()}
              />
            </ListGroup>

            {nearbyQuery.isLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.loader} />
            ) : (nearbyQuery.data?.campaigns ?? []).length === 0 ? (
              <View style={styles.emptyBox}>
                <Feather name="compass" size={28} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  No nearby campaigns found
                </Text>
              </View>
            ) : (
              <ListGroup
                header={
                  <>
                    <Text style={[styles.groupHead, { color: colors.mutedForeground }]}>Live on</Text>
                    <LaunchGoodLogo height={11} color={colors.mutedForeground} />
                  </>
                }
              >
                {(nearbyQuery.data?.campaigns ?? []).map((c) => {
                  const pct = c.goalMinor > 0 ? Math.min(1, c.raisedMinor / c.goalMinor) : 0;
                  return (
                    <ListRow
                      key={c.id}
                      icon={<LaunchGoodLogo markOnly height={16} color={colors.primary} />}
                      title={c.title}
                      subtitle={
                        <View style={{ gap: 5 }}>
                          <Text style={[styles.rowMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
                            {c.location || "Nearby"} · {formatMoney(c.raisedMinor, c.currency)} of{" "}
                            {formatMoney(c.goalMinor, c.currency)}
                          </Text>
                          <View style={[styles.bar, { backgroundColor: colors.secondary }]}>
                            <View style={[styles.barFill, { width: `${Math.round(pct * 100)}%`, backgroundColor: colors.sun }]} />
                          </View>
                        </View>
                      }
                      trailing={<Feather name="external-link" size={15} color={colors.mutedForeground} />}
                      onPress={() => {
                        if (c.url) void openInApp(c.url);
                      }}
                    />
                  );
                })}
              </ListGroup>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 18, gap: 10, paddingBottom: 12 },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveBadge: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(5,150,105,0.1)", borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#10B981" },
  sample: { fontFamily: "Urbanist_600SemiBold", fontSize: 10, borderWidth: 1, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1, overflow: "hidden" },
  footRow: { flexDirection: "row", alignItems: "center", gap: 5, marginHorizontal: 4, flexWrap: "wrap" },
  groupHead: { fontFamily: "Urbanist_600SemiBold", fontSize: 13, letterSpacing: 0.2 },
  eyebrow: {
    fontSize: 11,
    fontFamily: "Urbanist_700Bold",
    letterSpacing: 0.8,
  },
  title: { fontSize: 32, lineHeight: 36, fontFamily: "Urbanist_500Medium", letterSpacing: -1.1 },
  segmentBar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 9,
  },
  segmentText: { fontSize: 13, fontFamily: "Urbanist_600SemiBold" },
  content: { paddingHorizontal: 18, gap: 12, paddingTop: 2 },
  loader: { marginTop: 40 },
  lede: { fontSize: 14, lineHeight: 20, fontFamily: "Urbanist_400Regular", marginHorizontal: 4 },
  footnote: { fontSize: 12.5, lineHeight: 18, fontFamily: "Urbanist_400Regular", marginHorizontal: 4 },
  rowSub: { fontSize: 13, fontFamily: "Urbanist_400Regular" },
  rowMeta: { fontSize: 12.5, fontFamily: "Urbanist_500Medium" },
  givePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minWidth: 64,
    justifyContent: "center",
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
  },
  givePillText: { fontSize: 13.5, fontFamily: "DMMono_500Medium", color: SUN_INK },
  bar: { height: 4, borderRadius: 2, overflow: "hidden" },
  barFill: { height: 4, borderRadius: 2 },
  emptyBox: { alignItems: "center", paddingVertical: 50, gap: 10 },
  emptyTitle: { fontSize: 15, fontFamily: "Urbanist_600SemiBold" },
});
