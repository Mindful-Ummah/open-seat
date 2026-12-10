import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useListDemoCities,
  useListTables,
  type TableSummary,
} from "@workspace/api-client-react";
import { useSession } from "@/context/SessionContext";
import { TYPE_TONE } from "@/components/ui";
import { useColors } from "@/hooks/useColors";
import { useTabTopPadding } from "@/hooks/useTabTopPadding";


export default function SeatsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, city, setCity, coords, locationLoading, requestLocation, viewerGender, setGuestGender } =
    useSession();

  const [query, setQuery] = useState<string>("");
  const [masjidOnly, setMasjidOnly] = useState<boolean>(false);
  const [useGps, setUseGps] = useState<boolean>(false);

  const citiesQuery = useListDemoCities();

  const tablesQuery = useListTables({
    city: useGps ? undefined : query.trim() || city,
    lat: useGps ? coords?.lat : undefined,
    lng: useGps ? coords?.lng : undefined,
    masjidOnly: masjidOnly || undefined,
    // Signed out (or not yet onboarded), say who's looking, as the website does: otherwise no table is shown
    guestGender: user?.gender ? undefined : viewerGender,
  });

  const tables = useMemo(() => tablesQuery.data ?? [], [tablesQuery.data]);
  const topCities = useMemo(
    () => (citiesQuery.data ?? []).slice(0, 10),
    [citiesQuery.data],
  );

  const topPadding = useTabTopPadding({ scrollRoot: false });
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const handleUseLocation = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const result = await requestLocation();
    if (result) {
      setUseGps(true);
      setQuery("");
    }
  };

  /** A compact row: the iftar time in the table type's colour, the area, who vouches, seats left. */
  const renderTable = ({ item, index }: { item: TableSummary; index: number }) => {
    const tone = TYPE_TONE[item.type] ?? TYPE_TONE.family!;
    const first = index === 0;
    const last = index === tables.length - 1;
    return (
      <Pressable
        testID={`seat-card-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${tone.label} table in ${item.neighbourhood}, iftar ${item.iftarTime}, ${item.seatsLeft} ${item.seatsLeft === 1 ? "seat" : "seats"} left, vouched for by ${item.vouchingMasjidName}${item.isMasjidIftar ? ", masjid iftar" : ""}`}
        onPress={() => {
          void Haptics.selectionAsync();
          router.push(`/table/${item.id}`);
        }}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: pressed ? colors.secondary : colors.card,
            borderColor: colors.border,
            borderTopLeftRadius: first ? 16 : 0,
            borderTopRightRadius: first ? 16 : 0,
            borderBottomLeftRadius: last ? 16 : 0,
            borderBottomRightRadius: last ? 16 : 0,
            borderTopWidth: first ? 1 : 0,
          },
        ]}
      >
        <View style={[styles.timeTile, { backgroundColor: tone.bg }]}>
          <Text style={[styles.timeText, { color: tone.fg }]}>{item.iftarTime}</Text>
          <Text style={[styles.timeLabel, { color: tone.fg }]}>{tone.label}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.titleLine}>
            {item.isMasjidIftar ? <Feather name="moon" size={13} color="#B9741A" /> : null}
            <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={1}>
              {item.neighbourhood}
            </Text>
          </View>
          <Text style={[styles.rowSub, { color: colors.mutedForeground }]} numberOfLines={1}>
            {item.isMasjidIftar ? "Masjid iftar · " : ""}
            {item.vouchingMasjidName}
          </Text>
          <Text style={[styles.rowSub, { color: colors.mutedForeground }]} numberOfLines={1}>
            {item.city}
            {item.distanceKm != null ? ` · ${item.distanceKm.toFixed(1)} km` : ""}
            {item.foodNote ? ` · ${item.foodNote}` : ""}
          </Text>
        </View>
        <View style={styles.seatsBox}>
          <Text style={[styles.seatsNum, { color: colors.primary }]}>{item.seatsLeft}</Text>
          <Text style={[styles.seatsLabel, { color: colors.mutedForeground }]}>{item.seatsLeft === 1 ? "seat" : "seats"}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: colors.background, paddingTop: topPadding },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.foreground }]}>
            Tonight's seats
          </Text>
          <Pressable
            testID="seats-open-map"
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push("/map");
            }}
            accessibilityRole="button"
            accessibilityLabel="Show tonight's tables on the map"
            style={({ pressed }) => [
              styles.mapBtn,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Feather name="map" size={15} color={colors.primaryForeground} />
            <Text style={[styles.mapBtnText, { color: colors.primaryForeground }]}>Map</Text>
          </Pressable>
        </View>
        {user?.gender ? (
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {user.gender === "sister" ? "Showing Sisters & Family tables" : "Showing Brothers & Family tables"}
          </Text>
        ) : (
          <View style={styles.guestRow}>
            <View
              accessibilityRole="radiogroup"
              style={[styles.guestSeg, { backgroundColor: colors.secondary, borderColor: colors.border }]}
            >
              {(["brother", "sister"] as const).map((g) => {
                const on = viewerGender === g;
                return (
                  <Pressable
                    key={g}
                    testID={`seats-guest-${g}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setGuestGender(g);
                    }}
                    style={[styles.guestBtn, on && { backgroundColor: colors.card }]}
                  >
                    <Text style={[styles.guestText, { color: on ? colors.foreground : colors.mutedForeground }]}>
                      {g === "brother" ? "Brother" : "Sister"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.subtitle, { color: colors.mutedForeground, flex: 1 }]} numberOfLines={2}>
              {viewerGender === "sister" ? "Sisters & Family" : "Brothers & Family"} tables · sign in to claim
            </Text>
          </View>
        )}

        {/* Search + GPS */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Feather name="search" size={16} color={colors.mutedForeground} />
            <TextInput
              testID="seats-city-input"
              value={query}
              onChangeText={(text) => {
                setQuery(text);
                setUseGps(false);
              }}
              placeholder={`Search city (current: ${city})`}
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
              returnKeyType="search"
            />
            {query.length > 0 ? (
              <Pressable onPress={() => setQuery("")}>
                <Feather name="x" size={16} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            testID="seats-gps-btn"
            onPress={() => void handleUseLocation()}
            style={({ pressed }) => [
              styles.iconBtn,
              {
                backgroundColor: useGps ? colors.primary : colors.card,
                borderColor: useGps ? colors.primary : colors.border,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            {locationLoading ? (
              <ActivityIndicator
                size="small"
                color={useGps ? colors.primaryForeground : colors.primary}
              />
            ) : (
              <Ionicons
                name="navigate"
                size={18}
                color={useGps ? colors.primaryForeground : colors.primary}
              />
            )}
          </Pressable>
        </View>

        {/* City chips + Masjid-only toggle */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          <Pressable
            onPress={() => setMasjidOnly((v) => !v)}
            style={[
              styles.chip,
              {
                backgroundColor: masjidOnly ? colors.primary : colors.card,
                borderColor: masjidOnly ? colors.primary : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color: masjidOnly
                    ? colors.primaryForeground
                    : colors.foreground,
                },
              ]}
            >
              Masjids only
            </Text>
          </Pressable>

          {topCities.map((c) => {
            const active = !useGps && !query && city === c.city;
            return (
              <Pressable
                key={c.city}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setUseGps(false);
                  setQuery("");
                  setCity(c.city);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: active
                        ? colors.primaryForeground
                        : colors.foreground,
                    },
                  ]}
                >
                  {c.city} ({c.openSeats})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {tablesQuery.isLoading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : (
        <FlatList
          contentInsetAdjustmentBehavior="never"
          data={tables}
          keyExtractor={(item) => item.id}
          renderItem={renderTable}
          scrollEnabled={tables.length > 0}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: bottomPadding },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={tablesQuery.isRefetching}
              onRefresh={() => void tablesQuery.refetch()}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Feather name="moon" size={32} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                No open seats in {useGps ? "your area" : query || city} tonight
              </Text>
              <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                Try another city above or check Give to sponsor a virtual seat.
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1 },
  timeTile: { width: 64, height: 54, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  timeText: { fontFamily: "DMMono_500Medium", fontSize: 13.5, letterSpacing: -0.3 },
  timeLabel: { fontFamily: "Urbanist_600SemiBold", fontSize: 10.5, marginTop: 2, letterSpacing: 0.3 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 5 },
  rowTitle: { fontFamily: "Urbanist_600SemiBold", fontSize: 16, flexShrink: 1 },
  rowSub: { fontFamily: "Urbanist_400Regular", fontSize: 12.5, lineHeight: 16 },
  seatsBox: { alignItems: "center", minWidth: 40 },
  seatsNum: { fontFamily: "DMMono_500Medium", fontSize: 20 },
  seatsLabel: { fontFamily: "Urbanist_500Medium", fontSize: 10.5 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  mapBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  mapBtnText: { fontFamily: "Urbanist_600SemiBold", fontSize: 14 },
  screen: { flex: 1 },
  header: { paddingHorizontal: 18, gap: 10, paddingBottom: 10 },
  title: { fontSize: 32, lineHeight: 36, fontFamily: "Urbanist_500Medium", letterSpacing: -1.1 },
  subtitle: { fontSize: 13, fontFamily: "Urbanist_400Regular" },
  guestRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  guestSeg: { flexDirection: "row", padding: 3, borderRadius: 10, borderWidth: 1 },
  guestBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 8 },
  guestText: { fontSize: 13, fontFamily: "Urbanist_600SemiBold" },
  searchRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: "Urbanist_400Regular" },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontFamily: "Urbanist_600SemiBold" },
  listContent: { paddingHorizontal: 18, paddingTop: 4 },
  card: { padding: 16, borderWidth: 1, gap: 8 },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  badgeRow: { flexDirection: "row", gap: 6 },
  typeBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  typeBadgeText: { fontSize: 11, fontFamily: "Urbanist_600SemiBold" },
  seatsCount: { fontSize: 13, fontFamily: "DMMono_500Medium" },
  neighbourhood: { fontSize: 20, fontFamily: "Urbanist_500Medium", letterSpacing: -0.6 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaText: { fontSize: 13, fontFamily: "Urbanist_400Regular" },
  foodNote: { fontSize: 14, lineHeight: 20, fontFamily: "Urbanist_400Regular" },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 6,
  },
  privacyNote: { fontSize: 12, fontFamily: "Urbanist_500Medium" },
  centerBox: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyBox: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Urbanist_700Bold",
    textAlign: "center",
  },
  emptyBody: {
    fontSize: 14,
    fontFamily: "Urbanist_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
});
