import React, { useMemo } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useListDirectoryMasjids, useListMasjids, type DirectoryMasjid, type Masjid } from "@workspace/api-client-react";
import { ListGroup, ListRow } from "@/components/ui";
import { fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

const TORONTO = { lat: 43.6532, lng: -79.3832 };

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function distanceLabel(d: number) {
  return d < 1 ? `${Math.round(d * 1000)} m` : `${d < 10 ? d.toFixed(1) : Math.round(d)} km`;
}

/** Directions in Apple Maps on iOS, the maps app on Android. */
function openDirections(name: string, lat: number, lng: number) {
  const q = encodeURIComponent(name);
  const url =
    Platform.OS === "ios"
      ? `https://maps.apple.com/?daddr=${lat},${lng}&q=${q}`
      : `geo:${lat},${lng}?q=${lat},${lng}(${q})`;
  void Linking.openURL(url);
}

/** A masjid's public contact: an email opens a drafted note, a number opens the phone. */
function contactUrl(contact: string, masjidName: string): string | null {
  const c = contact.trim();
  if (c.includes("@")) {
    const subject = encodeURIComponent("Open Seat host invite code");
    const body = encodeURIComponent(
      `Salaam,\n\nI'd like to open my home for iftar on Open Seat. Could ${masjidName} vouch for me with a single-use host invite code?\n\nJazakAllahu khayran`,
    );
    return `mailto:${c}?subject=${subject}&body=${body}`;
  }
  const digits = c.replace(/[^\d+]/g, "");
  return digits.length >= 7 ? `tel:${digits}` : null;
}

/**
 * The masjids closest to someone who wants to host: Open Seat masjids (they hand out the invite
 * codes, so each has a contact button), then other masjids nearby from OpenStreetMap.
 */
export function NearbyMasjids() {
  const c = useColors();
  const { coords, requestLocation, locationLoading, city } = useSession();

  const openSeat = useListMasjids();

  // Without location, centre on the Open Seat masjids in the person's city (or Toronto)
  const center = useMemo(() => {
    if (coords) return coords;
    const inCity = (openSeat.data ?? []).filter(
      (m) => m.city.toLowerCase() === city.toLowerCase() && m.latitude != null && m.longitude != null,
    );
    if (inCity.length === 0) return TORONTO;
    return {
      lat: inCity.reduce((n, m) => n + (m.latitude ?? 0), 0) / inCity.length,
      lng: inCity.reduce((n, m) => n + (m.longitude ?? 0), 0) / inCity.length,
    };
  }, [coords, city, openSeat.data]);

  const ours = useMemo(
    () =>
      (openSeat.data ?? [])
        .filter((m): m is Masjid & { latitude: number; longitude: number } => m.verified && m.latitude != null && m.longitude != null)
        .map((m) => ({ m, d: km(center, { lat: m.latitude, lng: m.longitude }) }))
        .filter((x) => x.d <= 80)
        .sort((a, b) => a.d - b.d)
        .slice(0, 3),
    [openSeat.data, center],
  );

  // About 7 km around the centre: the directory refuses very wide boxes
  const box = { south: center.lat - 0.065, north: center.lat + 0.065, west: center.lng - 0.09, east: center.lng + 0.09 };
  const directory = useListDirectoryMasjids(box, { query: { staleTime: 5 * 60_000, retry: false } });
  const others = useMemo(
    () =>
      (directory.data?.masjids ?? [])
        .filter((m: DirectoryMasjid) => !m.onOpenSeat)
        .map((m) => ({ m, d: km(center, { lat: m.lat, lng: m.lng }) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 4),
    [directory.data, center],
  );

  const loading = openSeat.isLoading;

  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 4, marginHorizontal: 4 }}>
        <Text accessibilityRole="header" style={[styles.title, { color: c.foreground }]}>
          No code yet? Masjids near you
        </Text>
        <Text style={[styles.body, { color: c.mutedForeground }]}>
          Ask a masjid on Open Seat for a single-use invite code. It only takes a message.
        </Text>
      </View>

      {!coords ? (
        <ListGroup>
          <ListRow
            testID="nearby-masjids-location"
            icon={
              locationLoading ? (
                <ActivityIndicator size="small" color={c.primary} />
              ) : (
                <Feather name="navigation" size={16} color={c.primary} />
              )
            }
            title="Use my location"
            subtitle={`Showing masjids around ${city}. Your location is rounded to about 1 km.`}
            trailing={null}
            onPress={() => void requestLocation()}
          />
        </ListGroup>
      ) : null}

      {loading ? (
        <ActivityIndicator color={c.primary} style={{ marginVertical: 12 }} />
      ) : (
        <>
          {ours.length > 0 ? (
            <ListGroup header="On Open Seat · can vouch for you">
              {ours.map(({ m, d }) => {
                const contact = contactUrl(m.publicContact, m.name);
                return (
                  <ListRow
                    key={m.id}
                    testID={`nearby-masjid-${m.id}`}
                    accessibilityLabel={`${m.name}, ${distanceLabel(d)} away. Opens directions`}
                    icon={<Feather name="moon" size={17} color={c.primaryForeground} />}
                    tint={c.primary}
                    title={m.name}
                    subtitle={`${m.city} · ${distanceLabel(d)}`}
                    onPress={() => openDirections(m.name, m.latitude, m.longitude)}
                    trailing={
                      contact ? (
                        <Pressable
                          testID={`nearby-masjid-contact-${m.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Ask ${m.name} for an invite code`}
                          hitSlop={6}
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            void Linking.openURL(contact);
                          }}
                          style={({ pressed }) => [styles.ask, { backgroundColor: c.sun, opacity: pressed ? 0.75 : 1 }]}
                        >
                          <Feather name={contact.startsWith("tel:") ? "phone" : "mail"} size={13} color="#092F34" />
                          <Text style={styles.askText}>Ask</Text>
                        </Pressable>
                      ) : (
                        <Feather name="navigation" size={15} color={c.mutedForeground} />
                      )
                    }
                  />
                );
              })}
            </ListGroup>
          ) : null}

          {directory.isLoading ? (
            <View style={styles.finding}>
              <ActivityIndicator size="small" color={c.mutedForeground} />
              <Text style={[styles.note, { color: c.mutedForeground, marginHorizontal: 0 }]}>Finding other masjids nearby…</Text>
            </View>
          ) : null}

          {others.length > 0 ? (
            <ListGroup header="Other masjids nearby · not on Open Seat yet">
              {others.map(({ m, d }) => (
                <ListRow
                  key={m.id}
                  accessibilityLabel={`${m.name}, ${distanceLabel(d)} away, not on Open Seat yet. Opens directions`}
                  icon={<Feather name="map-pin" size={16} color={c.primary} />}
                  title={m.name}
                  subtitle={[distanceLabel(d), m.address].filter(Boolean).join(" · ")}
                  trailing={<Feather name="navigation" size={15} color={c.mutedForeground} />}
                  onPress={() => openDirections(m.name, m.lat, m.lng)}
                />
              ))}
            </ListGroup>
          ) : null}

          {ours.length === 0 && others.length === 0 && !directory.isLoading ? (
            <Text style={[styles.body, { color: c.mutedForeground, marginHorizontal: 4 }]}>
              No masjids found close by. Ask the Open Seat team below instead.
            </Text>
          ) : null}

          {others.length > 0 ? (
            <Text style={[styles.note, { color: c.mutedForeground }]}>
              Is your masjid not on Open Seat yet? Tell them about it, or ask the Open Seat team below to vouch for you.
              {"\n"}Masjid directory © OpenStreetMap contributors
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fonts.semibold, fontSize: 19 },
  body: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  finding: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 4 },
  note: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginHorizontal: 4 },
  ask: { flexDirection: "row", alignItems: "center", gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 16 },
  askText: { fontFamily: fonts.semibold, fontSize: 13, color: "#092F34" },
});
