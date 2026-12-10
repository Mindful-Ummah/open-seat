import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetDoorQueryKey,
  getGetHomeSummaryQueryKey,
  useCheckInGuest,
  useGetDoor,
  useUndoCheckIn,
  type DoorCheckInResult,
  type DoorGuest,
  type DoorTable,
} from "@workspace/api-client-react";
import { formatCheckInTime } from "@/components/SeatPass";
import { Button, Panel, TypeBadge } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { codeFromScan } from "@/lib/site";

const SUN_SOFT = "#FDF3E3";
const SUN_INK = "#092F34";

/** Keeps the website's look while typing: letters only, a dash after three. */
function tidyCode(input: string) {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  return raw.length > 3 ? `${raw.slice(0, 3)}-${raw.slice(3)}` : raw;
}

function errorText(err: unknown, fallback: string) {
  const e = err as { data?: { error?: string }; message?: string } | null;
  return e?.data?.error ?? e?.message ?? fallback;
}

export default function DoorScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { user } = useSession();
  const door = useGetDoor({ query: { enabled: Boolean(user), refetchInterval: 20_000, retry: false } });
  const checkIn = useCheckInGuest();
  const undo = useUndoCheckIn();

  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [last, setLast] = useState<DoorCheckInResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const scanLock = useRef(false);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: getGetDoorQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
  };

  const submit = async (data: { code?: string; claimId?: string }) => {
    setErr("");
    try {
      const res = await checkIn.mutateAsync({ data });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setLast(res);
      setCode("");
      refresh();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setErr(errorText(e, "Could not check in"));
    }
  };

  const undoGuest = async (claimId: string) => {
    setErr("");
    try {
      await undo.mutateAsync({ data: { claimId } });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (last?.guest.claimId === claimId) setLast(null);
      refresh();
    } catch (e) {
      setErr(errorText(e, "Could not undo"));
    }
  };

  const openScanner = async () => {
    setErr("");
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        setErr("Camera access is off. Type the code under the QR instead, or allow the camera in Settings.");
        return;
      }
    }
    scanLock.current = false;
    setScanning(true);
  };

  const onScanned = ({ data }: { data: string }) => {
    if (scanLock.current) return;
    scanLock.current = true;
    const found = codeFromScan(data);
    if (!found) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setErr("That QR isn't an Open Seat pass. Try the guest's seat pass, or type the code.");
      setTimeout(() => (scanLock.current = false), 1500);
      return;
    }
    setScanning(false);
    setCode(tidyCode(found));
    void submit({ code: found });
  };

  if (!user) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <Text style={[styles.body, { color: c.mutedForeground, textAlign: "center" }]}>
          Sign in as the host or masjid to check guests in.
        </Text>
      </View>
    );
  }

  const tables = door.data ?? [];
  const withGuests = tables.filter((t) => t.guests.length > 0);
  const empty = tables.filter((t) => t.guests.length === 0);
  const ready = code.replace(/[^A-Z0-9]/gi, "").length === 6;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={door.isRefetching} onRefresh={() => void door.refetch()} tintColor={c.primary} />}
    >
      <Text style={[styles.body, { color: c.mutedForeground }]}>
        Check guests in as they arrive. Only seats checked in here count as meals shared.
      </Text>

      <Panel style={{ gap: 14 }}>
        <View style={[styles.iconBox, { backgroundColor: c.secondary }]}>
          <Feather name="maximize" size={20} color={c.primary} />
        </View>
        <View>
          <Text style={[display(21, 1.2), { color: c.foreground }]}>Check a guest in</Text>
          <Text style={[styles.small, { color: c.mutedForeground, marginTop: 4 }]}>
            Scan their seat pass with the camera, or type the code under it.
          </Text>
        </View>

        {scanning ? (
          <View style={styles.cameraWrap}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={onScanned}
            />
            <View pointerEvents="none" style={styles.cameraFrame} />
            <Pressable
              accessibilityLabel="Close the camera"
              onPress={() => setScanning(false)}
              style={styles.cameraClose}
              hitSlop={10}
            >
              <Feather name="x" size={20} color="#fff" />
            </Pressable>
          </View>
        ) : (
          <Button
            testID="button-door-scan"
            label="Scan a seat pass"
            icon={<Feather name="camera" size={17} color={c.primaryForeground} />}
            onPress={() => void openScanner()}
          />
        )}

        <View style={[styles.orRow]}>
          <View style={[styles.rule, { backgroundColor: c.border }]} />
          <Text style={[styles.small, { color: c.mutedForeground }]}>or type it</Text>
          <View style={[styles.rule, { backgroundColor: c.border }]} />
        </View>

        <TextInput
          testID="input-door-code"
          accessibilityLabel="Seat pass code"
          value={code}
          onChangeText={(v) => setCode(tidyCode(v))}
          placeholder="K7M-4QX"
          placeholderTextColor={c.input}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => ready && void submit({ code })}
          style={[styles.codeInput, { color: c.foreground, borderColor: ready ? c.primary : c.input, backgroundColor: c.background }]}
        />
        <Button
          testID="button-door-check-in"
          variant="ghost"
          label={checkIn.isPending ? "Checking in…" : "Check in"}
          disabled={!ready || checkIn.isPending}
          onPress={() => void submit({ code })}
        />
        {err ? <Text style={[styles.small, { color: c.destructive }]}>{err}</Text> : null}

        {last ? (
          <View style={[styles.lastBox, { backgroundColor: SUN_SOFT }]}>
            <View style={[styles.lastIcon, { backgroundColor: c.sun }]}>
              <Feather name="check" size={18} color={SUN_INK} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.lastName, { color: c.foreground }]}>
                {last.guest.firstName} · party of {last.guest.partySize}
              </Text>
              <Text style={[styles.small, { color: c.mutedForeground }]}>
                {last.alreadyCheckedIn ? "Already checked in at " : "Checked in at "}
                {last.placeName}
              </Text>
            </View>
            <Pressable onPress={() => void undoGuest(last.guest.claimId)} hitSlop={10}>
              <Text style={[styles.link, { color: c.primary }]}>Undo</Text>
            </Pressable>
          </View>
        ) : null}
      </Panel>

      {door.isLoading ? (
        <ActivityIndicator color={c.primary} style={{ marginTop: 12 }} />
      ) : tables.length === 0 ? (
        <Panel tone="secondary">
          <Text style={[styles.body, { color: c.mutedForeground }]}>
            No tables of yours from yesterday to tomorrow. Tables you post on the Host page appear here on the day.
          </Text>
        </Panel>
      ) : (
        <>
          {withGuests.map((t) => (
            <DoorTableCard
              key={t.id}
              table={t}
              busy={checkIn.isPending || undo.isPending}
              onArrive={(g) => void submit({ claimId: g.claimId })}
              onUndo={(g) => void undoGuest(g.claimId)}
            />
          ))}
          {empty.length > 0 ? (
            <Panel tone="secondary">
              <Text style={[styles.small, { color: c.mutedForeground }]}>
                {withGuests.length > 0 ? "Also yours, no seats claimed yet: " : "No seats claimed yet at "}
                {empty.map((t) => `${t.placeName} (${t.type}, ${t.date})`).join(" · ")}
              </Text>
            </Panel>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function DoorTableCard({
  table: t,
  busy,
  onArrive,
  onUndo,
}: {
  table: DoorTable;
  busy: boolean;
  onArrive: (g: DoorGuest) => void;
  onUndo: (g: DoorGuest) => void;
}) {
  const c = useColors();
  const pct = t.expected ? Math.min(1, t.arrived / t.expected) : 0;
  return (
    <Panel style={{ gap: 12 }}>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, gap: 6 }}>
          <View style={[styles.inline, { gap: 8 }]}>
            <TypeBadge type={t.type} />
            <Text style={[styles.small, { color: c.mutedForeground }]}>
              {t.date} · iftar {t.iftarTime}
            </Text>
          </View>
          <Text style={[display(20, 1.2), { color: c.foreground }]}>{t.placeName}</Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={[styles.count, { color: c.foreground }]}>
            {t.arrived}
            <Text style={{ color: c.mutedForeground, fontSize: 16 }}>/{t.expected}</Text>
          </Text>
          <Text style={[styles.tiny, { color: c.mutedForeground }]}>arrived</Text>
        </View>
      </View>
      <View style={[styles.track, { backgroundColor: c.secondary }]}>
        <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: c.sun }]} />
      </View>
      <View>
        {t.guests.map((g, i) => {
          const inside = Boolean(g.checkedInAt);
          return (
            <View key={g.claimId} style={[styles.guest, i > 0 && { borderTopWidth: 1, borderTopColor: c.border }]}>
              <View style={[styles.avatar, { backgroundColor: inside ? c.sun : c.secondary }]}>
                {inside ? (
                  <Feather name="check" size={16} color={SUN_INK} />
                ) : (
                  <Text style={[styles.avatarText, { color: c.primary }]}>{g.firstName.slice(0, 1)}</Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.guestName, { color: c.foreground }]}>
                  {g.firstName}{" "}
                  <Text style={[styles.small, { color: c.mutedForeground }]}>· party of {g.partySize}</Text>
                </Text>
                {g.allergyNote ? (
                  <Text style={[styles.tiny, { color: c.mutedForeground }]} numberOfLines={2}>
                    {g.allergyNote}
                  </Text>
                ) : null}
              </View>
              {inside ? (
                <View style={[styles.inline, { gap: 10 }]}>
                  <Text style={[styles.small, { color: c.foreground, fontFamily: fonts.medium }]}>
                    Arrived {formatCheckInTime(g.checkedInAt!)}
                  </Text>
                  <Pressable accessibilityLabel={`Undo ${g.firstName}'s check-in`} disabled={busy} onPress={() => onUndo(g)} hitSlop={10}>
                    <Feather name="rotate-ccw" size={16} color={c.mutedForeground} />
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  disabled={busy}
                  onPress={() => onArrive(g)}
                  style={({ pressed }) => [styles.arrived, { borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
                >
                  <Text style={[styles.link, { color: c.primary }]}>Arrived</Text>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19 },
  tiny: { fontFamily: fonts.regular, fontSize: 12 },
  link: { fontFamily: fonts.semibold, fontSize: 14 },
  inline: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  rowBetween: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  iconBox: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  cameraWrap: { height: 280, borderRadius: 16, overflow: "hidden", backgroundColor: "#000" },
  cameraFrame: {
    position: "absolute",
    alignSelf: "center",
    top: 40,
    width: 200,
    height: 200,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: "rgba(243,171,63,0.95)",
  },
  cameraClose: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  orRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  rule: { flex: 1, height: 1 },
  codeInput: {
    height: 60,
    borderRadius: 14,
    borderWidth: 1.5,
    textAlign: "center",
    fontFamily: fonts.mono,
    fontSize: 28,
    letterSpacing: 4,
  },
  lastBox: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, padding: 12 },
  lastIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  lastName: { fontFamily: fonts.semibold, fontSize: 15 },
  count: { fontFamily: fonts.mono, fontSize: 26 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  guest: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: fonts.semibold, fontSize: 15 },
  guestName: { fontFamily: fonts.semibold, fontSize: 15 },
  arrived: { minHeight: 38, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, justifyContent: "center" },
});
