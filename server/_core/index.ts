import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { smsConfigured } from "./sms";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { ENV } from "./env";
import { isAllowedOrigin } from "./origins";
import { safeError } from "../lib/errors";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  if (ENV.isProduction && !ENV.cookieSecret) {
    throw new Error("JWT_SECRET is not set. Without it anyone could sign in as any patient.");
  }
  if (ENV.isProduction && !smsConfigured()) console.warn("[api] SMS_WEBHOOK_URL is not set: phone sign-in is off");
  const app = express();
  const server = createServer(app);

  app.set("trust proxy", ENV.trustProxyHops);

  // Only our own websites may use a patient's session. See origins.ts.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    res.header("Vary", "Origin");
    if (origin && !isAllowedOrigin(origin, req)) {
      // Reading is harmless without the headers below, because the browser hides the answer. Changes are refused.
      if (req.method === "GET" || req.method === "HEAD") return next();
      res.status(403).json({ error: "This website may not call the API" });
      return;
    }
    if (origin) {
      res.header("Access-Control-Allow-Origin", origin);
    }
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.header(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept, Authorization",
    );
    res.header("Access-Control-Allow-Credentials", "true");

    // Handle preflight requests
    if (req.method === "OPTIONS") {
      res.sendStatus(200);
      return;
    }
    next();
  });

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ limit: "1mb", extended: true }));

  registerOAuthRoutes(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ path, error }) {
        if (error.code === "INTERNAL_SERVER_ERROR") console.error(`[api] ${path} failed: ${safeError(error.cause ?? error)}`);
      },
    }),
  );

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`[api] server listening on port ${port}`);
  });
}

startServer().catch((error) => {
  console.error(`[api] could not start: ${error.message}`);
  process.exit(1);
});
