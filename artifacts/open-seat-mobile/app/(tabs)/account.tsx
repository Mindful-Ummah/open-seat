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
import { useListMyClaims, type DemoLoginInputPersona } from "@workspace/api-client-react";
import { Button, Eyebrow, Panel, TypeBadge } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

/** The same quick accounts as the website's sign-in page. */
const DEMO: { key: DemoLoginInputPersona; label: string; sub: string }[] = [
  { key: "brother_guest", label: "Brother guest", sub: "Sees Brothers + Family" },
  { key: "sister_guest", label: "Sister guest", sub: "Sees Sisters + Family" },
  { key: "sister_host", label: "Sister host", sub: "Vouched host" },
  { key: "brother_host", label: "Brother host", sub: "Vouched host" },
  { key: "masjid_admin", label: "Masjid admin", sub: "Issues invite codes" },
  { key: "admin", label: "Open Seat admin", sub: "Verifies masjids" },
];

const STATUS_LABEL: Record<string, string> = { confirmed: "Seat pass", cancelled: "Cancelled", no_show: "No-show" };

export default function AccountScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { user, loginDemo, logout } = useSession();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const claims = useListMyClaims({ query: { enabled: Boolean(user), retry: false } });
  const runsTables = Boolean(user && (user.isVouchedHost || user.isAdmin || (user.masjidAdminForIds?.length ?? 0) > 0));

  const topPadding = Platform.OS === "web" ? 24 : insets.top + 8;
  const bottomPadding = Platform.OS === "web" ? 110 : insets.bottom + 100;

  const signIn = async (persona: DemoLoginInputPersona) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setBusyKey(persona);
    try {
      await loginDemo(persona);
    } catch (err) {
      Alert.alert("Sign in failed", err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="never"
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={[styles.content, { paddingTop: topPadding, paddingBottom: bottomPadding }]}
      refreshControl={
        <RefreshControl
          refreshing={claims.isRefetching}
          onRefresh={() => {
            if (user) void claims.refetch();
          }}
          tintColor={c.primary}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.kicker, { color: c.accent }]}>Account</Text>
      <Text accessibilityRole="header" style={[display(38, 1.05), { color: c.foreground, marginTop: 6 }]}>
        {user ? `Salaam, ${user.firstName}` : "Log in"}
      </Text>
      {!user ? (
        <Text style={[styles.body, { color: c.mutedForeground, marginTop: 8 }]}>
          Sign in to claim a seat or host a table tonight. No profile photos.
        </Text>
      ) : null}

      {user ? (
        <Panel style={{ marginTop: 20, gap: 12 }}>
          <Text style={[styles.body, { color: c.mutedForeground }]}>
            {user.email} · {user.gender === "sister" ? "Sister" : "Brother"}
            {user.isVouchedHost ? " · Vouched host" : ""}
            {user.isAdmin ? " · Admin" : ""}
          </Text>
          <Button
            testID="account-logout-btn"
            variant="ghost"
            label="Log out"
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              void logout();
            }}
          />
        </Panel>
      ) : null}

      {/* At the door, for hosts and masjids */}
      {runsTables ? (
        <Pressable
          testID="link-door"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/door");
          }}
          style={({ pressed }) => [{ marginTop: 12, opacity: pressed ? 0.88 : 1 }]}
        >
          <Panel tone="primary">
            <View style={styles.rowBetween}>
              <View style={[styles.inline, { gap: 12, flex: 1 }]}>
                <View style={styles.doorIcon}>
                  <Feather name="maximize" size={20} color={c.primaryForeground} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[display(20, 1.2), { color: c.primaryForeground }]}>At the door</Text>
                  <Text style={[styles.small, { color: c.primaryForeground, opacity: 0.8 }]}>
                    Scan each guest's seat pass as they arrive.
                  </Text>
                </View>
              </View>
              <Feather name="chevron-right" size={20} color={c.primaryForeground} />
            </View>
          </Panel>
        </Pressable>
      ) : null}

      {/* My seats */}
      {user ? (
        <Panel style={{ marginTop: 12, gap: 12 }}>
          <Text style={[display(21, 1.2), { color: c.foreground }]}>My seats</Text>
          {claims.isLoading ? (
            <ActivityIndicator color={c.primary} />
          ) : (claims.data ?? []).length === 0 ? (
            <View style={{ gap: 12 }}>
              <Text style={[styles.body, { color: c.mutedForeground }]}>
                No seats yet. Tonight's tables are a tap away.
              </Text>
              <Button label="Find a seat" onPress={() => router.push("/(tabs)/seats")} />
            </View>
          ) : (
            (claims.data ?? []).map((cl) => {
              const isPass = cl.status === "confirmed";
              return (
                <Pressable
                  key={cl.id}
                  testID={`claim-${cl.id}`}
                  onPress={() => router.push(`/table/${cl.tableId}`)}
                  style={({ pressed }) => [
                    styles.claimRow,
                    { borderColor: c.border, backgroundColor: c.background, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <View style={{ flex: 1, gap: 6 }}>
                    <View style={[styles.inline, { gap: 8 }]}>
                      <TypeBadge type={cl.tableType} />
                      <Text
                        style={[
                          styles.status,
                          isPass
                            ? { color: c.primaryForeground, backgroundColor: c.primary }
                            : { color: c.mutedForeground, backgroundColor: c.secondary },
                        ]}
                      >
                        {STATUS_LABEL[cl.status] ?? cl.status}
                      </Text>
                    </View>
                    <Text style={[styles.claimTitle, { color: c.foreground }]}>{cl.neighbourhood}</Text>
                    <Text style={[styles.small, { color: c.mutedForeground }]}>
                      {cl.date} · iftar <Text style={{ fontFamily: fonts.mono }}>{cl.iftarTime}</Text> · party of {cl.partySize}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={c.primary} />
                </Pressable>
              );
            })
          )}
        </Panel>
      ) : null}

      {/* Quick demo accounts */}
      <Panel tone="secondary" style={{ marginTop: 12 }}>
        <Eyebrow>Quick Demo Accounts</Eyebrow>
        <Text style={[styles.small, { color: c.mutedForeground, marginTop: 4 }]}>
          For judges and testers. One tap to switch role and check that brothers and sisters only see their own tables.
        </Text>
        <View style={styles.grid}>
          {DEMO.map((p) => {
            const busy = busyKey === p.key;
            return (
              <Pressable
                key={p.key}
                testID={`demo-login-${p.key}`}
                disabled={busy}
                onPress={() => void signIn(p.key)}
                style={({ pressed }) => [
                  styles.demo,
                  { backgroundColor: c.card, borderColor: c.border, opacity: busy || pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={[styles.demoLabel, { color: c.foreground }]}>{p.label}</Text>
                <Text style={[styles.tiny, { color: c.mutedForeground }]}>{busy ? "Signing in…" : p.sub}</Text>
              </Pressable>
            );
          })}
        </View>
      </Panel>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20 },
  kicker: { fontFamily: fonts.semibold, fontSize: 13 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19 },
  tiny: { fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
  inline: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  doorIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  claimRow: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 14, padding: 14 },
  claimTitle: { fontFamily: fonts.semibold, fontSize: 16 },
  status: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  demo: { width: "48.5%", borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  demoLabel: { fontFamily: fonts.semibold, fontSize: 14 },
});
