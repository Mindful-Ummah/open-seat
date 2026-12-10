import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Button, Panel } from "@/components/ui";
import { fonts } from "@/constants/fonts";
import { useSession } from "@/context/SessionContext";
import { useColors } from "@/hooks/useColors";

type Mode = "login" | "register";

/**
 * Email + password sign-in and sign-up, with Replit sign-in beneath when the server offers it.
 * A new account goes on to the "A few details" step (brother/sister, 18+) the account screen shows.
 */
export function SignInForm() {
  const c = useColors();
  const { loginWithPassword, register, replitSignInAvailable, loginWithReplit } = useSession();
  const [mode, setMode] = useState<Mode>("login");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<"form" | "replit" | null>(null);
  const [err, setErr] = useState("");

  const lastRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const isRegister = mode === "register";

  const switchMode = (next: Mode) => {
    void Haptics.selectionAsync();
    setMode(next);
    setErr("");
  };

  const submit = async () => {
    setErr("");
    if (isRegister && !firstName.trim()) return setErr("Please enter your first name.");
    if (!email.trim()) return setErr("Please enter your email address.");
    if (isRegister && password.length < 8) return setErr("Use a password of at least 8 characters.");
    if (!password) return setErr("Please enter your password.");
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setBusy("form");
    try {
      if (isRegister) await register({ firstName, lastName, email, password });
      else await loginWithPassword(email, password);
      setPassword("");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setErr(e instanceof Error ? e.message : "Could not sign in. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const signInWithReplit = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setErr("");
    setBusy("replit");
    try {
      const ok = await loginWithReplit();
      if (ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not sign in with Replit.");
    } finally {
      setBusy(null);
    }
  };

  const inputStyle = [styles.input, { borderColor: c.input, color: c.foreground, backgroundColor: c.card }];

  return (
    <Panel style={{ gap: 16 }}>
      <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: c.secondary }]}>
        {(["login", "register"] as const).map((m) => {
          const on = mode === m;
          return (
            <Pressable
              key={m}
              testID={`tab-${m}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => switchMode(m)}
              style={[styles.tab, on && { backgroundColor: c.card }]}
            >
              <Text style={[styles.tabText, { color: on ? c.foreground : c.mutedForeground }]}>
                {m === "login" ? "Log in" : "Create account"}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isRegister ? (
        <View style={styles.row}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[styles.label, { color: c.foreground }]}>First name</Text>
            <TextInput
              testID="input-signup-first-name"
              value={firstName}
              onChangeText={setFirstName}
              maxLength={60}
              autoComplete="given-name"
              textContentType="givenName"
              returnKeyType="next"
              onSubmitEditing={() => lastRef.current?.focus()}
              style={inputStyle}
            />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[styles.label, { color: c.foreground }]}>
              Last name <Text style={{ fontFamily: fonts.regular, color: c.mutedForeground }}>(optional)</Text>
            </Text>
            <TextInput
              ref={lastRef}
              testID="input-signup-last-name"
              value={lastName}
              onChangeText={setLastName}
              maxLength={60}
              autoComplete="family-name"
              textContentType="familyName"
              returnKeyType="next"
              onSubmitEditing={() => emailRef.current?.focus()}
              style={inputStyle}
            />
          </View>
        </View>
      ) : null}

      <View style={{ gap: 6 }}>
        <Text style={[styles.label, { color: c.foreground }]}>Email</Text>
        <TextInput
          ref={emailRef}
          testID="input-email"
          value={email}
          onChangeText={setEmail}
          maxLength={254}
          placeholder="you@example.com"
          placeholderTextColor={c.mutedForeground}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType={isRegister ? "emailAddress" : "username"}
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          style={inputStyle}
        />
      </View>

      <View style={{ gap: 6 }}>
        <Text style={[styles.label, { color: c.foreground }]}>Password</Text>
        <View>
          <TextInput
            ref={passwordRef}
            testID="input-password"
            value={password}
            onChangeText={setPassword}
            maxLength={200}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={isRegister ? "new-password" : "current-password"}
            textContentType={isRegister ? "newPassword" : "password"}
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
            style={[inputStyle, { paddingRight: 48 }]}
          />
          <Pressable
            testID="button-toggle-password"
            accessibilityRole="button"
            accessibilityLabel={showPassword ? "Hide password" : "Show password"}
            onPress={() => setShowPassword((v) => !v)}
            hitSlop={8}
            style={styles.eye}
          >
            <Feather name={showPassword ? "eye-off" : "eye"} size={18} color={c.mutedForeground} />
          </Pressable>
        </View>
        {isRegister ? <Text style={[styles.hint, { color: c.mutedForeground }]}>At least 8 characters.</Text> : null}
      </View>

      {err ? (
        <Text testID="text-signin-error" accessibilityRole="alert" style={[styles.error, { color: c.destructive }]}>
          {err}
        </Text>
      ) : null}

      <Button
        testID="button-submit-signin"
        label={busy === "form" ? (isRegister ? "Creating account…" : "Logging in…") : isRegister ? "Create account" : "Log in"}
        disabled={busy !== null}
        onPress={() => void submit()}
      />

      <Pressable testID="link-switch-mode" accessibilityRole="button" onPress={() => switchMode(isRegister ? "login" : "register")}>
        <Text style={[styles.switch, { color: c.mutedForeground }]}>
          {isRegister ? "Already have an account? " : "New to Open Seat? "}
          <Text style={{ fontFamily: fonts.semibold, color: c.primary }}>{isRegister ? "Log in" : "Create an account"}</Text>
        </Text>
      </Pressable>

      {replitSignInAvailable ? (
        <>
          <View style={styles.orRow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <View style={[styles.rule, { backgroundColor: c.border }]} />
            <Text style={[styles.hint, { color: c.mutedForeground }]}>or</Text>
            <View style={[styles.rule, { backgroundColor: c.border }]} />
          </View>
          <Button
            testID="button-replit-login"
            variant="ghost"
            label={busy === "replit" ? "Opening Replit…" : "Continue with Replit"}
            disabled={busy !== null}
            onPress={() => void signInWithReplit()}
            icon={busy === "replit" ? <ActivityIndicator size="small" color={c.primary} /> : <Feather name="log-in" size={17} color={c.primary} />}
          />
        </>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", borderRadius: 12, padding: 4, gap: 4 },
  tab: { flex: 1, height: 40, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tabText: { fontFamily: fonts.semibold, fontSize: 14 },
  row: { flexDirection: "row", gap: 10 },
  label: { fontFamily: fonts.semibold, fontSize: 14 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 48, fontFamily: fonts.regular, fontSize: 16 },
  eye: { position: "absolute", right: 4, top: 0, bottom: 0, width: 40, alignItems: "center", justifyContent: "center" },
  hint: { fontFamily: fonts.regular, fontSize: 12 },
  error: { fontFamily: fonts.medium, fontSize: 14 },
  switch: { fontFamily: fonts.regular, fontSize: 14, textAlign: "center" },
  orRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
});
