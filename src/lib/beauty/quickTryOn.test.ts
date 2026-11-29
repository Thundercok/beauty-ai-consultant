import test from "node:test";
import assert from "node:assert/strict";
import {
  QUICK_TRYON_INTENSITIES,
  canQuickTryOnProduct,
  pickNearbyQuickShades,
} from "./quickTryOn";
import type { MatchedProduct } from "./types";

function makeProduct(
  id: number,
  productType: string,
  hex: string,
  shade: string
): MatchedProduct {
  return {
    id,
    brand: "Romand",
    name: "Juicy Lasting Tint",
    shade,
    productType,
    texture: "Juicy Tint",
    hex,
    undertone: "Neutral",
    bestSeasons: ["Soft Autumn"],
    deltaE: 2.0,
    matchTier: "Great Match",
    renderedHex: hex,
  };
}

test("canQuickTryOnProduct supports lipstick and blush only", () => {
  assert.equal(canQuickTryOnProduct("lipstick"), true);
  assert.equal(canQuickTryOnProduct("blush"), true);
  assert.equal(canQuickTryOnProduct("foundation"), false);
  assert.equal(canQuickTryOnProduct("glasses"), false);
});

test("QUICK_TRYON_INTENSITIES strictly increase lip thickness and blush intensity", () => {
  assert.equal(QUICK_TRYON_INTENSITIES.length, 3);
  assert.ok(QUICK_TRYON_INTENSITIES[0].lipThickness < QUICK_TRYON_INTENSITIES[1].lipThickness);
  assert.ok(QUICK_TRYON_INTENSITIES[1].lipThickness < QUICK_TRYON_INTENSITIES[2].lipThickness);
  assert.ok(QUICK_TRYON_INTENSITIES[0].blushIntensity < QUICK_TRYON_INTENSITIES[1].blushIntensity);
  assert.ok(QUICK_TRYON_INTENSITIES[1].blushIntensity < QUICK_TRYON_INTENSITIES[2].blushIntensity);
});

test("pickNearbyQuickShades starts with active product, stays in same category, and respects limit", () => {
  const active = makeProduct(1, "lipstick", "#C85A53", "01 Figfig");
  const pool: MatchedProduct[] = [
    active,
    makeProduct(2, "lipstick", "#C4544F", "02 Close Rose"),
    makeProduct(3, "lipstick", "#A93D38", "03 Deep Rose"),
    makeProduct(4, "lipstick", "#4B2B82", "04 Distant Plum"),
    makeProduct(5, "blush", "#E89999", "Blush Pink"),
    makeProduct(6, "lipstick", "#D86E66", "05 Soft Coral"),
  ];

  const picked = pickNearbyQuickShades(active, pool, 4);
  assert.equal(picked.length, 4);
  assert.equal(picked[0].id, active.id);
  assert.equal(picked.every((p) => p.productType === "lipstick"), true);
  // Distant plum should be ordered after closer rose/coral shades
  assert.equal(picked.some((p) => p.id === 4), false);
});
