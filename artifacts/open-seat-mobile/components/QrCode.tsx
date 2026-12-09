import React, { useMemo } from "react";
import { View, StyleSheet } from "react-native";
import Svg, { Rect } from "react-native-svg";
import { qrMatrix } from "@/lib/qr";

interface QrCodeProps {
  value: string;
  size?: number;
  darkColor?: string;
  lightColor?: string;
}

export function QrCode({
  value,
  size = 180,
  darkColor = "#0c3940",
  lightColor = "#ffffff",
}: QrCodeProps) {
  const matrix = useMemo(() => {
    try {
      return qrMatrix(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) return null;

  const quiet = 4; // the QR standard's quiet zone, as on the website
  const count = matrix.length + quiet * 2;

  return (
    <View style={[styles.wrap, { width: size, height: size, backgroundColor: lightColor }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${count} ${count}`}>
        <Rect x={0} y={0} width={count} height={count} fill={lightColor} />
        {matrix.map((row, y) =>
          row.map((dark, x) =>
            dark ? (
              <Rect
                key={`${x}-${y}`}
                x={x + quiet}
                y={y + quiet}
                width={1}
                height={1}
                fill={darkColor}
              />
            ) : null,
          ),
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 14,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
});
