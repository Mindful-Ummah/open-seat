import { Platform } from "react-native";
import * as Haptics from "expo-haptics";
import * as WebBrowser from "expo-web-browser";

/**
 * Open a web page inside the app as a sheet over the current screen (never the Safari app), in
 * Open Seat's colours, with a "Close" button. Payment pages stay in Apple's secure in-app browser,
 * so Apple Pay, saved cards and the address bar all still work.
 */
export async function openInApp(url: string) {
  if (!/^https?:\/\//.test(url)) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  await WebBrowser.openBrowserAsync(url, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
    controlsColor: "#06525c",
    toolbarColor: Platform.OS === "android" ? "#f6faf8" : undefined,
    dismissButtonStyle: "close",
    enableBarCollapsing: true,
    readerMode: false,
    showTitle: true,
  });
}
