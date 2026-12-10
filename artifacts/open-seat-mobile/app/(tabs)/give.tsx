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
import * as WebBrowser from "expo-web-browser";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useCreateVirtualSeatPledge,
  useListCampaignsNearby,
  useListIftarCalendars,
  useListVirtualSeatPartners,
  type VirtualSeatPartner,
} from "@workspace/api-client-react";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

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

  const topPadding = Platform.OS === "web" ? 24 : insets.top + 8;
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
        await WebBrowser.openBrowserAsync(checkoutUrl);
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
        <Text style={[styles.eyebrow, { color: colors.primary }]}>
          VIRTUAL SEATS · LAUNCHGOOD & PAYGOOD
        </Text>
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
            (partnersQuery.data ?? []).map((partner) => {
              const cost = (partner.costPerMealMinor / 100).toFixed(0);
              const busy = pledgingPartnerId === partner.id;
              return (
                <View
                  key={partner.id}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: colors.radius + 4,
                    },
                  ]}
                >
                  <View style={styles.cardTopRow}>
                    <Text
                      style={[styles.partnerCity, { color: colors.primary }]}
                    >
                      {partner.city}, {partner.country}
                    </Text>
                    <View
                      style={[
                        styles.priceBadge,
                        { backgroundColor: colors.sunSoft },
                      ]}
                    >
                      <Text
                        style={[
                          styles.priceBadgeText,
                          { color: colors.foreground },
                        ]}
                      >
                        {partner.currency} ${cost} / meal
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                    {partner.name}
                  </Text>
                  <Text
                    style={[styles.cardBody, { color: colors.mutedForeground }]}
                  >
                    {partner.campaignTitle}
                  </Text>

                  <View
                    style={[
                      styles.metricsStrip,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    <View style={styles.metricCell}>
                      <Text
                        style={[styles.metricNum, { color: colors.foreground }]}
                      >
                        {partner.pledgedTonight}
                      </Text>
                      <Text
                        style={[
                          styles.metricLbl,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Pledged tonight
                      </Text>
                    </View>
                    <View style={styles.metricCell}>
                      <Text
                        style={[styles.metricNum, { color: colors.primary }]}
                      >
                        {partner.servedTonight}
                      </Text>
                      <Text
                        style={[
                          styles.metricLbl,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Confirmed served
                      </Text>
                    </View>
                  </View>

                  <Pressable
                    testID={`sponsor-btn-${partner.id}`}
                    disabled={busy}
                    onPress={() => void handleSponsorSeat(partner)}
                    style={({ pressed }) => [
                      styles.actionBtn,
                      {
                        backgroundColor: colors.primary,
                        opacity: busy || pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator
                        size="small"
                        color={colors.primaryForeground}
                      />
                    ) : (
                      <>
                        <Feather
                          name="heart"
                          size={15}
                          color={colors.primaryForeground}
                        />
                        <Text
                          style={[
                            styles.actionBtnText,
                            { color: colors.primaryForeground },
                          ]}
                        >
                          Sponsor 1 iftar seat ({partner.currency} ${cost})
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>
              );
            })
          )
        ) : null}

        {/* TAB 2: Masjid Ramadan Calendars */}
        {tab === "calendars" ? (
          calendarsQuery.isLoading ? (
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          ) : (calendarsQuery.data ?? []).length === 0 ? (
            <View style={styles.emptyBox}>
              <Feather
                name="calendar"
                size={28}
                color={colors.mutedForeground}
              />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                No masjid calendars published yet
              </Text>
            </View>
          ) : (
            (calendarsQuery.data ?? []).map((cal) => (
              <View
                key={cal.masjidId}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    borderRadius: colors.radius + 4,
                  },
                ]}
              >
                <Text style={[styles.partnerCity, { color: colors.primary }]}>
                  {cal.city}, {cal.country}
                </Text>
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                  {cal.name}
                </Text>
                <Text
                  style={[styles.cardBody, { color: colors.mutedForeground }]}
                >
                  {cal.nightsOpen} upcoming{" "}
                  {cal.nightsOpen === 1 ? "night" : "nights"} still open for
                  sponsorship · {cal.nightsSponsored} covered
                </Text>
              </View>
            ))
          )
        ) : null}

        {/* TAB 3: Give Local Nearby Campaigns */}
        {tab === "nearby" ? (
          <View style={{ gap: 12 }}>
            <Pressable
              onPress={() => void requestLocation()}
              style={({ pressed }) => [
                styles.locationBanner,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Feather name="map-pin" size={16} color={colors.primary} />
              <Text
                style={[styles.locationBannerText, { color: colors.foreground }]}
              >
                {locationLoading
                  ? "Finding your location..."
                  : coords
                    ? "Showing LaunchGood campaigns near your location"
                    : "Tap to use your location (rounded to ~1 km, never stored)"}
              </Text>
            </Pressable>

            {nearbyQuery.isLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.loader} />
            ) : (nearbyQuery.data?.campaigns ?? []).length === 0 ? (
              <View style={styles.emptyBox}>
                <Feather
                  name="compass"
                  size={28}
                  color={colors.mutedForeground}
                />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  No nearby campaigns found
                </Text>
              </View>
            ) : (
              (nearbyQuery.data?.campaigns ?? []).map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    if (c.url) void WebBrowser.openBrowserAsync(c.url);
                  }}
                  style={({ pressed }) => [
                    styles.card,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: colors.radius + 4,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <View style={styles.cardTopRow}>
                    <Text
                      style={[styles.partnerCity, { color: colors.primary }]}
                    >
                      {c.location || "Nearby"}
                    </Text>
                    <Feather
                      name="external-link"
                      size={15}
                      color={colors.mutedForeground}
                    />
                  </View>
                  <Text
                    style={[styles.cardTitle, { color: colors.foreground }]}
                  >
                    {c.title}
                  </Text>
                  <Text
                    style={[styles.cardBody, { color: colors.mutedForeground }]}
                  >
                    {c.currency} ${Math.round(c.raisedMinor / 100).toLocaleString()}{" "}
                    raised of ${Math.round(c.goalMinor / 100).toLocaleString()}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 18, gap: 10, paddingBottom: 12 },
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
  content: { paddingHorizontal: 18, gap: 14 },
  loader: { marginTop: 40 },
  card: { padding: 16, borderWidth: 1, gap: 10 },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  partnerCity: { fontSize: 12, fontFamily: "Urbanist_600SemiBold" },
  priceBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  priceBadgeText: { fontSize: 12, fontFamily: "DMMono_500Medium" },
  cardTitle: { fontSize: 19, fontFamily: "Urbanist_500Medium", letterSpacing: -0.5 },
  cardBody: { fontSize: 14, lineHeight: 20, fontFamily: "Urbanist_400Regular" },
  metricsStrip: {
    flexDirection: "row",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  metricCell: { flex: 1, alignItems: "center", gap: 2 },
  metricNum: { fontSize: 19, fontFamily: "DMMono_500Medium" },
  metricLbl: { fontSize: 11, fontFamily: "Urbanist_500Medium" },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
  },
  actionBtnText: { fontSize: 15, fontFamily: "Urbanist_600SemiBold" },
  locationBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  locationBannerText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Urbanist_500Medium",
  },
  emptyBox: { alignItems: "center", paddingVertical: 50, gap: 10 },
  emptyTitle: { fontSize: 15, fontFamily: "Urbanist_600SemiBold" },
});
