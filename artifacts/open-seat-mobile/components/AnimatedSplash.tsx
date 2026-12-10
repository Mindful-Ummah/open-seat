import React, { useEffect, useRef } from "react";
import { Image, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, RadialGradient, Stop, Circle } from "react-native-svg";
import colors from "@/constants/colors";
import { display, fonts } from "@/constants/fonts";

/**
 * Takes over from the native splash (app.json: expo-splash-screen) without a visible jump: the
 * same door, the same 160 pt width, centred on the same background. Then the lantern lights, the
 * door lifts, the name comes in under it, and the whole layer fades into the app.
 */
const DOOR = require("../assets/images/splash-icon.png");
const DOOR_W = 160; // must match imageWidth in app.json
const DOOR_H = (DOOR_W * 957) / 785; // the cut-out's own aspect
const LANTERN_Y = 0.48; // the lantern's centre, as a share of the door's height
const GLOW = 150;
const LIFT = 38;

const c = colors.light;
const out = Easing.out(Easing.cubic);

export function AnimatedSplash({ onReady, onDone }: { onReady: () => void; onDone: () => void }) {
  const { height } = useWindowDimensions();
  const reduce = useReducedMotion();
  const started = useRef(false);

  const glow = useSharedValue(0);
  const lift = useSharedValue(0);
  const title = useSharedValue(0);
  const sub = useSharedValue(0);
  const fade = useSharedValue(1);

  const start = () => {
    if (started.current) return;
    started.current = true;
    onReady(); // the copy is drawn: the native splash can go
    if (reduce) {
      glow.value = 1;
      lift.value = 1;
      title.value = 1;
      sub.value = 1;
      fade.value = withDelay(700, withTiming(0, { duration: 250 }));
      setTimeout(onDone, 1000);
      return;
    }
    glow.value = withTiming(1, { duration: 750, easing: out });
    lift.value = withDelay(250, withTiming(1, { duration: 650, easing: out }));
    title.value = withDelay(480, withTiming(1, { duration: 520, easing: out }));
    sub.value = withDelay(660, withTiming(1, { duration: 520, easing: out }));
    fade.value = withDelay(1650, withTiming(0, { duration: 380, easing: Easing.in(Easing.quad) }));
    setTimeout(onDone, 2080);
  };

  // If the image never reports its load, don't hold the app behind the splash
  useEffect(() => {
    const t = setTimeout(start, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const layer = useAnimatedStyle(() => ({ opacity: fade.value }));
  const door = useAnimatedStyle(() => ({
    transform: [{ translateY: -LIFT * lift.value }, { scale: 1 + 0.05 * (1 - fade.value) }],
  }));
  const halo = useAnimatedStyle(() => ({
    opacity: glow.value,
    transform: [{ scale: 0.55 + 0.45 * glow.value }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: title.value,
    transform: [{ translateY: 10 * (1 - title.value) }],
  }));
  const subStyle = useAnimatedStyle(() => ({
    opacity: sub.value,
    transform: [{ translateY: 8 * (1 - sub.value) }],
  }));

  const doorTop = (height - DOOR_H) / 2;
  const textTop = doorTop + DOOR_H - LIFT + 26;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.layer, layer]} pointerEvents="none" accessible={false}>
      <Animated.View style={[styles.door, { top: doorTop }, door]}>
        <Image source={DOOR} style={{ width: DOOR_W, height: DOOR_H }} onLoadEnd={start} fadeDuration={0} />
        <Animated.View
          style={[styles.glow, { top: DOOR_H * LANTERN_Y - GLOW / 2, left: DOOR_W / 2 - GLOW / 2 }, halo]}
        >
          <Svg width={GLOW} height={GLOW}>
            <Defs>
              <RadialGradient id="lantern" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor="#ffd77d" stopOpacity="0.55" />
                <Stop offset="0.45" stopColor="#f3ab3f" stopOpacity="0.22" />
                <Stop offset="1" stopColor="#f3ab3f" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill="url(#lantern)" />
          </Svg>
        </Animated.View>
      </Animated.View>

      <View style={[styles.words, { top: textTop }]}>
        <Animated.Text style={[styles.title, titleStyle]}>Open Seat</Animated.Text>
        <Animated.Text style={[styles.sub, subStyle]}>Iftar seats near you</Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { backgroundColor: c.background, zIndex: 1000, elevation: 1000 },
  door: { position: "absolute", alignSelf: "center", width: DOOR_W, height: DOOR_H },
  glow: { position: "absolute", width: GLOW, height: GLOW },
  words: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  title: { ...display(38), color: c.foreground },
  sub: { marginTop: 4, fontFamily: fonts.medium, fontSize: 16, color: c.mutedForeground },
});
