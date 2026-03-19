import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  EXTENDED_SCHEMA_PRODUCT_TYPES,
  PRODUCT_FINISH_TYPES,
  PRODUCT_TEXTURES,
  inferTextureAndFinish,
  normalizeProductFinish,
  normalizeProductTexture,
  parseProductCatalogCsv,
  parseProductCatalogCsvWithDiagnostics,
} from "./productCatalog";
import { kubelkaMunkLipBlend } from "./kubelkaMunk";
import { matchProducts } from "./productMatcher";
import { catalogProductToBrowseItem, validateCatalog } from "./recommendationIntegrity";

test("bundled product_database.csv uses extended schema with valid texture and finish for all lipstick, blush, and eyeshadow products", () => {
  const csvPath = path.resolve(process.cwd(), "data/product_database.csv");
  const raw = fs.readFileSync(csvPath, "utf8");
  const parsed = parseProductCatalogCsvWithDiagnostics(raw);

  assert.equal(parsed.schemaVersion, "extended");
  assert.equal(parsed.products.length, 465);
  assert.equal(parsed.warnings.length, 0);

  const summary = validateCatalog(parsed.products);
  assert.equal(summary.errorCount, 0);
  // Imported medium/deep foundation rows leave best_seasons (and some undertones) blank on
  // purpose rather than guessing (data/product_database_notes.md). No other warning is allowed.
  const ALLOWED_METADATA_WARNINGS = new Set(["UNKNOWN_BEST_SEASONS", "UNKNOWN_UNDERTONE"]);
  summary.records.forEach((record, i) => {
    for (const warning of record.warnings) {
      const product = parsed.products[i];
      assert.ok(
        ALLOWED_METADATA_WARNINGS.has(warning) && product.product_type === "foundation",
        `Unexpected ${warning} on ${product.brand} ${product.product_name}`
      );
    }
  });
  assert.equal(summary.warningCount, 208);

  const colorMakeup = parsed.products.filter((p) =>
    EXTENDED_SCHEMA_PRODUCT_TYPES.has(p.product_type)
  );
  assert.ok(colorMakeup.length >= 200);

  for (const product of colorMakeup) {
    assert.ok(
      product.texture && PRODUCT_TEXTURES.includes(product.texture),
      `Missing/invalid texture on ${product.brand} ${product.product_name}: ${String(product.texture)}`
    );
    assert.ok(
      product.finish && PRODUCT_FINISH_TYPES.includes(product.finish),
      `Missing/invalid finish on ${product.brand} ${product.product_name}: ${String(product.finish)}`
    );
  }

  // Spot-check newly added lipstick, blush, and eyeshadow products
  const byName = new Map(parsed.products.map((p) => [`${p.brand}|${p.product_name}`, p]));

  assert.equal(byName.get("Fwee|Lip & Cheek Blurry Pudding Pot ND03")?.texture, "matte");
  assert.equal(byName.get("Fwee|Lip & Cheek Blurry Pudding Pot ND03")?.finish, "blur_matte");

  assert.equal(byName.get("Fwee|3D Voluming Gloss B02")?.texture, "glossy");
  assert.equal(byName.get("Fwee|3D Voluming Gloss B02")?.finish, "mirror_gloss");

  assert.equal(byName.get("Laka|Fruity Glam Tint 103")?.texture, "glossy");
  assert.equal(byName.get("Laka|Fruity Glam Tint 103")?.finish, "juicy_tint");

  assert.equal(byName.get("Romand|Sheer Tinted Stick 03")?.texture, "satin");
  assert.equal(byName.get("Romand|Sheer Tinted Stick 03")?.finish, "sheer_balm");

  assert.equal(byName.get("3CE|Cashmere Hug Lipstick 04")?.texture, "matte");
  assert.equal(byName.get("3CE|Cashmere Hug Lipstick 04")?.finish, "velvet_matte");

  assert.equal(byName.get("Fwee|Blurry Pudding Pot Cheek PK03")?.texture, "matte");
  assert.equal(byName.get("Fwee|Blurry Pudding Pot Cheek PK03")?.finish, "blur_matte");

  assert.equal(byName.get("Hince|True Dimension Radiance Balm TP002")?.texture, "glossy");
  assert.equal(byName.get("Hince|True Dimension Radiance Balm TP002")?.finish, "dewy_glow");

  assert.equal(byName.get("Rare Beauty|Soft Pinch Luminous Powder Blush Cheer")?.texture, "satin");
  assert.equal(
    byName.get("Rare Beauty|Soft Pinch Luminous Powder Blush Cheer")?.finish,
    "luminous_satin"
  );

  assert.equal(byName.get("Dasique|Shadow Palette 07")?.texture, "matte");
  assert.equal(byName.get("Dasique|Shadow Palette 07")?.finish, "powder_matte");

  assert.equal(byName.get("Dasique|Shadow Palette 18")?.texture, "satin");
  assert.equal(byName.get("Dasique|Shadow Palette 18")?.finish, "shimmer_pearl");

  assert.equal(byName.get("Clio|Pro Eye Palette Air 01")?.texture, "satin");
  assert.equal(byName.get("Clio|Pro Eye Palette Air 01")?.finish, "soft_satin");

  assert.equal(byName.get("Flower Knows|Little Angel Eyeshadow Palette 01")?.texture, "satin");
  assert.equal(
    byName.get("Flower Knows|Little Angel Eyeshadow Palette 01")?.finish,
    "shimmer_pearl"
  );
});

test("parseProductCatalogCsv normalizes extended schema casing, BOM, aliases, and flexible column order", () => {
  const customCsv = [
    "\uFEFFbrand,product_name,product_type,texture_type,finish,texture,hex_color,shade_name,undertone,best_seasons",
    'Fwee,Pudding Pot Custom,lipstick,Lip Clay / Mud,Blur Matte,MATTE,#C9857E,ND03,Neutral,"Light Spring, Light Summer"',
    'Hince,Dew Cheek Custom,blush,Cream Blush,Dewy-Glow,Glossy,#E79CA3,Dawn Ray,Neutral,"Light Summer"',
    'Clio,Eye Quad Custom,eyeshadow,Satin Eyeshadow,Shimmer Pearl,Semi-Matte,#C8B4B8,01 Pearl,Cool,"Cool Summer"',
  ].join("\n");

  const parsed = parseProductCatalogCsvWithDiagnostics(customCsv);
  assert.equal(parsed.schemaVersion, "extended");
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.products.length, 3);

  assert.equal(parsed.products[0].texture, "matte");
  assert.equal(parsed.products[0].finish, "blur_matte");
  assert.equal(parsed.products[1].texture, "glossy");
  assert.equal(parsed.products[1].finish, "dewy_glow");
  assert.equal(parsed.products[2].texture, "satin");
  assert.equal(parsed.products[2].finish, "shimmer_pearl");
});

test("parseProductCatalogCsv remains backward-compatible with legacy 8-column CSVs", () => {
  const legacyCsv = [
    "product_name,brand,product_type,texture_type,hex_color,shade_name,undertone,best_seasons",
    'Juicy Lasting Tint 25,Romand,lipstick,Juicy Tint,#B75B5B,Bare Grape,Cool,"Cool Summer"',
    'Better Than Cheek 03,Romand,blush,Powder Blush,#D98B94,Blueberry Chip,Cool,"Light Summer"',
    'Better Than Eyes 02,Romand,eyeshadow,Matte Eyeshadow,#C38B88,Dry Rose,Cool,"Light Summer"',
  ].join("\n");

  const parsed = parseProductCatalogCsvWithDiagnostics(legacyCsv);
  assert.equal(parsed.schemaVersion, "legacy");
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.products.length, 3);

  assert.equal(parsed.products[0].texture, "glossy");
  assert.equal(parsed.products[0].finish, "juicy_tint");
  assert.equal(parsed.products[1].texture, "matte");
  assert.equal(parsed.products[1].finish, "powder_matte");
  assert.equal(parsed.products[2].texture, "matte");
  assert.equal(parsed.products[2].finish, "powder_matte");
});

test("unrecognized explicit texture or finish emits diagnostic warnings instead of silently inventing values", () => {
  const badCsv = [
    "product_name,brand,product_type,texture_type,texture,finish,hex_color,shade_name,undertone,best_seasons",
    'Test Tint,BrandX,lipstick,Custom Tint,holographic_alien,quantum_sparkle,#C05C5E,01,Neutral,"Light Spring"',
  ].join("\n");

  const parsed = parseProductCatalogCsvWithDiagnostics(badCsv);
  assert.equal(parsed.schemaVersion, "extended");
  assert.equal(parsed.products.length, 1);
  assert.equal(parsed.products[0].texture, undefined);
  assert.equal(parsed.products[0].finish, undefined);
  assert.ok(parsed.warnings.some((w) => w.code === "INVALID_TEXTURE"));
  assert.ok(parsed.warnings.some((w) => w.code === "INVALID_FINISH"));

  const summary = validateCatalog(parsed.products);
  assert.ok(summary.records[0].warnings.includes("MISSING_EXTENDED_TEXTURE"));
  assert.ok(summary.records[0].warnings.includes("MISSING_EXTENDED_FINISH"));
});

test("extended texture and finish propagate through matchProducts, catalogProductToBrowseItem, and Kubelka-Munk fallback", () => {
  const extendedCsv = [
    "product_name,brand,product_type,texture_type,texture,finish,hex_color,shade_name,undertone,best_seasons",
    'Cloud Matte Stick,BrandA,lipstick,Cloud Formulation,matte,blur_matte,#C85A60,01 Rose,Neutral,"Light Summer"',
    'Jelly Gloss Stick,BrandB,lipstick,Jelly Formulation,glossy,mirror_gloss,#C85A60,02 Gloss,Neutral,"Light Summer"',
  ].join("\n");

  const products = parseProductCatalogCsv(extendedCsv);
  const browseItem = catalogProductToBrowseItem(products[0]);
  assert.equal(browseItem.textureCategory, "matte");
  assert.equal(browseItem.finish, "blur_matte");

  const matched = matchProducts("#C85A60", products, {
    productType: "lipstick",
    lipBaseLab: [46, 16, 10], // darker natural lip substrate
    topK: 5,
  });
  assert.equal(matched.length, 2);

  const matteMatch = matched.find((m) => m.textureCategory === "matte");
  const glossyMatch = matched.find((m) => m.textureCategory === "glossy");
  assert.ok(matteMatch && glossyMatch);
  assert.equal(matteMatch.finish, "blur_matte");
  assert.equal(glossyMatch.finish, "mirror_gloss");
  assert.notEqual(
    matteMatch.renderedHex,
    glossyMatch.renderedHex,
    "Canonical matte vs glossy Kubelka-Munk fallback should produce distinct opacity on dark lips"
  );

  // Direct Kubelka-Munk check: matte hides dark substrate more strongly than glossy
  const darkLip: [number, number, number] = [95, 58, 58];
  const brightCoral: [number, number, number] = [232, 125, 118];
  const kmMatte = kubelkaMunkLipBlend(darkLip, brightCoral, {
    textureType: "Unknown New Formula",
    texture: "matte",
  });
  const kmGlossy = kubelkaMunkLipBlend(darkLip, brightCoral, {
    textureType: "Unknown New Formula",
    texture: "glossy",
  });
  assert.ok(
    kmMatte[0] > kmGlossy[0],
    `Expected opaque matte red channel (${kmMatte[0]}) > translucent glossy (${kmGlossy[0]}) over dark lips`
  );
});

test("normalization helpers handle canonical and edge-case inputs deterministically", () => {
  assert.equal(normalizeProductTexture("matte"), "matte");
  assert.equal(normalizeProductTexture(" Satin "), "satin");
  assert.equal(normalizeProductTexture("GLOSSY"), "glossy");
  assert.equal(normalizeProductTexture(""), null);
  assert.equal(normalizeProductTexture("unknown_tex"), null);

  assert.equal(normalizeProductFinish("blur_matte"), "blur_matte");
  assert.equal(normalizeProductFinish("Luminous Satin"), "luminous_satin");
  assert.equal(normalizeProductFinish("mirror-gloss"), "mirror_gloss");
  assert.equal(normalizeProductFinish(""), null);

  const inferred = inferTextureAndFinish({
    product_type: "eyeshadow",
    texture_type: "Satin Eyeshadow",
    product_name: "Little Angel Palette",
  });
  assert.deepEqual(inferred, { texture: "satin", finish: "shimmer_pearl" });
});
