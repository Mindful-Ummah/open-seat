import React, { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, type Region } from "react-native-maps";
import { Feather } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import Animated, { FadeIn, FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getListMapTablesQueryKey, useListMapTables, type ListMapTablesParams, type MapMarker } from "@workspace/api-client-react";
import { TypeBadge } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

const LANTERN = "#F3AB3F";
const TORONTO = { latitude: 43.6532, longitude: -79.3832 };
/** Camera height (metres) at which Apple's flyover map shows the whole Earth as a ball. */
const GLOBE_ALTITUDE = 40_000_000;
/** Apple Maps draws a 3D globe only in its flyover styles; elsewhere the dark flat map. */
const globeAvailable = Platform.OS === "ios";
const glass = Platform.OS === "ios" && isLiquidGlassAvailable();

/** A floating control surface: Liquid Glass on iOS 26, frosted blur before that. */
function Glass({ children, style }: { children: React.ReactNode; style?: object }) {
  if (glass) {
    return (
      <GlassView glassEffectStyle="regular" pointerEvents="none" style={[styles.glassBase, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <BlurView intensity={60} tint="systemChromeMaterialDark" pointerEvents="none" style={[styles.glassBase, { overflow: "hidden" }, style]}>
      {children}
    </BlurView>
  );
}

/**
 * A lantern on the map: a gold light with a soft glow and the open seats beside it.
 * It keeps the same size when chosen (only the ring and the count change), so nothing on the map moves.
 */
function Lantern({ marker, selected }: { marker: MapMarker; selected: boolean }) {
  const masjid = marker.kind === "masjid";
  const size = 18;
  return (
    <View style={styles.lanternWrap} pointerEvents="none">
      <View style={[styles.halo, { backgroundColor: masjid ? "#5FD0C4" : LANTERN, opacity: selected ? 0.35 : 0.18 }]} />
      <View
        style={[
          styles.lantern,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: masjid ? "#2AA6B3" : LANTERN,
            borderColor: selected ? "#fff" : "rgba(255,255,255,0.6)",
          },
        ]}
      />
      <View style={[styles.count, selected && { backgroundColor: "#fff" }]}>
        <Text style={[styles.countText, selected && { color: "#092F34" }]}>{marker.seats_left}</Text>
      </View>
    </View>
  );
}

/**
 * Tonight's tables on Apple Maps, in the dusk palette of the website's map. Home tables come from
 * the server already snapped to a ~1 km area (never an address); masjid iftars use their public pin.
 */
export default function MapScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { user, coords, requestLocation, locationLoading, viewerGender } = useSession();
  const mapRef = useRef<MapView>(null);
  const [selected, setSelected] = useState<MapMarker | null>(null);
  const [masjidOnly, setMasjidOnly] = useState(false);
  // From the Tonight globe the map opens as the whole Earth; pinch in to reach the streets
  const { view } = useLocalSearchParams<{ view?: string }>();
  const [globe, setGlobe] = useState(globeAvailable && view === "globe");

  const params: ListMapTablesParams = {};
  if (masjidOnly) params.masjidOnly = true;
  // Signed out, show the tables a guest of the chosen gender may join (set on the Seats tab), as the website does
  if (!user?.gender) params.guestGender = viewerGender;
  const q = useListMapTables(params, {
    query: { queryKey: getListMapTablesQueryKey(params), refetchInterval: 60_000 },
  });
  const markers = useMemo(() => q.data ?? [], [q.data]);
  const seats = markers.reduce((n, m) => n + m.seats_left, 0);
  const tables = markers.reduce((n, m) => n + m.table_count, 0);

  // The map opens already over the city (no fly-in) and only ever pans gently, flat, with no tilt
  const glideTo = (lat: number, lng: number, delta = 0.12) => {
    mapRef.current?.animateToRegion({ latitude: lat, longitude: lng, latitudeDelta: delta, longitudeDelta: delta }, 450);
  };

  const nearMe = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const here = coords ?? (await requestLocation());
    if (here) {
      glideTo(here.lat, here.lng, 0.08);
    } else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    }
  };

  const pick = (m: MapMarker) => {
    if (selected?.id === m.id) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelected(m);
    // Keep the zoom; just slide the pin above the sheet
    mapRef.current?.animateCamera({ center: { latitude: m.lat - 0.012, longitude: m.lng } }, { duration: 400 });
  };

  const close = () => {
    if (!selected) return;
    void Haptics.selectionAsync();
    setSelected(null);
  };

  const home = coords ? { latitude: coords.lat, longitude: coords.lng } : TORONTO;
  const initial: Region = { ...home, latitudeDelta: 0.22, longitudeDelta: 0.22 };

  const toggleGlobe = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelected(null);
    const next = !globe;
    setGlobe(next);
    // Move the camera once the new map style has loaded, or MapKit drops the animation
    setTimeout(() => {
      if (next) {
        mapRef.current?.animateCamera({ center: home, altitude: GLOBE_ALTITUDE, pitch: 0, heading: 0 }, { duration: 1200 });
      } else {
        mapRef.current?.animateToRegion(initial, 900);
      }
    }, 120);
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#06171B" }}>
      <Stack.Screen options={{ headerShown: false }} />
      <MapView
        ref={mapRef}
        provider={PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={globe ? undefined : initial}
        initialCamera={globe ? { center: home, altitude: GLOBE_ALTITUDE, pitch: 0, heading: 0, zoom: 1 } : undefined}
        userInterfaceStyle="dark"
        mapType={Platform.OS === "ios" ? (globe ? "hybridFlyover" : "mutedStandard") : "standard"}
        showsUserLocation={Boolean(coords)}
        showsCompass={false}
        showsPointsOfInterests={false}
        pitchEnabled
        rotateEnabled
        onPress={(e) => {
          if (e.nativeEvent.action !== "marker-press") close();
        }}
      >
        {markers.map((m) => (
          <Marker
            key={m.id}
            coordinate={{ latitude: m.lat, longitude: m.lng }}
            onPress={() => pick(m)}
            anchor={{ x: 0.5, y: 0.5 }}
            accessibilityLabel={`${m.neighbourhood}: ${m.seats_left} open seats at ${m.table_count} ${m.table_count === 1 ? "table" : "tables"}`}
          >
            <Lantern marker={m} selected={selected?.id === m.id} />
          </Marker>
        ))}
      </MapView>

      {/* Top: back, tonight's numbers, near me */}
      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync();
            router.back();
          }}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Glass style={styles.round}>
            <Feather name="chevron-left" size={22} color="#fff" />
          </Glass>
        </Pressable>
        <Glass style={styles.summary}>
          {q.isLoading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.summaryText} numberOfLines={1} adjustsFontSizeToFit>
              <Text style={styles.summaryNum}>{seats.toLocaleString()}</Text> seats · <Text style={styles.summaryNum}>{tables}</Text> tables tonight
            </Text>
          )}
        </Glass>
        <Pressable onPress={() => void nearMe()} accessibilityRole="button" accessibilityLabel="Show tables near me">
          <Glass style={styles.round}>
            {locationLoading ? <ActivityIndicator color="#fff" size="small" /> : <Feather name="navigation" size={18} color="#fff" />}
          </Glass>
        </Pressable>
      </View>

      <View style={[styles.filters, { top: insets.top + 66 }]} pointerEvents="box-none">
        <Pressable
          onPress={() => {
            setMasjidOnly((v) => !v);
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setSelected(null);
          }}
          accessibilityRole="switch"
          accessibilityState={{ checked: masjidOnly }}
        >
          <Glass style={[styles.filter, masjidOnly && { borderColor: LANTERN, borderWidth: 1 }]}>
            <Feather name="moon" size={13} color={masjidOnly ? LANTERN : "#fff"} />
            <Text style={[styles.filterText, masjidOnly && { color: LANTERN }]}>Masjid iftars only</Text>
          </Glass>
        </Pressable>
        {globeAvailable ? (
          <Pressable
            testID="map-globe-toggle"
            onPress={toggleGlobe}
            accessibilityRole="switch"
            accessibilityLabel="Globe view"
            accessibilityState={{ checked: globe }}
          >
            <Glass style={[styles.filter, globe && { borderColor: LANTERN, borderWidth: 1 }]}>
              <Feather name={globe ? "map" : "globe"} size={13} color="#fff" />
              <Text style={styles.filterText}>{globe ? "Flat map" : "Globe"}</Text>
            </Glass>
          </Pressable>
        ) : null}
        <Glass style={styles.filter}>
          <View style={[styles.dot, { backgroundColor: LANTERN }]} />
          <Text style={styles.filterText}>Home table · ~1 km area</Text>
        </Glass>
      </View>

      {!user ? (
        <Animated.View entering={FadeIn.delay(300).duration(300)} style={[styles.signedOut, { bottom: insets.bottom + 24 }]}>
          <Glass style={styles.note}>
            <Text style={styles.noteText}>
              Showing {viewerGender === "sister" ? "sisters’" : "brothers’"} and family tables. Sign in to claim a seat.
            </Text>
          </Glass>
        </Animated.View>
      ) : null}

      {/* Bottom sheet for the chosen lantern */}
      {selected ? (
        <Animated.View
          entering={FadeInDown.duration(220)}
          exiting={FadeOutDown.duration(160)}
          style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}
        >
          <View style={[styles.sheetCard, { backgroundColor: c.background }]}>
            <View style={styles.grabber} />
            <View style={styles.sheetHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.eyebrow, { color: selected.kind === "masjid" ? c.accent : "#B9741A" }]}>
                  {selected.kind === "masjid" ? selected.masjid_name ?? "Masjid iftar" : "Home tables · approximate area"}
                </Text>
                <Text style={[display(24), { color: c.foreground }]}>{selected.neighbourhood}</Text>
              </View>
              <Pressable onPress={close} hitSlop={12} accessibilityLabel="Close">
                <Feather name="x" size={20} color={c.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 8 }}>
              {selected.tables.map((t) => (
                <View key={t.id}>
                  <Pressable
                    onPress={() => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      router.push(`/table/${t.id}`);
                    }}
                    style={({ pressed }) => [styles.row, { borderColor: c.border, backgroundColor: c.card, opacity: pressed ? 0.8 : 1 }]}
                    accessibilityRole="button"
                  >
                    <View style={{ flex: 1, gap: 6 }}>
                      <View style={styles.inline}>
                        <TypeBadge type={t.type} />
                        {t.isMasjidIftar ? <Text style={[styles.flag, { color: "#B9741A" }]}>Masjid iftar</Text> : null}
                      </View>
                      <Text style={[styles.rowText, { color: c.mutedForeground }]}>
                        Iftar <Text style={styles.mono}>{t.iftarTime}</Text> · <Text style={styles.mono}>{t.seatsLeft}</Text> of {t.seatsTotal} seats left · {t.vouchingMasjidName}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={18} color={c.primary} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  glassBase: { borderRadius: 999, alignItems: "center", justifyContent: "center" },
  top: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  round: { width: 46, height: 46 },
  summary: { flex: 1, height: 46, paddingHorizontal: 14 },
  summaryText: { color: "rgba(255,255,255,0.85)", fontFamily: fonts.medium, fontSize: 14 },
  summaryNum: { color: "#fff", fontFamily: fonts.mono, fontSize: 15 },
  filters: { position: "absolute", left: 16, right: 16, flexDirection: "row", gap: 8, flexWrap: "wrap" },
  filter: { flexDirection: "row", gap: 6, paddingHorizontal: 12, height: 34 },
  filterText: { color: "#fff", fontFamily: fonts.semibold, fontSize: 12.5 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  lanternWrap: { width: 64, height: 44, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 32, height: 32, borderRadius: 16 },
  lantern: {
    borderWidth: 2,
    shadowColor: LANTERN,
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  count: {
    position: "absolute",
    left: 40,
    top: 4,
    minWidth: 20,
    paddingHorizontal: 5,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(9,47,52,0.9)",
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { color: "#fff", fontFamily: fonts.mono, fontSize: 11 },
  signedOut: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  note: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 18 },
  noteText: { color: "#fff", fontFamily: fonts.medium, fontSize: 14 },
  sheet: { position: "absolute", left: 10, right: 10, bottom: 0 },
  sheetCard: {
    borderRadius: 28,
    padding: 18,
    paddingTop: 10,
    gap: 12,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
  },
  grabber: { alignSelf: "center", width: 38, height: 5, borderRadius: 3, backgroundColor: "rgba(12,57,64,0.18)", marginBottom: 4 },
  sheetHead: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  eyebrow: { fontFamily: fonts.semibold, fontSize: 13, marginBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 14, padding: 12 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  flag: { fontFamily: fonts.semibold, fontSize: 12 },
  rowText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  mono: { fontFamily: fonts.mono, fontSize: 12.5 },
});
