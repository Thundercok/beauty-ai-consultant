import test from "node:test";
import assert from "node:assert/strict";
import {
  deltaEToDupeSimilarityPct,
  findAffordableDupes,
  selectViralDupeSources,
} from "./dupeFinder";
import type { CatalogProduct } from "./types";

const MOCK_CATALOG: CatalogProduct[] = [
  {
    id: 1,
    product_name: "Addict Lip Glow",
    brand: "Dior",
    product_type: "lipstick",
    texture_type: "Dewy Balm",
    texture: "glossy",
    finish: "sheer_balm",
    hex_color: "#C45B59",
    shade_name: "004 Rose Wood",
    undertone: "Neutral",
    best_seasons: "Soft Autumn",
  },
  {
    id: 2,
    product_name: "Juicy Lasting Tint",
    brand: "Romand",
    product_type: "lipstick",
    texture_type: "Juicy Tint",
    texture: "glossy",
    finish: "juicy_tint",
    hex_color: "#C55E5B",
    shade_name: "23 Nucadamia",
    undertone: "Neutral",
    best_seasons: "Soft Autumn",
  },
  {
    id: 3,
    product_name: "Air Fit Velvet Tint",
    brand: "Black Rouge",
    product_type: "lipstick",
    texture_type: "Velvet Tint",
    texture: "matte",
    finish: "velvet_matte",
    hex_color: "#BD5351",
    shade_name: "A12 Dashed Brown",
    undertone: "Warm",
    best_seasons: "Warm Autumn",
  },
  {
    id: 4,
    product_name: "Ink Mood Glowy Tint",
    brand: "Peripera",
    product_type: "lipstick",
    texture_type: "Juicy Tint",
    texture: "glossy",
    finish: "juicy_tint",
    hex_color: "#3F1B6B",
    shade_name: "99 Deep Violet",
    undertone: "Cool",
    best_seasons: "Deep Winter",
  },
  {
    id: 5,
    product_name: "Rouge Pur Couture",
    brand: "YSL",
    product_type: "lipstick",
    texture_type: "Satin Lipstick",
    texture: "satin",
    finish: "luminous_satin",
    hex_color: "#C45B58",
    shade_name: "1966 Rouge Libre",
    undertone: "Neutral",
    best_seasons: "Soft Autumn",
  },
  {
    id: 6,
    product_name: "Better Than Cheek",
    brand: "Romand",
    product_type: "blush",
    texture_type: "Powder Blush",
    texture: "matte",
    finish: "powder_matte",
    hex_color: "#C45B59",
    shade_name: "C02 Blueberry Chip",
    undertone: "Neutral",
    best_seasons: "Soft Summer",
  },
  {
    id: 7,
    product_name: "Soft Pinch Liquid Blush",
    brand: "Rare Beauty",
    product_type: "blush",
    texture_type: "Liquid Blush",
    texture: "satin",
    finish: "soft_satin",
    hex_color: "#D88986",
    shade_name: "Hope",
    undertone: "Neutral",
    best_seasons: "Soft Summer",
  },
];

test("deltaEToDupeSimilarityPct is strictly non-increasing and bounded [40, 99]", () => {
  const d0 = deltaEToDupeSimilarityPct(0);
  const d1 = deltaEToDupeSimilarityPct(1.5);
  const d4 = deltaEToDupeSimilarityPct(4.0);
  const d10 = deltaEToDupeSimilarityPct(10.0);
  const d30 = deltaEToDupeSimilarityPct(30.0);

  assert.equal(d0, 99);
  assert.ok(d0 >= d1 && d1 >= d4 && d4 >= d10 && d10 >= d30);
  assert.ok(d30 >= 40);
});

test("findAffordableDupes stays in same product category, excludes luxury/self, and ranks closest twin first", () => {
  const dior = MOCK_CATALOG[0];
  const dupes = findAffordableDupes(dior, MOCK_CATALOG, { limit: 3 });

  assert.equal(dupes.length, 3);
  // Same category only (no blush id=6), no self (id=1), and prefers budget over luxury YSL (id=5)
  assert.ok(dupes.every((d) => d.product.productType === "lipstick"));
  assert.ok(dupes.every((d) => d.product.id !== dior.id));
  assert.ok(dupes.every((d) => d.product.brand !== "YSL"));
  assert.equal(dupes[0].product.id, 2); // Romand glossy near-identical shade
  assert.ok(dupes[0].similarityPct >= 94);
  assert.ok(dupes[0].estimatedSavingsK >= 600);
  assert.match(dupes[0].savingsLabelVi, /Tiết kiệm/);
  // Close brick/rose shades rank ahead of distant deep violet
  assert.equal(dupes[2].product.id, 4);
});

test("selectViralDupeSources prioritizes luxury viral brands first across tryable categories", () => {
  const sources = selectViralDupeSources(MOCK_CATALOG, 4);
  assert.ok(sources.length >= 3);
  assert.equal(sources[0].brand, "Dior");
  assert.ok(sources.some((s) => s.brand === "YSL"));
  assert.ok(sources.some((s) => s.brand === "Rare Beauty"));
});
