import assert from "node:assert/strict";
import test from "node:test";
import {
  estimateNonskinIlluminant,
  estimateNonskinIlluminantWithDiagnostics,
} from "./colorConstancy";
import { buildDevDiagnosticsSnapshot } from "./devConsoleState";
import { runPortraitAnalysisPipeline } from "./portraitPipeline";
import type { FaceLandmarksBox } from "./types";

const STANDARD_BOX: FaceLandmarksBox = {
  centerX: 0.5,
  centerY: 0.5,
  faceWidth: 0.36,
  faceHeight: 0.44,
  jawRatio: 0.8,
  foreheadRatio: 1.0,
  lipCenterY: 0.62,
  lipWidth: 0.12,
};

function makeSolidRgba(
  width: number,
  height: number,
  rgb: [number, number, number]
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    rgba[o] = rgb[0];
    rgba[o + 1] = rgb[1];
    rgba[o + 2] = rgb[2];
    rgba[o + 3] = 255;
  }
  return rgba;
}

function makeSyntheticPortrait(params: {
  width: number;
  height: number;
  bgRgb: [number, number, number];
  bgAltRgb?: [number, number, number];
  skinRgb: [number, number, number];
}): Uint8ClampedArray {
  const { width, height, bgRgb, bgAltRgb = bgRgb, skinRgb } = params;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cx = width * STANDARD_BOX.centerX;
  const cy = height * STANDARD_BOX.centerY;
  const rx = (width * STANDARD_BOX.faceWidth) / 2;
  const ry = (height * STANDARD_BOX.faceHeight) / 2;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const inFace = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0;
      const color = inFace
        ? skinRgb
        : (Math.floor(x / 6) + Math.floor(y / 6)) % 2 === 0
          ? bgRgb
          : bgAltRgb;
      rgba[o] = color[0];
      rgba[o + 1] = color[1];
      rgba[o + 2] = color[2];
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

test("estimateNonskinIlluminantWithDiagnostics matches legacy output and exposes neutral fallback", () => {
  const width = 20;
  const height = 20;
  const rgba = makeSolidRgba(width, height, [252, 252, 252]); // clipped everywhere
  const exclude = new Uint8Array(width * height);

  const legacy = estimateNonskinIlluminant(rgba, width, height, exclude, "grey_edge", 3.5);
  const res = estimateNonskinIlluminantWithDiagnostics(rgba, width, height, exclude, "grey_edge", 3.5);

  assert.deepEqual(res.illuminantLinear, legacy);
  assert.deepEqual(res.illuminantLinear, [1, 1, 1]);
  assert.equal(res.diagnostics.requestedMethod, "grey_edge");
  assert.equal(res.diagnostics.effectiveMethod, "neutral_fallback");
  assert.equal(res.diagnostics.selectedPool, "none");
  assert.equal(res.diagnostics.fallbackReason, "insufficient_valid_pixels");
  assert.equal(res.diagnostics.nonExcludedPixels, 400);
  assert.equal(res.diagnostics.validPixels, 0);
  assert.equal(res.diagnostics.activePixels, 0);
});

test("estimateNonskinIlluminantWithDiagnostics reports Grey-Edge to SoG fallback on narrow valid strip", () => {
  const width = 40;
  const height = 40;
  const rgba = makeSolidRgba(width, height, [180, 170, 155]);
  // Leave a 2px-tall unmasked horizontal strip of 80 neutral pixels: enough for valid/sog (>=50),
  // but 2x erosion leaves 0 interior pixels so Grey-Edge must fall back to SoG.
  const exclude = new Uint8Array(width * height).fill(1);
  for (let y = 10; y < 12; y++) {
    for (let x = 0; x < width; x++) {
      exclude[y * width + x] = 0;
    }
  }

  const legacy = estimateNonskinIlluminant(rgba, width, height, exclude, "grey_edge", 3.5);
  const res = estimateNonskinIlluminantWithDiagnostics(rgba, width, height, exclude, "grey_edge", 3.5);

  assert.deepEqual(res.illuminantLinear, legacy);
  assert.equal(res.diagnostics.requestedMethod, "grey_edge");
  assert.equal(res.diagnostics.effectiveMethod, "sog");
  assert.equal(res.diagnostics.selectedPool, "valid");
  assert.equal(res.diagnostics.fallbackReason, "insufficient_edge_pixels");
  assert.equal(res.diagnostics.edgePixels, 0);
  assert.equal(res.diagnostics.activePixels, 80);
});

test("estimateNonskinIlluminantWithDiagnostics tracks activeMeanSaturation and dim_neutral pool", () => {
  const width = 40;
  const height = 40;
  const exclude = new Uint8Array(width * height);

  // Colored green foliage background: valid, sat = (160 - 40) / 160 = 0.75 > 0.68 -> falls back to valid pool
  const greenBg = makeSolidRgba(width, height, [40, 160, 45]);
  const greenRes = estimateNonskinIlluminantWithDiagnostics(greenBg, width, height, exclude, "sog", 3.5);
  assert.equal(greenRes.diagnostics.selectedPool, "valid");
  assert.equal(greenRes.diagnostics.neutralPixels, 0);
  assert.equal(greenRes.diagnostics.neutralPixelRatio, 0);
  assert.ok(greenRes.diagnostics.activeMeanSaturation > 0.7);

  // Dim indoor neutral wall: maxCh=20, minCh=16 -> misses normal neutral (maxCh>=28) but hits dim_neutral
  const dimBg = makeSolidRgba(width, height, [20, 18, 16]);
  const dimRes = estimateNonskinIlluminantWithDiagnostics(dimBg, width, height, exclude, "sog", 3.5);
  assert.equal(dimRes.diagnostics.selectedPool, "dim_neutral");
  assert.equal(dimRes.diagnostics.dimNeutralPixels, 1600);
  assert.ok(dimRes.diagnostics.activeMeanSaturation <= 0.25);
});

test("runPortraitAnalysisPipeline populates measurementDiagnostics for WB none vs warm cast and mirrors to dev snapshot", () => {
  const width = 120;
  const height = 120;
  const warmRgba = makeSyntheticPortrait({
    width,
    height,
    bgRgb: [220, 175, 115],
    bgAltRgb: [170, 130, 82],
    skinRgb: [218, 168, 128],
  });

  const noWbReport = runPortraitAnalysisPipeline(warmRgba, width, height, STANDARD_BOX, {
    wbMethod: "none",
    occasion: "daily",
    texture: "combination",
    seed: "diag-test",
  });
  const noWbDiag = noWbReport.measurementDiagnostics;
  assert.ok(noWbDiag);
  assert.equal(noWbDiag.illuminant.requestedMethod, "none");
  assert.equal(noWbDiag.illuminant.effectiveMethod, "none");
  assert.equal(noWbDiag.skinSampling.postBradfordClippedPixels, 0);
  assert.equal(noWbDiag.skinSampling.usedRegionFallback, false);
  assert.deepEqual(noWbDiag.colorimetry.wbDeltaLab, [0, 0, 0]);
  assert.equal(noWbDiag.colorimetry.wbDeltaE, 0);
  assert.deepEqual(noWbDiag.colorimetry.rawSkinLab, noWbDiag.colorimetry.finalSkinLab);

  const wbReport = runPortraitAnalysisPipeline(warmRgba, width, height, STANDARD_BOX, {
    wbMethod: "planckian_grey_edge",
    occasion: "daily",
    texture: "combination",
    seed: "diag-test",
  });
  const wbDiag = wbReport.measurementDiagnostics;
  assert.ok(wbDiag);
  assert.equal(wbDiag.illuminant.requestedMethod, "grey_edge");
  assert.equal(wbDiag.illuminant.effectiveMethod, "grey_edge");
  assert.equal(wbDiag.illuminant.selectedPool, "neutral");
  assert.equal(wbDiag.illuminant.fallbackReason, null);
  assert.ok(wbDiag.illuminant.edgePixels >= 50);
  assert.ok(wbDiag.illuminant.activeMeanSaturation > 0.3);
  assert.ok(wbDiag.skinSampling.verifiedBeforeFilter > 60);
  assert.ok(wbDiag.skinSampling.postOutlierFilterCount >= wbDiag.skinSampling.finalSampleCount);
  assert.ok(
    wbDiag.skinSampling.rejectedOutlierRatio >= 0 && wbDiag.skinSampling.rejectedOutlierRatio <= 1
  );
  assert.ok(wbDiag.colorimetry.wbDeltaE > 1.0);
  assert.deepEqual(wbDiag.colorimetry.finalSkinLab, [
    wbReport.skinMetrics.L_star,
    wbReport.skinMetrics.a_star,
    wbReport.skinMetrics.b_star,
  ]);

  const snap = buildDevDiagnosticsSnapshot(
    "diag-test",
    {
      wbMethod: "planckian_grey_edge",
      catalogIlluminant: "D65",
      occasion: "daily",
      texture: "combination",
      landmarkStatus: "fallback",
      faceDetection: "found",
      imageWidth: width,
      imageHeight: height,
      sourceLabel: "synthetic",
      faceBox: STANDARD_BOX,
    },
    wbReport
  );
  assert.deepEqual(snap.measurements?.measurementDiagnostics, wbDiag);
});
