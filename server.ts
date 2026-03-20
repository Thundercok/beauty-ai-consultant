import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import {
  PRODUCT_TEXTURES,
  normalizeProductTexture,
  parseProductCatalogCsvWithDiagnostics,
} from "./src/lib/beauty/productCatalog.ts";
import { validateCatalog } from "./src/lib/beauty/recommendationIntegrity.ts";
import type { CatalogProduct } from "./src/lib/beauty/types.ts";

export interface BeautyServerOptions {
  rootDir?: string;
  isProd?: boolean;
  disableHmr?: boolean;
}

export interface BeautyAppContext {
  app: Express;
  products: CatalogProduct[];
  schemaVersion: "extended" | "legacy";
  catalogErrors: number;
  catalogWarnings: number;
  isProd: boolean;
}

const MAX_QUERY_LEN = 64;

function readPackageVersion(rootDir: string): string {
  try {
    const pkgRaw = fs.readFileSync(path.join(rootDir, "package.json"), "utf-8");
    const parsed = JSON.parse(pkgRaw) as { version?: unknown };
    return typeof parsed.version === "string" ? parsed.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function sanitizeQueryParam(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, MAX_QUERY_LEN);
}

/**
 * Builds the Express application without binding a port so it can be cleanly
 * tested in CI and started with either Vite middleware (dev) or static dist/ (prod).
 */
export function createBeautyApp(options: BeautyServerOptions = {}): BeautyAppContext {
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const distDir = path.join(rootDir, "dist");
  const distIndexPath = path.join(distDir, "index.html");
  const isExplicitDev =
    process.env.npm_lifecycle_event === "dev" || process.env.NODE_ENV === "development";
  const isProd =
    options.isProd !== undefined
      ? options.isProd
      : fs.existsSync(distIndexPath) && !isExplicitDev;
  const dbPath = path.join(rootDir, "data", "product_database.csv");
  const sampleFacePath = path.join(rootDir, "data", "sample_face.jpg");
  const version = readPackageVersion(rootDir);
  const startedAtMs = Date.now();

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Baseline hardening headers (compatible with iframe previews and camera access on self)
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    next();
  });

  app.use(express.json({ limit: "2mb" }));

  let cachedProducts: CatalogProduct[] = [];
  let schemaVersion: "extended" | "legacy" = "legacy";
  let catalogErrors = 0;
  let catalogWarnings = 0;

  if (fs.existsSync(dbPath)) {
    const parsed = parseProductCatalogCsvWithDiagnostics(fs.readFileSync(dbPath, "utf-8"));
    const validation = validateCatalog(parsed.products);
    cachedProducts = parsed.products;
    schemaVersion = parsed.schemaVersion;
    catalogErrors = validation.errorCount;
    catalogWarnings = parsed.warnings.length + validation.warningCount;
  }

  app.get("/api/health", (_req, res) => {
    const healthy = cachedProducts.length > 0 && catalogErrors === 0;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      version,
      mode: isProd ? "production" : "development",
      products: cachedProducts.length,
      schemaVersion,
      catalogErrors,
      catalogWarnings,
      uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
    });
  });

  app.get("/api/products", (req, res) => {
    const productType = sanitizeQueryParam(req.query.type).toLowerCase();
    const rawTexture = sanitizeQueryParam(req.query.texture);
    const brand = sanitizeQueryParam(req.query.brand).toLowerCase();

    let normalizedTexture: ReturnType<typeof normalizeProductTexture> = null;
    if (rawTexture) {
      normalizedTexture = normalizeProductTexture(rawTexture);
      if (!normalizedTexture) {
        res.status(400).json({
          error: `Invalid texture filter "${rawTexture}". Allowed values: ${PRODUCT_TEXTURES.join(", ")}.`,
        });
        return;
      }
    }

    const filtered = cachedProducts.filter((p) => {
      if (productType && p.product_type.toLowerCase() !== productType) return false;
      if (normalizedTexture && p.texture !== normalizedTexture) return false;
      if (brand && p.brand.toLowerCase() !== brand) return false;
      return true;
    });

    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({
      products: filtered,
      total: filtered.length,
      schemaVersion,
    });
  });

  app.get("/api/sample-face", (_req, res) => {
    if (!fs.existsSync(sampleFacePath)) {
      res.status(404).json({ error: "Sample portrait not found." });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.sendFile(sampleFacePath);
  });

  // Never let unknown /api/* requests fall through to index.html
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  const nodeModulesWasmDir = path.join(
    rootDir,
    "node_modules",
    "@mediapipe",
    "tasks-vision",
    "wasm"
  );
  const distWasmDir = path.join(distDir, "mediapipe", "wasm");
  const mediapipeWasmDir = fs.existsSync(nodeModulesWasmDir) ? nodeModulesWasmDir : distWasmDir;
  if (fs.existsSync(mediapipeWasmDir)) {
    app.use(
      "/mediapipe/wasm",
      express.static(mediapipeWasmDir, {
        maxAge: "7d",
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".wasm")) {
            res.setHeader("Content-Type", "application/wasm");
          } else if (filePath.endsWith(".js")) {
            res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          }
        },
      })
    );
    app.use("/mediapipe/wasm", (_req, res) => {
      res.status(404).json({ error: "MediaPipe WASM asset not found." });
    });
  }

  const publicTaskPath = path.join(rootDir, "public", "mediapipe", "face_landmarker.task");
  const distTaskPath = path.join(distDir, "mediapipe", "face_landmarker.task");
  const mediapipeTaskPath = fs.existsSync(publicTaskPath) ? publicTaskPath : distTaskPath;
  app.get("/mediapipe/face_landmarker.task", (_req, res) => {
    if (!fs.existsSync(mediapipeTaskPath)) {
      res.status(404).json({ error: "MediaPipe task model not found." });
      return;
    }
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.sendFile(mediapipeTaskPath);
  });

  if (isProd && fs.existsSync(distDir)) {
    const assetsDir = path.join(distDir, "assets");
    if (fs.existsSync(assetsDir)) {
      app.use(
        "/assets",
        express.static(assetsDir, {
          maxAge: "365d",
          immutable: true,
        })
      );
    }

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith("index.html") ||
            filePath.endsWith("sw.js") ||
            filePath.endsWith("registerSW.js") ||
            filePath.endsWith("manifest.webmanifest")
          ) {
            res.setHeader("Cache-Control", "no-cache");
          } else {
            res.setHeader("Cache-Control", "public, max-age=86400");
          }
        },
      })
    );

    // Express 5 (path-to-regexp v8) needs a named wildcard; "/{*spa}" also matches "/".
    app.get("/{*spa}", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  // Safe JSON error handler (never leaks stack traces in production)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : 500;
    const message =
      status < 500 && err instanceof Error ? err.message : "Internal server error.";
    if (!isProd && err instanceof Error) {
      console.error(`[server error] ${req.method} ${req.path}:`, err.message);
    }
    res.status(status).json({ error: message });
  });

  return {
    app,
    products: cachedProducts,
    schemaVersion,
    catalogErrors,
    catalogWarnings,
    isProd,
  };
}

export async function startServer(
  options: BeautyServerOptions & { port?: number } = {}
): Promise<{ server: http.Server; port: number; context: BeautyAppContext }> {
  const port = options.port !== undefined ? options.port : Number(process.env.PORT || 3000);
  const context = createBeautyApp(options);
  const httpServer = http.createServer(context.app);

  if (!context.isProd) {
    const disableHmr = options.disableHmr ?? process.env.DISABLE_HMR === "true";
    if (disableHmr) {
      const NOOP_VITE_CLIENT_JS = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const hot = {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
  return hot;
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url.includes("?") ? url + "&" + queryToInject : url + "?" + queryToInject;
}
export class ErrorOverlay extends HTMLElement {
  close() {
    this.remove();
  }
}
`;
      context.app.get("/@vite/client", (_req, res) => {
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.send(NOOP_VITE_CLIENT_JS);
      });
    }

    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Vite 8 moved the HMR socket's server option from server.hmr to server.ws.
        hmr: !disableHmr,
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: "spa",
    });
    context.app.use(vite.middlewares);
  }

  await new Promise<void>((resolve) => {
    httpServer.listen(port, "0.0.0.0", () => resolve());
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return { server: httpServer, port: actualPort, context };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  startServer()
    .then(({ server, port, context }) => {
      console.log(
        `Beauty AI Consultant (${context.isProd ? "production" : "development"}) listening on http://0.0.0.0:${port} [${context.products.length} products, schema=${context.schemaVersion}]`
      );

      let shuttingDown = false;
      const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`Received ${signal}, shutting down gracefully...`);
        server.close(() => {
          process.exit(0);
        });
        setTimeout(() => process.exit(1), 10_000).unref();
      };

      process.on("SIGTERM", () => shutdown("SIGTERM"));
      process.on("SIGINT", () => shutdown("SIGINT"));
    })
    .catch((err) => {
      console.error("Failed to start Beauty AI Consultant server:", err);
      process.exit(1);
    });
}
