import React from "react";
import { Image } from "react-native";

const MARK = require("../assets/images/logo-mark.png");

/** The Open Seat mark: the app icon (a lantern lit in an arched doorway) as a small rounded tile. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return <Image source={MARK} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />;
}
