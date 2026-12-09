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
import { useColors } from "@/hooks/useColors";

const TYPE_LABELS: Record<TableSummary["type"], string> = {
  brothers: "Brothers",
  sisters: "Sisters",
  family: "Families",
};

export default function SeatsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, city, setCity, coords, locationLoading, requestLocation } =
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
  });

  const tables = useMemo(() => tablesQuery.data ?? [], [tablesQuery.data]);
  const topCities = useMemo(
    () => (citiesQuery.data ?? []).slice(0, 10),
    [citiesQuery.data],
  );

  const topPadding = Platform.OS === "web" ? 67 : insets.top + 12;
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const handleUseLocation = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const result = await requestLocation();
    if (result) {
      setUseGps(true);
      setQuery("");
    }
  };

  const renderTable = ({ item }: { item: TableSummary }) => (
    <Pressable
      testID={`seat-card-${item.id}`}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push(`/table/${item.id}`);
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
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.typeBadge,
              { backgroundColor: colors.secondary },
            ]}
          >
            <Text style={[styles.typeBadgeText, { color: colors.primary }]}>
              {TYPE_LABELS[item.type]}
            </Text>
          </View>
          {item.isMasjidIftar ? (
            <View
              style={[styles.typeBadge, { backgroundColor: colors.sunSoft }]}
            >
              <Text style={[styles.typeBadgeText, { color: colors.foreground }]}>
                Masjid iftar
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.seatsCount, { color: colors.primary }]}>
          {item.seatsLeft} {item.seatsLeft === 1 ? "seat" : "seats"} left
        </Text>
      </View>

      <Text style={[styles.neighbourhood, { color: colors.foreground }]}>
        {item.neighbourhood}
      </Text>

      <View style={styles.metaRow}>
        <Feather name="clock" size={13} color={colors.mutedForeground} />
        <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
          {item.iftarTime} · {item.city}
          {item.distanceKm != null ? ` · ${item.distanceKm.toFixed(1)} km` : ""}
        </Text>
      </View>

      <View style={styles.metaRow}>
        <Feather name="shield" size={13} color={colors.primary} />
        <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
          Vouched by {item.vouchingMasjidName}
        </Text>
      </View>

      {item.foodNote ? (
        <Text
          numberOfLines={2}
          style={[styles.foodNote, { color: colors.foreground }]}
        >
          {item.foodNote}
        </Text>
      ) : null}

      <View style={styles.cardFooter}>
        <Text style={[styles.privacyNote, { color: colors.mutedForeground }]}>
          {item.isMasjidIftar
            ? "Public masjid address"
            : "Exact address shared after claim"}
        </Text>
        <Feather name="arrow-right" size={16} color={colors.primary} />
      </View>
    </Pressable>
  );

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: colors.background, paddingTop: topPadding },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          Tonight's seats
        </Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {user?.gender === "brother"
            ? "Showing Brothers & Family tables"
            : user?.gender === "sister"
              ? "Showing Sisters & Family tables"
              : "Sign in to filter and claim a seat in two taps"}
        </Text>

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
  screen: { flex: 1 },
  header: { paddingHorizontal: 18, gap: 10, paddingBottom: 10 },
  title: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular" },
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
  searchInput: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular" },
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
  chipText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  listContent: { paddingHorizontal: 18, gap: 12, paddingTop: 4 },
  card: { padding: 16, borderWidth: 1, gap: 8 },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  badgeRow: { flexDirection: "row", gap: 6 },
  typeBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  typeBadgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  seatsCount: { fontSize: 13, fontFamily: "Inter_700Bold" },
  neighbourhood: { fontSize: 17, fontFamily: "Inter_700Bold" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  foodNote: { fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 6,
  },
  privacyNote: { fontSize: 12, fontFamily: "Inter_500Medium" },
  centerBox: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyBox: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  emptyBody: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
});
