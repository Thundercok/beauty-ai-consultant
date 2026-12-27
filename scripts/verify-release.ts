import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "../server";
import {
  EXTENDED_SCHEMA_PRODUCT_TYPES,
  PRODUCT_FINISH_TYPES,
  PRODUCT_TEXTURES,
  parseProductCatalogCsvWithDiagnostics,
} from "../src/lib/beauty/productCatalog";
import { validateCatalog } from "../src/lib/beauty/recommendationIntegrity";

const rootDir = process.cwd();
const distDir = path.join(rootDir, "dist");

function verifyCatalogIntegrity(): void {
  const csvPath = path.join(rootDir, "data", "product_database.csv");
  assert.ok(fs.existsSync(csvPath), "Missing data/product_database.csv");

  const parsed = parseProductCatalogCsvWithDiagnostics(fs.readFileSync(csvPath, "utf-8"));
  assert.equal(parsed.schemaVersion, "extended", "Catalog CSV must use extended schema");
  assert.equal(parsed.warnings.length, 0, `Catalog CSV parse warnings: ${parsed.warnings.length}`);

  const summary = validateCatalog(parsed.products);
  assert.equal(summary.errorCount, 0, `Catalog validation errors: ${summary.errorCount}`);
  // Foundation rows may leave best_seasons/undertone blank rather than guess
  // (data/product_database_notes.md); the matcher treats blanks as "unknown". Anything else fails.
  const allowedMetadataWarnings = new Set(["UNKNOWN_BEST_SEASONS", "UNKNOWN_UNDERTONE"]);
  summary.records.forEach((record, i) => {
    const product = parsed.products[i];
    for (const warning of record.warnings) {
      assert.ok(
        allowedMetadataWarnings.has(warning) && product.product_type === "foundation",
        `Catalog validation warning ${warning} on ${product.brand} ${product.product_name}`
      );
    }
  });
  assert.equal(summary.duplicateKeys.length, 0, "Catalog contains duplicate product+shade rows");

  for (const product of parsed.products) {
    if (!EXTENDED_SCHEMA_PRODUCT_TYPES.has(product.product_type)) continue;
    assert.ok(
      product.texture && PRODUCT_TEXTURES.includes(product.texture),
      `Invalid texture on ${product.brand} ${product.product_name}`
    );
    assert.ok(
      product.finish && PRODUCT_FINISH_TYPES.includes(product.finish),
      `Invalid finish on ${product.brand} ${product.product_name}`
    );
  }
  console.log(
    `[verify] Catalog OK: ${summary.totalRecords} products, schema=${parsed.schemaVersion}, 0 errors, ${summary.warningCount} allowed metadata warnings`
  );
}

function verifyDistBundle(): void {
  assert.ok(fs.existsSync(distDir), "dist/ directory does not exist — run `npm run build` first");

  const requiredFiles = [
    "index.html",
    "manifest.webmanifest",
    "sw.js",
    path.join("mediapipe", "face_landmarker.task"),
  ];
  for (const rel of requiredFiles) {
    const full = path.join(distDir, rel);
    assert.ok(fs.existsSync(full), `Missing required production build asset: dist/${rel}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size > 0, `Empty production build asset: dist/${rel}`);
  }

  const wasmDir = path.join(distDir, "mediapipe", "wasm");
  assert.ok(fs.existsSync(wasmDir), "Missing dist/mediapipe/wasm directory");
  const wasmFiles = fs.readdirSync(wasmDir).filter((f) => f.endsWith(".wasm"));
  assert.ok(wasmFiles.length >= 1, "No .wasm binaries copied into dist/mediapipe/wasm");

  // The bundled sample portraits are the app's offline entry point ("Ảnh mẫu"); the
  // service worker must precache them or tapping one offline fails with "Không tải được ảnh mẫu".
  const swSource = fs.readFileSync(path.join(distDir, "sw.js"), "utf-8");
  const bundledImages = fs
    .readdirSync(path.join(distDir, "assets"))
    .filter((f) => /\.(?:jpe?g|png|webp)$/i.test(f));
  assert.ok(bundledImages.length >= 1, "No bundled sample portraits in dist/assets");
  for (const img of bundledImages) {
    assert.ok(swSource.includes(`assets/${img}`), `Service worker does not precache dist/assets/${img}`);
  }

  console.log(
    `[verify] Bundle OK: dist/ contains index.html, PWA manifest/SW, face_landmarker.task, and ${wasmFiles.length} WASM binaries`
  );
}

async function verifyLiveProductionServer(): Promise<void> {
  const { server, port } = await startServer({ rootDir, isProd: true, port: 0 });
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200, "GET / must return 200");
    assert.equal(homeRes.headers.get("x-powered-by"), null, "X-Powered-By must be disabled");
    assert.equal(homeRes.headers.get("x-content-type-options"), "nosniff");
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('<div id="root"></div>'), "Production index.html missing #root");

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200, "GET /api/health must return 200");
    const health = (await healthRes.json()) as {
      status: string;
      mode: string;
      products: number;
      schemaVersion: string;
    };
    assert.equal(health.status, "ok");
    assert.equal(health.mode, "production");
    assert.equal(health.schemaVersion, "extended");
    assert.ok(health.products >= 300);

    const notFoundApi = await fetch(`${baseUrl}/api/unknown-endpoint`);
    assert.equal(notFoundApi.status, 404, "Unknown /api/* route must return 404 JSON");

    const taskRes = await fetch(`${baseUrl}/mediapipe/face_landmarker.task`, { method: "HEAD" });
    assert.equal(taskRes.status, 200, "MediaPipe face_landmarker.task must be served");

    console.log(
      `[verify] Live server smoke check OK on ephemeral port ${port} (${health.products} products, mode=${health.mode})`
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main(): Promise<void> {
  verifyCatalogIntegrity();
  verifyDistBundle();
  await verifyLiveProductionServer();
  console.log("[verify] All release gates passed.");
}

main().catch((err) => {
  console.error("[verify] Release verification FAILED:", err);
  process.exit(1);
});
