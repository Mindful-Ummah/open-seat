import { Router, type IRouter } from "express";
import { getIntegrationsStatus } from "../integrations";
import { seedDemoData } from "../lib/seed";

const router: IRouter = Router();

router.get("/integrations/status", (_req, res) => {
  res.json(getIntegrationsStatus());
});

router.post("/admin/seed-demo", async (req, res, next) => {
  try {
    if (!req.currentUser?.isAdmin) {
      res.status(403).json({ error: "Open Seat admin access required." });
      return;
    }
    const result = await seedDemoData();
    res.json({
      ok: true,
      message: "Demo masjids, hosts, tonight's tables, partner masjid, and approved verse cards are ready.",
      masjidsCreated: result.masjidsCreated,
      tablesCreated: result.tablesCreated,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
