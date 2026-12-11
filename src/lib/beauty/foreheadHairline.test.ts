import assert from "node:assert/strict";
import test from "node:test";
import { buildFaceSpotlightMap } from "./faceSpotlight";
import {
  BROW_ARCH_INDICES,
  FOREHEAD_SKIN_REFERENCE_INDICES,
  INNER_LIP_INDICES,
  OUTER_LIP_INDICES,
  SKIN_LANDMARKS,
  UPPER_FOREHEAD_INDICES,
  separateForeheadFromHairline,
} from "./neuralLandmarks";
import {
  detectInitialFaceBox,
  enforceForeheadHairlineSeparation,
  interpolateHairlineYAtX,
  runPortraitAnalysisPipeline,
} from "./portraitPipeline";

function makeSyntheticNeuralLandmarks(width: number, height: number): Array<[number, number, number]> {
  const cx = width * 0.5;
  const cy = height * 0.54;
  const rx = width * 0.26;
  const ry = height * 0.34;
  const lm: Array<[number, number, number]> = Array.from({ length: 468 }, () => [cx, cy, 0]);

  // Populate face oval SKIN_LANDMARKS
  const ovalCount = SKIN_LANDMARKS.length;
  for (let i = 0; i < ovalCount; i++) {
    const angle = -Math.PI / 2 + (i / ovalCount) * Math.PI * 2;
    const idx = SKIN_LANDMARKS[i];
    lm[idx] = [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry, 0];
  }

  // Exact upper forehead rim (left-to-right at y ~ cy - ry)
  UPPER_FOREHEAD_INDICES.forEach((idx, i) => {
    const t = (i / (UPPER_FOREHEAD_INDICES.length - 1)) * 2 - 1;
    const x = cx + t * rx * 0.72;
    const y = cy - ry * 0.96 + t * t * ry * 0.16;
    lm[idx] = [x, y, 0];
  });

  // Supra-orbital brow arch (below forehead skin)
  BROW_ARCH_INDICES.forEach((idx, i) => {
    const t = (i / (BROW_ARCH_INDICES.length - 1)) * 2 - 1;
    const x = cx + t * rx * 0.68;
    const y = cy - ry * 0.34 + t * t * ry * 0.06;
    lm[idx] = [x, y, 0];
  });

  // Inner forehead & cheek skin reference landmarks
  const refOffsets: Array<[number, number]> = [
    [0, -0.62],
    [-0.22, -0.6],
    [0.22, -0.6],
    [-0.36, -0.58],
    [0.36, -0.58],
    [-0.45, 0.12],
    [0.45, 0.12],
    [-0.3, 0.16],
    [0.3, 0.16],
  ];
  FOREHEAD_SKIN_REFERENCE_INDICES.forEach((idx, i) => {
    const [ox, oy] = refOffsets[i] ?? [0, 0];
    lm[idx] = [cx + ox * rx, cy + oy * ry, 0];
  });

  // Key face-shape & feature landmarks
  lm[10] = [cx, cy - ry * 0.96, 0];
  lm[152] = [cx, cy + ry * 0.98, 0];
  lm[234] = [cx - rx, cy + ry * 0.02, 0];
  lm[454] = [cx + rx, cy + ry * 0.02, 0];
  lm[172] = [cx - rx * 0.76, cy + ry * 0.56, 0];
  lm[397] = [cx + rx * 0.76, cy + ry * 0.56, 0];
  lm[54] = [cx - rx * 0.72, cy - ry * 0.8, 0];
  lm[284] = [cx + rx * 0.72, cy - ry * 0.8, 0];

  // Eyes & lips
  [33, 160, 158, 133, 153, 144].forEach((idx, i) => {
    const a = (i / 6) * Math.PI * 2;
    lm[idx] = [cx - rx * 0.36 + Math.cos(a) * rx * 0.12, cy - ry * 0.14 + Math.sin(a) * ry * 0.05, 0];
  });
  [362, 385, 387, 263, 373, 380].forEach((idx, i) => {
    const a = (i / 6) * Math.PI * 2;
    lm[idx] = [cx + rx * 0.36 + Math.cos(a) * rx * 0.12, cy - ry * 0.14 + Math.sin(a) * ry * 0.05, 0];
  });
  [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146].forEach(
    (idx, i, arr) => {
      const a = (i / arr.length) * Math.PI * 2;
      lm[idx] = [cx + Math.cos(a) * rx * 0.32, cy + ry * 0.44 + Math.sin(a) * ry * 0.09, 0];
    }
  );
  INNER_LIP_INDICES.forEach((idx, i) => {
    lm[idx] = [cx + (i - 2.5) * 3, cy + ry * 0.44, 0];
  });
  OUTER_LIP_INDICES.forEach((idx, i) => {
    lm[idx] = [cx + (i - 3.5) * 4, cy + ry * 0.48, 0];
  });

  // Nose
  lm[6] = [cx, cy - ry * 0.14, 0];
  lm[1] = [cx, cy + ry * 0.18, 0];
  lm[48] = [cx - rx * 0.16, cy + ry * 0.2, 0];
  lm[278] = [cx + rx * 0.16, cy + ry * 0.2, 0];

  return lm;
}

function buildFaceWithHairline(width: number, height: number, trueHairlineY: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cx = width * 0.5;
  const cy = height * 0.54;
  const rx = width * 0.29;
  const ry = height * 0.4;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const inHead = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.08;
      if (inHead && y <= trueHairlineY) {
        // Dark natural hair above trueHairlineY
        rgba[idx] = 34;
        rgba[idx + 1] = 28;
        rgba[idx + 2] = 26;
        rgba[idx + 3] = 255;
      } else if (inHead) {
        // Warm realistic skin on forehead & cheeks
        rgba[idx] = 216;
        rgba[idx + 1] = 172;
        rgba[idx + 2] = 142;
        rgba[idx + 3] = 255;
      } else {
        // Neutral wall background
        rgba[idx] = 225;
        rgba[idx + 1] = 222;
        rgba[idx + 2] = 216;
        rgba[idx + 3] = 255;
      }
    }
  }
  return rgba;
}

test("separateForeheadFromHairline distinguishes high bare forehead skin from true crown hair", () => {
  const width = 160;
  const height = 200;
  const lm = makeSyntheticNeuralLandmarks(width, height);
  const nominalForeheadTopY = lm[10][1]; // ~42.7px
  // High forehead: bare skin continues ~12px ABOVE nominal landmark 10 before dark hair begins
  const trueHairlineY = Math.round(nominalForeheadTopY - 12);
  const rgba = buildFaceWithHairline(width, height, trueHairlineY);

  const boundary = separateForeheadFromHairline(rgba, width, height, lm);

  assert.ok(
    Math.abs(boundary.hairlineY - trueHairlineY) <= 5,
    `Expected hairlineY near ${trueHairlineY}, got ${boundary.hairlineY}`
  );
  assert.ok(
    boundary.foreheadTopY > boundary.hairlineY,
    `foreheadTopY (${boundary.foreheadTopY}) must sit strictly below hairlineY (${boundary.hairlineY})`
  );
  assert.equal(boundary.hasForeheadBangs, false);
  assert.ok(boundary.boundaryConfidence >= 0.5);

  const box = detectInitialFaceBox(rgba, width, height);
  const report = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "none",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: lm,
    seed: "high-forehead-test",
  });

  assert.ok(report.foreheadMask && report.hairMask && report.foreheadHairline);
  // Forehead mask and hair mask must be strictly disjoint everywhere
  let overlap = 0;
  for (let i = 0; i < width * height; i++) {
    if (report.foreheadMask[i] && report.hairMask[i]) overlap++;
  }
  assert.equal(overlap, 0, "foreheadMask and hairMask must never overlap");

  // Mid-forehead pixel (strictly skin) must be foreheadMask=1, hairMask=0
  const midForeheadY = Math.round((nominalForeheadTopY + boundary.browArchY) / 2);
  const midForeheadIdx = midForeheadY * width + Math.round(width * 0.5);
  assert.equal(report.foreheadMask[midForeheadIdx], 1, "Mid-forehead skin must be classified as forehead");
  assert.equal(report.hairMask[midForeheadIdx], 0, "Mid-forehead skin must never be classified as hair");

  // Pixel clearly above trueHairlineY (crown hair) must be hairMask=1, foreheadMask=0
  const crownHairY = Math.max(2, trueHairlineY - 6);
  const crownHairIdx = crownHairY * width + Math.round(width * 0.5);
  assert.equal(report.hairMask[crownHairIdx], 1, "Crown hair above hairline must be classified as hair");
  assert.equal(report.foreheadMask[crownHairIdx], 0, "Crown hair must not be classified as forehead");
});

test("separateForeheadFromHairline detects low bangs and excludes hair from forehead skin sampling", () => {
  const width = 160;
  const height = 200;
  const lm = makeSyntheticNeuralLandmarks(width, height);
  const nominalForeheadTopY = lm[10][1];
  // Low bangs drop ~14px below landmark 10 onto the upper forehead
  const bangsBottomY = Math.round(nominalForeheadTopY + 14);
  const rgba = buildFaceWithHairline(width, height, bangsBottomY);

  const boundary = separateForeheadFromHairline(rgba, width, height, lm);
  assert.equal(boundary.hasForeheadBangs, true);
  assert.ok(
    Math.abs(boundary.hairlineY - bangsBottomY) <= 5,
    `Expected bangs hairline near ${bangsBottomY}, got ${boundary.hairlineY}`
  );

  const box = detectInitialFaceBox(rgba, width, height);
  const report = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "none",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: lm,
    seed: "bangs-separation-test",
  });

  // Hair pixels inside bangs must be excluded from skinMask
  const bangsSampleIdx = Math.round(nominalForeheadTopY + 5) * width + Math.round(width * 0.5);
  assert.equal(report.hairMask?.[bangsSampleIdx], 1);
  assert.equal(report.skinMask[bangsSampleIdx], 0);

  // Spotlight hair_frame stays lateral and never centers over the forehead
  const map = buildFaceSpotlightMap({
    width,
    height,
    neuralLandmarks: lm,
    box,
    faceShape: report.faceShape.primary,
    foreheadHairline: report.foreheadHairline ?? null,
  });
  assert.equal(map.regions.hair_frame.ellipses.length, 2);
  assert.ok(map.regions.hair_frame.ellipses[0].cx < lm[54][0]);
  assert.ok(map.regions.hair_frame.ellipses[1].cx > lm[284][0]);
});

test("interpolateHairlineYAtX and enforceForeheadHairlineSeparation forbid hairMask bleed onto forehead coordinates", () => {
  const curve: Array<[number, number]> = [
    [40, 50],
    [80, 42],
    [120, 50],
  ];
  assert.equal(interpolateHairlineYAtX(curve, 39), null);
  assert.equal(interpolateHairlineYAtX(curve, 121), null);
  assert.equal(interpolateHairlineYAtX(curve, 60), 46);
  assert.equal(interpolateHairlineYAtX(curve, 80), 42);

  // Full pipeline check in fallback mode (no neural landmarks): zero forehead/transition pixels may be labeled hair
  const width = 160;
  const height = 200;
  const trueHairlineY = 36;
  const rgba = buildFaceWithHairline(width, height, trueHairlineY);
  const box = detectInitialFaceBox(rgba, width, height);
  const fallbackReport = runPortraitAnalysisPipeline(rgba, width, height, box, {
    wbMethod: "none",
    occasion: "daily",
    texture: "combination",
    seed: "fallback-hairline-separation-test",
  });

  assert.ok(fallbackReport.foreheadMask && fallbackReport.hairMask && fallbackReport.foreheadHairline);
  const fh = fallbackReport.foreheadHairline;
  const sorted = [...fh.hairlineCurve].sort((a, b) => a[0] - b[0]);
  const xMin = Math.max(0, Math.floor(sorted[0][0]));
  const xMax = Math.min(width - 1, Math.ceil(sorted[sorted.length - 1][0]));
  const browLimit = Math.min(height - 1, Math.ceil(fh.browArchY));

  let leakedHairPixelsOnForehead = 0;
  for (let x = xMin; x <= xMax; x++) {
    const hY = interpolateHairlineYAtX(sorted, x);
    if (hY === null) continue;
    for (let y = Math.floor(hY); y <= browLimit; y++) {
      if (fallbackReport.hairMask[y * width + x]) leakedHairPixelsOnForehead++;
    }
  }
  assert.equal(
    leakedHairPixelsOnForehead,
    0,
    "No pixel at or below the interpolated hairline coordinate down to brow arch may remain in hairMask"
  );

  // Direct enforcement test: even if hairMask is polluted with forehead skin pixels, enforceForeheadHairlineSeparation scrubs them
  const pollutedHair = new Uint8Array(fallbackReport.hairMask);
  const foreheadCopy = new Uint8Array(fallbackReport.foreheadMask);
  const hullCopy = new Uint8Array(fallbackReport.faceHullMask);
  const exclCopy = new Uint8Array(width * height);
  const midX = Math.round((xMin + xMax) / 2);
  const midY = Math.round((fh.hairlineY + fh.browArchY) / 2);
  pollutedHair[midY * width + midX] = 1;
  // Also pollute a skin pixel 2px above nominal hairline if it matches skin color
  const highSkinY = Math.max(trueHairlineY + 2, Math.floor(fh.hairlineY) - 2);
  if (highSkinY < fh.hairlineY && highSkinY > trueHairlineY) {
    pollutedHair[highSkinY * width + midX] = 1;
  }

  enforceForeheadHairlineSeparation({
    width,
    height,
    rgba,
    foreheadHairline: fh,
    faceHullMask: hullCopy,
    featureExclusionMask: exclCopy,
    foreheadMask: foreheadCopy,
    hairMask: pollutedHair,
  });

  assert.equal(pollutedHair[midY * width + midX], 0);
  assert.equal(foreheadCopy[midY * width + midX], 1);
});

