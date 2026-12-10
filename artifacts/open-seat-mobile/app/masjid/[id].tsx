import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelNightGift,
  confirmNightServed,
  createNightGift,
  getGetMasjidCalendarQueryKey,
  getListIftarCalendarsQueryKey,
  getListMyNightGiftsQueryKey,
  getNightGift,
  testPayNightGift,
  useGetMasjidCalendar,
  useListMyNightGifts,
  type IftarNight,
  type MasjidCalendar,
  type NightGift,
} from "@workspace/api-client-react";
import { Button, Eyebrow, Panel, SUN_INK } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";
import { closeInAppBrowser, openInApp } from "@/lib/browser";
import { errorText, formatMoney } from "@/lib/money";
import { siteUrl } from "@/lib/site";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const asDate = (d: string) => new Date(`${d}T12:00:00Z`);
const longDate = (d: string) =>
  asDate(d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDate = (d: string) =>
  asDate(d).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * A masjid's Ramadan calendar, as on the web: each night is open, partly covered or sponsored,
 * from confirmed payments only. Take a whole night or a share and pay through PayGood.
 */
export default function MasjidCalendarScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { user } = useSession();
  const cal = useGetMasjidCalendar(id, {
    query: { queryKey: getGetMasjidCalendarQueryKey(id), refetchInterval: 20_000 },
  });
  const mine = useListMyNightGifts({ query: { enabled: !!user, queryKey: getListMyNightGiftsQueryKey() } });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const detailY = useRef(0);

  const data = cal.data;
  const nights = data?.nights ?? [];
  const upcoming = nights.filter((n) => n.date >= (data?.today ?? ""));
  const selected =
    nights.find((n) => n.id === selectedId) ??
    upcoming.find((n) => n.status === "open" || n.status === "partly") ??
    upcoming[0] ??
    nights[0] ??
    null;
  const sponsored = upcoming.filter((n) => n.status === "sponsored" || n.status === "served").length;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: getGetMasjidCalendarQueryKey(id) });
    void qc.invalidateQueries({ queryKey: getListMyNightGiftsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListIftarCalendarsQueryKey() });
  };

  // Lay the nights out on a week grid
  const cells = useMemo(() => {
    if (!nights.length) return [] as (IftarNight | null)[];
    const lead = asDate(nights[0]!.date).getUTCDay();
    const out: (IftarNight | null)[] = [...Array<null>(lead).fill(null), ...nights];
    while (out.length % 7) out.push(null);
    return out;
  }, [nights]);

  const pick = (n: IftarNight) => {
    void Haptics.selectionAsync();
    setSelectedId(n.id);
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, detailY.current - 12), animated: true }), 60);
  };

  const share = () => {
    if (!data) return;
    void Share.share({
      message: `${data.masjid.name}: ${upcoming.length - sponsored} iftar nights still need a sponsor. ${siteUrl(`/masjids/${data.masjid.id}`)}`,
    });
  };

  if (cal.isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  if (cal.isError || !data) {
    return (
      <View style={[styles.center, { backgroundColor: c.background, padding: 20 }]}>
        <Panel style={{ alignSelf: "stretch", gap: 12 }}>
          <Text style={[display(24), { color: c.foreground }]}>Calendar not found</Text>
          <Text style={[styles.body, { color: c.mutedForeground }]}>
            {cal.error ? errorText(cal.error) : "This masjid has no calendar yet."}
          </Text>
          <Button variant="ghost" label="Back to Give" onPress={() => router.back()} />
        </Panel>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: "Ramadan calendar" }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        ref={scrollRef}
        style={{ backgroundColor: c.background }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={<RefreshControl refreshing={cal.isRefetching} onRefresh={() => { void cal.refetch(); }} tintColor={c.primary} />}
      >
        <View style={{ gap: 8 }}>
          <Eyebrow>{`Ramadan calendar · ${data.masjid.city}, ${data.masjid.country}`}</Eyebrow>
          <Text style={[display(32), { color: c.foreground }]}>{data.masjid.name}</Text>
          <Text style={[styles.lede, { color: c.mutedForeground }]}>
            Take a whole iftar night, or contribute a share. A night shows as sponsored only once payment is confirmed.
          </Text>
        </View>

        {!nights.length ? (
          <Panel>
            <Text style={[styles.body, { color: c.mutedForeground }]}>This masjid hasn’t listed its iftar nights yet.</Text>
          </Panel>
        ) : (
          <Panel style={{ gap: 14, padding: 16 }}>
            <View style={styles.between}>
              <Text style={[styles.body, { color: c.foreground, flex: 1 }]}>
                <Text style={[display(24), { color: c.foreground }]}>{sponsored}</Text> of {upcoming.length} upcoming nights sponsored
              </Text>
              <Pressable
                onPress={share}
                accessibilityRole="button"
                accessibilityLabel="Share this calendar"
                style={({ pressed }) => [styles.chip, { borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
              >
                <Feather name="share" size={13} color={c.foreground} />
                <Text style={[styles.chipText, { color: c.foreground }]}>Share</Text>
              </Pressable>
            </View>

            <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Legend swatch={{ borderStyle: "dashed", borderWidth: 1, borderColor: c.sun }} label="Open" />
              <Legend swatch={{ backgroundColor: "rgba(243,171,63,0.4)" }} label="Partly covered" />
              <Legend swatch={{ backgroundColor: c.primary }} label="Sponsored" />
              <View style={styles.legendItem}>
                <Feather name="check" size={12} color={c.mutedForeground} />
                <Text style={[styles.legendText, { color: c.mutedForeground }]}>Served</Text>
              </View>
            </View>

            <View style={styles.grid}>
              {WEEKDAYS.map((w) => (
                <Text key={w} style={[styles.weekday, { color: c.mutedForeground }]}>{w}</Text>
              ))}
              {cells.map((n, i) =>
                n ? (
                  <NightCell key={n.id} night={n} today={data.today} selected={selected?.id === n.id} onPress={() => pick(n)} />
                ) : (
                  <View key={`b${i}`} style={styles.cellWrap} />
                ),
              )}
            </View>
          </Panel>
        )}

        <View onLayout={(e) => { detailY.current = e.nativeEvent.layout.y; }} style={{ gap: 12 }}>
          {selected ? (
            <NightPanel
              key={selected.id}
              night={selected}
              data={data}
              signedIn={!!user}
              myGifts={mine.data ?? []}
              onChanged={refresh}
            />
          ) : null}
          <Text style={[styles.fine, { color: c.mutedForeground }]}>
            Gifts here are sadaqah, not zakat. They go towards this masjid’s community iftar on the chosen night. The masjid confirms afterwards that the iftar was served.
          </Text>
        </View>
      </ScrollView>
    </>
  );
}

function Legend({ swatch, label }: { swatch: object; label: string }) {
  const c = useColors();
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, swatch]} />
      <Text style={[styles.legendText, { color: c.mutedForeground }]}>{label}</Text>
    </View>
  );
}

function NightCell({ night: n, today, selected, onPress }: { night: IftarNight; today: string; selected: boolean; onPress: () => void }) {
  const c = useColors();
  const past = n.date < today;
  const pct = Math.min(100, Math.round((n.paidMinor / n.costMinor) * 100));
  const taken = n.status === "sponsored" || n.status === "served";
  const d = asDate(n.date);
  const label = `${longDate(n.date)}: ${n.status === "open" ? "open" : n.status === "partly" ? `${pct}% covered` : n.status}`;
  return (
    <View style={styles.cellWrap}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        style={({ pressed }) => [
          styles.cell,
          taken
            ? { backgroundColor: c.primary, borderColor: c.primary }
            : n.status === "partly"
              ? { backgroundColor: c.card, borderColor: "rgba(243,171,63,0.6)" }
              : { backgroundColor: c.card, borderColor: "rgba(243,171,63,0.7)", borderStyle: "dashed" },
          past && !taken && { opacity: 0.4 },
          selected && { borderWidth: 2, borderColor: c.sun },
          pressed && { transform: [{ scale: 0.95 }] },
        ]}
      >
        {n.status === "partly" ? (
          <View style={[styles.fill, { height: `${pct}%` }]} />
        ) : null}
        <Text style={[styles.cellDay, { color: taken ? c.primaryForeground : c.foreground }]}>{d.getUTCDate()}</Text>
        {n.status === "served" ? (
          <Feather name="check" size={11} color={c.primaryForeground} />
        ) : taken ? (
          <MaterialCommunityIcons name="moon-waning-crescent" size={11} color={c.sun} />
        ) : (
          <Text style={[styles.cellSub, { color: c.mutedForeground }]}>
            {n.status === "partly" ? `${pct}%` : d.toLocaleDateString(undefined, { month: "short", timeZone: "UTC" })}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

function NightPanel({
  night,
  data,
  signedIn,
  myGifts,
  onChanged,
}: {
  night: IftarNight;
  data: MasjidCalendar;
  signedIn: boolean;
  myGifts: NightGift[];
  onChanged: () => void;
}) {
  const c = useColors();
  const canWhole = night.paidMinor + night.heldMinor === 0;
  const [whole, setWhole] = useState(canWhole);
  const [amount, setAmount] = useState<number>(Math.min(5000, night.remainingMinor));
  const [custom, setCustom] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [giftId, setGiftId] = useState<string | null>(null);
  const existing = myGifts.find((g) => g.nightId === night.id && g.status === "pending_payment");
  const activeId = giftId ?? existing?.id ?? null;
  // Keep following a resumed checkout after it is paid, so the thank-you shows
  useEffect(() => {
    if (!giftId && existing) setGiftId(existing.id);
  }, [existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const gift = useQuery({
    queryKey: ["night-gift", activeId],
    queryFn: () => getNightGift(activeId!),
    enabled: !!activeId,
    refetchInterval: (q) => (q.state.data?.status === "pending_payment" ? 4000 : false),
  });
  const g = gift.data;
  const status = g?.status;
  useEffect(() => {
    if (!status || status === "pending_payment") return;
    onChanged();
    // Paid (or failed) while PayGood's page is still up: close it and show the result here
    closeInAppBrowser();
    if (status === "paid") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const past = night.date < data.today;
  const open = !past && night.status !== "served" && night.remainingMinor > 0;
  const pct = Math.min(100, Math.round((night.paidMinor / night.costMinor) * 100));
  const chips = [2500, 5000, 10000].filter((a) => a < night.remainingMinor);
  const shareAmount = custom ? Math.round(Number(custom) * 100) : amount;
  const giveWhole = whole && canWhole;
  const giveAmount = giveWhole ? night.costMinor : shareAmount || 0;
  const taken = night.status === "sponsored" || night.status === "served";

  const openCheckout = async (url: string) => {
    await openInApp(url);
    // Back from PayGood: check straight away instead of waiting for the next poll
    void gift.refetch();
    onChanged();
  };

  const give = async () => {
    setBusy(true);
    setErr(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const made = await createNightGift(
        night.id,
        giveWhole
          ? { wholeNight: true, displayName: name.trim() || null }
          : { amountMinor: shareAmount, displayName: name.trim() || null },
      );
      setGiftId(made.id);
      onChanged();
      if (made.checkoutUrl) await openCheckout(made.checkoutUrl);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await gift.refetch();
      onChanged();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel style={{ gap: 16 }} testID="panel-night">
      <View style={{ gap: 4 }}>
        <Eyebrow color="#B9741A">{night.date === data.today ? "Tonight" : past ? "Past night" : "Iftar night"}</Eyebrow>
        <Text style={[display(26), { color: c.foreground }]}>{longDate(night.date)}</Text>
        <Text style={[styles.body, { color: c.mutedForeground }]}>
          One iftar costs <Text style={styles.mono}>{formatMoney(night.costMinor, night.currency)}</Text>
          {night.mealsPlanned ? ` and feeds about ${night.mealsPlanned} people` : ""}.
        </Text>
      </View>

      <View style={{ gap: 6 }}>
        <View style={styles.between}>
          <Text style={[styles.body, { color: c.foreground }]}>
            <Text style={styles.mono}>{formatMoney(night.paidMinor, night.currency)}</Text> covered
          </Text>
          <Text style={[styles.small, { color: c.mutedForeground }]}>
            {taken ? "Fully sponsored" : `${formatMoney(night.costMinor - night.paidMinor, night.currency)} to go`}
          </Text>
        </View>
        <View style={[styles.bar, { backgroundColor: c.secondary }]}>
          <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: c.sun }]} />
        </View>
        {night.heldMinor > 0 ? (
          <Text style={[styles.fine, { color: c.mutedForeground }]}>
            {formatMoney(night.heldMinor, night.currency)} is at checkout right now and is held for up to 30 minutes.
          </Text>
        ) : null}
      </View>

      {night.sponsors.length > 0 ? (
        <View style={[styles.sponsors, { backgroundColor: c.secondary }]}>
          {night.sponsors.map((s, i) => (
            <View key={i} style={styles.between}>
              <Text numberOfLines={1} style={[styles.body, { color: c.foreground, flex: 1 }]}>
                {s.name ?? "Anonymous"}
                {s.wholeNight ? " · whole night" : ""}
              </Text>
              <Text style={[styles.mono, { color: c.mutedForeground }]}>{formatMoney(s.amountMinor, night.currency)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {night.status === "served" ? (
        <View style={[styles.note, { backgroundColor: "rgba(6,82,92,0.08)" }]}>
          <Feather name="check" size={16} color={c.primary} />
          <Text style={[styles.body, { color: c.primary, flex: 1 }]}>The masjid confirmed this iftar was served.</Text>
        </View>
      ) : null}

      {night.seatsLeft != null && night.tableId && !past ? (
        <Pressable
          onPress={() => router.push(`/table/${night.tableId}`)}
          accessibilityRole="link"
          style={({ pressed }) => [styles.seatLink, { borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}
        >
          <Feather name="users" size={16} color={c.accent} />
          <Text style={[styles.body, { color: c.foreground, flex: 1 }]}>
            {night.seatsLeft} open seat{night.seatsLeft === 1 ? "" : "s"} at this iftar
          </Text>
          <Text style={[styles.small, { color: c.primary, fontFamily: fonts.semibold }]}>Get a seat</Text>
        </Pressable>
      ) : null}

      {g && g.status === "pending_payment" ? (
        <View style={[styles.pending, { borderColor: "rgba(243,171,63,0.5)", backgroundColor: "#FDF3E3" }]} testID="panel-gift-pending">
          <View style={[styles.between, { gap: 8 }]}>
            <View style={styles.inline}>
              <ActivityIndicator size="small" color="#B9741A" />
              <Text style={[styles.body, { color: c.foreground, fontFamily: fonts.semibold }]}>Waiting for your payment</Text>
            </View>
            {g.isTest ? <TestLabel /> : null}
          </View>
          <Text style={[styles.body, { color: c.mutedForeground }]}>
            {formatMoney(g.amountMinor, g.currency)} for {g.wholeNight ? "the whole night" : "a share of the night"}. This updates by itself once PayGood confirms it.
          </Text>
          {g.checkoutUrl ? (
            <Button variant="sun" label="Open PayGood checkout" disabled={busy} onPress={() => void openCheckout(g.checkoutUrl!)}
              icon={<Feather name="external-link" size={16} color={SUN_INK} />} />
          ) : null}
          {g.paymentProvider === "mock" ? (
            <>
              <Button variant="sun" label="Test payment succeeds" disabled={busy}
                onPress={() => void act(() => testPayNightGift(g.id, { outcome: "succeed" }))} />
              <Button variant="ghost" label="Test payment declines" disabled={busy}
                onPress={() => void act(() => testPayNightGift(g.id, { outcome: "fail" }))} />
            </>
          ) : null}
          {g.paymentProvider === "paygood" && g.isTest && data.canManage ? (
            <Button variant="ghost" label="Simulate paid (signed test webhook)" disabled={busy}
              onPress={() => void act(() => testPayNightGift(g.id, { outcome: "succeed" }))} />
          ) : null}
          <Pressable
            disabled={busy}
            onPress={() => void act(async () => { await cancelNightGift(g.id); setGiftId(null); })}
            style={styles.cancel}
            accessibilityRole="button"
          >
            <Feather name="x" size={15} color={c.mutedForeground} />
            <Text style={[styles.small, { color: c.mutedForeground }]}>Cancel</Text>
          </Pressable>
        </View>
      ) : g && g.status === "paid" ? (
        <View style={[styles.paid, { backgroundColor: c.primary }]} testID="panel-gift-paid">
          <View style={styles.inline}>
            <MaterialCommunityIcons name="moon-waning-crescent" size={20} color={c.sun} />
            <Text style={[display(21), { color: c.primaryForeground }]}>
              {g.wholeNight ? "This night is sponsored." : "Your share is in."}
            </Text>
          </View>
          <Text style={[styles.body, { color: c.primaryForeground, opacity: 0.85 }]}>
            Thank you{g.displayName ? `, ${g.displayName}` : ""}. {formatMoney(g.amountMinor, g.currency)} confirmed for {shortDate(g.date)}. Receipt {g.receiptNumber}
            {g.isTest ? " · test payment" : ""}.
          </Text>
        </View>
      ) : g && (g.status === "failed" || g.status === "expired") ? (
        <View style={[styles.note, { backgroundColor: "rgba(177,42,36,0.08)" }]}>
          <Text style={[styles.body, { color: c.destructive, flex: 1 }]}>
            That payment didn’t go through, so nothing was added to this night. You can try again below.
          </Text>
        </View>
      ) : null}

      {open && (!g || g.status === "failed" || g.status === "expired") ? (
        !signedIn ? (
          <Button label="Sign in to sponsor this night" onPress={() => router.push("/(tabs)/account")} />
        ) : (
          <View style={{ gap: 12 }}>
            <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel="How much of the night">
              <Option
                selected={giveWhole}
                disabled={!canWhole}
                icon="silverware-fork-knife"
                title="Whole night"
                sub={canWhole ? formatMoney(night.costMinor, night.currency) : "Already partly covered"}
                onPress={() => setWhole(true)}
              />
              <Option
                selected={!giveWhole}
                icon="account-group-outline"
                title="Contribute a share"
                sub={`Up to ${formatMoney(night.remainingMinor, night.currency)}`}
                onPress={() => setWhole(false)}
              />
            </View>

            {!giveWhole ? (
              <View style={styles.amounts}>
                {[...chips, night.remainingMinor].map((a) => {
                  const on = !custom && amount === a;
                  return (
                    <Pressable
                      key={a}
                      onPress={() => { void Haptics.selectionAsync(); setAmount(a); setCustom(""); }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      style={[styles.amount, on ? { backgroundColor: c.primary, borderColor: c.primary } : { backgroundColor: c.card, borderColor: c.border }]}
                    >
                      <Text style={[styles.amountText, { color: on ? c.primaryForeground : c.foreground }]}>
                        {a === night.remainingMinor ? `The rest · ${formatMoney(a, night.currency)}` : formatMoney(a, night.currency)}
                      </Text>
                    </Pressable>
                  );
                })}
                <TextInput
                  value={custom}
                  onChangeText={(t) => setCustom(t.replace(/[^\d.]/g, ""))}
                  placeholder="Other"
                  placeholderTextColor={c.mutedForeground}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Other amount"
                  style={[styles.amount, styles.other, { borderColor: custom ? c.primary : c.border, color: c.foreground }]}
                />
              </View>
            ) : null}

            <View style={{ gap: 6 }}>
              <Text style={[styles.label, { color: c.foreground }]}>Show on the calendar as</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                maxLength={60}
                placeholder="Leave empty to give anonymously"
                placeholderTextColor={c.mutedForeground}
                style={[styles.input, { borderColor: c.input, color: c.foreground, backgroundColor: c.card }]}
              />
            </View>

            {err ? <Text style={[styles.small, { color: c.destructive }]}>{err}</Text> : null}

            <Button
              variant="sun"
              testID="button-sponsor"
              disabled={busy || (!giveWhole && !(shareAmount > 0))}
              label={busy ? "Starting checkout…" : `Give ${formatMoney(giveAmount, night.currency)} ${data.paymentMode === "paygood" ? "with PayGood" : "in test checkout"}`}
              onPress={() => void give()}
            />
            {data.isTest ? (
              <View style={styles.inline}>
                <TestLabel />
                <Text style={[styles.fine, { color: c.mutedForeground }]}>Sandbox: no real money moves.</Text>
              </View>
            ) : null}
          </View>
        )
      ) : null}

      {!open && !g && night.status === "sponsored" ? (
        <Text style={[styles.body, { color: c.mutedForeground }]}>This night is covered. Pick another night that is still open.</Text>
      ) : null}

      {err && !(open && (!g || g.status === "failed" || g.status === "expired")) ? (
        <Text style={[styles.small, { color: c.destructive }]}>{err}</Text>
      ) : null}

      {data.canManage && !night.servedAt && night.date <= data.today ? (
        <Button variant="ghost" label="Masjid: confirm this iftar was served" disabled={busy}
          onPress={() => void act(() => confirmNightServed(night.id))} />
      ) : null}
    </Panel>
  );
}

function Option({
  selected,
  disabled,
  icon,
  title,
  sub,
  onPress,
}: {
  selected: boolean;
  disabled?: boolean;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  title: string;
  sub: string;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <Pressable
      disabled={disabled}
      onPress={() => { void Haptics.selectionAsync(); onPress(); }}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      style={[
        styles.option,
        selected
          ? { borderColor: c.primary, borderWidth: 2, backgroundColor: "rgba(6,82,92,0.05)" }
          : { borderColor: c.border, borderWidth: 1, backgroundColor: c.card },
        disabled && { opacity: 0.4 },
      ]}
    >
      <View style={styles.inline}>
        <MaterialCommunityIcons name={icon} size={16} color="#B9741A" />
        <Text style={[styles.optionTitle, { color: c.foreground }]}>{title}</Text>
      </View>
      <Text style={[styles.small, { color: c.mutedForeground }]}>{sub}</Text>
    </Pressable>
  );
}

function TestLabel() {
  return (
    <View style={styles.testLabel}>
      <Text style={styles.testLabelText}>TEST</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 20, gap: 20 },
  lede: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: fonts.medium, fontSize: 13 },
  fine: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, flexShrink: 1 },
  mono: { fontFamily: fonts.mono, fontSize: 14 },
  label: { fontFamily: fonts.semibold, fontSize: 14 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontFamily: fonts.semibold, fontSize: 12 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendText: { fontFamily: fonts.regular, fontSize: 11 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  weekday: { width: `${100 / 7}%`, textAlign: "center", fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 0.6, marginBottom: 6 },
  cellWrap: { width: `${100 / 7}%`, aspectRatio: 1, padding: 2.5 },
  cell: { flex: 1, borderWidth: 1, borderRadius: 11, alignItems: "center", justifyContent: "center", overflow: "hidden", gap: 1 },
  fill: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "rgba(243,171,63,0.35)" },
  cellDay: { ...display(17, 1) },
  cellSub: { fontFamily: fonts.medium, fontSize: 10, letterSpacing: 0.4 },
  bar: { height: 8, borderRadius: 999, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 999 },
  sponsors: { borderRadius: 16, padding: 12, gap: 6 },
  note: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  seatLink: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 12 },
  pending: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  paid: { borderRadius: 16, padding: 16, gap: 6 },
  cancel: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "center", padding: 6 },
  options: { flexDirection: "row", gap: 8 },
  option: { flex: 1, borderRadius: 16, padding: 12, gap: 4 },
  optionTitle: { fontFamily: fonts.semibold, fontSize: 14, flexShrink: 1 },
  amounts: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  amount: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  amountText: { fontFamily: fonts.mono, fontSize: 13 },
  other: { width: 88, fontFamily: fonts.mono, fontSize: 13, paddingVertical: 7 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 48, fontFamily: fonts.regular, fontSize: 16 },
  testLabel: { backgroundColor: "#FDF3E3", borderColor: "#F3AB3F", borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  testLabelText: { fontFamily: fonts.mono, fontSize: 10, color: "#72471D", letterSpacing: 0.8 },
});
