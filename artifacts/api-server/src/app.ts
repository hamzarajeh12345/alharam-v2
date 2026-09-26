import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import router from "./routes";
import { logger } from "./lib/logger";
import { portalMode } from "./lib/portal";

const app: Express = express();
const frontendDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  `../../shahm-passenger/dist/${portalMode}/public`,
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

app.use("/api", (req, res, next) => {
  const path = req.path;
  const captainOnlyRoute =
    (path === "/healthz" && req.method === "GET") ||
    (path === "/signup" && req.method === "POST") ||
    (path === "/captain/login" && req.method === "POST") ||
    (path === "/captain/me" && req.method === "GET");
  const staffOnlyRoute =
    path === "/signup" ||
    path.startsWith("/captain/");

  if (
    (portalMode === "captain" && !captainOnlyRoute) ||
    (portalMode === "staff" && staffOnlyRoute)
  ) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  next();
});
app.use("/api", router);
app.use((req, res, next) => {
  const path = req.path;
  const isStaticAsset =
    path.startsWith("/assets/") ||
    path === "/favicon.ico" ||
    path === "/robots.txt";
  const captainOnlyPath =
    isStaticAsset ||
    path === "/" ||
    path === "/captain" ||
    path.startsWith("/captain/");
  const staffOnlyPath =
    isStaticAsset ||
    path === "/" ||
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path === "/accountant" ||
    path.startsWith("/accountant/");
  if (
    (portalMode === "captain" && !captainOnlyPath) ||
    (portalMode === "staff" && !staffOnlyPath)
  ) {
    res.status(404).send("Not found");
    return;
  }
  next();
});
app.use(express.static(frontendDirectory));
app.get(/^(?!\/api(?:\/|$)).*/, (_req, res, next) => {
  res.sendFile("index.html", { root: frontendDirectory }, (err) => {
    if (err) next(err);
  });
});

export default app;
