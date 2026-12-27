import test from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./server";

test("Express API serves healthy catalog, returns JSON 404s, and sets hardening headers", async () => {
  const { server, port } = await startServer({ isProd: true, port: 0 });
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-powered-by"), null);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.ok(healthRes.headers.get("permissions-policy")?.includes("camera=(self)"));

    const healthJson = (await healthRes.json()) as {
      status: string;
      products: number;
      schemaVersion: string;
      catalogErrors: number;
      catalogWarnings: number;
    };
    assert.equal(healthJson.status, "ok");
    assert.equal(healthJson.products, 495);
    assert.equal(healthJson.schemaVersion, "extended");
    assert.equal(healthJson.catalogErrors, 0);
    // 153 blank best_seasons + 55 blank undertones on imported foundation rows; see productCatalog.test.ts.
    assert.equal(healthJson.catalogWarnings, 208);

    // Unknown API route returns JSON 404 rather than HTML SPA fallback
    const missingApiRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(missingApiRes.status, 404);
    assert.ok(missingApiRes.headers.get("content-type")?.includes("application/json"));
    const missingApiJson = (await missingApiRes.json()) as { error: string };
    assert.equal(missingApiJson.error, "API route not found.");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("dev server listens on loopback unless HOST says otherwise; production keeps every interface", async () => {
  const { resolveListenHost } = await import("./server");
  assert.equal(resolveListenHost(false, {}), "127.0.0.1");
  assert.equal(resolveListenHost(false, { HOST: "0.0.0.0" }), "0.0.0.0");
  assert.equal(resolveListenHost(false, { HOST: "  " }), "127.0.0.1");
  assert.equal(resolveListenHost(true, {}), "0.0.0.0");
  assert.equal(resolveListenHost(true, { HOST: "127.0.0.1" }), "127.0.0.1");

  const { server, host } = await startServer({ isProd: true, port: 0, host: "127.0.0.1" });
  try {
    const addr = server.address();
    assert.equal(host, "127.0.0.1");
    assert.equal(typeof addr === "object" && addr ? addr.address : null, "127.0.0.1");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("a missing hashed asset is a 404, not index.html served as JavaScript", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "beauty-dist-"));
  fs.mkdirSync(path.join(root, "dist", "assets"), { recursive: true });
  fs.writeFileSync(path.join(root, "dist", "index.html"), "<!doctype html><title>app</title>");
  fs.writeFileSync(path.join(root, "dist", "assets", "app-abc123.js"), "console.log(1)");
  const { server, port } = await startServer({ rootDir: root, isProd: true, port: 0, host: "127.0.0.1" });
  const base = `http://127.0.0.1:${port}`;
  try {
    const ok = await fetch(`${base}/assets/app-abc123.js`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), "console.log(1)");
    // after a redeploy, an open tab asks for the previous build's chunk names
    const stale = await fetch(`${base}/assets/app-old999.js`);
    assert.equal(stale.status, 404);
    assert.ok(!(stale.headers.get("content-type") ?? "").includes("text/html"));
    const route = await fetch(`${base}/catalog/some-product`);
    assert.equal(route.status, 200);
    assert.match(await route.text(), /<title>app<\/title>/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
