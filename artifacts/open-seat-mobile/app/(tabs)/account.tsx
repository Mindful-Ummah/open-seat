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
import { Button, Eyebrow, ListGroup, ListRow, Panel, SUN_INK, TYPE_TONE } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { Onboarding } from "@/components/Onboarding";
import { SignInForm } from "@/components/SignInForm";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { useTabTopPadding } from "@/hooks/useTabTopPadding";
import { openInApp } from "@/lib/browser";
import { siteUrl } from "@/lib/site";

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

/** "2026-12-09" → "Wed, Dec 9" (read as a local calendar day). */
function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export default function AccountScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { user, needsOnboarding, loginDemo, demoLoginEnabled, logout, deleteAccount } = useSession();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const confirmDeleteAccount = () => {
    Alert.alert(
      "Delete account?",
      "This permanently removes your account, cancels any active seat claims, and signs you out. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyKey("delete");
              try {
                await deleteAccount();
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              } catch (err) {
                Alert.alert("Could not delete account", err instanceof Error ? err.message : "Please try again.");
              } finally {
                setBusyKey(null);
              }
            })();
          },
        },
      ],
    );
  };

  const claims = useListMyClaims({ query: { enabled: Boolean(user), retry: false } });
  const runsTables = Boolean(user && (user.isVouchedHost || user.isAdmin || (user.masjidAdminForIds?.length ?? 0) > 0));

  const topPadding = useTabTopPadding({ scrollRoot: true });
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
      contentInsetAdjustmentBehavior="automatic"
      // A tap on "Log in" while the keyboard is up submits, instead of only closing the keyboard
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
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
        {user && needsOnboarding ? "A few details" : user ? `Salaam, ${user.firstName}` : "Log in"}
      </Text>
      {!user ? (
        <Text style={[styles.body, { color: c.mutedForeground, marginTop: 8 }]}>
          Sign in to claim a seat or host a table tonight. No profile photos.
        </Text>
      ) : null}

      {!user ? (
        <View style={{ marginTop: 20 }}>
          <SignInForm />
        </View>
      ) : null}

      {user && needsOnboarding ? (
        <View style={{ marginTop: 20 }}>
          <Onboarding user={user} />
        </View>
      ) : null}

      {user ? (
        <ListGroup style={{ marginTop: 20 }}>
          <ListRow
            icon={<Text style={[styles.initial, { color: c.primary }]}>{(user.firstName || user.email || "?").slice(0, 1).toUpperCase()}</Text>}
            title={user.firstName || user.email || "You"}
            subtitle={[
              user.email,
              user.gender === "sister" ? "Sister" : "Brother",
              user.isVouchedHost ? "Vouched host" : null,
              user.isAdmin ? "Admin" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            trailing={null}
          />
        </ListGroup>
      ) : null}

      {/* Hosting: the door scanner and the host page */}
      {user && !needsOnboarding ? (
        <ListGroup header="Hosting" style={{ marginTop: 22 }}>
          {runsTables ? (
            <ListRow
              testID="link-door"
              icon={<Feather name="maximize" size={18} color={c.primaryForeground} />}
              tint={c.primary}
              title="At the door"
              subtitle="Scan each guest's seat pass as they arrive."
              onPress={() => router.push("/door")}
            />
          ) : null}
          <ListRow
            testID="link-host"
            icon={<Feather name="home" size={18} color={SUN_INK} />}
            tint={c.sun}
            title={user.isVouchedHost ? "Your tables" : "Host a table"}
            subtitle={
              user.isVouchedHost
                ? "Post tonight's table and see who's coming."
                : "Open your home for iftar with a code from your masjid."
            }
            onPress={() => router.push("/host")}
          />
        </ListGroup>
      ) : null}

      {/* My seats */}
      {user && !needsOnboarding ? (
        <ListGroup header="My seats" style={{ marginTop: 22 }}>
          {claims.isLoading ? (
            <View style={{ paddingVertical: 18 }}>
              <ActivityIndicator color={c.primary} />
            </View>
          ) : (claims.data ?? []).length === 0 ? (
            <ListRow
              icon={<Feather name="search" size={18} color={c.primary} />}
              title="Find a seat"
              subtitle="No seats yet. Tonight's tables are a tap away."
              onPress={() => router.push("/(tabs)/seats")}
            />
          ) : (
            (claims.data ?? []).map((cl) => {
              const tone = TYPE_TONE[cl.tableType] ?? TYPE_TONE.family;
              const isPass = cl.status === "confirmed";
              return (
                <ListRow
                  key={cl.id}
                  testID={`claim-${cl.id}`}
                  accessibilityLabel={`${tone.label} table in ${cl.neighbourhood}, ${cl.date}, iftar ${cl.iftarTime}, party of ${cl.partySize}, ${STATUS_LABEL[cl.status] ?? cl.status}`}
                  icon={
                    <Feather
                      name={isPass ? "check-circle" : cl.status === "cancelled" ? "x-circle" : "clock"}
                      size={18}
                      color={tone.fg}
                    />
                  }
                  tint={tone.bg}
                  title={cl.neighbourhood}
                  subtitle={
                    <Text style={[styles.small, { color: c.mutedForeground }]} numberOfLines={1}>
                      {shortDate(cl.date)} · <Text style={{ fontFamily: fonts.mono, fontSize: 12.5 }}>{cl.iftarTime}</Text> · {cl.partySize}{" "}
                      {cl.partySize === 1 ? "guest" : "guests"}
                    </Text>
                  }
                  trailing={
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
                  }
                  onPress={() => router.push(isPass ? `/pass/${cl.id}` : `/table/${cl.tableId}`)}
                />
              );
            })
          )}
        </ListGroup>
      ) : null}

      {user ? (
        <View style={{ marginTop: 22, gap: 10 }}>
          <Pressable
            testID="account-logout-btn"
            accessibilityRole="button"
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              void logout();
            }}
            style={({ pressed }) => [
              styles.logout,
              { marginTop: 0, backgroundColor: pressed ? c.secondary : c.card, borderColor: c.border },
            ]}
          >
            <Text style={[styles.logoutText, { color: c.destructive }]}>Log out</Text>
          </Pressable>
          <Pressable
            testID="account-delete-btn"
            accessibilityRole="button"
            disabled={busyKey === "delete"}
            onPress={confirmDeleteAccount}
            style={({ pressed }) => [
              styles.deleteBtn,
              { opacity: busyKey === "delete" || pressed ? 0.6 : 1 },
            ]}
          >
            <Text style={[styles.small, { color: c.mutedForeground }]}>
              {busyKey === "delete" ? "Deleting account…" : "Delete account"}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <ListGroup header="Legal & help" style={{ marginTop: 22 }}>
        <ListRow
          testID="link-privacy"
          icon={<Feather name="shield" size={17} color={c.primary} />}
          title="Privacy policy"
          subtitle="No profile photos, ~1 km area rounding, private addresses."
          onPress={() => void openInApp(siteUrl("/privacy"))}
        />
        <ListRow
          testID="link-support"
          icon={<Feather name="help-circle" size={17} color={c.primary} />}
          title="Help & safety"
          subtitle="Contact the Open Seat team or report a concern."
          onPress={() => void openInApp(siteUrl("/support"))}
        />
      </ListGroup>

      {/* Quick demo accounts */}
      {demoLoginEnabled ? (
        <Panel tone="secondary" style={{ marginTop: 22 }}>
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
      ) : null}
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
  initial: { fontFamily: fonts.semibold, fontSize: 17 },
  logout: { marginTop: 22, borderWidth: 1, borderRadius: 16, minHeight: 50, alignItems: "center", justifyContent: "center" },
  logoutText: { fontFamily: fonts.semibold, fontSize: 15.5 },
  deleteBtn: { minHeight: 40, alignItems: "center", justifyContent: "center" },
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
