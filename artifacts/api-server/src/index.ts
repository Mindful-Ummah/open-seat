import app from "./app";
import { logger } from "./lib/logger";
import { startPaymentReconciler } from "./lib/payments";
import { ensureFeaturedCampaign } from "./lib/partners";
import { seedDemoData } from "./lib/seed";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  startPaymentReconciler();
  void ensureFeaturedCampaign();
  if (process.env["DEMO_LOGIN"]?.toLowerCase() !== "off") {
    void seedDemoData().catch((seedErr) =>
      logger.warn({ err: seedErr }, "Startup demo seed failed"),
    );
  }
});
