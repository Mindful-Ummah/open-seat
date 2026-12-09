import React from "react";
import Svg, { Path, Rect } from "react-native-svg";
import { useColors } from "@/hooks/useColors";

/** The website's mark: an open arch under the setting sun. */
export function LogoMark({ size = 28 }: { size?: number }) {
  const c = useColors();
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Rect width={32} height={32} rx={9} fill={c.primary} />
      <Path d="M9.5 24v-6.5a6.5 6.5 0 0 1 13 0V24" fill="none" stroke={c.primaryForeground} strokeWidth={2.6} strokeLinecap="round" />
      <Path d="M21.6 6.4a3.6 3.6 0 1 0 3.9 4.6 2.9 2.9 0 1 1-3.9-4.6z" fill={c.sun} />
    </Svg>
  );
}
