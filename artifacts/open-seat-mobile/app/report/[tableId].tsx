import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCreateReport } from "@workspace/api-client-react";
import { Button } from "@/components/ui";
import { display, fonts } from "@/constants/fonts";
import { useColors } from "@/hooks/useColors";
import { errorText } from "@/lib/money";

// Same reasons, in the same order, as the website
const REASONS = ["Safety concern", "Mixing policy concern", "Host unresponsive", "Inaccurate table details"];

/** Report a safety issue about a table: a native sheet over the table page. */
export default function ReportSheet() {
  const { tableId } = useLocalSearchParams<{ tableId: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState(REASONS[0]!);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const report = useCreateReport();

  const submit = () => {
    setErr(null);
    report.mutate(
      { data: { tableId, reason, note: note.trim() || undefined } },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setSent(true);
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setErr(errorText(e));
        },
      },
    );
  };

  if (sent) {
    return (
      <View style={[styles.done, { backgroundColor: c.background, paddingBottom: insets.bottom + 24 }]}>
        <Animated.View entering={FadeIn.duration(260)} style={[styles.doneIcon, { backgroundColor: c.primary }]}>
          <Feather name="shield" size={30} color={c.primaryForeground} />
        </Animated.View>
        <Animated.View entering={FadeIn.delay(150)} style={{ alignItems: "center", gap: 8 }}>
          <Text style={[display(26), { color: c.foreground, textAlign: "center" }]}>Report submitted</Text>
          <Text style={[styles.body, { color: c.mutedForeground, textAlign: "center" }]}>
            The masjid and Open Seat team have been notified. Thank you for looking out for the community.
          </Text>
        </Animated.View>
        <Button label="Done" onPress={() => router.back()} style={{ alignSelf: "stretch" }} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.body, { color: c.mutedForeground }]}>
        Tell us what’s wrong with this table. The masjid that vouched for the host and the Open Seat team both see it.
      </Text>

      <View style={styles.reasons} accessibilityRole="radiogroup" accessibilityLabel="Reason">
        {REASONS.map((r) => {
          const on = reason === r;
          return (
            <Pressable
              key={r}
              testID={`reason-${r.toLowerCase().replace(/\s+/g, "-")}`}
              onPress={() => {
                void Haptics.selectionAsync();
                setReason(r);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={({ pressed }) => [
                styles.reason,
                on ? { backgroundColor: c.destructive, borderColor: c.destructive } : { backgroundColor: c.card, borderColor: c.border },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={[styles.reasonText, { color: on ? c.destructiveForeground : c.foreground }]}>{r}</Text>
            </Pressable>
          );
        })}
      </View>

      <TextInput
        testID="input-report-note"
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
        placeholder="Optional details for the masjid and Open Seat team"
        placeholderTextColor={c.mutedForeground}
        style={[styles.note, { borderColor: c.input, backgroundColor: c.card, color: c.foreground }]}
      />
      <Text style={[styles.count, { color: c.mutedForeground }]}>{note.length}/500</Text>

      {err ? <Text style={[styles.body, { color: c.destructive }]}>{err}</Text> : null}

      <Button
        testID="button-submit-report"
        label={report.isPending ? "Submitting…" : "Submit report"}
        disabled={report.isPending}
        onPress={submit}
      />
      <Text style={[styles.fine, { color: c.mutedForeground }]}>
        In an emergency, call your local emergency number first.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  fine: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, textAlign: "center" },
  reasons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reason: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  reasonText: { fontFamily: fonts.semibold, fontSize: 14 },
  note: { borderWidth: 1, borderRadius: 12, minHeight: 110, padding: 14, fontFamily: fonts.regular, fontSize: 16, textAlignVertical: "top" },
  count: { fontFamily: fonts.mono, fontSize: 11, textAlign: "right", marginTop: -10 },
  done: { flex: 1, padding: 24, alignItems: "center", justifyContent: "center", gap: 20 },
  doneIcon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
});
