import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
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
  type TextInputProps,
} from "react-native";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCurrentUserQueryKey,
  getGetHomeSummaryQueryKey,
  getGetHostStatusQueryKey,
  getGetMyHostRequestQueryKey,
  getListHostTablesQueryKey,
  getListTablesQueryKey,
  suggestPlaces,
  useCancelClaim,
  useCreateHostRequest,
  useCreateTable,
  useGetHostStatus,
  useGetMyHostRequest,
  useListHostTables,
  useMarkClaimNoShow,
  useRedeemInviteCode,
  useUpdateTableStatus,
  type HostClaimSummary,
  type HostTableItem,
  type PlaceSuggestion,
  type TableInputType,
  type TableStatusInputStatus,
} from "@workspace/api-client-react";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { NearbyMasjids } from "@/components/NearbyMasjids";
import { Button, Eyebrow, Panel, SUN_INK, TYPE_TONE, TypeBadge } from "@/components/ui";
import Animated, { FadeIn } from "react-native-reanimated";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { errorText } from "@/lib/money";

/** The table-type colours from TypeBadge (Brothers blue, Sisters rose, Family sand). */
const TYPES: { type: TableInputType; label: string; bg: string; fg: string }[] = [
  { type: "brothers", label: "Brothers", bg: "#E4EFF6", fg: "#204E6F" },
  { type: "sisters", label: "Sisters", bg: "#F7E9EC", fg: "#762D3F" },
  { type: "family", label: "Family", bg: "#F8EDD8", fg: "#72471D" },
];
const TYPE_LABEL: Record<string, string> = { brothers: "Brothers", sisters: "Sisters", family: "Family" };

const SUN_SOFT = "#FDF3E3";

type ScrollRef = React.ComponentRef<typeof ScrollView>;
type ViewRef = React.ComponentRef<typeof View>;

/** Lets a field ask the page to lift it to just under the header (used by the area suggestions). */
const RevealContext = createContext<((node: ViewRef) => void) | null>(null);
/**
 * KeyboardAwareScrollViewCompat spreads its props onto the real scroll view, so with React 19 a
 * `ref` reaches it; its props type just doesn't declare one.
 */
const AwareScrollView = KeyboardAwareScrollViewCompat as unknown as (
  props: React.ComponentProps<typeof KeyboardAwareScrollViewCompat> & { ref?: React.Ref<ScrollRef> },
) => React.ReactNode;

/** YYYY-MM-DD for a local calendar day. */
/** "Today", "Tomorrow" or "Fri, Dec 11" for a YYYY-MM-DD date */
function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const day = new Date(y, m - 1, d);
  const now = new Date();
  const diff = Math.round((day.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function isoDay(d: Date) {
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "18:45" or "6:45" → "18:45" / "06:45"; null when it isn't a 24-hour time. */
function tidyTime(input: string): string | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(input.trim());
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : null;
}

function placeParts(p: PlaceSuggestion) {
  const ctx = p.context.split(",").map((x) => x.trim()).filter(Boolean);
  const city = p.kind === "city" ? p.name : (ctx[0] ?? p.name);
  const country = ctx[ctx.length - 1] ?? "";
  return { city, country };
}

const HOW: { icon: React.ComponentProps<typeof Feather>["name"]; title: string; line: string }[] = [
  { icon: "key", title: "Get vouched for", line: "A single-use code from your masjid, or from the Open Seat team if there is no masjid near you." },
  { icon: "users", title: "Post tonight’s seats", line: "Brothers, Sisters or Family. Say how many seats and what’s on the table." },
  { icon: "lock", title: "Your address stays private", line: "Guests see your area on the map. Your street appears only once their seat is confirmed." },
];

/**
 * Host, as on the web: become a vouched host with a masjid invite code (or ask the Open Seat
 * team when there's no masjid nearby), post a table, and look after guests on posted tables.
 */
export default function HostScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { user, ready, isLoadingUser } = useSession();
  const enabled = !!user;
  const status = useGetHostStatus({ query: { enabled, queryKey: getGetHostStatusQueryKey() } });
  const isHost = !!status.data?.isHost;
  // Guests claim and cancel from their phones: keep the host's list fresh while this screen is open
  const tables = useListHostTables({ query: { enabled: enabled && isHost, queryKey: getListHostTablesQueryKey(), refetchInterval: 20_000 } });
  const [showForm, setShowForm] = useState(false);
  const [postedId, setPostedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const scrollRef = useRef<ScrollRef>(null);
  const listY = useRef(0);
  const cardY = useRef<Record<string, number>>({});
  const groupY = useRef(0);
  const pendingScroll = useRef<string | null>(null);

  const refreshHost = () => {
    void qc.invalidateQueries({ queryKey: getListHostTablesQueryKey() });
    void qc.invalidateQueries({ queryKey: getListTablesQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        status.refetch(),
        isHost ? tables.refetch() : Promise.resolve(),
        qc.invalidateQueries({ queryKey: getGetMyHostRequestQueryKey() }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  // On iOS the glass header floats over the content, so a scroll target sits this far down to stay clear of it.
  const headerClear = Platform.OS === "ios" ? insets.top + 56 : 0;

  const scrollToCard = (id: string) => {
    // Let the list and the card settle (the form has just closed) before measuring.
    setTimeout(() => {
      const y = cardY.current[id];
      if (y == null) return;
      scrollRef.current?.scrollTo({ y: Math.max(-headerClear, listY.current + groupY.current + y - 12 - headerClear), animated: true });
    }, 120);
  };

  const reveal = (node: ViewRef) => {
    const scroll = scrollRef.current;
    const inner = scroll?.getInnerViewRef?.();
    if (!scroll || !inner) return;
    node.measureLayout(inner as unknown as ViewRef, (_x: number, y: number) => {
      scroll.scrollTo({ y: Math.max(-headerClear, y - 12 - headerClear), animated: true });
    });
  };

  const onPosted = (id: string) => {
    setShowForm(false);
    setPostedId(id);
    pendingScroll.current = id;
    if (cardY.current[id] != null) {
      pendingScroll.current = null;
      scrollToCard(id);
    }
  };

  // The posted note fades after a while; the card stays highlighted until then.
  useEffect(() => {
    if (!postedId) return;
    const t = setTimeout(() => setPostedId(null), 8000);
    return () => clearTimeout(t);
  }, [postedId]);

  const center = (
    <View style={[styles.center, { backgroundColor: c.background }]}>
      <ActivityIndicator color={c.primary} />
    </View>
  );

  if (!ready || (isLoadingUser && !user)) {
    return (
      <>
        <Stack.Screen options={{ title: "Host" }} />
        {center}
      </>
    );
  }

  if (!user) {
    return (
      <>
        <Stack.Screen options={{ title: "Host" }} />
        <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: c.background }} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
          <Panel style={{ gap: 12 }} testID="panel-host-signin">
            <Eyebrow>Host</Eyebrow>
            <Text accessibilityRole="header" style={[display(26), { color: c.foreground }]}>Set a place for someone</Text>
            <Text style={[styles.body, { color: c.mutedForeground }]}>
              Sign in first. Then your masjid&apos;s invite code makes you a vouched host.
            </Text>
            <Button testID="link-host-signin" label="Sign in to host" onPress={() => router.push("/(tabs)/account")} />
          </Panel>
        </ScrollView>
      </>
    );
  }

  if (status.isLoading) {
    return (
      <>
        <Stack.Screen options={{ title: "Host" }} />
        {center}
      </>
    );
  }

  const list = tables.data ?? [];
  const hasTables = list.length > 0;

  return (
    <>
      <Stack.Screen options={{ title: "Host" }} />
      <RevealContext.Provider value={reveal}>
      <AwareScrollView
        ref={scrollRef}
        contentInsetAdjustmentBehavior="automatic"
        bottomOffset={24}
        style={{ flex: 1, backgroundColor: c.background }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={c.primary} />}
      >
        {status.isError ? (
          <Panel style={{ gap: 12 }}>
            <Text style={[styles.body, { color: c.foreground }]}>{errorText(status.error)}</Text>
            <Button testID="button-retry" variant="ghost" label="Try again" onPress={() => void status.refetch()} />
          </Panel>
        ) : !isHost ? (
          <BecomeHost />
        ) : (
          <>
            <View style={{ gap: 8 }}>
              <Eyebrow>Host</Eyebrow>
              <View style={[styles.rowBetween, { alignItems: "center" }]}>
                <Text accessibilityRole="header" style={[display(32), { color: c.foreground, flexShrink: 1 }]}>Your table</Text>
                {hasTables && !showForm ? (
                  <View style={[styles.inline, { gap: 8 }]}>
                    <Pressable
                      testID="link-door"
                      accessibilityRole="button"
                      accessibilityLabel="At the door: check guests in"
                      hitSlop={6}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        router.push("/door");
                      }}
                      style={({ pressed }) => [styles.iconPill, { backgroundColor: c.secondary, opacity: pressed ? 0.75 : 1 }]}
                    >
                      <Feather name="maximize" size={16} color={c.primary} />
                    </Pressable>
                    <Pressable
                      testID="button-post-table"
                      accessibilityRole="button"
                      accessibilityLabel="Post a table"
                      hitSlop={6}
                      onPress={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        setShowForm(true);
                      }}
                      style={({ pressed }) => [styles.postPill, { backgroundColor: c.primary, opacity: pressed ? 0.85 : 1 }]}
                    >
                      <Feather name="plus" size={15} color={c.primaryForeground} />
                      <Text style={[styles.postPillText, { color: c.primaryForeground }]}>Post</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
              {status.data?.masjidName ? (
                <View style={styles.inline} testID="text-vouching-masjid">
                  <MaterialCommunityIcons name="mosque" size={16} color={c.accent} />
                  <Text style={[styles.body, { color: c.mutedForeground, flexShrink: 1 }]}>
                    Vouched for by {status.data.masjidName}
                  </Text>
                </View>
              ) : null}
            </View>

            {showForm ? (
              <CreateTableForm
                allowed={status.data?.allowedTableTypes ?? []}
                masjidName={status.data?.masjidName ?? null}
                onClose={() => setShowForm(false)}
                onPosted={onPosted}
              />
            ) : hasTables ? null : (
              <Panel style={{ gap: 12 }}>
                <Text style={[display(22, 1.2), { color: c.foreground }]}>Ready for tonight?</Text>
                <Text style={[styles.body, { color: c.mutedForeground }]}>
                  Share how many spare seats you have and what&apos;s on the table. Your street address stays private until a seat is confirmed.
                </Text>
                <Button
                  testID="button-post-table"
                  label="Post a table"
                  icon={<Feather name="plus" size={17} color={c.primaryForeground} />}
                  onPress={() => setShowForm(true)}
                />
                <Button
                  testID="link-door"
                  variant="ghost"
                  label="At the door: check guests in"
                  icon={<Feather name="maximize" size={16} color={c.primary} />}
                  onPress={() => router.push("/door")}
                />
              </Panel>
            )}

            <View style={{ gap: 8 }} onLayout={(e) => { listY.current = e.nativeEvent.layout.y; }}>
              <Text accessibilityRole="header" style={[styles.groupHead, { color: c.mutedForeground }]}>
                {hasTables ? `Posted tables · ${list.length}` : "Posted tables"}
              </Text>
              {tables.isLoading ? (
                <ActivityIndicator color={c.primary} style={{ marginVertical: 16 }} />
              ) : tables.isError ? (
                <Panel style={{ gap: 12 }}>
                  <Text style={[styles.body, { color: c.foreground }]}>{errorText(tables.error)}</Text>
                  <Button variant="ghost" label="Try again" onPress={() => void tables.refetch()} />
                </Panel>
              ) : !list.length ? (
                <Panel>
                  <Text style={[styles.body, { color: c.mutedForeground, textAlign: "center" }]}>
                    Nothing posted yet. One table, even two seats, can change someone&apos;s Ramadan.
                  </Text>
                </Panel>
              ) : (
                <View
                  style={[styles.tableGroup, { backgroundColor: c.card, borderColor: c.border }]}
                  onLayout={(e) => { groupY.current = e.nativeEvent.layout.y; }}
                >
                  {list.map((t, i) => (
                    <View
                      key={t.id}
                      style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border } : null}
                      onLayout={(e) => {
                        cardY.current[t.id] = e.nativeEvent.layout.y;
                        if (pendingScroll.current === t.id) {
                          pendingScroll.current = null;
                          scrollToCard(t.id);
                        }
                      }}
                    >
                      <HostTableCard table={t} justPosted={postedId === t.id} onChanged={refreshHost} />
                    </View>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </AwareScrollView>
      </RevealContext.Provider>
    </>
  );
}

/* ───────────── Posted tables ───────────── */

function HostTableCard({ table: t, justPosted, onChanged }: { table: HostTableItem; justPosted: boolean; onChanged: () => void }) {
  const c = useColors();
  const updateStatus = useUpdateTableStatus();
  const cancelClaim = useCancelClaim();
  const markNoShow = useMarkClaimNoShow();
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  // Rows start folded; a new table, or one with guests waiting, opens itself
  const [open, setOpen] = useState(justPosted);
  useEffect(() => {
    if (justPosted) setOpen(true);
  }, [justPosted]);
  const tone = TYPE_TONE[t.type] ?? TYPE_TONE.family!;
  const guests = t.claims.filter((g) => g.status === "confirmed");
  const guestCount = guests.reduce((n, g) => n + g.partySize, 0);
  const arrived = guests.filter((g) => g.checkedInAt).length;
  const busy = updateStatus.isPending || cancelClaim.isPending || markNoShow.isPending;

  useEffect(() => {
    if (!note || note.error) return;
    const timer = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(timer);
  }, [note]);

  const done = (text: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setNote({ text });
    AccessibilityInfo.announceForAccessibility(text);
    onChanged();
  };
  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setNote({ text: errorText(e), error: true });
  };

  const setStatus = (next: TableStatusInputStatus, okText: string) => {
    setNote(null);
    updateStatus.mutate({ id: t.id, data: { status: next } }, { onSuccess: () => done(okText), onError: failed });
  };

  const noShow = (g: HostClaimSummary) =>
    Alert.alert(`Mark ${g.guestFirstName} as a no-show?`, "Only if they didn’t come.", [
      { text: "Back", style: "cancel" },
      {
        text: "Mark no-show",
        style: "destructive",
        onPress: () => {
          setNote(null);
          markNoShow.mutate({ id: g.id }, { onSuccess: () => done("Marked no-show"), onError: failed });
        },
      },
    ]);

  const cancelGuest = (g: HostClaimSummary) =>
    Alert.alert(`Cancel ${g.guestFirstName}’s claim?`, "Their seats go back to the table.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Cancel claim",
        style: "destructive",
        onPress: () => {
          setNote(null);
          cancelClaim.mutate({ id: g.id }, { onSuccess: () => done("Claim cancelled. Seats returned to the table."), onError: failed });
        },
      },
    ]);

  const cancelTable = () =>
    Alert.alert("Cancel this table?", "A cancelled table can’t be reopened.", [
      { text: "Keep it", style: "cancel" },
      { text: "Cancel table", style: "destructive", onPress: () => setStatus("cancelled", "Table cancelled") },
    ]);

  const statusLabel = t.status === "open" ? "Open" : t.status === "full" ? "Full" : t.status === "closed" ? "Closed" : "Cancelled";
  return (
    <View testID={`card-host-table-${t.id}`} style={justPosted ? { backgroundColor: SUN_SOFT } : null}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${tone.label} table in ${t.neighbourhood}, ${shortDay(t.date)}, iftar ${t.iftarTime}, ${statusLabel}, ${t.seatsLeft} of ${t.seatsTotal} seats left${guestCount ? `, ${guestCount} guests` : ""}`}
        onPress={() => {
          void Haptics.selectionAsync();
          setOpen((o) => !o);
        }}
        style={({ pressed }) => [styles.tableRow, pressed && { backgroundColor: c.secondary }]}
      >
        <View style={[styles.tableTile, { backgroundColor: tone.bg }]}>
          <Text style={{ color: tone.fg, fontFamily: fonts.semibold, fontSize: 14 }}>{tone.label[0]}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.guestName, { color: c.foreground }]} numberOfLines={1}>
            {t.neighbourhood}
            <Text style={{ color: tone.fg, fontFamily: fonts.medium, fontSize: 13 }}>  {tone.label}</Text>
          </Text>
          <Text style={[styles.tiny, { color: c.mutedForeground }]} numberOfLines={1}>
            {shortDay(t.date)} · <Text style={styles.monoTiny}>{t.iftarTime}</Text>
            {t.status === "open" ? "" : ` · ${statusLabel}`}
            {guestCount ? ` · ${guestCount} ${guestCount === 1 ? "guest" : "guests"}${arrived ? `, ${arrived} arrived` : ""}` : ""}
          </Text>
        </View>
        <Text style={[styles.monoSmall, { color: t.seatsLeft > 0 ? c.primary : c.mutedForeground, fontSize: 15 }]}>
          {t.seatsLeft}
          <Text style={{ color: c.mutedForeground, fontSize: 12 }}>/{t.seatsTotal}</Text>
        </Text>
        <Feather name={open ? "chevron-up" : "chevron-down"} size={16} color={c.mutedForeground} />
      </Pressable>

      {open ? (
        <Animated.View entering={FadeIn.duration(180)} style={styles.tableDetail}>
          {justPosted ? (
            <View style={[styles.inline, { gap: 6 }]} accessibilityLiveRegion="polite">
              <Feather name="check-circle" size={14} color={SUN_INK} />
              <Text style={[styles.small, { color: SUN_INK, flex: 1 }]}>
                <Text style={{ fontFamily: fonts.semibold }}>Your table is up.</Text> Guests can see it now.
              </Text>
            </View>
          ) : null}
          <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 2 }}>
            {t.claims.length === 0 ? (
              <Text style={[styles.tiny, { color: c.mutedForeground, paddingTop: 8 }]}>No guests yet. Seats claimed tonight appear here.</Text>
            ) : (
              t.claims.map((g, i) => {
                const actionable = g.status === "confirmed" && !g.checkedInAt;
                return (
                  <View
                    key={g.id}
                    testID={`row-claim-${g.id}`}
                    style={[styles.guest, i > 0 && { borderTopWidth: 1, borderTopColor: c.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={[styles.inline, { flexWrap: "wrap" }]}>
                          <Text style={[styles.guestName, { color: c.foreground }]}>{g.guestFirstName}</Text>
                          {g.checkedInAt ? (
                            <View style={[styles.arrived, { backgroundColor: "rgba(243,171,63,0.25)" }]}>
                              <Text style={[styles.arrivedText, { color: c.foreground }]}>Arrived</Text>
                            </View>
                          ) : null}
                        </View>
                        {g.allergyNote ? (
                          <Text style={[styles.tiny, { color: c.mutedForeground }]} numberOfLines={2}>{g.allergyNote}</Text>
                        ) : null}
                      </View>
                      <Text style={[styles.small, { color: c.mutedForeground }]}>
                        party of <Text style={styles.monoSmall}>{g.partySize}</Text>
                        {g.status !== "confirmed" ? ` · ${g.status.replace("_", " ")}` : ""}
                      </Text>
                    </View>
                    {actionable ? (
                      <View style={[styles.inline, { gap: 8, marginTop: 8, justifyContent: "flex-end" }]}>
                        <SmallButton
                          testID={`button-noshow-${g.id}`}
                          label="No-show"
                          a11yLabel={`Mark ${g.guestFirstName} as a no-show`}
                          disabled={busy}
                          onPress={() => noShow(g)}
                        />
                        <SmallButton
                          testID={`button-host-cancel-claim-${g.id}`}
                          label="Cancel"
                          a11yLabel={`Cancel ${g.guestFirstName}’s claim`}
                          tone="destructive"
                          disabled={busy}
                          onPress={() => cancelGuest(g)}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>

          <View style={[styles.rowBetween, { alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 10, flexWrap: "wrap" }]}>
            <Text style={[styles.tiny, { color: c.accent, fontFamily: fonts.medium, flexShrink: 1 }]}>
              Virtual seats: <Text style={styles.monoTiny}>{t.virtualSeatsPledged}</Text> pledged ·{" "}
              <Text style={styles.monoTiny}>{t.virtualSeatsServed}</Text> served
            </Text>
            <View style={[styles.inline, { gap: 6 }]}>
              {t.status === "open" || t.status === "full" ? (
                <>
                  <SmallButton
                    testID={`button-close-table-${t.id}`}
                    label="Close"
                    a11yLabel="Close this table"
                    disabled={busy}
                    onPress={() => setStatus("closed", "Table closed")}
                  />
                  <SmallButton
                    testID={`button-cancel-table-${t.id}`}
                    label="Cancel"
                    a11yLabel="Cancel this table"
                    tone="destructive"
                    disabled={busy}
                    onPress={cancelTable}
                  />
                </>
              ) : t.status === "closed" ? (
                <SmallButton
                  testID={`button-reopen-table-${t.id}`}
                  label="Reopen"
                  a11yLabel="Reopen this table"
                  tone="primary"
                  disabled={busy}
                  onPress={() => setStatus("open", "Table reopened")}
                />
              ) : null}
            </View>
          </View>

          {note ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.small, { color: note.error ? c.destructive : c.accent, fontFamily: fonts.medium }]}
            >
              {note.text}
            </Text>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

function SmallButton({
  label,
  a11yLabel,
  onPress,
  disabled,
  tone = "default",
  testID,
}: {
  label: string;
  a11yLabel: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "default" | "destructive" | "primary";
  testID?: string;
}) {
  const c = useColors();
  const color = tone === "destructive" ? c.destructive : tone === "primary" ? c.primary : c.foreground;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [
        styles.smallBtn,
        { borderColor: tone === "primary" ? c.primary : c.border, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
      ]}
    >
      <Text style={[styles.smallBtnText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/* ───────────── Post a table ───────────── */

function CreateTableForm({
  allowed,
  masjidName,
  onClose,
  onPosted,
}: {
  allowed: string[];
  masjidName: string | null;
  onClose: () => void;
  onPosted: (id: string) => void;
}) {
  const c = useColors();
  const qc = useQueryClient();
  const create = useCreateTable();
  const days = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 7 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
  }, []);
  const [type, setType] = useState<TableInputType | "">((allowed[0] as TableInputType | undefined) ?? "");
  const [date, setDate] = useState(isoDay(days[0]!));
  const [iftarTime, setIftarTime] = useState("");
  const [seats, setSeats] = useState("4");
  const [foodNote, setFoodNote] = useState("");
  const [neighbourhood, setNeighbourhood] = useState("");
  const [address, setAddress] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactValue, setContactValue] = useState("");
  const [householdNote, setHouseholdNote] = useState("");
  const [rulesNote, setRulesNote] = useState("");
  const [err, setErr] = useState("");
  // Centre of the area picked from the suggestions: this, not the home, is what the public map pin uses.
  const [area, setArea] = useState<PlaceSuggestion | null>(null);

  const seatsNum = Number(seats);
  const bumpSeats = (by: number) => {
    void Haptics.selectionAsync();
    const n = Number.isFinite(seatsNum) && seatsNum > 0 ? seatsNum : 0;
    setSeats(String(Math.min(200, Math.max(1, n + by))));
  };

  const submit = async () => {
    setErr("");
    const fail = (m: string) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setErr(m);
    };
    if (!type) return fail("Choose a table type.");
    const time = iftarTime.trim() ? tidyTime(iftarTime) : "";
    if (time === null) return fail("Enter the iftar time as HH:MM, like 18:45, or leave it empty for maghrib.");
    if (!Number.isInteger(seatsNum) || seatsNum < 1 || seatsNum > 200) return fail("Seats must be between 1 and 200.");
    if (!foodNote.trim()) return fail("Say what’s on the table.");
    if (!neighbourhood.trim()) return fail("Add your neighbourhood.");
    if (address.trim().length < 3) return fail("Add your street address.");
    if (!contactName.trim()) return fail("Add a contact name.");
    if (contactValue.trim().length < 3) return fail("Add a phone number or email.");

    try {
      const made = await create.mutateAsync({
        data: {
          type,
          date,
          iftarTime: time || undefined,
          seatsTotal: seatsNum,
          foodNote,
          rulesNote: rulesNote || undefined,
          householdNote: householdNote || undefined,
          neighbourhood,
          address,
          ...(area && area.name === neighbourhood ? { latitude: area.lat, longitude: area.lng } : {}),
          contactName,
          contactValue,
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void qc.invalidateQueries({ queryKey: getListHostTablesQueryKey() });
      void qc.invalidateQueries({ queryKey: getListTablesQueryKey() });
      void qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
      AccessibilityInfo.announceForAccessibility("Your table is up. Guests can see it now.");
      onPosted(made.id);
    } catch (e) {
      fail(errorText(e));
    }
  };

  const allowedLabels = TYPES.filter((t) => allowed.includes(t.type)).map((t) => t.label);

  return (
    <Panel style={{ gap: 18 }} testID="form-post-table">
      <View style={styles.rowBetween}>
        <Text accessibilityRole="header" style={[display(22, 1.2), { color: c.foreground }]}>Post a table</Text>
        <Pressable testID="button-close-form" onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
          <Feather name="x" size={22} color={c.foreground} />
        </Pressable>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={[styles.label, { color: c.foreground }]}>Table type</Text>
        <View style={styles.typeRow} accessibilityRole="radiogroup" accessibilityLabel="Table type">
          {TYPES.map((t) => {
            const can = allowed.includes(t.type);
            const on = type === t.type;
            return (
              <Pressable
                key={t.type}
                testID={`button-type-${t.type}`}
                disabled={!can}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setType(t.type);
                }}
                accessibilityRole="radio"
                accessibilityLabel={`${t.label} table`}
                accessibilityState={{ selected: on, checked: on, disabled: !can }}
                style={({ pressed }) => [
                  styles.typeCard,
                  on
                    ? { backgroundColor: t.bg, borderColor: t.fg, borderWidth: 2 }
                    : { backgroundColor: c.card, borderColor: c.border, borderWidth: 1 },
                  !can && { opacity: 0.4 },
                  pressed && { transform: [{ scale: 0.97 }] },
                ]}
              >
                <View style={[styles.typeDot, { backgroundColor: on ? t.fg : t.bg, borderColor: t.fg }]}>
                  {on ? <Feather name="check" size={11} color={t.bg} /> : null}
                </View>
                <Text style={[styles.typeText, { color: on ? t.fg : c.foreground }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {allowedLabels.length > 0 && allowedLabels.length < TYPES.length ? (
          <Text style={[styles.hint, { color: c.mutedForeground }]}>
            You can host {allowedLabels.join(" and ")} tables.
          </Text>
        ) : null}
      </View>

      <View style={{ gap: 8 }}>
        <Text style={[styles.label, { color: c.foreground }]}>Date</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
          accessibilityRole="radiogroup"
          accessibilityLabel="Date"
        >
          {days.map((d, i) => {
            const iso = isoDay(d);
            const on = date === iso;
            const top = i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short" });
            const bottom = d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
            return (
              <Pressable
                key={iso}
                testID={`button-date-${iso}`}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setDate(iso);
                }}
                accessibilityRole="radio"
                accessibilityLabel={`${top}, ${d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}`}
                accessibilityState={{ selected: on, checked: on }}
                style={[
                  styles.dateChip,
                  on ? { backgroundColor: c.primary, borderColor: c.primary } : { backgroundColor: c.card, borderColor: c.border },
                ]}
              >
                <Text style={[styles.dateTop, { color: on ? c.primaryForeground : c.foreground }]}>{top}</Text>
                <Text style={[styles.dateBottom, { color: on ? c.primaryForeground : c.mutedForeground }]}>{bottom}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.twoCol}>
        <Field label="Iftar time" style={{ flex: 1 }}>
          <Input
            testID="input-iftar-time"
            accessibilityLabel="Iftar time, 24-hour, optional"
            value={iftarTime}
            onChangeText={(v) => setIftarTime(v.replace(/[^\d:]/g, "").slice(0, 5))}
            placeholder="Maghrib"
            keyboardType="numbers-and-punctuation"
            mono
          />
        </Field>
        <Field label="Seats" style={{ flex: 1 }}>
          <View style={styles.stepper}>
            <Pressable
              onPress={() => bumpSeats(-1)}
              disabled={seatsNum <= 1}
              accessibilityRole="button"
              accessibilityLabel="Fewer seats"
              style={[styles.stepBtn, { borderColor: c.input, backgroundColor: c.card, opacity: seatsNum <= 1 ? 0.4 : 1 }]}
            >
              <Feather name="minus" size={16} color={c.primary} />
            </Pressable>
            <Input
              testID="input-seats"
              accessibilityLabel="Seats"
              value={seats}
              onChangeText={(v) => setSeats(v.replace(/\D/g, "").slice(0, 3))}
              keyboardType="number-pad"
              mono
              style={{ flex: 1, textAlign: "center", paddingHorizontal: 4 }}
            />
            <Pressable
              onPress={() => bumpSeats(1)}
              disabled={seatsNum >= 200}
              accessibilityRole="button"
              accessibilityLabel="More seats"
              style={[styles.stepBtn, { borderColor: c.input, backgroundColor: c.card, opacity: seatsNum >= 200 ? 0.4 : 1 }]}
            >
              <Feather name="plus" size={16} color={c.primary} />
            </Pressable>
          </View>
        </Field>
      </View>
      <Text style={[styles.hint, { color: c.mutedForeground, marginTop: -10 }]}>
        Leave the time empty to use maghrib for your area on that date.
      </Text>

      <Field label="What's on the table">
        <Input
          testID="input-food"
          value={foodNote}
          onChangeText={setFoodNote}
          maxLength={300}
          multiline
          placeholder="Lentil soup, rice, dates, chai"
        />
      </Field>

      <Field label="Neighbourhood (public)">
        <PlaceField
          testID="input-neighbourhood"
          forHost
          value={neighbourhood}
          maxLength={120}
          placeholder="Start typing your area, e.g. Scarborough"
          accessibilityLabel="Neighbourhood (public)"
          onChange={(text) => {
            setNeighbourhood(text);
            if (area && text !== area.name) setArea(null);
          }}
          onPick={(p) => {
            setArea(p);
            setNeighbourhood(p.name);
          }}
        />
        <View style={[styles.inline, { alignItems: "flex-start", marginTop: 6 }]} testID="text-area-hint">
          <Feather name="map-pin" size={12} color={area ? c.accent : c.mutedForeground} style={{ marginTop: 2 }} />
          {area ? (
            <Text style={[styles.hint, { color: c.mutedForeground, flex: 1 }]}>
              <Text style={{ fontFamily: fonts.semibold, color: c.foreground }}>
                {area.name}
                {area.context ? `, ${area.context}` : ""}.
              </Text>{" "}
              Guests see this area on the map, about 1 km wide. Never your home.
            </Text>
          ) : (
            <Text style={[styles.hint, { color: c.mutedForeground, flex: 1 }]}>
              Pick your area from the list. Guests see the area on the map, never your home.
              {masjidName ? ` Areas within 60 km of ${masjidName}, the masjid that vouched for you.` : ""}
            </Text>
          )}
        </View>
      </Field>

      <Field label="Street address (private)">
        <Input testID="input-address" value={address} onChangeText={setAddress} maxLength={250} textContentType="fullStreetAddress" />
      </Field>

      <Field label="Contact name">
        <Input testID="input-contact-name" value={contactName} onChangeText={setContactName} maxLength={80} textContentType="name" />
      </Field>
      <Field label="Phone or email">
        <Input
          testID="input-contact-value"
          value={contactValue}
          onChangeText={setContactValue}
          maxLength={120}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Field>

      <Field label="Household note (optional)">
        <Input testID="input-household" value={householdNote} onChangeText={setHouseholdNote} maxLength={300} />
      </Field>
      <Field label="House notes (optional)">
        <Input
          testID="input-rules"
          value={rulesNote}
          onChangeText={setRulesNote}
          maxLength={300}
          placeholder="Shoes off, stairs to second floor"
        />
      </Field>

      <Text style={[styles.small, { color: c.mutedForeground }]}>
        Address and contact are shown only to guests with a confirmed seat.
      </Text>
      {err ? (
        <Text accessibilityLiveRegion="polite" style={[styles.small, { color: c.destructive }]}>{err}</Text>
      ) : null}
      <Button
        testID="button-submit-table"
        label={create.isPending ? "Posting..." : "Post table"}
        disabled={create.isPending}
        onPress={() => void submit()}
      />
    </Panel>
  );
}

/* ───────────── Become a host ───────────── */

/** Not a host yet: what hosting is, the code box, and the way in for people with no masjid nearby. */
function BecomeHost() {
  const c = useColors();
  return (
    <>
      <View style={{ gap: 12 }}>
        <Eyebrow icon={<View style={[styles.sunDot, { backgroundColor: c.sun }]} />}>Host</Eyebrow>
        <Text accessibilityRole="header" style={[display(34), { color: c.foreground }]}>Set a place at your iftar table.</Text>
        <Text style={[styles.lede, { color: c.mutedForeground }]}>
          Most iftars have room for one more. Open a seat or two to someone who would otherwise break their fast alone.
        </Text>
      </View>
      <View style={{ gap: 16 }}>
        {HOW.map((h, i) => (
          <View key={h.title} style={styles.howRow}>
            <View style={[styles.iconBox, { backgroundColor: c.secondary }]}>
              <Feather name={h.icon} size={18} color={c.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.howTitle, { color: c.foreground }]}>
                <Text style={[styles.monoSmall, { color: c.mutedForeground }]}>0{i + 1}  </Text>
                {h.title}
              </Text>
              <Text style={[styles.body, { color: c.mutedForeground, marginTop: 2 }]}>{h.line}</Text>
            </View>
          </View>
        ))}
      </View>
      {/* The code box first: it stays put while the nearby list loads below it */}
      <RedeemForm />
      <NearbyMasjids />
      <NoMasjidRequest />
    </>
  );
}

function RedeemForm() {
  const c = useColors();
  const qc = useQueryClient();
  const redeem = useRedeemInviteCode();
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const ready = code.trim().length >= 4;

  const submit = () => {
    if (!ready || redeem.isPending) return;
    setErr("");
    redeem.mutate(
      { data: { code: code.trim() } },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          void qc.invalidateQueries({ queryKey: getGetHostStatusQueryKey() });
          void qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
          void qc.invalidateQueries({ queryKey: getListHostTablesQueryKey() });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setErr(errorText(e));
        },
      },
    );
  };

  return (
    <Panel style={{ gap: 14 }}>
      <View style={[styles.iconBox, { backgroundColor: c.secondary }]}>
        <Feather name="key" size={20} color={c.primary} />
      </View>
      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={[display(22, 1.2), { color: c.foreground }]}>I have a code from my masjid</Text>
        <Text style={[styles.body, { color: c.mutedForeground }]}>
          Ask your masjid for a single-use invite code. It&apos;s how guests know a real community stands behind your door.
        </Text>
      </View>
      <Field label="Masjid invite code">
        <Input
          testID="input-invite-code"
          value={code}
          onChangeText={setCode}
          maxLength={40}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={submit}
          mono
        />
      </Field>
      {err ? <Text accessibilityLiveRegion="polite" style={[styles.small, { color: c.destructive }]}>{err}</Text> : null}
      <Button
        testID="button-redeem"
        label={redeem.isPending ? "Checking..." : "Redeem code"}
        disabled={redeem.isPending || !ready}
        onPress={submit}
      />
    </Panel>
  );
}

/** No masjid nearby: ask the Open Seat team to vouch. Approval gives a single-use Open Seat code. */
function NoMasjidRequest() {
  const c = useColors();
  const qc = useQueryClient();
  const mine = useGetMyHostRequest({ query: { queryKey: getGetMyHostRequestQueryKey(), refetchInterval: 30_000 } });
  const createRequest = useCreateHostRequest();
  const redeem = useRedeemInviteCode();
  const req = mine.data?.request ?? null;
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<PlaceSuggestion | null>(null);
  const [placeText, setPlaceText] = useState("");
  const [masjid, setMasjid] = useState("");
  const [connection, setConnection] = useState("");
  const [err, setErr] = useState("");
  const [codeErr, setCodeErr] = useState("");

  const submit = async () => {
    setErr("");
    if (!place || placeText !== place.name) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setErr("Pick your area from the suggestions.");
      return;
    }
    if (connection.trim().length < 20) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setErr("Tell us a little more about how you are connected (at least 20 characters).");
      return;
    }
    try {
      const { city, country } = placeParts(place);
      await createRequest.mutateAsync({
        data: {
          placeName: place.name,
          city,
          country,
          latitude: place.lat,
          longitude: place.lng,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          nearestMasjid: masjid.trim() || null,
          connection: connection.trim(),
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await qc.invalidateQueries({ queryKey: getGetMyHostRequestQueryKey() });
      setOpen(false);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setErr(errorText(e));
    }
  };

  const redeemOpenCode = (code: string) => {
    setCodeErr("");
    redeem.mutate(
      { data: { code } },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          AccessibilityInfo.announceForAccessibility("You are a host now. Vouched for by the Open Seat team.");
          void qc.invalidateQueries({ queryKey: getGetHostStatusQueryKey() });
          void qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setCodeErr(`Could not use the code. ${errorText(e)}`);
        },
      },
    );
  };

  const busy = createRequest.isPending;

  return (
    <Panel style={{ gap: 14 }}>
      <View style={[styles.iconBox, { backgroundColor: c.secondary }]}>
        <Feather name="compass" size={20} color={c.primary} />
      </View>
      <Text accessibilityRole="header" style={[display(22, 1.2), { color: c.foreground }]}>No masjid near me</Text>

      {mine.isLoading ? (
        <ActivityIndicator color={c.primary} style={{ alignSelf: "flex-start" }} />
      ) : req?.status === "pending" ? (
        <View style={{ gap: 12 }} testID="host-request-pending">
          <View style={styles.inline}>
            <Feather name="clock" size={16} color={c.accent} />
            <Text style={[styles.strong, { color: c.foreground, flex: 1 }]}>Your request is with the Open Seat team</Text>
          </View>
          <Text style={[styles.body, { color: c.mutedForeground }]}>
            We read every request by hand. This page updates when we have answered.
          </Text>
          <View style={[styles.dl, { backgroundColor: "rgba(234,240,238,0.6)" }]}>
            <View style={styles.dlRow}>
              <Text style={[styles.small, { color: c.mutedForeground, width: 110 }]}>Area</Text>
              <Text style={[styles.small, { color: c.foreground, flex: 1 }]}>{req.placeName}, {req.city}</Text>
            </View>
            {req.nearestMasjid ? (
              <View style={styles.dlRow}>
                <Text style={[styles.small, { color: c.mutedForeground, width: 110 }]}>Nearest masjid</Text>
                <Text style={[styles.small, { color: c.foreground, flex: 1 }]}>{req.nearestMasjid}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : req?.status === "approved" && req.code && !req.codeUsed ? (
        <View style={{ gap: 12 }} testID="host-request-approved">
          <View style={styles.inline}>
            <Feather name="check-circle" size={16} color={c.accent} />
            <Text style={[styles.strong, { color: c.foreground, flex: 1 }]}>Approved. Your code is ready.</Text>
          </View>
          <Text
            selectable
            testID="text-open-seat-code"
            accessibilityLabel={`Your code: ${req.code.split("").join(" ")}`}
            style={[styles.codeBox, { backgroundColor: c.secondary, color: c.foreground }]}
          >
            {req.code}
          </Text>
          <Text style={[styles.small, { color: c.mutedForeground }]}>
            Guests will see your table as vouched for by the Open Seat team.
          </Text>
          {codeErr ? <Text accessibilityLiveRegion="polite" style={[styles.small, { color: c.destructive }]}>{codeErr}</Text> : null}
          <Button
            testID="button-use-open-code"
            label={redeem.isPending ? "Checking…" : "Use this code"}
            disabled={redeem.isPending}
            onPress={() => redeemOpenCode(req.code!)}
          />
        </View>
      ) : !open ? (
        <View style={{ gap: 14 }}>
          {req?.status === "declined" ? (
            <View style={[styles.declined, { backgroundColor: "rgba(177,42,36,0.1)" }]} testID="host-request-declined">
              <Text style={[styles.small, { color: c.destructive }]}>
                We couldn’t approve your last request{req.decisionNote ? `: ${req.decisionNote}` : "."} You can ask again with more detail.
              </Text>
            </View>
          ) : null}
          <Text style={[styles.body, { color: c.mutedForeground }]}>
            No masjid nearby, or yours isn’t on Open Seat yet? Tell us about yourself and the Open Seat team will vouch for you instead.
          </Text>
          <Button
            testID="button-open-host-request"
            variant="ghost"
            label="Ask the Open Seat team"
            onPress={() => {
              setErr("");
              setOpen(true);
            }}
          />
        </View>
      ) : (
        <View style={{ gap: 14 }} testID="form-host-request">
          <Field label="Your area">
            <PlaceField
              testID="input-host-request-area"
              value={placeText}
              placeholder="Neighbourhood or town"
              accessibilityLabel="Your area"
              onChange={setPlaceText}
              onPick={(p) => {
                setPlace(p);
                setPlaceText(p.name);
              }}
            />
            <Text style={[styles.hint, { color: c.mutedForeground, marginTop: 6 }]}>Area only. Never your street.</Text>
          </Field>
          <Field label="Nearest masjid you go to" optional>
            <Input value={masjid} onChangeText={setMasjid} maxLength={120} placeholder="We may ask them to join Open Seat" />
          </Field>
          <Field label="How are you connected to your community?">
            <Input
              testID="input-host-request-connection"
              value={connection}
              onChangeText={setConnection}
              maxLength={600}
              multiline
              placeholder="For example: I help run the student Islamic society, or I organise a Friday halaqa at home."
              style={{ minHeight: 112 }}
            />
          </Field>
          {err ? <Text accessibilityLiveRegion="polite" style={[styles.small, { color: c.destructive }]}>{err}</Text> : null}
          <Button
            testID="button-send-host-request"
            label={busy ? "Sending…" : "Send to the Open Seat team"}
            disabled={busy}
            onPress={() => void submit()}
          />
          <Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} />
          <View style={styles.inline}>
            <Feather name="shield" size={15} color={c.mutedForeground} />
            <Text style={[styles.small, { color: c.mutedForeground, flex: 1 }]}>Only the Open Seat team reads this.</Text>
          </View>
        </View>
      )}
    </Panel>
  );
}

/* ───────────── Form pieces ───────────── */

function Field({
  label,
  optional,
  children,
  style,
}: {
  label: string;
  optional?: boolean;
  children: React.ReactNode;
  style?: object;
}) {
  const c = useColors();
  return (
    <View style={style}>
      <Text style={[styles.label, { color: c.foreground, marginBottom: 8 }]}>
        {label}
        {optional ? <Text style={{ fontFamily: fonts.regular, color: c.mutedForeground }}> (optional)</Text> : null}
      </Text>
      {children}
    </View>
  );
}

function Input({ mono, multiline, style, ...rest }: TextInputProps & { mono?: boolean }) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={c.mutedForeground}
      multiline={multiline}
      textAlignVertical={multiline ? "top" : "center"}
      {...rest}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        rest.onBlur?.(e);
      }}
      style={[
        styles.input,
        { borderColor: focused ? c.primary : c.input, color: c.foreground, backgroundColor: c.card },
        mono && { fontFamily: fonts.mono, letterSpacing: 0.5 },
        multiline && { minHeight: 80, paddingTop: 13, paddingBottom: 13 },
        style,
      ]}
    />
  );
}

/**
 * A text field that suggests areas and cities while typing (never streets), like the web's
 * PlaceSuggest. Free text is still allowed: suggestions only help.
 */
function PlaceField({
  value,
  onChange,
  onPick,
  forHost = false,
  placeholder,
  maxLength,
  accessibilityLabel,
  testID,
}: {
  value: string;
  onChange: (text: string) => void;
  onPick: (place: PlaceSuggestion) => void;
  forHost?: boolean;
  placeholder?: string;
  maxLength?: number;
  accessibilityLabel: string;
  testID?: string;
}) {
  const c = useColors();
  const [items, setItems] = useState<PlaceSuggestion[]>([]);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const reveal = useContext(RevealContext);
  const wrapRef = useRef<ViewRef>(null);
  const justPicked = useRef(false);
  const seq = useRef(0);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const q = value.trim();
    if (justPicked.current) {
      justPicked.current = false;
      return;
    }
    if (q.length < 2) {
      seq.current++;
      setItems([]);
      setLoading(false);
      return;
    }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const list = await suggestPlaces({ q: q.slice(0, 80), ...(forHost ? { forHost: true } : {}) });
        if (mine === seq.current) setItems(list);
      } catch {
        if (mine === seq.current) setItems([]);
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [value, forHost]);

  useEffect(() => () => {
    if (blurTimer.current) clearTimeout(blurTimer.current);
  }, []);

  const pick = (p: PlaceSuggestion) => {
    void Haptics.selectionAsync();
    justPicked.current = true;
    seq.current++;
    setItems([]);
    setLoading(false);
    onPick(p);
  };

  const showList = focused && items.length > 0;

  // The list opens below the field, where the keyboard usually is: lift the field so the list shows
  useEffect(() => {
    if (showList && reveal && wrapRef.current) reveal(wrapRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showList]);

  return (
    <View ref={wrapRef}>
      <View>
        <Input
          testID={testID}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          maxLength={maxLength}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint="Suggestions appear below as you type"
          autoCorrect={false}
          onFocus={() => {
            if (blurTimer.current) clearTimeout(blurTimer.current);
            setFocused(true);
          }}
          onBlur={() => {
            blurTimer.current = setTimeout(() => setFocused(false), 150);
          }}
          style={{ paddingRight: 40 }}
        />
        {loading ? (
          <ActivityIndicator size="small" color={c.mutedForeground} style={styles.fieldSpinner} />
        ) : null}
      </View>
      {showList ? (
        <View
          style={[styles.suggestions, { backgroundColor: c.card, borderColor: c.border }]}
          testID={testID ? `${testID}-suggestions` : undefined}
        >
          {items.map((p, i) => (
            <Pressable
              key={`${p.name}-${p.lat}-${p.lng}`}
              onPress={() => pick(p)}
              accessibilityRole="button"
              accessibilityLabel={`${p.name}${p.context ? `, ${p.context}` : ""}`}
              style={({ pressed }) => [
                styles.suggestion,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                pressed && { backgroundColor: c.secondary },
              ]}
            >
              <Feather
                name={p.kind === "city" ? "home" : "map-pin"}
                size={15}
                color={p.kind === "city" ? c.mutedForeground : c.accent}
              />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={[styles.strongSmall, { color: c.foreground }]}>{p.name}</Text>
                {p.context ? (
                  <Text numberOfLines={1} style={[styles.tiny, { color: c.mutedForeground }]}>{p.context}</Text>
                ) : null}
              </View>
            </Pressable>
          ))}
          <Text
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.osm, { color: c.mutedForeground }]}
          >
            Areas and cities only · © OpenStreetMap contributors
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 20, gap: 20 },
  lede: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  strong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  strongSmall: { fontFamily: fonts.semibold, fontSize: 14 },
  small: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19 },
  tiny: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  hint: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  label: { fontFamily: fonts.semibold, fontSize: 14 },
  monoTiny: { fontFamily: fonts.mono, fontSize: 12 },
  monoSmall: { fontFamily: fonts.mono, fontSize: 13 },
  count: { fontFamily: fonts.mono, fontSize: 24 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconPill: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  postPill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 14, height: 38 },
  postPillText: { fontFamily: fonts.semibold, fontSize: 14 },
  groupHead: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: 0.2, marginLeft: 4 },
  tableGroup: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  tableRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  tableTile: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tableDetail: { paddingHorizontal: 14, paddingBottom: 12, gap: 10 },
  rowBetween: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  twoCol: { flexDirection: "row", gap: 12 },
  note: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  guest: { paddingVertical: 10 },
  guestName: { fontFamily: fonts.semibold, fontSize: 15 },
  arrived: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  arrivedText: { fontFamily: fonts.semibold, fontSize: 12 },
  smallBtn: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, justifyContent: "center" },
  smallBtnText: { fontFamily: fonts.semibold, fontSize: 13 },
  iconBox: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  sunDot: { width: 6, height: 6, borderRadius: 3 },
  howRow: { flexDirection: "row", gap: 14 },
  howTitle: { fontFamily: fonts.semibold, fontSize: 15 },
  typeRow: { flexDirection: "row", gap: 8 },
  typeCard: { flex: 1, minHeight: 72, borderRadius: 14, padding: 12, justifyContent: "space-between", gap: 8 },
  typeDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  typeText: { fontFamily: fonts.semibold, fontSize: 15 },
  dateChip: { minWidth: 76, minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, alignItems: "center", justifyContent: "center" },
  dateTop: { fontFamily: fonts.semibold, fontSize: 13 },
  dateBottom: { fontFamily: fonts.mono, fontSize: 12, marginTop: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepBtn: { width: 44, height: 48, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 48, fontFamily: fonts.regular, fontSize: 16 },
  fieldSpinner: { position: "absolute", right: 14, top: 14 },
  suggestions: { marginTop: 6, borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 48 },
  osm: { fontFamily: fonts.regular, fontSize: 10, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 8 },
  dl: { borderRadius: 12, padding: 14, gap: 6 },
  dlRow: { flexDirection: "row", gap: 12 },
  codeBox: { fontFamily: fonts.mono, fontSize: 20, letterSpacing: 2, textAlign: "center", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, overflow: "hidden" },
  declined: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
});
