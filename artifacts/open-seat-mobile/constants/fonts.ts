/** The web app's type: Urbanist for text, DM Mono for times, counts, money and codes. */
export const fonts = {
  regular: "Urbanist_400Regular",
  medium: "Urbanist_500Medium",
  semibold: "Urbanist_600SemiBold",
  bold: "Urbanist_700Bold",
  mono: "DMMono_500Medium",
  monoRegular: "DMMono_400Regular",
} as const;

/** Display type as on the web: weight 500 with tight tracking. */
export function display(size: number, lineHeight = 1.08) {
  return {
    fontFamily: fonts.medium,
    fontSize: size,
    lineHeight: Math.round(size * lineHeight),
    letterSpacing: -0.035 * size,
  };
}
