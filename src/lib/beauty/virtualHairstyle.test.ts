import assert from "node:assert/strict";
import test from "node:test";
import {
  applyVirtualHairstyleToRgba,
  HAIRSTYLE_PRESETS,
  hasActiveVirtualHairstyle,
  recommendHairstyleForFaceShape,
  sampleNaturalHairRgb,
} from "./virtualHairstyle";
import type { FaceLandmarksBox } from "./types";

const TEST_BOX: FaceLandmarksBox = {
  centerX: 0.5,
  centerY: 0.52,
  faceWidth: 0.44,
  faceHeight: 0.62,
  jawRatio: 0.82,
  foreheadRatio: 1.04,
  lipCenterY: 0.68,
  lipWidth: 0.16,
};

function makeSyntheticPortrait(width = 160, height = 160) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const hairMask = new Uint8Array(width * height);
  const foreheadMask = new Uint8Array(width * height);
  const skinMask = new Uint8Array(width * height);
  const faceHullMask = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      if (y < 42 && x >= 35 && x <= 125) {
        rgba[o] = 34;
        rgba[o + 1] = 28;
        rgba[o + 2] = 24;
        rgba[o + 3] = 255;
        hairMask[idx] = 1;
      } else if (y >= 42 && y < 74 && x >= 45 && x <= 115) {
        rgba[o] = 216;
        rgba[o + 1] = 182;
        rgba[o + 2] = 158;
        rgba[o + 3] = 255;
        foreheadMask[idx] = 1;
        skinMask[idx] = 1;
        faceHullMask[idx] = 1;
      } else if (y >= 74 && y < 130 && x >= 45 && x <= 115) {
        rgba[o] = 212;
        rgba[o + 1] = 176;
        rgba[o + 2] = 152;
        rgba[o + 3] = 255;
        skinMask[idx] = 1;
        faceHullMask[idx] = 1;
      } else {
        rgba[o] = 235;
        rgba[o + 1] = 233;
        rgba[o + 2] = 228;
        rgba[o + 3] = 255;
      }
    }
  }

  return { rgba, hairMask, foreheadMask, skinMask, faceHullMask, width, height };
}

test("hasActiveVirtualHairstyle detects inactive vs active cut or dye options", () => {
  assert.equal(hasActiveVirtualHairstyle({ styleId: "original", colorHex: null }), false);
  assert.equal(hasActiveVirtualHairstyle({ styleId: "curtain_bangs", colorHex: null }), true);
  assert.equal(hasActiveVirtualHairstyle({ styleId: "original", colorHex: "#6B442A" }), true);
});

test("applyVirtualHairstyleToRgba returns original buffer untouched when inactive", () => {
  const p = makeSyntheticPortrait();
  const out = applyVirtualHairstyleToRgba(p.rgba, p.width, p.height, null, TEST_BOX, {
    styleId: "original",
    colorHex: null,
  });
  assert.equal(out, p.rgba);
});

test("sampleNaturalHairRgb measures dark hair pixels while ignoring forehead skin", () => {
  const p = makeSyntheticPortrait();
  const rgb = sampleNaturalHairRgb(
    p.rgba,
    p.width,
    p.height,
    p.hairMask,
    p.foreheadMask,
    p.skinMask
  );
  assert.ok(rgb[0] >= 28 && rgb[0] <= 42, `unexpected hair R: ${rgb[0]}`);
  assert.ok(rgb[2] < 35, `unexpected hair B: ${rgb[2]}`);
});

test("hair dye tints hairMask pixels while strictly leaving foreheadMask skin unchanged", () => {
  const p = makeSyntheticPortrait();
  const out = applyVirtualHairstyleToRgba(
    p.rgba,
    p.width,
    p.height,
    null,
    TEST_BOX,
    { styleId: "original", colorHex: "#8C4A2F", colorStrength: 0.72 },
    {
      hairMask: p.hairMask,
      foreheadMask: p.foreheadMask,
      skinMask: p.skinMask,
      faceHullMask: p.faceHullMask,
    }
  );

  const hairPixel = (20 * p.width + 80) * 4;
  assert.ok(
    out[hairPixel] > p.rgba[hairPixel] + 20,
    `expected hair pixel to warm up: ${p.rgba[hairPixel]} -> ${out[hairPixel]}`
  );

  const foreheadPixel = (58 * p.width + 80) * 4;
  assert.equal(out[foreheadPixel], p.rgba[foreheadPixel]);
  assert.equal(out[foreheadPixel + 1], p.rgba[foreheadPixel + 1]);
  assert.equal(out[foreheadPixel + 2], p.rgba[foreheadPixel + 2]);
});

test("all hairstyle cuts render bit-identically and never mutate the source buffer", () => {
  const p = makeSyntheticPortrait();
  const originalCopy = new Uint8ClampedArray(p.rgba);

  for (const preset of HAIRSTYLE_PRESETS) {
    if (preset.id === "original") continue;
    const run1 = applyVirtualHairstyleToRgba(
      p.rgba,
      p.width,
      p.height,
      null,
      TEST_BOX,
      { styleId: preset.id, colorHex: null },
      { hairMask: p.hairMask, foreheadMask: p.foreheadMask, skinMask: p.skinMask }
    );
    const run2 = applyVirtualHairstyleToRgba(
      p.rgba,
      p.width,
      p.height,
      null,
      TEST_BOX,
      { styleId: preset.id, colorHex: null },
      { hairMask: p.hairMask, foreheadMask: p.foreheadMask, skinMask: p.skinMask }
    );

    assert.deepEqual(run1, run2, `non-deterministic output for ${preset.id}`);
    let diffCount = 0;
    for (let i = 0; i < run1.length; i += 4) {
      if (Math.abs(run1[i] - p.rgba[i]) > 8) diffCount++;
    }
    assert.ok(diffCount > 80, `expected visible hair cut pixels for ${preset.id}, got ${diffCount}`);
  }

  assert.deepEqual(p.rgba, originalCopy);
});

test("recommendHairstyleForFaceShape returns a non-original valid preset for every face shape", () => {
  const validIds = new Set(HAIRSTYLE_PRESETS.map((p) => p.id));
  for (const shape of ["Oval", "Round", "Square", "Heart", "Oblong", "Diamond"] as const) {
    const rec = recommendHairstyleForFaceShape(shape);
    assert.ok(validIds.has(rec));
    assert.notEqual(rec, "original");
  }
});

test("CIELAB hair dye preserves deep root shadows without fake flat lift or glow", () => {
  const p = makeSyntheticPortrait();
  // Create a deep shadow root strip (y: 6..15) and a midtone hair band (y: 18..34)
  for (let y = 6; y <= 15; y++) {
    for (let x = 40; x <= 120; x++) {
      const o = (y * p.width + x) * 4;
      p.rgba[o] = 10;
      p.rgba[o + 1] = 9;
      p.rgba[o + 2] = 9;
    }
  }
  for (let y = 18; y <= 34; y++) {
    for (let x = 40; x <= 120; x++) {
      const o = (y * p.width + x) * 4;
      p.rgba[o] = 52;
      p.rgba[o + 1] = 44;
      p.rgba[o + 2] = 40;
    }
  }

  const out = applyVirtualHairstyleToRgba(
    p.rgba,
    p.width,
    p.height,
    null,
    TEST_BOX,
    { styleId: "original", colorHex: "#9C5B36", colorStrength: 0.72 },
    {
      hairMask: p.hairMask,
      foreheadMask: p.foreheadMask,
      skinMask: p.skinMask,
      faceHullMask: p.faceHullMask,
    }
  );

  const rootO = (10 * p.width + 80) * 4;
  const midO = (26 * p.width + 80) * 4;
  const rootLuma = 0.299 * out[rootO] + 0.587 * out[rootO + 1] + 0.114 * out[rootO + 2];
  const midLuma = 0.299 * out[midO] + 0.587 * out[midO + 1] + 0.114 * out[midO + 2];

  // Deep shadow must remain genuinely dark (no flat washout/glow) and stay significantly darker than midtone
  assert.ok(rootLuma < 45, `Expected deep root shadow to stay dark, got luma ${rootLuma.toFixed(1)}`);
  assert.ok(
    midLuma - rootLuma > 25,
    `Expected strong shadow-to-midtone contrast, got root=${rootLuma.toFixed(1)} vs mid=${midLuma.toFixed(1)}`
  );
  // Midtone should shift clearly warmer (R > B) matching #9C5B36
  assert.ok(out[midO] > out[midO + 2] + 15, `Expected warm hue transfer on midtone: [${out[midO]}, ${out[midO + 1]}, ${out[midO + 2]}]`);
});

test("virtual hairstyle strands on natural black hair render without fake white specular stripes", () => {
  const p = makeSyntheticPortrait();
  // Pure natural black hair pixels
  for (let y = 0; y < 42; y++) {
    for (let x = 35; x <= 125; x++) {
      const o = (y * p.width + x) * 4;
      p.rgba[o] = 22;
      p.rgba[o + 1] = 21;
      p.rgba[o + 2] = 23;
    }
  }

  const out = applyVirtualHairstyleToRgba(
    p.rgba,
    p.width,
    p.height,
    null,
    TEST_BOX,
    { styleId: "wispy_bangs", colorHex: null },
    {
      hairMask: p.hairMask,
      foreheadMask: p.foreheadMask,
      skinMask: p.skinMask,
      faceHullMask: p.faceHullMask,
    }
  );

  // Any newly darkened strand pixel on the forehead should be realistic dark hair, never an artificial white-glow highlight
  let darkenedPixels = 0;
  let fakeBrightGlarePixels = 0;
  for (let y = 42; y < 68; y++) {
    for (let x = 50; x <= 110; x++) {
      const o = (y * p.width + x) * 4;
      const beforeLuma = 0.299 * p.rgba[o] + 0.587 * p.rgba[o + 1] + 0.114 * p.rgba[o + 2];
      const afterLuma = 0.299 * out[o] + 0.587 * out[o + 1] + 0.114 * out[o + 2];
      if (afterLuma < beforeLuma - 35) {
        darkenedPixels++;
      } else if (afterLuma > beforeLuma + 4) {
        fakeBrightGlarePixels++;
      }
    }
  }

  assert.ok(darkenedPixels > 40, `Expected visible wispy_bangs strands, got ${darkenedPixels} pixels`);
  assert.equal(
    fakeBrightGlarePixels,
    0,
    `Expected zero fake brightening/glare on forehead from black hair strands, got ${fakeBrightGlarePixels}`
  );
});

