import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();
const frontendDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../shahm-passenger/dist/public",
);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);
app.use(express.static(frontendDirectory));
app.get(/^(?!\/api(?:\/|$)).*/, (_req, res, next) => {
  res.sendFile("index.html", { root: frontendDirectory }, (err) => {
    if (err) next(err);
  });
});

export default app;
