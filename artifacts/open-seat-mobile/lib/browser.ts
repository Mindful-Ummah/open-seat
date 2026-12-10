import { Platform } from "react-native";
import * as Haptics from "expo-haptics";
import * as WebBrowser from "expo-web-browser";

/**
 * Open a web page inside the app as a sheet over the current screen (never the Safari app), in
 * Open Seat's colours, with a "Close" button. Payment pages stay in Apple's secure in-app browser,
 * so Apple Pay, saved cards and the address bar all still work.
 */
let sheetOpen = false;

export async function openInApp(url: string) {
  if (!/^https?:\/\//.test(url)) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  sheetOpen = true;
  try {
    await openBrowserSheet(url);
  } finally {
    sheetOpen = false;
  }
}

/**
 * Close the sheet from the app, e.g. once a checkout is confirmed paid. PayGood's hosted invoice
 * page has no "return to the app" link, so the app watches the payment and closes it itself.
 */
export function closeInAppBrowser() {
  if (!sheetOpen) return;
  sheetOpen = false;
  try {
    WebBrowser.dismissBrowser();
  } catch {
    /* already closed */
  }
}

function openBrowserSheet(url: string) {
  return WebBrowser.openBrowserAsync(url, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
    controlsColor: "#06525c",
    toolbarColor: Platform.OS === "android" ? "#f6faf8" : undefined,
    dismissButtonStyle: "close",
    enableBarCollapsing: true,
    readerMode: false,
    showTitle: true,
  });
}
