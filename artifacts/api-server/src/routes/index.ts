import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import tablesRouter from "./tables";
import claimsRouter from "./claims";
import reportsRouter from "./reports";
import virtualSeatsRouter from "./virtualSeats";
import masjidsRouter from "./masjids";
import adminRouter from "./admin";
import placesRouter from "./places";
import paymentsRouter from "./payments";
import webhooksRouter from "./webhooks";
import shareRouter from "./share";
import nightsRouter from "./nights";
import hostRequestsRouter from "./hostRequests";
import doorRouter from "./door";
import launchgoodDraftsRouter from "./launchgoodDrafts";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(tablesRouter);
router.use(claimsRouter);
router.use(reportsRouter);
router.use(virtualSeatsRouter);
router.use(masjidsRouter);
router.use(adminRouter);
router.use(placesRouter);
router.use(paymentsRouter);
router.use(webhooksRouter);
router.use(shareRouter);
router.use(nightsRouter);
router.use(hostRequestsRouter);
router.use(doorRouter);
router.use(launchgoodDraftsRouter);

export default router;
