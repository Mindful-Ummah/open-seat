import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, G, Path, Pattern, Rect } from "react-native-svg";
import type { SeatPass } from "@workspace/api-client-react";
import { LogoMark } from "@/components/LogoMark";
import { display, fonts } from "@/constants/fonts";

const GOLD = "#F3AB3F";

/** One eight-point star (two squares, one turned 45°), the tile of the pattern. */
function starPath(cx: number, cy: number, r: number) {
  const pts = (turn: number) =>
    Array.from({ length: 4 }, (_, i) => {
      const a = turn + (i * Math.PI) / 2;
      return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
    });
  const sq = (turn: number) => `M${pts(turn).join(" L")} Z`;
  return `${sq(Math.PI / 4)} ${sq(0)}`;
}

/**
 * The back of the seat pass: dusk teal with a quiet girih of eight-point stars, the Open Seat arch,
 * and the evening's details. Seen when you turn the ticket over.
 */
export function TicketBack({ p, width, height }: { p: SeatPass; width: number; height: number }) {
  const when = new Date(`${p.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  return (
    <View style={[styles.card, { width, height }]}>
      <LinearGradient colors={["#0B2A31", "#06525C", "#0B2A31"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id="girih" width={34} height={34} patternUnits="userSpaceOnUse">
            <Path d={starPath(17, 17, 11)} fill="none" stroke={GOLD} strokeOpacity={0.16} strokeWidth={1} />
            <Path d={starPath(0, 0, 5)} fill={GOLD} fillOpacity={0.08} />
            <Path d={starPath(34, 0, 5)} fill={GOLD} fillOpacity={0.08} />
            <Path d={starPath(0, 34, 5)} fill={GOLD} fillOpacity={0.08} />
            <Path d={starPath(34, 34, 5)} fill={GOLD} fillOpacity={0.08} />
          </Pattern>
        </Defs>
        <Rect width={width} height={height} fill="url(#girih)" />
        {/* a gold arch framing the mark, as in the logo */}
        <G opacity={0.9}>
          <Path
            d={`M${width / 2 - 70} ${height * 0.46} V${height * 0.27} A70 70 0 0 1 ${width / 2 + 70} ${height * 0.27} V${height * 0.46}`}
            fill="none"
            stroke={GOLD}
            strokeWidth={1.5}
            strokeOpacity={0.55}
          />
        </G>
      </Svg>

      <View style={styles.top}>
        <Text style={styles.brand}>OPEN SEAT</Text>
        <Text style={styles.brandSub}>Seat pass · {p.code}</Text>
      </View>

      <View style={[styles.mark, { top: height * 0.2 }]}>
        <LogoMark size={64} />
      </View>

      <View style={styles.bottom}>
        <Text style={styles.kicker}>A guest at</Text>
        <Text style={[display(26, 1.1), styles.place]} numberOfLines={2}>
          {p.placeName}
        </Text>
        <Text style={styles.meta}>
          {p.city ? `${p.city} · ` : ""}
          {when}
        </Text>
        <View style={styles.tiles}>
          <View style={styles.tile}>
            <Text style={styles.tileLabel}>Iftar</Text>
            <Text style={styles.tileValue}>{p.iftarTime}</Text>
          </View>
          <View style={styles.tile}>
            <Text style={styles.tileLabel}>Party</Text>
            <Text style={styles.tileValue}>{p.partySize}</Text>
          </View>
          <View style={styles.tile}>
            <Text style={styles.tileLabel}>Guest</Text>
            <Text style={styles.tileValue} numberOfLines={1}>
              {p.guestFirstName}
            </Text>
          </View>
        </View>
        <Text style={styles.verse}>“Whoever provides food for a fasting person to break their fast will have a reward like theirs.” · Jami` at-Tirmidhi 807</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 26, overflow: "hidden", borderWidth: 1, borderColor: "rgba(243,171,63,0.45)" },
  top: { alignItems: "center", paddingTop: 22, gap: 4 },
  brand: { color: GOLD, fontFamily: fonts.mono, fontSize: 13, letterSpacing: 4 },
  brandSub: { color: "rgba(246,250,248,0.6)", fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1 },
  mark: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bottom: { position: "absolute", left: 20, right: 20, bottom: 20, gap: 6 },
  kicker: { color: GOLD, fontFamily: fonts.semibold, fontSize: 13 },
  place: { color: "#F6FAF8" },
  meta: { color: "rgba(246,250,248,0.75)", fontFamily: fonts.regular, fontSize: 14 },
  tiles: { flexDirection: "row", gap: 8, marginTop: 10 },
  tile: { flex: 1, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.08)", borderWidth: 1, borderColor: "rgba(255,255,255,0.1)", paddingVertical: 9, alignItems: "center" },
  tileLabel: { color: "rgba(246,250,248,0.6)", fontFamily: fonts.medium, fontSize: 11, letterSpacing: 0.4 },
  tileValue: { color: "#F6FAF8", fontFamily: fonts.mono, fontSize: 16, marginTop: 2, paddingHorizontal: 4 },
  verse: { color: "rgba(246,250,248,0.55)", fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 16, marginTop: 10, textAlign: "center" },
});
