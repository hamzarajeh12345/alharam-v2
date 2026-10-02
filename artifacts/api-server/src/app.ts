import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import router from "./routes";
import { logger } from "./lib/logger";
import { portalMode } from "./lib/portal";

const app: Express = express();
app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
const frontendDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  `../../shahm-passenger/dist/${portalMode}/public`,
);

type RateBucket = { count: number; resetAt: number };
function rateLimit(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, Math.max(windowMs, 60_000));
  cleanup.unref();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || "unknown";
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    if (buckets.size > 20_000) {
      for (const [entryKey, entry] of buckets) {
        if (entry.resetAt <= now) buckets.delete(entryKey);
      }
      while (buckets.size > 15_000) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }
    if (bucket.count >= maxRequests) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      res.status(429).json({ error: "Too many requests. Please try again later." });
      return;
    }
    bucket.count++;
    next();
  };
}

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
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
const pathname = _req.path;
  const isPrivatePath =
    pathname === "/admin" || pathname.startsWith("/admin/") ||
    pathname === "/accountant" || pathname.startsWith("/accountant/") ||
    pathname.startsWith("/api/admin/") || pathname.startsWith("/api/accountant/");
  if (isPrivatePath) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
    res.setHeader("Cache-Control", "no-store, private");
  } else if (pathname.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store");
  }
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    );
  }
  next();
});

const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
app.use(cors({
  origin(origin, callback) {
    callback(null, origin && allowedOrigins.has(origin) ? origin : false);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Admin-Key", "X-Token"],
  maxAge: 600,
}));
app.use(express.json({ limit: "64kb" }));
app.use(express.urlencoded({ extended: false, limit: "64kb", parameterLimit: 50 }));

app.use("/api", rateLimit(300, 60_000));
app.use("/api/captain/login", rateLimit(10, 15 * 60_000));
app.use("/api/accountant/login", rateLimit(10, 15 * 60_000));
app.use("/api/signup", rateLimit(10, 15 * 60_000));
app.use("/api/admin", rateLimit(120, 15 * 60_000));

app.use("/api", (req, res, next) => {
  const path = req.path;
  const captainOnlyRoute =
    (path === "/green-api/webhook" && req.method === "POST") ||
    (path === "/healthz" && req.method === "GET") ||
    (path === "/signup" && req.method === "POST") ||
    (path === "/captain/login" && req.method === "POST") ||
    (path === "/captain/me" && req.method === "GET") ||
    (path === "/captain/topup-requests" && req.method === "POST");
  // POST /api/signup is public in every portal mode so captains can request
  // accounts from either frontend.
  const signupAllowed = path === "/signup" && req.method === "POST";
  const staffOnlyRoute =
    !path.startsWith("/captain/") ||
    (path === "/captain/login" && req.method === "POST");
  if (
    (portalMode === "captain" && !captainOnlyRoute && !signupAllowed) ||
    (portalMode === "staff" && !staffOnlyRoute && !signupAllowed)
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
    path === "/robots.txt" ||
    path === "/shahm-logo.jpg" ||
    path === "/shahm-mark.jpg";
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
    path.startsWith("/accountant/") ||
    path === "/signup" ||
    path.startsWith("/captain/");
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

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({ err }, "Unhandled HTTP request error");
  if (res.headersSent) return;
  const status = err && typeof err === "object" && "status" in err && typeof err.status === "number"
    ? err.status
    : 500;
  if (status === 413) {
    res.status(413).json({ error: "Request body is too large." });
    return;
  }
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: "Invalid request." });
    return;
  }
  res.status(500).json({ error: "Internal server error." });
});

export default app;
