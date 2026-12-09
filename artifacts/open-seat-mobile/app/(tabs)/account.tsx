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
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useCheckInGuest,
  useGetDoor,
  useListMyClaims,
  useUndoCheckIn,
  type DemoLoginInputPersona,
} from "@workspace/api-client-react";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

const DEMO_PERSONAS: { key: DemoLoginInputPersona; label: string; sub: string }[] = [
  { key: "brother_guest", label: "Brother guest", sub: "Browse & claim Brothers / Family seats" },
  { key: "sister_guest", label: "Sister guest", sub: "Browse & claim Sisters / Family seats" },
  { key: "brother_host", label: "Vouched Brother host", sub: "Door check-in & host console" },
  { key: "sister_host", label: "Vouched Sister host", sub: "Door check-in & host console" },
  { key: "masjid_admin", label: "Masjid admin", sub: "Masjid tables & check-in" },
];

export default function AccountScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, loginDemo, logout } = useSession();

  const [doorCode, setDoorCode] = useState<string>("");
  const [signingInKey, setSigningInKey] = useState<string | null>(null);

  const claimsQuery = useListMyClaims({
    query: { enabled: Boolean(user), retry: false },
  });

  const isHostOrAdmin = Boolean(
    user &&
      (user.isVouchedHost ||
        user.isAdmin ||
        (user.masjidAdminForIds?.length ?? 0) > 0),
  );

  const doorQuery = useGetDoor({
    query: { enabled: isHostOrAdmin, retry: false },
  });

  const checkInMutation = useCheckInGuest();
  const undoMutation = useUndoCheckIn();

  const topPadding = Platform.OS === "web" ? 67 : insets.top + 12;
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const handleDemoLogin = async (persona: DemoLoginInputPersona) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSigningInKey(persona);
    try {
      await loginDemo(persona);
    } catch (err) {
      Alert.alert(
        "Sign in failed",
        err instanceof Error ? err.message : "Could not sign in.",
      );
    } finally {
      setSigningInKey(null);
    }
  };

  const handleCheckInCode = async () => {
    const trimmed = doorCode.trim();
    if (!trimmed) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const res = await checkInMutation.mutateAsync({
        data: { code: trimmed },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDoorCode("");
      await doorQuery.refetch();
      Alert.alert(
        res.alreadyCheckedIn ? "Already checked in" : "Guest welcomed",
        `${res.guest.firstName} (party of ${res.guest.partySize}) is checked in.`,
      );
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(
        "Check-in failed",
        err instanceof Error ? err.message : "Code not recognized.",
      );
    }
  };

  const handleToggleGuestCheckIn = async (
    claimId: string,
    alreadyCheckedIn: boolean,
  ) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (alreadyCheckedIn) {
        await undoMutation.mutateAsync({ data: { claimId } });
      } else {
        await checkInMutation.mutateAsync({ data: { claimId } });
      }
      await doorQuery.refetch();
    } catch (err) {
      Alert.alert(
        "Action failed",
        err instanceof Error ? err.message : "Please try again.",
      );
    }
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
          refreshing={claimsQuery.isRefetching || doorQuery.isRefetching}
          onRefresh={() => {
            if (user) void claimsQuery.refetch();
            if (isHostOrAdmin) void doorQuery.refetch();
          }}
          tintColor={colors.primary}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.title, { color: colors.foreground }]}>
        {user ? user.firstName || "Account" : "Account"}
      </Text>

      {/* Signed-in Profile Card */}
      {user ? (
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
          <View style={styles.profileRow}>
            <View
              style={[styles.initialsBadge, { backgroundColor: colors.primary }]}
            >
              <Text
                style={[styles.initialsText, { color: colors.primaryForeground }]}
              >
                {(user.firstName || "O").slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                {user.firstName}
              </Text>
              <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>
                {user.gender === "brother"
                  ? "Brother"
                  : user.gender === "sister"
                    ? "Sister"
                    : "Member"}
                {user.isVouchedHost ? " · Vouched Host" : ""}
                {user.isAdmin ? " · Admin" : ""}
              </Text>
            </View>
            <Pressable
              testID="account-logout-btn"
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                void logout();
              }}
              style={({ pressed }) => [
                styles.logoutBtn,
                { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Feather name="log-out" size={16} color={colors.destructive} />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* My Seat Passes */}
      {user ? (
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
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            My seats & passes
          </Text>
          {claimsQuery.isLoading ? (
            <ActivityIndicator color={colors.primary} />
          ) : (claimsQuery.data ?? []).length === 0 ? (
            <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>
              No seats claimed yet. Browse Tonight's seats to claim one in two
              taps.
            </Text>
          ) : (
            (claimsQuery.data ?? []).map((claim) => (
              <Pressable
                key={claim.id}
                onPress={() => router.push(`/table/${claim.tableId}`)}
                style={({ pressed }) => [
                  styles.claimRow,
                  {
                    backgroundColor: colors.secondary,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={[styles.claimTitle, { color: colors.foreground }]}
                  >
                    {claim.neighbourhood} · {claim.iftarTime}
                  </Text>
                  <Text
                    style={[styles.claimMeta, { color: colors.mutedForeground }]}
                  >
                    {claim.date} · {claim.partySize}{" "}
                    {claim.partySize === 1 ? "seat" : "seats"} · {claim.status}
                  </Text>
                </View>
                <Feather
                  name="chevron-right"
                  size={18}
                  color={colors.primary}
                />
              </Pressable>
            ))
          )}
        </View>
      ) : null}

      {/* Host Door Check-in */}
      {isHostOrAdmin ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.primary,
              borderRadius: colors.radius + 4,
            },
          ]}
        >
          <View style={styles.doorHeader}>
            <Feather name="check-square" size={18} color={colors.primary} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Door check-in
            </Text>
          </View>
          <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>
            Enter a guest's 6-character seat pass code or tap a guest below.
          </Text>

          <View style={styles.codeRow}>
            <TextInput
              testID="door-code-input"
              value={doorCode}
              onChangeText={setDoorCode}
              placeholder="Pass code (e.g. ABC-DEF)"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="characters"
              style={[
                styles.codeInput,
                {
                  color: colors.foreground,
                  borderColor: colors.input,
                  backgroundColor: colors.background,
                },
              ]}
            />
            <Pressable
              testID="door-checkin-btn"
              disabled={checkInMutation.isPending || !doorCode.trim()}
              onPress={() => void handleCheckInCode()}
              style={({ pressed }) => [
                styles.checkBtn,
                {
                  backgroundColor: colors.primary,
                  opacity:
                    checkInMutation.isPending || !doorCode.trim() || pressed
                      ? 0.65
                      : 1,
                },
              ]}
            >
              {checkInMutation.isPending ? (
                <ActivityIndicator
                  size="small"
                  color={colors.primaryForeground}
                />
              ) : (
                <Feather
                  name="check"
                  size={18}
                  color={colors.primaryForeground}
                />
              )}
            </Pressable>
          </View>

          {(doorQuery.data ?? []).map((dt) => (
            <View key={dt.id} style={styles.doorTableBlock}>
              <Text
                style={[styles.doorTableTitle, { color: colors.foreground }]}
              >
                {dt.placeName} · {dt.iftarTime} ({dt.arrived}/{dt.expected}{" "}
                arrived)
              </Text>
              {dt.guests.map((g) => {
                const arrived = Boolean(g.checkedInAt);
                return (
                  <Pressable
                    key={g.claimId}
                    onPress={() =>
                      void handleToggleGuestCheckIn(g.claimId, arrived)
                    }
                    style={[
                      styles.guestRow,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.claimTitle,
                          { color: colors.foreground },
                        ]}
                      >
                        {g.firstName} ({g.partySize})
                      </Text>
                      <Text
                        style={[
                          styles.claimMeta,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {arrived ? "Checked in" : "Expected"}
                      </Text>
                    </View>
                    <Feather
                      name={arrived ? "check-circle" : "circle"}
                      size={20}
                      color={arrived ? colors.primary : colors.mutedForeground}
                    />
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}

      {/* Demo Persona Switcher */}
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
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {user ? "Switch demo account" : "Sign in with a demo account"}
        </Text>
        <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>
          Test Brother, Sister, Vouched Host, and Masjid Admin permissions in
          one tap.
        </Text>

        {DEMO_PERSONAS.map((p) => {
          const busy = signingInKey === p.key;
          return (
            <Pressable
              key={p.key}
              testID={`demo-login-${p.key}`}
              disabled={busy}
              onPress={() => void handleDemoLogin(p.key)}
              style={({ pressed }) => [
                styles.personaRow,
                {
                  backgroundColor: colors.secondary,
                  opacity: busy || pressed ? 0.75 : 1,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.claimTitle, { color: colors.foreground }]}>
                  {p.label}
                </Text>
                <Text
                  style={[styles.claimMeta, { color: colors.mutedForeground }]}
                >
                  {p.sub}
                </Text>
              </View>
              {busy ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Feather name="arrow-right" size={16} color={colors.primary} />
              )}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 16 },
  title: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  card: { padding: 16, borderWidth: 1, gap: 12 },
  profileRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  initialsBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  initialsText: { fontSize: 18, fontFamily: "Inter_700Bold" },
  cardTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  cardBody: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular" },
  logoutBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  claimRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    gap: 10,
  },
  claimTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  claimMeta: { fontSize: 12, fontFamily: "Inter_400Regular" },
  doorHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  codeRow: { flexDirection: "row", gap: 8 },
  codeInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  checkBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  doorTableBlock: { gap: 8, paddingTop: 4 },
  doorTableTitle: { fontSize: 13, fontFamily: "Inter_700Bold" },
  guestRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 10,
  },
  personaRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    gap: 10,
  },
});
