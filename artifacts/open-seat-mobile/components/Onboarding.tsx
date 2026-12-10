import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useQueryClient } from "@tanstack/react-query";
import { getGetCurrentUserQueryKey, useCompleteOnboarding, type User } from "@workspace/api-client-react";
import { Button, Panel } from "@/components/ui";
import { fonts } from "@/constants/fonts";
import { useColors } from "@/hooks/useColors";
import { errorText } from "@/lib/money";

/** First sign-in: the same three questions as the website, nothing more. */
export function Onboarding({ user }: { user: User }) {
  const c = useColors();
  const qc = useQueryClient();
  const onboard = useCompleteOnboarding();
  const [firstName, setFirstName] = useState(user.firstName ?? "");
  const [gender, setGender] = useState<"brother" | "sister" | "">("");
  const [adult, setAdult] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (user.firstName && !firstName) setFirstName(user.firstName);
  }, [user.firstName]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => {
    setErr("");
    if (!firstName.trim() || !gender || !adult) {
      setErr("Please fill in every field.");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    onboard.mutate(
      { data: { firstName: firstName.trim(), gender, isAdult: adult } },
      {
        onSuccess: (s) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          qc.setQueryData(getGetCurrentUserQueryKey(), s);
          void qc.invalidateQueries();
        },
        onError: (e) => setErr(errorText(e)),
      },
    );
  };

  return (
    <Panel style={{ gap: 18 }} testID="panel-onboarding">
      <View style={{ gap: 6 }}>
        <Text style={[styles.label, { color: c.foreground }]}>First name</Text>
        <TextInput
          testID="input-first-name"
          value={firstName}
          onChangeText={setFirstName}
          maxLength={60}
          autoComplete="given-name"
          textContentType="givenName"
          style={[styles.input, { borderColor: c.input, color: c.foreground, backgroundColor: c.card }]}
        />
      </View>

      <View style={{ gap: 8 }}>
        <Text style={[styles.label, { color: c.foreground }]}>I am a</Text>
        <View style={styles.two} accessibilityRole="radiogroup">
          {(["brother", "sister"] as const).map((g) => {
            const on = gender === g;
            return (
              <Pressable
                key={g}
                testID={`radio-${g}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setGender(g);
                }}
                style={[styles.choice, on ? { backgroundColor: c.primary, borderColor: c.primary } : { borderColor: c.input, backgroundColor: c.card }]}
              >
                <Text style={[styles.choiceText, { color: on ? c.primaryForeground : c.foreground }]}>
                  {g === "brother" ? "Brother" : "Sister"}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.hint, { color: c.mutedForeground }]}>Used only to show you tables you’re welcome at.</Text>
      </View>

      <Pressable
        testID="checkbox-adult"
        accessibilityRole="checkbox"
        accessibilityState={{ checked: adult }}
        onPress={() => {
          void Haptics.selectionAsync();
          setAdult((a) => !a);
        }}
        style={styles.check}
      >
        <View style={[styles.box, adult ? { backgroundColor: c.primary, borderColor: c.primary } : { borderColor: c.input }]}>
          {adult ? <Feather name="check" size={14} color={c.primaryForeground} /> : null}
        </View>
        <Text style={[styles.body, { color: c.foreground }]}>I am 18 or older.</Text>
      </Pressable>

      {err ? <Text style={[styles.body, { color: c.destructive }]}>{err}</Text> : null}
      <Button testID="button-onboard" label={onboard.isPending ? "Saving…" : "Continue"} disabled={onboard.isPending} onPress={submit} />
    </Panel>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: fonts.semibold, fontSize: 14 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  hint: { fontFamily: fonts.regular, fontSize: 12 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 48, fontFamily: fonts.regular, fontSize: 16 },
  two: { flexDirection: "row", gap: 8 },
  choice: { flex: 1, height: 48, borderWidth: 1, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  choiceText: { fontFamily: fonts.semibold, fontSize: 15 },
  check: { flexDirection: "row", alignItems: "center", gap: 12 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
