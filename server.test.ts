import test from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./server";

test("Express API serves healthy catalog, enforces extended texture filter validation, returns JSON 404s, and sets hardening headers", async () => {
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
    assert.equal(healthJson.products, 465);
    assert.equal(healthJson.schemaVersion, "extended");
    assert.equal(healthJson.catalogErrors, 0);
    // 153 blank best_seasons + 55 blank undertones on imported foundation rows; see productCatalog.test.ts.
    assert.equal(healthJson.catalogWarnings, 208);

    // Extended schema filtering: matte lipsticks
    const matteLipRes = await fetch(`${baseUrl}/api/products?type=lipstick&texture=matte`);
    assert.equal(matteLipRes.status, 200);
    const matteLipJson = (await matteLipRes.json()) as {
      products: Array<{ product_type: string; texture?: string; finish?: string }>;
      total: number;
    };
    assert.ok(matteLipJson.total > 20);
    assert.ok(
      matteLipJson.products.every(
        (p) => p.product_type === "lipstick" && p.texture === "matte" && Boolean(p.finish)
      )
    );

    // Extended schema filtering: satin eyeshadows
    const satinEyeRes = await fetch(`${baseUrl}/api/products?type=eyeshadow&texture=satin`);
    assert.equal(satinEyeRes.status, 200);
    const satinEyeJson = (await satinEyeRes.json()) as {
      products: Array<{ product_type: string; texture?: string }>;
      total: number;
    };
    assert.ok(satinEyeJson.total >= 4);
    assert.ok(
      satinEyeJson.products.every((p) => p.product_type === "eyeshadow" && p.texture === "satin")
    );

    // Brand filter
    const fweeRes = await fetch(`${baseUrl}/api/products?brand=Fwee`);
    assert.equal(fweeRes.status, 200);
    const fweeJson = (await fweeRes.json()) as {
      products: Array<{ brand: string }>;
      total: number;
    };
    assert.ok(fweeJson.total >= 8);
    assert.ok(fweeJson.products.every((p) => p.brand === "Fwee"));

    // Invalid texture returns HTTP 400 JSON error
    const badTextureRes = await fetch(`${baseUrl}/api/products?texture=invalid_alien`);
    assert.equal(badTextureRes.status, 400);
    const badTextureJson = (await badTextureRes.json()) as { error: string };
    assert.ok(badTextureJson.error.includes("Invalid texture filter"));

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
