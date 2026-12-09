import colors from "@/constants/colors";

/** Open Seat is teal on paper, like the website: one light palette everywhere. */
export function useColors() {
  return { ...colors.light, radius: colors.radius };
}
