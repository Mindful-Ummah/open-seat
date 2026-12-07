import { isLaunchGoodConfigured } from "./launchgood";
import { getDonationMode, isPayGoodConfigured } from "./paygood";
import { isQafConfigured } from "./qaf";
import { isQuranConfigured } from "./quran";

export * as launchgood from "./launchgood";
export * as paygood from "./paygood";
export * as qaf from "./qaf";
export * as quran from "./quran";

export function getIntegrationsStatus() {
  const donationMode = getDonationMode();
  return {
    donationMode,
    modules: [
      {
        name: "launchgood" as const,
        mode: isLaunchGoodConfigured() ? ("live" as const) : ("mock" as const),
        configured: isLaunchGoodConfigured(),
        description: "Partner masjid iftar campaigns, progress, and public donors (10-min cache)",
      },
      {
        name: "paygood" as const,
        mode:
          donationMode === "paygood_live" && isPayGoodConfigured()
            ? ("live" as const)
            : isPayGoodConfigured()
              ? ("sandbox" as const)
              : ("mock" as const),
        configured: isPayGoodConfigured(),
        description: "In-app virtual seat checkout and nightly sponsorship plans (sandbox during hackathon)",
      },
      {
        name: "qaf" as const,
        mode: isQafConfigured() ? ("live" as const) : ("mock" as const),
        configured: isQafConfigured(),
        description: "Sourced classical Islamic texts for admin-approved evidence cards",
      },
      {
        name: "quran" as const,
        mode: isQuranConfigured() ? ("live" as const) : ("mock" as const),
        configured: isQuranConfigured(),
        description: "Scholar-reviewed Quran verses with translation for maghrib and confirmation cards",
      },
    ],
  };
}
