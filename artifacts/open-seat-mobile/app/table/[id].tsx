import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSeatPassQueryKey,
  getListMyClaimsQueryKey,
  useCancelClaim,
  useClaimSeat,
  useGetSeatPass,
  useGetTableDetail,
} from "@workspace/api-client-react";
import { SeatPass } from "@/components/SeatPass";
import { Button, Eyebrow, Panel, TypeBadge } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { siteUrl } from "@/lib/site";

const LANTERN = "#F5B95C";

function errorText(err: unknown) {
  const e = err as { data?: { error?: string }; message?: string } | null;
  return e?.data?.error ?? e?.message ?? "Please try again.";
}

function Row({ icon, label, value }: { icon: React.ComponentProps<typeof Feather>["name"]; label: string; value: string }) {
  const c = useColors();
  return (
    <View style={styles.row}>
      <Feather name={icon} size={16} color={c.accent} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>{label}</Text>
        <Text selectable style={[styles.rowValue, { color: c.foreground }]}>
          {value}
        </Text>
      </View>
    </View>
  );
}

export default function TableDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { user } = useSession();

  const [partySize, setPartySize] = useState<number>(1);
  const [allergyNote, setAllergyNote] = useState<string>("");
  const [claimErr, setClaimErr] = useState("");

  const detailQuery = useGetTableDetail(id ?? "", { query: { enabled: Boolean(id) } });
  const t = detailQuery.data;
  const confirmed = t?.myClaim?.status === "confirmed";
  const claimId = confirmed ? t!.myClaim!.id : "";
  // Shares its cache with the SeatPass card, which polls it.
  const pass = useGetSeatPass(claimId, {
    query: { queryKey: getGetSeatPassQueryKey(claimId), enabled: Boolean(claimId), retry: false },
  });
  const checkedIn = Boolean(pass.data?.checkedInAt);

  const claimMutation = useClaimSeat();
  const cancelMutation = useCancelClaim();

  const isFamily = t?.type === "family";
  const minSeats = isFamily ? 2 : 1;
  const maxSeats = Math.max(minSeats, Math.min(4, t?.seatsLeft ?? 1));
  const choices = Array.from({ length: maxSeats - minSeats + 1 }, (_, i) => minSeats + i);
  const effectiveSize = Math.max(minSeats, Math.min(maxSeats, partySize));

  const refresh = async () => {
    await detailQuery.refetch();
    void qc.invalidateQueries({ queryKey: getListMyClaimsQueryKey() });
  };

  const handleClaim = async () => {
    if (!t) return;
    setClaimErr("");
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await claimMutation.mutateAsync({
        id: t.id,
        data: {
          partySize: effectiveSize,
          partyKind: isFamily ? "family" : "group",
          allergyNote: allergyNote.trim() || undefined,
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refresh();
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setClaimErr(errorText(err));
    }
  };

  const handleCancel = () => {
    if (!claimId) return;
    Alert.alert("Cancel your seat?", "Your seat goes back to the table so someone else can join tonight.", [
      { text: "Keep my seat", style: "cancel" },
      {
        text: "Cancel seat",
        style: "destructive",
        onPress: async () => {
          try {
            await cancelMutation.mutateAsync({ id: claimId });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            await refresh();
          } catch (err) {
            Alert.alert("Could not cancel", errorText(err));
          }
        },
      },
    ]);
  };

  if (detailQuery.isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <ActivityIndicator color={c.primary} size="large" />
      </View>
    );
  }

  if (detailQuery.isError || !t) {
    return (
      <View style={[styles.center, { backgroundColor: c.background, padding: 24 }]}>
        <Feather name="lock" size={28} color={c.mutedForeground} />
        <Text style={[display(20, 1.25), { color: c.foreground, textAlign: "center" }]}>
          This table isn't open to your account
        </Text>
        <Text style={[styles.body, { color: c.mutedForeground, textAlign: "center" }]}>
          Open Seat keeps Brothers, Sisters and Family tables apart.
        </Text>
        <Button label="Try again" variant="ghost" onPress={() => void detailQuery.refetch()} style={{ marginTop: 8 }} />
      </View>
    );
  }

  const shortDate = new Date(`${t.date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
      showsVerticalScrollIndicator={false}
    >
      {/* Dusk header */}
      <Panel tone="primary">
        <View style={[styles.inline, { gap: 8 }]}>
          <TypeBadge type={t.type} />
          {t.isMasjidIftar ? <Text style={[styles.flag, { color: LANTERN }]}>Masjid iftar</Text> : null}
          {t.status !== "open" ? <Text style={[styles.flag, { color: c.primaryForeground }]}>{t.status}</Text> : null}
        </View>
        <Text accessibilityRole="header" style={[display(32, 1.1), { color: c.primaryForeground, marginTop: 12 }]}>
          {t.neighbourhood}
        </Text>
        <Text style={[styles.body, { color: c.primaryForeground, opacity: 0.8 }]}>
          {t.city}
          {t.distanceKm != null ? ` · ${t.distanceKm.toFixed(1)} km away` : ""}
        </Text>
        <View style={styles.tiles}>
          {[
            { v: t.iftarTime, l: "Iftar", color: c.primaryForeground },
            { v: `${t.seatsLeft}/${t.seatsTotal}`, l: "Seats left", color: LANTERN },
            { v: shortDate, l: "Date", color: c.primaryForeground },
          ].map((x) => (
            <View key={x.l} style={styles.tile}>
              <Text style={[styles.tileValue, { color: x.color }]} numberOfLines={1} adjustsFontSizeToFit>
                {x.v}
              </Text>
              <Text style={[styles.tileLabel, { color: c.primaryForeground }]}>{x.l}</Text>
            </View>
          ))}
        </View>
      </Panel>

      <Panel style={{ gap: 16 }}>
        <Row icon="home" label="Vouched for by" value={t.vouchingMasjidName} />
        {t.foodNote ? <Row icon="clock" label="On the table" value={t.foodNote} /> : null}
        {t.householdNote ? <Row icon="users" label="The household" value={t.householdNote} /> : null}
        {t.rulesNote ? <Row icon="lock" label="House notes" value={t.rulesNote} /> : null}
      </Panel>

      {confirmed ? <SeatPass claimId={claimId} /> : null}

      {t.canRevealPrivateDetails && t.address ? (
        <Panel testID="panel-private-details" style={{ gap: 16, borderColor: c.accent }}>
          <Eyebrow icon={<Feather name="check-circle" size={15} color={c.accent} />}>
            {confirmed
              ? `Your seat is confirmed · party of ${t.myClaim!.partySize}`
              : t.isMasjidIftar
                ? "Public masjid location"
                : "Host details"}
          </Eyebrow>
          <Row icon="map-pin" label="Address" value={t.address} />
          {t.contactValue ? (
            <Row icon="phone" label={t.contactName ? `Contact · ${t.contactName}` : "Contact"} value={t.contactValue} />
          ) : null}
          {confirmed && !checkedIn ? (
            <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 12 }}>
              <Pressable
                testID="table-cancel-claim-btn"
                disabled={cancelMutation.isPending}
                onPress={handleCancel}
                style={({ pressed }) => [
                  styles.ghost,
                  { borderColor: c.border, backgroundColor: c.card, opacity: pressed || cancelMutation.isPending ? 0.7 : 1 },
                ]}
              >
                <Feather name="x-circle" size={16} color={c.destructive} />
                <Text style={[styles.ghostText, { color: c.destructive }]}>
                  {cancelMutation.isPending ? "Cancelling…" : "Plans changed — cancel my seat"}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </Panel>
      ) : (
        <Panel tone="secondary">
          <View style={[styles.inline, { alignItems: "flex-start", gap: 12 }]}>
            <Feather name="lock" size={18} color={c.accent} style={{ marginTop: 2 }} />
            <Text style={[styles.body, { color: c.foreground, flex: 1 }]}>
              The street address and host contact are shared only after you confirm a seat. Until then, you see the
              neighbourhood and the masjid that vouches for this host.
            </Text>
          </View>
        </Panel>
      )}

      {confirmed && t.confirmationCard ? (
        <Panel>
          <Eyebrow icon={<Feather name="moon" size={15} color={c.accent} />}>Ramadan reminder</Eyebrow>
          {t.confirmationCard.textArabic ? (
            <Text style={[styles.arabic, { color: c.primary }]}>{t.confirmationCard.textArabic}</Text>
          ) : null}
          <Text style={[display(17, 1.35), { color: c.foreground, marginTop: 8 }]}>
            "{t.confirmationCard.textTranslation}"
          </Text>
          <Text style={[styles.small, { color: c.mutedForeground, marginTop: 8 }]}>
            {t.confirmationCard.sourceName} · {t.confirmationCard.reference}
            {t.confirmationCard.grading ? ` · ${t.confirmationCard.grading}` : ""}
          </Text>
        </Panel>
      ) : null}

      {!confirmed ? (
        <Panel style={{ gap: 16 }}>
          {!user ? (
            <>
              <Text style={[styles.body, { color: c.mutedForeground }]}>
                Log in to claim a seat in two taps and reveal the exact address.
              </Text>
              <Button testID="button-signin-claim" label="Log in to claim a seat" onPress={() => router.push("/(tabs)/account")} />
            </>
          ) : t.status !== "open" || t.seatsLeft < minSeats ? (
            <Text style={[styles.body, { color: c.mutedForeground }]}>
              {t.seatsLeft === 0
                ? "All seats at this table have been claimed."
                : "This table is not currently accepting new claims."}
            </Text>
          ) : (
            <>
              <View>
                <Text style={[styles.label, { color: c.foreground }]}>
                  {isFamily ? "Family seats needed (2–4)" : "Seats needed"}
                </Text>
                <View style={[styles.inline, { gap: 8 }]}>
                  {choices.map((n) => {
                    const on = effectiveSize === n;
                    return (
                      <Pressable
                        key={n}
                        testID={`button-seats-${n}`}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setPartySize(n);
                        }}
                        style={[
                          styles.choice,
                          on
                            ? { backgroundColor: c.primary, borderColor: c.primary }
                            : { backgroundColor: c.background, borderColor: c.input },
                        ]}
                      >
                        <Text style={[styles.choiceText, { color: on ? c.primaryForeground : c.foreground }]}>
                          {n} {n === 1 ? "seat" : "seats"}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {isFamily ? (
                  <Text style={[styles.small, { color: c.mutedForeground, marginTop: 6 }]}>
                    Family tables are for married couples or parents with children (2+ seats).
                  </Text>
                ) : null}
              </View>
              <View>
                <Text style={[styles.label, { color: c.foreground }]}>Allergy or dietary note (optional)</Text>
                <TextInput
                  testID="input-allergy-note"
                  value={allergyNote}
                  onChangeText={setAllergyNote}
                  maxLength={200}
                  placeholder="e.g. Nut allergy, arriving 5 mins before maghrib"
                  placeholderTextColor={c.mutedForeground}
                  style={[styles.input, { color: c.foreground, borderColor: c.input, backgroundColor: c.background }]}
                />
              </View>
              {claimErr ? <Text style={[styles.small, { color: c.destructive }]}>{claimErr}</Text> : null}
              <Button
                testID="table-claim-btn"
                disabled={claimMutation.isPending}
                onPress={() => void handleClaim()}
                label={
                  claimMutation.isPending
                    ? "Confirming…"
                    : isFamily
                      ? `Claim ${effectiveSize} family seats`
                      : `Claim ${effectiveSize} seat${effectiveSize === 1 ? "" : "s"}`
                }
              />
            </>
          )}
        </Panel>
      ) : null}

      <Button
        testID="button-share"
        variant="ghost"
        label="Share this table"
        icon={<Feather name="share-2" size={16} color={c.primary} />}
        onPress={() => void Share.share({ message: `An iftar seat on Open Seat: ${siteUrl(`/tables/${t.id}`)}` })}
      />

      {user ? (
        <Pressable
          testID="button-open-report"
          onPress={() => router.push(`/report/${t.id}`)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.reportLink, pressed && { opacity: 0.6 }]}
        >
          <Feather name="flag" size={14} color={c.mutedForeground} />
          <Text style={[styles.reportText, { color: c.mutedForeground }]}>Report a safety issue</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12 },
  reportLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10 },
  reportText: { fontFamily: fonts.medium, fontSize: 13 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  inline: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  flag: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: 0.4 },
  tiles: { flexDirection: "row", gap: 8, marginTop: 20 },
  tile: { flex: 1, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.1)", paddingVertical: 10, alignItems: "center" },
  tileValue: { fontFamily: fonts.mono, fontSize: 19 },
  tileLabel: { fontFamily: fonts.regular, fontSize: 12, opacity: 0.7, marginTop: 2, letterSpacing: 0.3 },
  row: { flexDirection: "row", gap: 12 },
  rowLabel: { fontFamily: fonts.medium, fontSize: 12 },
  rowValue: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, marginTop: 2 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  label: { fontFamily: fonts.semibold, fontSize: 14, marginBottom: 8 },
  choice: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  choiceText: { fontFamily: fonts.semibold, fontSize: 14 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 15 },
  ghost: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ghostText: { fontFamily: fonts.semibold, fontSize: 15 },
  arabic: { fontSize: 21, lineHeight: 40, textAlign: "right", writingDirection: "rtl", marginTop: 10 },
});
