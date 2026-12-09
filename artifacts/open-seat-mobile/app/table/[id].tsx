import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useCancelClaim,
  useClaimSeat,
  useGetSeatPass,
  useGetTableDetail,
} from "@workspace/api-client-react";
import { QrCode } from "@/components/QrCode";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

export default function TableDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useSession();

  const [partySize, setPartySize] = useState<number>(1);
  const [allergyNote, setAllergyNote] = useState<string>("");

  const detailQuery = useGetTableDetail(id ?? "", {
    query: { enabled: Boolean(id) },
  });

  const claimId = detailQuery.data?.myClaim?.id;
  const passQuery = useGetSeatPass(claimId ?? "", {
    query: {
      enabled:
        Boolean(claimId) && detailQuery.data?.myClaim?.status === "confirmed",
      retry: false,
    },
  });

  const claimMutation = useClaimSeat();
  const cancelMutation = useCancelClaim();

  const table = detailQuery.data;

  const handleClaim = async () => {
    if (!table) return;
    if (!user) {
      Alert.alert(
        "Sign in to claim",
        "Sign in from the Account tab to reserve a seat and reveal the private address.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Go to Account", onPress: () => router.push("/(tabs)/account") },
        ],
      );
      return;
    }

    const effectiveSize =
      table.type === "family" ? Math.max(2, partySize) : partySize;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await claimMutation.mutateAsync({
        id: table.id,
        data: {
          partySize: effectiveSize,
          partyKind: table.type === "family" ? "family" : "group",
          allergyNote: allergyNote.trim() || undefined,
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await detailQuery.refetch();
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(
        "Could not claim seat",
        err instanceof Error ? err.message : "Please try again.",
      );
    }
  };

  const handleCancel = async () => {
    if (!claimId) return;
    Alert.alert(
      "Cancel your seat?",
      "Your seat will be returned so someone else can join tonight.",
      [
        { text: "Keep seat", style: "cancel" },
        {
          text: "Cancel seat",
          style: "destructive",
          onPress: async () => {
            try {
              await cancelMutation.mutateAsync({ id: claimId });
              void Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Warning,
              );
              await detailQuery.refetch();
            } catch (err) {
              Alert.alert(
                "Could not cancel",
                err instanceof Error ? err.message : "Please try again.",
              );
            }
          },
        },
      ],
    );
  };

  if (detailQuery.isLoading) {
    return (
      <View
        style={[styles.center, { backgroundColor: colors.background }]}
      >
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (detailQuery.isError || !table) {
    return (
      <View
        style={[styles.center, { backgroundColor: colors.background, padding: 24 }]}
      >
        <Feather name="lock" size={32} color={colors.mutedForeground} />
        <Text style={[styles.errTitle, { color: colors.foreground }]}>
          This table is not available for your account
        </Text>
        <Text style={[styles.errBody, { color: colors.mutedForeground }]}>
          Open Seat separates Brothers, Sisters, and Family tables automatically.
        </Text>
      </View>
    );
  }

  const isConfirmed = table.myClaim?.status === "confirmed";
  const minParty = table.type === "family" ? 2 : 1;
  const maxParty = Math.max(minParty, Math.min(6, table.seatsLeft));
  const pass = passQuery.data;

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + 40 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {/* Header Summary Card */}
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
        <View style={styles.badgeRow}>
          <View style={[styles.badge, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.badgeText, { color: colors.primary }]}>
              {table.type.toUpperCase()}
            </Text>
          </View>
          <View style={[styles.badge, { backgroundColor: colors.sunSoft }]}>
            <Text style={[styles.badgeText, { color: colors.foreground }]}>
              {table.seatsLeft} / {table.seatsTotal} seats left
            </Text>
          </View>
        </View>

        <Text style={[styles.heading, { color: colors.foreground }]}>
          {table.neighbourhood}, {table.city}
        </Text>

        <View style={styles.metaRow}>
          <Feather name="clock" size={15} color={colors.primary} />
          <Text style={[styles.metaText, { color: colors.foreground }]}>
            {table.date} · Iftar at {table.iftarTime}
          </Text>
        </View>

        <View style={styles.metaRow}>
          <Feather name="shield" size={15} color={colors.primary} />
          <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
            Vouched by {table.vouchingMasjidName}
          </Text>
        </View>

        {table.foodNote ? (
          <View style={[styles.noteBox, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.noteLabel, { color: colors.mutedForeground }]}>
              Menu & notes
            </Text>
            <Text style={[styles.noteText, { color: colors.foreground }]}>
              {table.foodNote}
            </Text>
          </View>
        ) : null}

        {table.rulesNote ? (
          <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
            Host note: {table.rulesNote}
          </Text>
        ) : null}
      </View>

      {/* Private Details + QR Seat Pass (revealed only when authorized) */}
      {table.canRevealPrivateDetails ? (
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
          <View style={styles.metaRow}>
            <Feather name="unlock" size={16} color={colors.primary} />
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              {table.isMasjidIftar ? "Masjid address" : "Private host details"}
            </Text>
          </View>

          {table.address ? (
            <Text style={[styles.addressText, { color: colors.foreground }]}>
              {table.address}
            </Text>
          ) : null}

          {table.contactName || table.contactValue ? (
            <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
              Contact: {table.contactName ?? ""} {table.contactValue ?? ""}
            </Text>
          ) : null}

          {isConfirmed && pass ? (
            <View
              style={[
                styles.passBox,
                {
                  backgroundColor: colors.secondary,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.passEyebrow, { color: colors.primary }]}>
                DOOR CHECK-IN PASS
              </Text>
              <QrCode
                value={pass.code}
                size={180}
                darkColor={colors.primary}
                lightColor="#ffffff"
              />
              <Text style={[styles.passCode, { color: colors.foreground }]}>
                {pass.code.length === 6
                  ? `${pass.code.slice(0, 3)}-${pass.code.slice(3)}`
                  : pass.code}
              </Text>
              <Text
                style={[styles.metaText, { color: colors.mutedForeground }]}
              >
                Show this pass to the host when you arrive.
              </Text>
            </View>
          ) : null}

          {isConfirmed ? (
            <Pressable
              testID="table-cancel-claim-btn"
              disabled={cancelMutation.isPending}
              onPress={() => void handleCancel()}
              style={({ pressed }) => [
                styles.cancelBtn,
                {
                  borderColor: colors.destructive,
                  opacity: pressed || cancelMutation.isPending ? 0.65 : 1,
                },
              ]}
            >
              <Text
                style={[styles.cancelBtnText, { color: colors.destructive }]}
              >
                Cancel my seat
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Two-Tap Claim Box */}
      {!isConfirmed && table.status === "open" && table.seatsLeft > 0 ? (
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
            Claim your seat
          </Text>
          <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
            {table.type === "family"
              ? "Family tables require a party of 2 or more."
              : "Your seat is confirmed immediately and reveals the host address."}
          </Text>

          <View style={styles.stepperRow}>
            <Text style={[styles.stepperLabel, { color: colors.foreground }]}>
              Seats needed
            </Text>
            <View style={styles.stepperControls}>
              <Pressable
                onPress={() =>
                  setPartySize((n) => Math.max(minParty, n - 1))
                }
                style={[styles.stepBtn, { borderColor: colors.border }]}
              >
                <Feather name="minus" size={16} color={colors.foreground} />
              </Pressable>
              <Text style={[styles.stepVal, { color: colors.foreground }]}>
                {Math.max(minParty, partySize)}
              </Text>
              <Pressable
                onPress={() =>
                  setPartySize((n) => Math.min(maxParty, Math.max(minParty, n) + 1))
                }
                style={[styles.stepBtn, { borderColor: colors.border }]}
              >
                <Feather name="plus" size={16} color={colors.foreground} />
              </Pressable>
            </View>
          </View>

          <TextInput
            value={allergyNote}
            onChangeText={setAllergyNote}
            placeholder="Optional dietary or allergy note"
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.input,
              {
                color: colors.foreground,
                borderColor: colors.input,
                backgroundColor: colors.background,
              },
            ]}
          />

          <Pressable
            testID="table-claim-btn"
            disabled={claimMutation.isPending}
            onPress={() => void handleClaim()}
            style={({ pressed }) => [
              styles.claimBtn,
              {
                backgroundColor: colors.primary,
                opacity: claimMutation.isPending || pressed ? 0.75 : 1,
              },
            ]}
          >
            {claimMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <>
                <Feather
                  name="check-circle"
                  size={16}
                  color={colors.primaryForeground}
                />
                <Text
                  style={[
                    styles.claimBtnText,
                    { color: colors.primaryForeground },
                  ]}
                >
                  Confirm {Math.max(minParty, partySize)}{" "}
                  {Math.max(minParty, partySize) === 1 ? "seat" : "seats"}
                </Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 18, gap: 16 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  errTitle: { fontSize: 17, fontFamily: "Inter_700Bold", textAlign: "center" },
  errBody: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center" },
  card: { padding: 16, borderWidth: 1, gap: 12 },
  badgeRow: { flexDirection: "row", gap: 8 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 0.4 },
  heading: { fontSize: 22, fontFamily: "Inter_700Bold", letterSpacing: -0.4 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  metaText: { fontSize: 14, fontFamily: "Inter_400Regular" },
  noteBox: { padding: 12, borderRadius: 10, gap: 4 },
  noteLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  noteText: { fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  addressText: { fontSize: 16, lineHeight: 22, fontFamily: "Inter_600SemiBold" },
  passBox: {
    alignItems: "center",
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  passEyebrow: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1,
  },
  passCode: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    letterSpacing: 3,
  },
  cancelBtn: {
    alignItems: "center",
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  cancelBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stepperLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  stepperControls: { flexDirection: "row", alignItems: "center", gap: 14 },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepVal: { fontSize: 17, fontFamily: "Inter_700Bold", minWidth: 20, textAlign: "center" },
  input: {
    height: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  claimBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  claimBtnText: { fontSize: 15, fontFamily: "Inter_700Bold" },
});
