import React from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";

const LOGO = require("@/assets/images/launchgood-logo.png");
const MARK = require("@/assets/images/launchgood-mark.png");

/**
 * LaunchGood's wordmark (or just its heart mark), tinted to the colour it sits on, the same files
 * the website uses. Size it by height; the width follows the artwork.
 */
export function LaunchGoodLogo({
  height = 12,
  color,
  markOnly = false,
  style,
}: {
  height?: number;
  color: string;
  markOnly?: boolean;
  style?: StyleProp<ImageStyle>;
}) {
  const ratio = markOnly ? 52 / 44 : 450 / 44;
  return (
    <Image
      source={markOnly ? MARK : LOGO}
      // The heart mark is decoration beside a title; the wordmark reads as "LaunchGood"
      accessible={!markOnly}
      accessibilityElementsHidden={markOnly}
      importantForAccessibility={markOnly ? "no-hide-descendants" : "auto"}
      accessibilityRole={markOnly ? undefined : "image"}
      accessibilityLabel={markOnly ? undefined : "LaunchGood"}
      resizeMode="contain"
      style={[{ height, width: height * ratio, tintColor: color }, style]}
    />
  );
}
