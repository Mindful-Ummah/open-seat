import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated as RNAnimated, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { GestureDetector, usePanGesture, useTapGesture, useExclusiveGestures } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import Animated, {
  Easing,
  FadeIn,
  interpolate,
  interpolateColor,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TicketFace, useSeatPass } from "@/components/SeatPass";
import { TicketBack } from "@/components/TicketBack";
import { fonts } from "@/constants/fonts";

const glass = Platform.OS === "ios" && isLiquidGlassAvailable();
const MAX_TILT = 14;

function GlassPill({ children, style }: { children: React.ReactNode; style?: object }) {
  if (glass) {
    return (
      <GlassView glassEffectStyle="regular" pointerEvents="none" style={[styles.pill, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <BlurView intensity={50} tint="systemThinMaterialDark" pointerEvents="none" style={[styles.pill, { overflow: "hidden" }, style]}>
      {children}
    </BlurView>
  );
}

/** Stars over the dusk sky: a few dozen points that twinkle at their own pace. */
function Stars({ width, height }: { width: number; height: number }) {
  const stars = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => {
        // Deterministic scatter (no Math.random) so the sky doesn't jump between renders
        const a = Math.sin(i * 12.9898) * 43758.5453;
        const b = Math.sin(i * 78.233) * 12345.678;
        return { x: (a - Math.floor(a)) * width, y: (b - Math.floor(b)) * height * 0.55, r: i % 5 === 0 ? 1.6 : 1, d: (i % 9) * 380 };
      }),
    [width, height],
  );
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {stars.map((s, i) => (
        <Star key={i} {...s} />
      ))}
    </View>
  );
}

function Star({ x, y, r, d }: { x: number; y: number; r: number; d: number }) {
  const reduce = useReducedMotion();
  const o = useSharedValue(0.35);
  useEffect(() => {
    if (reduce) return;
    o.value = withDelay(d, withRepeat(withSequence(withTiming(1, { duration: 1600 }), withTiming(0.25, { duration: 1900 })), -1));
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ position: "absolute", left: x, top: y, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: "#fff" }, st]} />;
}

/**
 * The seat pass as a ticket you hold up at the door: full screen on the dusk sky, tilting in 3D
 * under your finger with a holographic sheen. When the host checks you in it flips over to gold.
 */
export default function PassScreen() {
  const { claimId } = useLocalSearchParams<{ claimId: string }>();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduce = useReducedMotion();
  const pass = useSeatPass(claimId);
  const p = pass.data;
  const inside = Boolean(p?.checkedInAt);

  // Spin it round like a card: drag sideways to turn it over (all the way round if you like);
  // drag up/down to tilt. It settles on whichever face is nearer, carrying the flick's speed.
  const spin = useSharedValue(0);
  const spinStart = useSharedValue(0);
  const tiltX = useSharedValue(0);
  const pan = usePanGesture({
    onBegin: () => {
      "worklet";
      cancelAnimation(spin);
      spinStart.value = spin.value;
    },
    onUpdate: (e) => {
      "worklet";
      spin.value = spinStart.value + e.translationX * 0.6;
      tiltX.value = Math.max(-MAX_TILT, Math.min(MAX_TILT, -e.translationY / 9));
    },
    onDeactivate: (e) => {
      "worklet";
      const v = e.velocityX * 0.6;
      const target = Math.round((spin.value + v * 0.18) / 180) * 180;
      // Settle onto the nearest face without bouncing past it
      spin.value = withSpring(target, { velocity: v, damping: 26, stiffness: 120, mass: 1, overshootClamping: true });
    },
    onFinalize: () => {
      "worklet";
      tiltX.value = withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) });
    },
  });
  const tapped = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  // A tap turns it over too
  const tap = useTapGesture({
    onDeactivate: () => {
      "worklet";
      const target = Math.round(spin.value / 180) * 180 + 180;
      spin.value = withTiming(target, { duration: 520, easing: Easing.inOut(Easing.cubic) });
      scheduleOnRN(tapped);
    },
  });
  const gesture = useExclusiveGestures(pan, tap);
  const turned = () => void Haptics.selectionAsync();
  // A soft click each time an edge passes, like a card in the hand
  useAnimatedReaction(
    () => Math.floor((spin.value + 90) / 180),
    (now, prev) => {
      if (prev !== null && now !== prev) scheduleOnRN(turned);
    },
  );

  // The sheen sweeps across every few seconds even when nobody touches it
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    sweep.value = withRepeat(withSequence(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.cubic) }), withDelay(2600, withTiming(0, { duration: 0 }))), -1);
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Entrance: the ticket rises and settles; a slow float afterwards
  const float = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    float.value = withRepeat(withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Check-in: a full celebratory turn, landing on the gold face
  const [shownInside, setShownInside] = useState(inside);
  const wasIn = useRef<boolean | null>(null);
  const pop = useRef(new RNAnimated.Value(1)).current;
  const glow = useSharedValue(inside ? 1 : 0);
  useEffect(() => {
    if (!p) return;
    if (wasIn.current === false && inside) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const front = Math.round(spin.value / 360) * 360;
      spin.value = withTiming(front + 360, { duration: reduce ? 0 : 1300, easing: Easing.inOut(Easing.cubic) });
      glow.value = withTiming(1, { duration: 1300 });
      setTimeout(() => setShownInside(true), reduce ? 0 : 320);
    } else if (wasIn.current === null) {
      setShownInside(inside);
      glow.value = inside ? 1 : 0;
    }
    wasIn.current = inside;
  }, [p, inside]); // eslint-disable-line react-hooks/exhaustive-deps

  const front = useAnimatedStyle(() => ({
    transform: [
      { perspective: 1100 },
      { translateY: interpolate(float.value, [0, 1], [-4, 4]) },
      { rotateX: `${tiltX.value}deg` },
      { rotateY: `${spin.value}deg` },
    ],
  }));
  const back = useAnimatedStyle(() => ({
    transform: [
      { perspective: 1100 },
      { translateY: interpolate(float.value, [0, 1], [-4, 4]) },
      { rotateX: `${tiltX.value}deg` },
      { rotateY: `${spin.value + 180}deg` },
    ],
  }));
  const sheen = useAnimatedStyle(() => {
    const fromTilt = (((spin.value % 180) + 180) % 180) / 180 - 0.5 + tiltX.value / (MAX_TILT * 2);
    const x = interpolate(sweep.value + fromTilt, [-0.5, 1.5], [-width, width]);
    return { transform: [{ translateX: x }, { rotate: "18deg" }], opacity: 0.55 + Math.abs(fromTilt) * 0.4 };
  });
  const sky = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(glow.value, [0, 1], ["rgba(0,0,0,0)", "rgba(243,171,63,0.18)"]),
  }));

  const cardWidth = Math.min(width - 48, 380);
  const [cardH, setCardH] = useState(0);
  const qr = Math.min(260, cardWidth - 80);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: false }} />
      <LinearGradient colors={["#06171B", "#0B2A31", "#1F535B"]} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
      <Animated.View style={[StyleSheet.absoluteFill, sky]} pointerEvents="none" />
      <Stars width={width} height={height} />

      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close the ticket" hitSlop={8}>
          <GlassPill style={styles.round}>
            <Feather name="x" size={20} color="#fff" />
          </GlassPill>
        </Pressable>
        <Text style={styles.title}>{shownInside ? "You’re in" : "Your seat pass"}</Text>
        <View style={styles.round} />
      </View>

      <View style={styles.stage}>
        {pass.isLoading ? (
          <ActivityIndicator color="#fff" />
        ) : !p || p.status !== "confirmed" ? (
          <Text style={styles.note}>This pass isn’t active any more.</Text>
        ) : (
          <Animated.View entering={reduce ? undefined : FadeIn.duration(260)}>
              <GestureDetector gesture={gesture}>
                <View
                  accessible
                  accessibilityRole="button"
                  accessibilityHint="Turns the pass over"
                  accessibilityLabel={
                    shownInside
                      ? `Checked in. Welcome, ${p.guestFirstName}.`
                      : `Seat pass for ${p.placeName}, ${p.date}, iftar ${p.iftarTime}, party of ${p.partySize}. Code ${p.code}.`
                  }
                  onLayout={(e) => setCardH(e.nativeEvent.layout.height)}
                >
                  <Animated.View style={[{ width: cardWidth, backfaceVisibility: "hidden" }, front]}>
                    <View style={styles.frame}>
                      <View style={styles.clip}>
                      <TicketFace p={p} inside={shownInside} qrSize={qr} pop={pop} bare />
                      <Animated.View pointerEvents="none" style={[styles.sheen, sheen]}>
                        <LinearGradient
                          colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.28)", "rgba(243,171,63,0.22)", "rgba(95,208,196,0.18)", "rgba(255,255,255,0)"]}
                          start={{ x: 0, y: 0.5 }}
                          end={{ x: 1, y: 0.5 }}
                          style={StyleSheet.absoluteFill}
                        />
                      </Animated.View>
                      </View>
                    </View>
                  </Animated.View>
                  {cardH > 0 ? (
                    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backfaceVisibility: "hidden" }, back]}>
                      <View style={[styles.frame, { borderRadius: 26 }]}>
                        <View style={{ borderRadius: 26, overflow: "hidden" }}>
                          <TicketBack p={p} width={cardWidth} height={cardH} />
                          <Animated.View pointerEvents="none" style={[styles.sheen, sheen]}>
                            <LinearGradient
                              colors={["rgba(255,255,255,0)", "rgba(243,171,63,0.25)", "rgba(255,255,255,0)"]}
                              start={{ x: 0, y: 0.5 }}
                              end={{ x: 1, y: 0.5 }}
                              style={StyleSheet.absoluteFill}
                            />
                          </Animated.View>
                        </View>
                      </View>
                    </Animated.View>
                  ) : null}
                </View>
              </GestureDetector>
          </Animated.View>
        )}
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 18 }]}>
        <GlassPill style={styles.hintPill}>
          <Feather name={shownInside ? "moon" : "maximize"} size={15} color="#F3AB3F" />
          <Text style={styles.hint}>
            {shownInside ? "Enjoy your iftar. Ramadan Mubarak." : "Hold this up at the door. Swipe or tap to turn it over."}
          </Text>
        </GlassPill>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  title: { color: "#fff", fontFamily: fonts.semibold, fontSize: 17 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: {
    borderRadius: 26,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 22 },
  },
  clip: { borderRadius: 26, overflow: "hidden", borderWidth: 1, borderColor: "rgba(255,255,255,0.35)" },
  sheen: { position: "absolute", top: -200, bottom: -200, width: 160 },
  note: { color: "#fff", fontFamily: fonts.medium, fontSize: 16 },
  bottom: { alignItems: "center", paddingHorizontal: 20 },
  pill: { borderRadius: 999, alignItems: "center", justifyContent: "center" },
  hintPill: { flexDirection: "row", gap: 8, paddingHorizontal: 18, paddingVertical: 13 },
  hint: { color: "#fff", fontFamily: fonts.medium, fontSize: 14, flexShrink: 1 },
});
