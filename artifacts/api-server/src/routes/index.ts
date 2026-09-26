import { Router, type IRouter } from "express";
import healthRouter from "./health";
import shahmRouter from "./shahm";

const router: IRouter = Router();

router.use(healthRouter);
router.use(shahmRouter);

export default router;
