import test from "node:test";
import assert from "node:assert/strict";
import {
  FULL_FACE_LOOK_PRESETS,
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
    bestSeasons: "Soft Autumn",
    deltaE: 2.0,
    matchTier: "Great Match",
    renderedHex: hex,
  };
}

test("canQuickTryOnProduct supports lipstick, blush, and eyeshadow", () => {
  assert.equal(canQuickTryOnProduct("lipstick"), true);
  assert.equal(canQuickTryOnProduct("blush"), true);
  assert.equal(canQuickTryOnProduct("eyeshadow"), true);
  assert.equal(canQuickTryOnProduct("foundation"), false);
  assert.equal(canQuickTryOnProduct("glasses"), false);
});

test("QUICK_TRYON_INTENSITIES strictly increase lip thickness, blush, and eyeshadow intensity", () => {
  assert.equal(QUICK_TRYON_INTENSITIES.length, 3);
  assert.ok(QUICK_TRYON_INTENSITIES[0].lipThickness < QUICK_TRYON_INTENSITIES[1].lipThickness);
  assert.ok(QUICK_TRYON_INTENSITIES[1].lipThickness < QUICK_TRYON_INTENSITIES[2].lipThickness);
  assert.ok(QUICK_TRYON_INTENSITIES[0].blushIntensity < QUICK_TRYON_INTENSITIES[1].blushIntensity);
  assert.ok(QUICK_TRYON_INTENSITIES[1].blushIntensity < QUICK_TRYON_INTENSITIES[2].blushIntensity);
  assert.ok(
    QUICK_TRYON_INTENSITIES[0].eyeshadowIntensity < QUICK_TRYON_INTENSITIES[1].eyeshadowIntensity
  );
  assert.ok(
    QUICK_TRYON_INTENSITIES[1].eyeshadowIntensity < QUICK_TRYON_INTENSITIES[2].eyeshadowIntensity
  );
});

test("FULL_FACE_LOOK_PRESETS progress smoothly from bare glow to full party glam", () => {
  assert.equal(FULL_FACE_LOOK_PRESETS.length, 4);
  const bare = FULL_FACE_LOOK_PRESETS[0];
  const party = FULL_FACE_LOOK_PRESETS[3];
  assert.equal(bare.lipEnabled, true);
  assert.equal(bare.blushEnabled, false);
  assert.equal(bare.eyeshadowEnabled, false);
  assert.equal(party.lipEnabled, true);
  assert.equal(party.blushEnabled, true);
  assert.equal(party.eyeshadowEnabled, true);
  assert.ok(party.lipThickness > bare.lipThickness);
  assert.ok(party.eyeshadowIntensity > bare.eyeshadowIntensity);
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
  assert.equal(picked.some((p) => p.id === 4), false);
});
