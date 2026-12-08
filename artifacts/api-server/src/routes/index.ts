import { Router, type IRouter } from "express";
import healthRouter from "./health";
import haramRouter from "./haram";

const router: IRouter = Router();

router.use(healthRouter);
router.use(haramRouter);

export default router;
