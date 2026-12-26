import { hexToLab, labToRgb, linearChannelToSrgb, rgbToHex, rgbToLab, srgbChannelToLinear } from "./bradfordCat";
import { extractRelativeChromophoresSrgb } from "./chromophores";
import {
  applyBradfordWhiteBalance,
  applyNaturalDaylightRelighting,
  buildBradfordRgbMatrix,
  buildDuvAwareMeasurementIlluminant,
  classifyLightingCondition,
  computeSignedDuv,
  estimateNonskinIlluminant,
  estimateNonskinIlluminantWithDiagnostics,
  illuminantLocusLinearRgb,
  measureFaceSideShadowAsymmetry,
  projectToPlanckianLocus,
} from "./colorConstancy";
import { buildSkinMetrics, classifyFaceShapeFromRatios, classifySeason, resolveGlowupProfile } from "./faceAnalysis";
import { analyzeNaturalHairColor } from "./hairColorAnalysis";
import {
  type LinearRgb,
  clippedChannels,
  estimateSkinChannelRatios,
  reconstructClippedPixel,
} from "./highlightRecovery";
import {
  runAdaptiveLightingEngine,
  selectLitSkinIndicesAdaptive,
  stabilizeLipLabUnderLowBlue,
} from "./lightingEngine";

export { analyzeNaturalHairColor };
import {
  FEATURE_POLYGONS,
  INNER_LIP_INDICES,
  OUTER_LIP_INDICES,
  SKIN_LANDMARKS,
  canonicalizeLandmarks,
  computeConvexHull,
  estimateFallbackForeheadHairline,
  fillPolygonMask,
  separateForeheadFromHairline,
} from "./neuralLandmarks";
import { ciede2000, blendTargetColorsLab } from "./productMatcher";
import {
  createSeededPrng,
  fnv1a32,
  hashRgbaInput,
  normalizeSeed,
  toHex32,
} from "./seededPrng";
import type {
  ConsultationReport,
  FaceLandmarksBox,
  ForeheadHairlineBoundary,
  IlluminantEstimationDiagnostics,
  MeasurementDiagnostics,
  OccasionType,
  PipelineDeterminismMetadata,
  RelightingExperimentReport,
  SkinTextureType,
  VnBeautyTransformResult,
  WhiteBalanceDiagnostics,
  WhiteBalanceMethod,
} from "./types";

function rgbToHsvOpenCv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : (d / max) * 255;
  return [h / 2, s, max];
}

function trimmedMean(values: number[], proportion = 0.1): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const trim = Math.floor(sorted.length * proportion);
  const core = trim > 0 && sorted.length > 2 * trim ? sorted.slice(trim, sorted.length - trim) : sorted;
  let sum = 0;
  for (let i = 0; i < core.length; i++) sum += core[i];
  return sum / core.length;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function detectInitialFaceBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): FaceLandmarksBox {
  const gridCols = 16;
  const gridRows = 16;
  const counts = new Float32Array(gridCols * gridRows);

  for (let y = Math.floor(height * 0.05); y < Math.floor(height * 0.85); y++) {
    const gy = Math.min(gridRows - 1, Math.floor((y / height) * gridRows));
    for (let x = Math.floor(width * 0.08); x < Math.floor(width * 0.92); x++) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];

      const [h, s, v] = rgbToHsvOpenCv(r, g, b);
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      const isHsvSkin = (h <= 25 || h >= 170) && s >= 18 && s <= 145 && v >= 65 && r - g <= 68;
      const isYccSkin = cr >= 133 && cr <= 170 && cb >= 80 && cb <= 128;

      if (isHsvSkin && isYccSkin) {
        const gx = Math.min(gridCols - 1, Math.floor((x / width) * gridCols));
        const upperWeight = y < height * 0.62 ? 1.25 : 0.7;
        counts[gy * gridCols + gx] += upperWeight;
      }
    }
  }

  let bestScore = -1;
  let peakGx = 8;
  let peakGy = 5;
  for (let gy = 1; gy < gridRows - 1; gy++) {
    for (let gx = 1; gx < gridCols - 1; gx++) {
      let localScore = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          localScore += counts[(gy + dy) * gridCols + (gx + dx)];
        }
      }
      if (localScore > bestScore) {
        bestScore = localScore;
        peakGx = gx;
        peakGy = gy;
      }
    }
  }

  if (bestScore < 20) {
    return {
      centerX: 0.5,
      centerY: 0.38,
      faceWidth: 0.34,
      faceHeight: 0.44,
      jawRatio: 0.8,
      foreheadRatio: 1.0,
      lipCenterY: 0.49,
      lipWidth: 0.13,
    };
  }

  const peakX = (peakGx + 0.5) / gridCols;
  const peakY = (peakGy + 0.5) / gridRows;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let localCount = 0;

  for (let y = 0; y < height; y++) {
    const ny = y / height;
    if (Math.abs(ny - peakY) > 0.24) continue;
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      if (Math.abs(nx - peakX) > 0.2) continue;
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const [h, s, v] = rgbToHsvOpenCv(r, g, b);
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (
        (h <= 25 || h >= 170) &&
        s >= 18 &&
        s <= 145 &&
        v >= 65 &&
        r - g <= 68 &&
        cr >= 133 &&
        cr <= 170 &&
        cb >= 80 &&
        cb <= 128
      ) {
        sumX += nx;
        sumY += ny;
        sumXX += nx * nx;
        sumYY += ny * ny;
        localCount++;
      }
    }
  }

  if (localCount < 40) {
    return {
      centerX: Number(peakX.toFixed(3)),
      centerY: Number(peakY.toFixed(3)),
      faceWidth: 0.28,
      faceHeight: 0.36,
      jawRatio: 0.8,
      foreheadRatio: 1.0,
      lipCenterY: Number(Math.min(0.85, peakY + 0.09).toFixed(3)),
      lipWidth: 0.11,
    };
  }

  const meanX = sumX / localCount;
  const meanY = sumY / localCount;
  const stdX = Math.sqrt(Math.max(0.001, sumXX / localCount - meanX * meanX));
  const stdY = Math.sqrt(Math.max(0.0015, sumYY / localCount - meanY * meanY));

  const faceWidth = Math.min(0.56, Math.max(0.18, stdX * 3.1));
  const faceHeight = Math.min(0.66, Math.max(0.24, stdY * 3.2));
  const lipCenterY = Math.min(0.85, meanY + faceHeight * 0.23);
  const lipWidth = Math.min(0.24, Math.max(0.07, faceWidth * 0.38));

  return {
    centerX: Number(meanX.toFixed(3)),
    centerY: Number(meanY.toFixed(3)),
    faceWidth: Number(faceWidth.toFixed(3)),
    faceHeight: Number(faceHeight.toFixed(3)),
    jawRatio: 0.8,
    foreheadRatio: 1.0,
    lipCenterY: Number(lipCenterY.toFixed(3)),
    lipWidth: Number(lipWidth.toFixed(3)),
  };
}

function drawCircleMask(mask: Uint8Array, width: number, height: number, cx: number, cy: number, radius: number) {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius));
  const r2 = radius * radius;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) {
        mask[y * width + x] = 1;
      }
    }
  }
}

/**
 * Piecewise-linear interpolation of the hairline Y coordinate for a given column `x`.
 * Returns `null` when `x` lies outside the forehead horizontal span.
 */
export function interpolateHairlineYAtX(
  hairlineCurve: Array<[number, number]>,
  x: number
): number | null {
  if (hairlineCurve.length === 0) return null;
  const sorted =
    hairlineCurve.length > 1 && hairlineCurve[0][0] > hairlineCurve[hairlineCurve.length - 1][0]
      ? [...hairlineCurve].sort((a, b) => a[0] - b[0])
      : hairlineCurve;
  const firstX = sorted[0][0];
  const lastX = sorted[sorted.length - 1][0];
  if (x < firstX || x > lastX) return null;
  if (sorted.length === 1) return sorted[0][1];

  for (let i = 0; i < sorted.length - 1; i++) {
    const [x0, y0] = sorted[i];
    const [x1, y1] = sorted[i + 1];
    if (x >= x0 && x <= x1) {
      const span = x1 - x0;
      if (span <= 1e-6) return Math.min(y0, y1);
      const t = (x - x0) / span;
      return y0 + (y1 - y0) * t;
    }
  }
  return sorted[sorted.length - 1][1];
}

function isLikelyForeheadSkinPixel(
  r: number,
  g: number,
  b: number,
  refLab: [number, number, number] | null
): boolean {
  if (!refLab) return false;
  const [l, a, bVal] = rgbToLab([r, g, b]);
  const dL = l - refLab[0];
  const dA = a - refLab[1];
  const dB = bVal - refLab[2];
  const deltaE = Math.hypot(dL, dA, dB);
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const yccSkin = r > 80 && g > 50 && r > g && cr >= 132 && cr <= 173 && cb >= 78 && cb <= 128;
  return yccSkin && dL > -11.5 && deltaE < 16.5;
}

/**
 * Enforces strict coordinate-level separation between the forehead skin plane and hair mask:
 * 1. Within the forehead horizontal span, every pixel at or below the interpolated hairline Y
 *    (including the separation margin buffer down to the brow arch) is strictly forbidden from `hairMask`.
 * 2. Above the hairline, bare forehead-skin-colored pixels extending past a rough curve cannot be labeled hair.
 * 3. Guarantees strict mutual exclusion (`foreheadMask[i] && hairMask[i]` is always false) and
 *    consistent `faceHullMask` / `featureExclusionMask` alignment across both neural and fallback paths.
 */
export function enforceForeheadHairlineSeparation(params: {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  foreheadHairline: ForeheadHairlineBoundary;
  faceHullMask: Uint8Array;
  featureExclusionMask: Uint8Array;
  foreheadMask: Uint8Array;
  hairMask: Uint8Array;
}): void {
  const {
    width,
    height,
    rgba,
    foreheadHairline,
    faceHullMask,
    featureExclusionMask,
    foreheadMask,
    hairMask,
  } = params;
  const n = width * height;

  // Estimate verified forehead skin reference Lab from interior foreheadMask pixels
  const lVals: number[] = [];
  const aVals: number[] = [];
  const bVals: number[] = [];
  for (let i = 0; i < n; i += 2) {
    if (!foreheadMask[i] || featureExclusionMask[i]) continue;
    const o = i * 4;
    if (rgba[o + 3] === 0) continue;
    const [l, a, bVal] = rgbToLab([rgba[o], rgba[o + 1], rgba[o + 2]]);
    lVals.push(l);
    aVals.push(a);
    bVals.push(bVal);
  }
  const foreheadRefLab: [number, number, number] | null =
    lVals.length >= 12 ? [median(lVals), median(aVals), median(bVals)] : null;

  const curve = foreheadHairline.hairlineCurve;
  if (curve.length >= 2) {
    const sortedCurve = [...curve].sort((a, b) => a[0] - b[0]);
    const xMin = Math.max(0, Math.floor(sortedCurve[0][0]));
    const xMax = Math.min(width - 1, Math.ceil(sortedCurve[sortedCurve.length - 1][0]));
    const browLimitY = Math.min(height - 1, Math.ceil(foreheadHairline.browArchY));

    for (let x = xMin; x <= xMax; x++) {
      const localHairlineY = interpolateHairlineYAtX(sortedCurve, x);
      if (localHairlineY === null) continue;
      const splitY = Math.max(0, Math.min(height - 1, Math.floor(localHairlineY)));

      // Strictly forbid any hair assignment on or below the hairline coordinate down to brow arch
      for (let y = splitY; y <= browLimitY; y++) {
        hairMask[y * width + x] = 0;
      }

      // Guard pixels immediately above the nominal hairline so bare high-forehead skin is never labeled hair
      if (foreheadRefLab) {
        const crownCheckTop = Math.max(0, splitY - Math.max(6, Math.round(height * 0.08)));
        for (let y = splitY - 1; y >= crownCheckTop; y--) {
          const idx = y * width + x;
          if (!hairMask[idx]) continue;
          const o = idx * 4;
          if (isLikelyForeheadSkinPixel(rgba[o], rgba[o + 1], rgba[o + 2], foreheadRefLab)) {
            hairMask[idx] = 0;
            if (!featureExclusionMask[idx]) {
              foreheadMask[idx] = 1;
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    if (foreheadMask[i]) {
      hairMask[i] = 0;
      if (!featureExclusionMask[i]) {
        faceHullMask[i] = 1;
      }
    } else if (hairMask[i]) {
      featureExclusionMask[i] = 1;
    }
  }
}

function buildNeuralMasks(
  width: number,
  height: number,
  landmarks: Array<[number, number, number]>,
  rgba: Uint8ClampedArray
) {
  const n = width * height;
  const faceHullMask = new Uint8Array(n);
  const featureExclusionMask = new Uint8Array(n);
  const innerLipMask = new Uint8Array(n);
  const outerLipMask = new Uint8Array(n);
  const foreheadMask = new Uint8Array(n);
  const hairMask = new Uint8Array(n);

  const hullPts: Array<[number, number]> = SKIN_LANDMARKS.map((idx) => [
    Math.min(width - 1, Math.max(0, landmarks[idx][0])),
    Math.min(height - 1, Math.max(0, landmarks[idx][1])),
  ]);
  const convexHull = computeConvexHull(hullPts);
  fillPolygonMask(faceHullMask, width, height, convexHull, 1);

  for (const polyIndices of FEATURE_POLYGONS) {
    const polyPts: Array<[number, number]> = polyIndices.map((idx) => [
      Math.min(width - 1, Math.max(0, landmarks[idx][0])),
      Math.min(height - 1, Math.max(0, landmarks[idx][1])),
    ]);
    const polyHull = computeConvexHull(polyPts);
    fillPolygonMask(featureExclusionMask, width, height, polyHull, 1);
  }

  // Strictly separate forehead skin below the hairline from crown/bangs hair above the hairline
  const foreheadHairline = separateForeheadFromHairline(rgba, width, height, landmarks);
  fillPolygonMask(foreheadMask, width, height, foreheadHairline.foreheadPolygon, 1);
  fillPolygonMask(hairMask, width, height, foreheadHairline.crownHairPolygon, 1);

  // Also include dark side-hair framing curtains flanking temples & cheeks (strictly outside faceHullMask & forehead span)
  const leftCheekX = Math.min(landmarks[234][0], landmarks[54][0]);
  const rightCheekX = Math.max(landmarks[454][0], landmarks[284][0]);
  const curveXs = foreheadHairline.hairlineCurve.map((p) => p[0]);
  const leftForeheadX = curveXs.length > 0 ? Math.min(...curveXs) : landmarks[54][0];
  const rightForeheadX = curveXs.length > 0 ? Math.max(...curveXs) : landmarks[284][0];
  const faceW = Math.max(20, rightCheekX - leftCheekX);
  const sideBandW = Math.max(10, Math.round(faceW * 0.34));
  const sideTopY = Math.max(0, Math.floor(foreheadHairline.hairlineY - faceW * 0.16));
  const sideBotY = Math.min(height - 1, Math.ceil(landmarks[152][1] + faceW * 0.25));

  // Estimate crown hair median brightness so side-hair continuity rejects bright room walls/lamps
  let crownLumaSum = 0;
  let crownCount = 0;
  for (let i = 0; i < n; i += 2) {
    if (!hairMask[i] || foreheadMask[i] || faceHullMask[i]) continue;
    const o = i * 4;
    const luma = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
    if (luma < 155) {
      crownLumaSum += luma;
      crownCount++;
    }
  }
  const hairLumaCeil = crownCount >= 16 ? Math.min(138, crownLumaSum / crownCount + 46) : 96;

  for (let y = sideTopY; y <= sideBotY; y++) {
    const row = y * width;
    const inUpperTempleZone = y <= foreheadHairline.browArchY;
    const lx0 = Math.max(0, Math.floor(leftCheekX - sideBandW));
    const lx1 = Math.min(
      width - 1,
      inUpperTempleZone
        ? Math.floor(leftForeheadX) - 1
        : Math.ceil(leftCheekX + faceW * 0.04)
    );
    const rx0 = Math.max(
      0,
      inUpperTempleZone
        ? Math.ceil(rightForeheadX) + 1
        : Math.floor(rightCheekX - faceW * 0.04)
    );
    const rx1 = Math.min(width - 1, Math.ceil(rightCheekX + sideBandW));

    const scanSideSpan = (xStart: number, xEnd: number) => {
      if (xEnd < xStart) return;
      for (let x = xStart; x <= xEnd; x++) {
        const idx = row + x;
        if (faceHullMask[idx] || foreheadMask[idx]) continue;
        const o = idx * 4;
        const r = rgba[o];
        const g = rgba[o + 1];
        const b = rgba[o + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luma > hairLumaCeil) continue;
        // Reject warm facial/neck/temple skin pixels
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (r > 90 && r > g + 10 && cr >= 133 && cr <= 173 && cb >= 78 && cb <= 128) continue;
        hairMask[idx] = 1;
      }
    };
    scanSideSpan(lx0, lx1);
    scanSideSpan(rx0, rx1);
  }

  enforceForeheadHairlineSeparation({
    width,
    height,
    rgba,
    foreheadHairline,
    faceHullMask,
    featureExclusionMask,
    foreheadMask,
    hairMask,
  });

  const radius = Math.max(2, Math.floor(Math.min(width, height) * 0.015));
  for (const idx of INNER_LIP_INDICES) {
    drawCircleMask(innerLipMask, width, height, landmarks[idx][0], landmarks[idx][1], radius);
  }
  for (const idx of OUTER_LIP_INDICES) {
    drawCircleMask(outerLipMask, width, height, landmarks[idx][0], landmarks[idx][1], radius);
  }

  const dist = (a: number, b: number) =>
    Math.hypot(landmarks[a][0] - landmarks[b][0], landmarks[a][1] - landmarks[b][1]);
  const r1 = dist(10, 152) / (dist(234, 454) + 1e-6);
  const r2 = dist(172, 397) / (dist(234, 454) + 1e-6);
  const r3 = dist(54, 284) / (dist(172, 397) + 1e-6);

  return {
    faceHullMask,
    featureExclusionMask,
    innerLipMask,
    outerLipMask,
    foreheadMask,
    hairMask,
    foreheadHairline,
    ratios: { r1, r2, r3 },
  };
}

function buildFallbackBoxMasks(
  width: number,
  height: number,
  box: FaceLandmarksBox,
  rgba: Uint8ClampedArray
) {
  const n = width * height;
  const faceHullMask = new Uint8Array(n);
  const featureExclusionMask = new Uint8Array(n);
  const innerLipMask = new Uint8Array(n);
  const outerLipMask = new Uint8Array(n);
  const foreheadMask = new Uint8Array(n);
  const hairMask = new Uint8Array(n);

  const cx = box.centerX * width;
  const cy = box.centerY * height;
  const rx = (box.faceWidth * width) / 2;
  const ry = (box.faceHeight * height) / 2;

  const eyeY = cy - ry * 0.16;
  const leftEyeX = cx - rx * 0.38;
  const rightEyeX = cx + rx * 0.38;
  const eyeRx = Math.max(4, rx * 0.22);
  const eyeRy = Math.max(3, ry * 0.11);

  const lipCy = box.lipCenterY * height;
  const lipRx = (box.lipWidth * width) / 2;
  const lipRy = Math.max(4, ry * 0.11);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const relY = (y - cy) / Math.max(1, ry);
      if (Math.abs(relY) <= 1.0) {
        const taper =
          relY < 0
            ? 0.92 + (box.foreheadRatio - 1) * 0.2
            : 0.85 + (box.jawRatio - 0.8) * 0.5;
        const localRx = Math.max(4, rx * Math.max(0.55, taper));
        const dx = (x - cx) / localRx;
        if (dx * dx + relY * relY <= 1.0) {
          faceHullMask[idx] = 1;
        }
      }

      const leDist = ((x - leftEyeX) / eyeRx) ** 2 + ((y - eyeY) / eyeRy) ** 2;
      const reDist = ((x - rightEyeX) / eyeRx) ** 2 + ((y - eyeY) / eyeRy) ** 2;
      if (leDist <= 1.0 || reDist <= 1.0) {
        featureExclusionMask[idx] = 1;
      }

      const lipDist =
        ((x - cx) / Math.max(2, lipRx)) ** 2 + ((y - lipCy) / Math.max(2, lipRy)) ** 2;
      if (lipDist <= 1.45) {
        featureExclusionMask[idx] = 1;
      }
      if (lipDist <= 0.65) {
        innerLipMask[idx] = 1;
      } else if (lipDist <= 1.25) {
        outerLipMask[idx] = 1;
      }
    }
  }

  const foreheadHairline = estimateFallbackForeheadHairline(rgba, width, height, box);
  fillPolygonMask(foreheadMask, width, height, foreheadHairline.foreheadPolygon, 1);
  fillPolygonMask(hairMask, width, height, foreheadHairline.crownHairPolygon, 1);

  enforceForeheadHairlineSeparation({
    width,
    height,
    rgba,
    foreheadHairline,
    faceHullMask,
    featureExclusionMask,
    foreheadMask,
    hairMask,
  });

  const r1 = (box.faceHeight * height) / Math.max(1, box.faceWidth * width);
  return {
    faceHullMask,
    featureExclusionMask,
    innerLipMask,
    outerLipMask,
    foreheadMask,
    hairMask,
    foreheadHairline,
    ratios: { r1, r2: box.jawRatio, r3: box.foreheadRatio },
  };
}

/** Margin around the face hull, as a share of its width, kept out of illuminant estimation. */
const ILLUMINANT_EXCLUSION_MARGIN = 0.15;

function maskBoundsWidth(mask: Uint8Array, width: number): number {
  let minX = width;
  let maxX = -1;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  return maxX >= minX ? maxX - minX + 1 : 0;
}

/** Marks every pixel within `radius` of the mask along a row (one pass of a square dilation). */
function dilateRows(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let last = -Infinity;
    for (let x = 0; x < width; x++) {
      if (mask[row + x]) last = x;
      if (x - last <= radius) out[row + x] = 1;
    }
    last = Infinity;
    for (let x = width - 1; x >= 0; x--) {
      if (mask[row + x]) last = x;
      if (last - x <= radius) out[row + x] = 1;
    }
  }
  return out;
}

function transposeMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[x * height + y] = mask[y * width + x];
  }
  return out;
}

/** Square dilation by `radius` pixels, done as a row pass and a column pass. */
function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return mask;
  const rows = dilateRows(mask, width, height, radius);
  const cols = dilateRows(transposeMask(rows, width, height), height, width, radius);
  return transposeMask(cols, height, width);
}

function sampleSkinFromImage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  faceHullMask: Uint8Array,
  featureExclusionMask: Uint8Array,
  /** Uncorrected camera pixels, used to find and rebuild channels the camera clipped */
  sourceRgba: Uint8ClampedArray = rgba,
  /** Linear-RGB matrix that turned sourceRgba into rgba; null when no correction was applied */
  correctionRgb: number[][] | null = null,
  /** Optional directional lighting asymmetry & mean face luma info for shadow/dim-light handling */
  sideLighting?: {
    asymmetry: number;
    brighterSide: "left" | "right" | "even";
    faceCenterX: number;
    meanLuma?: number;
  },
  /** When true ("adaptive" method only), uses 2D directional shadow-plane filtering. */
  useAdaptiveShadowFilter = false
) {
  const n = width * height;
  const skinMask = new Uint8Array(n);
  const lVals: number[] = [];
  const aVals: number[] = [];
  const bVals: number[] = [];
  const xCoords: number[] = [];
  const pixelIndices: number[] = [];
  let melIndexSum = 0;
  let hemIndexSum = 0;
  let skinCount = 0;

  // In genuine dim indoor light (meanLuma < 0.11), true skin drops into HSV v ∈ [32, 54]
  // while keeping strict skin hue. Relaxing only the dark value floor prevents false region fallback.
  const isDimLighting =
    sideLighting?.meanLuma !== undefined && sideLighting.meanLuma < 0.11;
  const minSkinValue = isDimLighting ? 32 : 55;
  const minSkinSat = isDimLighting ? 18 : 20;

  const acceptIfSkin = (i: number, r: number, g: number, b: number): boolean => {
    const [h, s, v] = rgbToHsvOpenCv(r, g, b);
    if (!((h <= 25 || h >= 170) && s >= minSkinSat && s <= 220 && v >= minSkinValue)) return false;
    skinMask[i] = 1;
    const [lStar, aStar, bStar] = rgbToLab([r, g, b]);
    lVals.push(lStar);
    aVals.push(aStar);
    bVals.push(bStar);
    xCoords.push(i % width);
    pixelIndices.push(i);
    melIndexSum += 100 * Math.log10(255 / (r + 1));
    hemIndexSum += 100 * Math.log10((r + 1) / (g + 1));
    skinCount++;
    return true;
  };

  const linearSource = (idx: number): LinearRgb => [
    srgbChannelToLinear(sourceRgba[idx]),
    srgbChannelToLinear(sourceRgba[idx + 1]),
    srgbChannelToLinear(sourceRgba[idx + 2]),
  ];

  // Pass 1: pixels the camera recorded in full. Their channel ratios are the reference for pass 2.
  const clippedPixels: number[] = [];
  const ratioSamples: LinearRgb[] = [];
  let postBradfordClippedPixels = 0;
  for (let i = 0; i < n; i++) {
    if (!faceHullMask[i] || featureExclusionMask[i]) continue;
    const idx = i * 4;
    if (correctionRgb) {
      const [lr, lg, lb] = linearSource(idx);
      const nr = correctionRgb[0][0] * lr + correctionRgb[0][1] * lg + correctionRgb[0][2] * lb;
      const ng = correctionRgb[1][0] * lr + correctionRgb[1][1] * lg + correctionRgb[1][2] * lb;
      const nb = correctionRgb[2][0] * lr + correctionRgb[2][1] * lg + correctionRgb[2][2] * lb;
      if (nr < 0 || nr > 1 || ng < 0 || ng > 1 || nb < 0 || nb > 1) {
        postBradfordClippedPixels++;
      }
    }
    if (clippedChannels(sourceRgba[idx], sourceRgba[idx + 1], sourceRgba[idx + 2]).some(Boolean)) {
      clippedPixels.push(i);
      continue;
    }
    if (acceptIfSkin(i, rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
      ratioSamples.push(linearSource(idx));
    }
  }

  // Pass 2: clipped pixels, rebuilt from the surviving channels. Leaving them out entirely
  // would keep only the shadow side of a lamp-lit face and bias L* (and season) towards deep.
  let recoveredHighlightPixels = 0;
  const ratios = clippedPixels.length ? estimateSkinChannelRatios(ratioSamples) : null;
  if (ratios) {
    const m = correctionRgb ?? [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    for (const i of clippedPixels) {
      const idx = i * 4;
      const clipped = clippedChannels(sourceRgba[idx], sourceRgba[idx + 1], sourceRgba[idx + 2]);
      const rebuilt = reconstructClippedPixel(linearSource(idx), clipped, ratios);
      if (!rebuilt) continue;
      const corrected = m.map((row) =>
        linearChannelToSrgb(row[0] * rebuilt[0] + row[1] * rebuilt[1] + row[2] * rebuilt[2])
      );
      if (acceptIfSkin(i, corrected[0], corrected[1], corrected[2])) recoveredHighlightPixels++;
    }
  }

  // Pixels that actually passed the skin-colour gate. The region fallback below keeps the
  // numbers finite for the UI, but it is NOT evidence of skin and must never be reported as such.
  const verifiedSkinCount = skinCount;
  let faceRegionPixels = 0;
  for (let i = 0; i < n; i++) {
    if (faceHullMask[i] && !featureExclusionMask[i]) faceRegionPixels++;
  }
  const usedRegionFallback = verifiedSkinCount < 60;

  if (usedRegionFallback) {
    for (let i = 0; i < n; i++) {
      if (!faceHullMask[i] || featureExclusionMask[i]) continue;
      const idx = i * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      skinMask[i] = 1;
      const [lStar, aStar, bStar] = rgbToLab([r, g, b]);
      lVals.push(lStar);
      aVals.push(aStar);
      bVals.push(bStar);
      xCoords.push(i % width);
      pixelIndices.push(i);
      melIndexSum += 100 * Math.log10(255 / (r + 1));
      hemIndexSum += 100 * Math.log10((r + 1) / (g + 1));
      skinCount++;
    }
  }

  // Reject specular glare (L*>88), deep shadow (L*<20 normal / L*<13 dim), and localized acne redness
  // spikes (a* > median(a) + 9) when measuring true baseline skin undertone, keeping skinMask intact.
  let cleanL = lVals;
  let cleanA = aVals;
  let cleanB = bVals;
  let cleanX = xCoords;
  let cleanIndices = pixelIndices;
  if (lVals.length >= 120) {
    const medA = median(aVals);
    const minLGate = isDimLighting ? 13 : 20;
    let dimNoiseFloor = minLGate;
    if (isDimLighting) {
      const sortedL = [...lVals].sort((a, b) => a - b);
      dimNoiseFloor = Math.max(minLGate, sortedL[Math.floor(sortedL.length * 0.2)]);
    }
    const fL: number[] = [];
    const fA: number[] = [];
    const fB: number[] = [];
    const fX: number[] = [];
    const fIdx: number[] = [];
    for (let i = 0; i < lVals.length; i++) {
      if (lVals[i] >= dimNoiseFloor && lVals[i] <= 88 && aVals[i] <= medA + 9.0) {
        fL.push(lVals[i]);
        fA.push(aVals[i]);
        fB.push(bVals[i]);
        fX.push(xCoords[i]);
        fIdx.push(pixelIndices[i]);
      }
    }
    if (fL.length >= 80) {
      cleanL = fL;
      cleanA = fA;
      cleanB = fB;
      cleanX = fX;
      cleanIndices = fIdx;
    }
  }
  const postOutlierFilterCount = cleanL.length;

  // Under strong directional side-lighting (asymmetry >= 0.24), the shadowed cheek sits in
  // ambient shadow and drags L* down + shifts hue cool. Preferring the properly illuminated
  // (non-glare, non-clipped) hemisphere recovers true skin tone without bleaching evenly lit
  // deep/tan complexions (which have low left/right asymmetry).
  let shadowSideFiltered = false;
  if (useAdaptiveShadowFilter && cleanL.length >= 120) {
    const litSel = selectLitSkinIndicesAdaptive({
      cleanL,
      cleanIndices,
      width,
      height,
      sideShadowAsymmetry: sideLighting?.asymmetry ?? 0,
    });
    if (litSel.shadowFiltered) {
      cleanL = litSel.selectedPositions.map((p) => cleanL[p]);
      cleanA = litSel.selectedPositions.map((p) => cleanA[p]);
      cleanB = litSel.selectedPositions.map((p) => cleanB[p]);
      cleanIndices = litSel.selectedPositions.map((p) => cleanIndices[p]);
      shadowSideFiltered = true;
    }
  } else if (
    sideLighting &&
    sideLighting.asymmetry >= 0.24 &&
    sideLighting.brighterSide !== "even" &&
    cleanL.length >= 160
  ) {
    const litL: number[] = [];
    const litA: number[] = [];
    const litB: number[] = [];
    const litIdx: number[] = [];
    const marginPx = width * 0.02;
    for (let i = 0; i < cleanL.length; i++) {
      const onBrightSide =
        sideLighting.brighterSide === "left"
          ? cleanX[i] <= sideLighting.faceCenterX + marginPx
          : cleanX[i] >= sideLighting.faceCenterX - marginPx;
      if (onBrightSide) {
        litL.push(cleanL[i]);
        litA.push(cleanA[i]);
        litB.push(cleanB[i]);
        litIdx.push(cleanIndices[i]);
      }
    }
    if (litL.length >= 80) {
      cleanL = litL;
      cleanA = litA;
      cleanB = litB;
      cleanIndices = litIdx;
      shadowSideFiltered = true;
    }
  }

  const rawL: number[] = [];
  const rawA: number[] = [];
  const rawB: number[] = [];
  for (let k = 0; k < cleanIndices.length; k++) {
    const o = cleanIndices[k] * 4;
    const [rl, ra, rb] = rgbToLab([sourceRgba[o], sourceRgba[o + 1], sourceRgba[o + 2]]);
    rawL.push(rl);
    rawA.push(ra);
    rawB.push(rb);
  }
  const finalSampleCount = cleanL.length;
  const rejectedOutlierRatio =
    lVals.length > 0 ? Number(((lVals.length - finalSampleCount) / lVals.length).toFixed(4)) : 0;

  return {
    skinMask,
    skinL: trimmedMean(cleanL, 0.12),
    skinA: trimmedMean(cleanA, 0.12),
    skinB: trimmedMean(cleanB, 0.12),
    rawSkinLab: [
      trimmedMean(rawL, 0.12),
      trimmedMean(rawA, 0.12),
      trimmedMean(rawB, 0.12),
    ] as [number, number, number],
    melIndex: melIndexSum / Math.max(1, skinCount),
    hemIndex: hemIndexSum / Math.max(1, skinCount),
    skinCount,
    verifiedSkinCount,
    clippedSourcePixels: clippedPixels.length,
    recoveredHighlightPixels,
    postOutlierFilterCount,
    finalSampleCount,
    rejectedOutlierRatio,
    postBradfordClippedPixels,
    faceRegionPixels,
    usedRegionFallback,
    shadowSideFiltered,
  };
}

export function runPortraitAnalysisPipeline(
  originalRgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: FaceLandmarksBox,
  options: {
    wbMethod: WhiteBalanceMethod;
    occasion: OccasionType;
    texture: SkinTextureType;
    neuralLandmarks?: Array<[number, number, number]> | null;
    /** Optional explicit PRNG seed for deterministic debugging/replay; defaults to RGBA content hash. */
    seed?: number | string;
  }
): ConsultationReport {
  const inputFingerprint = hashRgbaInput(originalRgba, width, height);
  const seedSource: PipelineDeterminismMetadata["seedSource"] =
    options.seed !== undefined ? "explicit" : "content_hash";
  const effectiveSeed =
    options.seed !== undefined ? normalizeSeed(options.seed) : inputFingerprint.seed;
  const pipelinePrng = createSeededPrng(effectiveSeed);
  // Scoped deterministic child streams for pipeline stages (zero Math.random() anywhere)
  const colorTransformPrng = pipelinePrng.fork("color_transform");
  const landmarkPrng = pipelinePrng.fork("landmarks");
  const skinSamplingPrng = pipelinePrng.fork("skin_sampling");

  const canonicalNeural =
    options.neuralLandmarks && options.neuralLandmarks.length >= 468
      ? canonicalizeLandmarks(options.neuralLandmarks)
      : null;
  const hasNeural = canonicalNeural !== null;
  const masks = hasNeural
    ? buildNeuralMasks(width, height, canonicalNeural, originalRgba)
    : buildFallbackBoxMasks(width, height, box, originalRgba);

  const {
    faceHullMask,
    featureExclusionMask,
    innerLipMask,
    outerLipMask,
    foreheadMask,
    hairMask,
    foreheadHairline,
    ratios,
  } = masks;

  let wbDiagnostics: WhiteBalanceDiagnostics;
  let illuminantDiagnostics: IlluminantEstimationDiagnostics;
  // Two corrected images with different jobs:
  // - correctedRgba is for DISPLAY: incomplete adaptation, exposure lift, shadow fill and an
  //   S-curve make it look natural, but every one of those steps shifts measured CIELAB.
  // - colorimetricRgba is for MEASUREMENT: a full Bradford adaptation to D65 and nothing else,
  //   so skin and lip colour stay the same whatever room light the photo was taken under.
  let correctedRgba: Uint8ClampedArray;
  let colorimetricRgba: Uint8ClampedArray;
  let colorimetricMatrix: number[][] | null = null;

  if (options.wbMethod === "none") {
    correctedRgba = new Uint8ClampedArray(originalRgba);
    colorimetricRgba = correctedRgba;
    wbDiagnostics = {
      method: "none",
      estimatedCctK: null,
      offLocusDeg: null,
      illuminantLinear: [1, 1, 1],
      signedDuv: null,
      duvTint: "neutral",
      duvCorrectionApplied: false,
    };
    illuminantDiagnostics = {
      requestedMethod: "none",
      effectiveMethod: "none",
      selectedPool: "none",
      fallbackReason: null,
      nonExcludedPixels: 0,
      validPixels: 0,
      neutralPixels: 0,
      dimNeutralPixels: 0,
      activePixels: 0,
      edgePixels: 0,
      neutralPixelRatio: 0,
      activeMeanSaturation: 0,
    };
  } else if (options.wbMethod === "adaptive") {
    const margin = Math.round(ILLUMINANT_EXCLUSION_MARGIN * maskBoundsWidth(faceHullMask, width));
    const illuminantExcludeMask = dilateMask(faceHullMask, width, height, margin);
    const adaptiveResult = runAdaptiveLightingEngine({
      originalRgba,
      width,
      height,
      faceHullMask,
      illuminantExcludeMask,
      hairMask,
      neuralLandmarks: canonicalNeural,
    });
    correctedRgba = adaptiveResult.correctedRgba;
    colorimetricRgba = adaptiveResult.colorimetricRgba;
    colorimetricMatrix = adaptiveResult.colorimetricMatrix;
    wbDiagnostics = adaptiveResult.wbDiagnostics;
    illuminantDiagnostics = adaptiveResult.illuminantDiagnostics;
  } else {
    const rawMethod = options.wbMethod === "planckian_grey_edge" ? "grey_edge" : "sog";
    // Ears, neck and the jaw edge sit just outside the face hull. They are skin, not a neutral
    // reference, and left in they pull the estimate warm (6500K light read as ~5900K).
    const margin = Math.round(ILLUMINANT_EXCLUSION_MARGIN * maskBoundsWidth(faceHullMask, width));
    const illuminantExcludeMask = dilateMask(faceHullMask, width, height, margin);
    const illEstimate = estimateNonskinIlluminantWithDiagnostics(
      originalRgba,
      width,
      height,
      illuminantExcludeMask,
      rawMethod,
      3.5
    );
    const rawIll = illEstimate.illuminantLinear;
    illuminantDiagnostics = illEstimate.diagnostics;
    const proj = projectToPlanckianLocus(rawIll);
    const signedDuv = computeSignedDuv(
      proj.rawIlluminantLinear,
      proj.illuminantLinear,
      proj.cctKelvin
    );
    const duvMeasurement = buildDuvAwareMeasurementIlluminant(proj);
    correctedRgba = applyNaturalDaylightRelighting(originalRgba, width, height, {
      planckianIlluminant: proj.illuminantLinear,
      rawIlluminant: proj.rawIlluminantLinear,
      cctKelvin: proj.cctKelvin,
      faceHullMask,
    });
    colorimetricRgba = applyBradfordWhiteBalance(originalRgba, duvMeasurement.illuminantLinear);
    colorimetricMatrix = buildBradfordRgbMatrix(duvMeasurement.illuminantLinear);
    wbDiagnostics = {
      method: options.wbMethod,
      estimatedCctK: Number(proj.cctKelvin.toFixed(1)),
      offLocusDeg: Number(proj.offLocusDeg.toFixed(2)),
      illuminantLinear: duvMeasurement.illuminantLinear,
      signedDuv,
      duvTint: duvMeasurement.duvTint,
      duvCorrectionApplied: duvMeasurement.duvCorrectionApplied,
    };
  }

  const sideLighting = measureFaceSideShadowAsymmetry(
    colorimetricRgba,
    width,
    height,
    faceHullMask,
    featureExclusionMask
  );

  const skinSample = sampleSkinFromImage(
    colorimetricRgba,
    width,
    height,
    faceHullMask,
    featureExclusionMask,
    originalRgba,
    colorimetricMatrix,
    sideLighting,
    options.wbMethod === "adaptive"
  );

  wbDiagnostics = {
    ...wbDiagnostics,
    sideShadowAsymmetry: sideLighting.asymmetry,
    brighterSide: sideLighting.brighterSide,
    shadowSideFiltered: skinSample.shadowSideFiltered,
    lightingCondition: classifyLightingCondition({
      cctKelvin: wbDiagnostics.estimatedCctK,
      offLocusDeg: wbDiagnostics.offLocusDeg,
      duvTint: wbDiagnostics.duvTint ?? "neutral",
      sideShadowAsymmetry: sideLighting.asymmetry,
      meanFaceLuma: sideLighting.meanLuma,
    }),
  };

  const baseSkinMetrics = buildSkinMetrics(
    skinSample.skinL,
    skinSample.skinA,
    skinSample.skinB,
    skinSample.melIndex,
    skinSample.hemIndex,
    skinSample.verifiedSkinCount,
    hasNeural
      ? "mediapipe_468_face_hull_hsv_trimmed_mean"
      : "fallback_oval_hsv_trimmed_mean"
  );
  const skinMetrics = {
    ...baseSkinMetrics,
    vnBeautyTransform: transformSkinLabToVnBeautyIdeal([
      baseSkinMetrics.L_star,
      baseSkinMetrics.a_star,
      baseSkinMetrics.b_star,
    ]),
  };

  const n = width * height;
  const innerL: number[] = [];
  const innerA: number[] = [];
  const innerB: number[] = [];
  const outerL: number[] = [];
  let lipRSum = 0;
  let lipGSum = 0;
  let lipBSum = 0;
  let lipCount = 0;

  // Under adaptive mode + strong side shadow, compute lip horizontal center so we can
  // sample the illuminated lip half consistently with the illuminated cheek/forehead skin.
  const filterLipByLitSide =
    options.wbMethod === "adaptive" &&
    skinSample.shadowSideFiltered &&
    sideLighting.brighterSide !== "even";
  let lipMidX = width * 0.5;
  if (filterLipByLitSide) {
    let minLx = width;
    let maxLx = 0;
    for (let i = 0; i < n; i++) {
      if (innerLipMask[i]) {
        const x = i % width;
        if (x < minLx) minLx = x;
        if (x > maxLx) maxLx = x;
      }
    }
    if (maxLx > minLx) {
      lipMidX = 0.5 * (minLx + maxLx);
    }
  }

  const rawLipR: number[] = [];
  const rawLipG: number[] = [];
  const rawLipB: number[] = [];
  const litRawLipR: number[] = [];
  const litRawLipG: number[] = [];
  const litRawLipB: number[] = [];

  const litInnerL: number[] = [];
  const litInnerA: number[] = [];
  const litInnerB: number[] = [];
  const litOuterL: number[] = [];
  let litLipRSum = 0;
  let litLipGSum = 0;
  let litLipBSum = 0;
  let litLipCount = 0;

  for (let i = 0; i < n; i++) {
    if (innerLipMask[i]) {
      const idx = i * 4;
      const r = colorimetricRgba[idx];
      const g = colorimetricRgba[idx + 1];
      const b = colorimetricRgba[idx + 2];
      const [l, a, bVal] = rgbToLab([r, g, b]);
      innerL.push(l);
      innerA.push(a);
      innerB.push(bVal);
      rawLipR.push(originalRgba[idx]);
      rawLipG.push(originalRgba[idx + 1]);
      rawLipB.push(originalRgba[idx + 2]);
      lipRSum += r;
      lipGSum += g;
      lipBSum += b;
      lipCount++;

      if (filterLipByLitSide) {
        const x = i % width;
        const onLitSide =
          sideLighting.brighterSide === "left" ? x <= lipMidX : x >= lipMidX;
        if (onLitSide) {
          litInnerL.push(l);
          litInnerA.push(a);
          litInnerB.push(bVal);
          litRawLipR.push(originalRgba[idx]);
          litRawLipG.push(originalRgba[idx + 1]);
          litRawLipB.push(originalRgba[idx + 2]);
          litLipRSum += r;
          litLipGSum += g;
          litLipBSum += b;
          litLipCount++;
        }
      }
    } else if (outerLipMask[i]) {
      const idx = i * 4;
      const [l] = rgbToLab([colorimetricRgba[idx], colorimetricRgba[idx + 1], colorimetricRgba[idx + 2]]);
      outerL.push(l);
      if (filterLipByLitSide) {
        const x = i % width;
        const onLitSide =
          sideLighting.brighterSide === "left" ? x <= lipMidX : x >= lipMidX;
        if (onLitSide) {
          litOuterL.push(l);
        }
      }
    }
  }

  if (filterLipByLitSide && litLipCount >= 12) {
    innerL.length = 0;
    innerA.length = 0;
    innerB.length = 0;
    innerL.push(...litInnerL);
    innerA.push(...litInnerA);
    innerB.push(...litInnerB);
    rawLipR.length = 0;
    rawLipG.length = 0;
    rawLipB.length = 0;
    rawLipR.push(...litRawLipR);
    rawLipG.push(...litRawLipG);
    rawLipB.push(...litRawLipB);
    lipRSum = litLipRSum;
    lipGSum = litLipGSum;
    lipBSum = litLipBSum;
    lipCount = litLipCount;
    if (litOuterL.length >= 8) {
      outerL.length = 0;
      outerL.push(...litOuterL);
    }
  }

  // Exclude dark mouth-slit shadow pixels (L* < 18) when enough genuine lip tissue pixels exist
  let validLipL = innerL;
  let validLipA = innerA;
  let validLipB = innerB;
  let validRawLipR = rawLipR;
  let validRawLipG = rawLipG;
  let validRawLipB = rawLipB;
  if (innerL.length >= 20) {
    const fL: number[] = [];
    const fA: number[] = [];
    const fB: number[] = [];
    const fRR: number[] = [];
    const fRG: number[] = [];
    const fRB: number[] = [];
    for (let i = 0; i < innerL.length; i++) {
      if (innerL[i] >= 18) {
        fL.push(innerL[i]);
        fA.push(innerA[i]);
        fB.push(innerB[i]);
        fRR.push(rawLipR[i]);
        fRG.push(rawLipG[i]);
        fRB.push(rawLipB[i]);
      }
    }
    if (fL.length >= 12) {
      validLipL = fL;
      validLipA = fA;
      validLipB = fB;
      validRawLipR = fRR;
      validRawLipG = fRG;
      validRawLipB = fRB;
    }
  }

  const measuredLipBaseLab: [number, number, number] = [
    validLipL.length ? median(validLipL) : 52,
    validLipA.length ? median(validLipA) : 18,
    validLipB.length ? median(validLipB) : 10,
  ];
  let lipBaseLab: [number, number, number] = measuredLipBaseLab;
  let lipStabilized = false;

  if (options.wbMethod === "adaptive" && colorimetricMatrix && validRawLipB.length > 0) {
    const blueGain = Math.max(
      0.2,
      colorimetricMatrix[2][0] + colorimetricMatrix[2][1] + colorimetricMatrix[2][2]
    );
    const stabilized = stabilizeLipLabUnderLowBlue({
      measuredLipLab: measuredLipBaseLab,
      rawMedianLipSrgb: [median(validRawLipR), median(validRawLipG), median(validRawLipB)],
      skinLab: [skinMetrics.L_star, skinMetrics.a_star, skinMetrics.b_star],
      blueChannelGain: blueGain,
      exposureGain: wbDiagnostics.brightness?.exposureGain ?? 1.0,
      offLocusDeg: wbDiagnostics.offLocusDeg ?? 0,
    });
    lipBaseLab = stabilized.lipLab;
    lipStabilized = stabilized.adjusted;
  }

  const validOuterL = outerL.filter((l) => l >= 18);
  const borderL = validOuterL.length
    ? median(validOuterL)
    : outerL.length
      ? median(outerL)
      : lipBaseLab[0] - 2;
  const lipDarkness = Math.max(0, lipBaseLab[0] - borderL);
  const hasDarkLipBorder = borderL < 43 || lipDarkness > 5.2;
  const lipBaseHex = lipStabilized
    ? rgbToHex(labToRgb(lipBaseLab))
    : lipCount > 0
      ? rgbToHex([lipRSum / lipCount, lipGSum / lipCount, lipBSum / lipCount])
      : "#B47A78";

  const lipMetrics = {
    lipBaseLab,
    lipBaseHex,
    lipBorderL: Number(borderL.toFixed(2)),
    lipDarknessIndex: Number(lipDarkness.toFixed(2)),
    hasDarkLipBorder,
    coverageRequirement: hasDarkLipBorder
      ? "Viền môi hơi sậm — nên che khuyết điểm nhẹ hoặc ưu tiên son bùn/son kem lì"
      : "Viền môi sáng đều — hợp cả son tint bóng lẫn son lì",
    recommendedTexture: hasDarkLipBorder ? "Lip Clay / Mud" : "Juicy Tint",
  };

  const chromophores = extractRelativeChromophoresSrgb(
    originalRgba,
    skinSample.skinMask,
    width,
    height
  );

  const faceShape = classifyFaceShapeFromRatios(ratios.r1, ratios.r2, ratios.r3);
  const season = classifySeason(
    skinSample.skinL,
    skinSample.skinA,
    skinSample.skinB,
    wbDiagnostics.estimatedCctK,
    wbDiagnostics.brightness
      ? {
          brightnessUncertaintyL: wbDiagnostics.brightness.brightnessUncertaintyL,
          showWhitePaperRetakeTip: wbDiagnostics.brightness.showWhitePaperRetakeTip,
          retakeTipVi: wbDiagnostics.brightness.retakeTipVi,
        }
      : undefined
  );
  if (wbDiagnostics.brightness && season.skinDepthRange) {
    wbDiagnostics = {
      ...wbDiagnostics,
      brightness: {
        ...wbDiagnostics.brightness,
        skinDepthRange: season.skinDepthRange,
      },
    };
  }
  const blendedTargets = blendTargetColorsLab(season.probabilities);
  const advice = resolveGlowupProfile(
    faceShape.primary,
    season.season,
    options.occasion,
    options.texture
  );

  const outputHash = toHex32(
    fnv1a32(
      JSON.stringify({
        wbMethod: wbDiagnostics.method,
        cct: wbDiagnostics.estimatedCctK,
        skin: [
          skinMetrics.L_star,
          skinMetrics.a_star,
          skinMetrics.b_star,
          skinMetrics.ITA_deg,
          skinMetrics.sampleCount,
        ],
        lip: [lipMetrics.lipBaseHex, lipMetrics.lipBorderL, lipMetrics.hasDarkLipBorder],
        faceShape: faceShape.primary,
        season: [
          season.season,
          season.undertone,
          season.confidence,
          season.warmProbability,
          season.resolution.level,
        ],
        targets: blendedTargets,
        landmarkSource: hasNeural ? "mediapipe_468" : "fallback_box",
      })
    )
  );

  const determinism: PipelineDeterminismMetadata = {
    prngAlgorithm: "mulberry32",
    seed: pipelinePrng.seed,
    seedSource,
    inputHash: inputFingerprint.hex,
    outputHash,
    randomDraws:
      pipelinePrng.getDrawCount() +
      colorTransformPrng.getDrawCount() +
      landmarkPrng.getDrawCount() +
      skinSamplingPrng.getDrawCount(),
  };

  const hairMetrics = analyzeNaturalHairColor({
    rgba: correctedRgba,
    width,
    height,
    hairMask,
    foreheadMask,
    skinMask: skinSample.skinMask,
    faceHullMask,
  });

  const rawLabTuple: [number, number, number] = [
    Number(skinSample.rawSkinLab[0].toFixed(2)),
    Number(skinSample.rawSkinLab[1].toFixed(2)),
    Number(skinSample.rawSkinLab[2].toFixed(2)),
  ];
  const finalLabUnrounded: [number, number, number] = [
    skinSample.skinL,
    skinSample.skinA,
    skinSample.skinB,
  ];
  const finalLabTuple: [number, number, number] = [
    baseSkinMetrics.L_star,
    baseSkinMetrics.a_star,
    baseSkinMetrics.b_star,
  ];
  const measurementDiagnostics: MeasurementDiagnostics = {
    illuminant: illuminantDiagnostics,
    skinSampling: {
      faceRegionPixels: skinSample.faceRegionPixels,
      clippedSourcePixels: skinSample.clippedSourcePixels,
      verifiedBeforeFilter: skinSample.verifiedSkinCount,
      recoveredHighlightPixels: skinSample.recoveredHighlightPixels,
      postOutlierFilterCount: skinSample.postOutlierFilterCount,
      finalSampleCount: skinSample.finalSampleCount,
      rejectedOutlierRatio: skinSample.rejectedOutlierRatio,
      postBradfordClippedPixels: skinSample.postBradfordClippedPixels,
      usedRegionFallback: skinSample.usedRegionFallback,
      shadowSideFiltered: skinSample.shadowSideFiltered,
    },
    colorimetry: {
      rawSkinLab: rawLabTuple,
      finalSkinLab: finalLabTuple,
      wbDeltaLab: [
        Number((finalLabUnrounded[0] - skinSample.rawSkinLab[0]).toFixed(2)),
        Number((finalLabUnrounded[1] - skinSample.rawSkinLab[1]).toFixed(2)),
        Number((finalLabUnrounded[2] - skinSample.rawSkinLab[2]).toFixed(2)),
      ],
      wbDeltaE: Number(ciede2000(skinSample.rawSkinLab, finalLabUnrounded).toFixed(2)),
    },
  };

  return {
    whiteBalance: wbDiagnostics,
    faceShape,
    skinMetrics,
    lipMetrics,
    hairMetrics,
    chromophores,
    season,
    blendedTargets,
    advice,
    landmarkSource: hasNeural ? "mediapipe_468" : "fallback_box",
    landmarkCount: canonicalNeural?.length ?? 0,
    skinEvidence: {
      verifiedSkinPixels: skinSample.verifiedSkinCount,
      recoveredHighlightPixels: skinSample.recoveredHighlightPixels,
      faceRegionPixels: skinSample.faceRegionPixels,
      usedRegionFallback: skinSample.usedRegionFallback,
    },
    measurementDiagnostics,
    determinism,
    foreheadHairline,
    neuralLandmarks: canonicalNeural,
    skinMask: skinSample.skinMask,
    faceHullMask,
    foreheadMask,
    hairMask,
    correctedRgba,
    originalRgba,
    width,
    height,
  };
}

/**
 * Non-mutating CIELAB reference transform tailored for Vietnamese luminous-fresh beauty ideals:
 * gently lifts L* with highlight-safe shoulder compression, trims excess sallow b* while
 * preserving a warm undertone floor, and maintains fresh skin chroma (C*ab).
 */
export function transformSkinLabToVnBeautyIdeal(
  rawLab: [number, number, number]
): VnBeautyTransformResult {
  const [rawL, rawA, rawB] = rawLab;
  const headroom = Math.max(0, 90 - rawL);
  const deltaL = Number(Math.min(4.4, headroom * 0.14).toFixed(3));
  const adjustedL = Number(Math.min(90, rawL + deltaL).toFixed(3));

  const sallowExcess = Math.max(0, rawB - 10.5);
  const rawDeltaB = -Math.min(3.4, sallowExcess * 0.24);
  const bFloor = rawB >= 18 ? 15.0 : 8.5;
  const adjustedB = Number(Math.max(bFloor, rawB + rawDeltaB).toFixed(3));
  const deltaB = Number((adjustedB - rawB).toFixed(3));

  const rawChroma = Math.hypot(rawA, rawB);
  const baseAdjA = rawA + 1.15 + Math.max(0, -deltaB) * 0.45;
  const targetChroma = rawChroma * 1.015;
  const minAForChroma =
    targetChroma > adjustedB
      ? Math.sqrt(Math.max(0, targetChroma * targetChroma - adjustedB * adjustedB))
      : baseAdjA;
  const adjustedA = Number(Math.min(28, Math.max(baseAdjA, minAForChroma)).toFixed(3));
  const deltaA = Number((adjustedA - rawA).toFixed(3));

  const adjustedChroma = Number(Math.hypot(adjustedA, adjustedB).toFixed(3));
  const rawItaDeg = Number(((Math.atan2(rawL - 50, Math.max(1e-4, rawB)) * 180) / Math.PI).toFixed(2));
  const adjustedItaDeg = Number(
    ((Math.atan2(adjustedL - 50, Math.max(1e-4, adjustedB)) * 180) / Math.PI).toFixed(2)
  );

  const sallownessBefore = Number((rawB / Math.max(1, rawA)).toFixed(3));
  const sallownessAfter = Number((adjustedB / Math.max(1, adjustedA)).toFixed(3));
  const sallowReductionPct =
    sallownessBefore > 1e-4
      ? Number((((sallownessBefore - sallownessAfter) / sallownessBefore) * 100).toFixed(2))
      : 0;

  return {
    profileId: "vn_luminous_fresh_v1",
    rawLab: [Number(rawL.toFixed(3)), Number(rawA.toFixed(3)), Number(rawB.toFixed(3))],
    adjustedLab: [adjustedL, adjustedA, adjustedB],
    deltaL,
    deltaA,
    deltaB,
    rawChroma: Number(rawChroma.toFixed(3)),
    adjustedChroma,
    rawItaDeg,
    adjustedItaDeg,
    sallownessBefore,
    sallownessAfter,
    sallowReductionPct,
    rawHex: rgbToHex(labToRgb(rawLab)),
    adjustedHex: rgbToHex(labToRgb([adjustedL, adjustedA, adjustedB])),
  };
}

/**
 * Calibrates raw makeup target hexes deterministically for brighter, fresher Vietnamese wear.
 */
export function calibrateTargetsForVnBeautyIdeal(
  rawTargets: { lip: string; blush: string; eyeshadow: string },
  vnTransform: VnBeautyTransformResult
): { lip: string; blush: string; eyeshadow: string } {
  const shiftHex = (hex: string, lGain: number, aGain: number, bScale: number): string => {
    const [l, a, b] = hexToLab(hex);
    const nextL = Math.min(92, Math.max(18, l + lGain));
    const nextA = Math.min(68, Math.max(-20, a + aGain));
    const nextB = Math.min(60, Math.max(-20, b + vnTransform.deltaB * bScale));
    return rgbToHex(labToRgb([nextL, nextA, nextB]));
  };

  const lipLift = Math.min(2.8, Math.max(0.8, vnTransform.deltaL * 0.55));
  const blushLift = Math.min(2.6, Math.max(0.8, vnTransform.deltaL * 0.5));
  const eyeLift = Math.min(1.8, Math.max(0.4, vnTransform.deltaL * 0.35));

  return {
    lip: shiftHex(rawTargets.lip, lipLift, 1.2, 0.22),
    blush: shiftHex(rawTargets.blush, blushLift, 1.0, 0.25),
    eyeshadow: shiftHex(rawTargets.eyeshadow, eyeLift, 0.4, 0.18),
  };
}

/**
 * Relight a D65-calibrated portrait in linear sRGB under a simulated Planckian/Daylight
 * illuminant (exp01-exp05 benchmark), then compare Unbalanced vs Legacy Skin-Gray-World vs
 * Planckian Grey-Edge + Bradford CAT.
 */
export function runRelightingExperiment(
  report: ConsultationReport,
  targetCctK: number
): RelightingExperimentReport {
  const { width, height, correctedRgba, faceHullMask, skinMask } = report;
  const simIll = illuminantLocusLinearRgb(targetCctK);
  const d65Ill = illuminantLocusLinearRgb(6504);

  // Diagonal linear-RGB gain relative to D65
  const gainR = simIll[0] / Math.max(d65Ill[0], 1e-6);
  const gainG = simIll[1] / Math.max(d65Ill[1], 1e-6);
  const gainB = simIll[2] / Math.max(d65Ill[2], 1e-6);

  const relitRgba = new Uint8ClampedArray(correctedRgba.length);
  for (let i = 0; i < correctedRgba.length; i += 4) {
    const lr = srgbChannelToLinear(correctedRgba[i]) * gainR;
    const lg = srgbChannelToLinear(correctedRgba[i + 1]) * gainG;
    const lb = srgbChannelToLinear(correctedRgba[i + 2]) * gainB;
    relitRgba[i] = Math.round(linearChannelToSrgb(Math.min(1, lr)));
    relitRgba[i + 1] = Math.round(linearChannelToSrgb(Math.min(1, lg)));
    relitRgba[i + 2] = Math.round(linearChannelToSrgb(Math.min(1, lb)));
    relitRgba[i + 3] = 255;
  }

  // Baseline skin Lab on D65 reference
  const baselineLab: [number, number, number] = [
    report.skinMetrics.L_star,
    report.skinMetrics.a_star,
    report.skinMetrics.b_star,
  ];
  const baselineSeason = report.season.season;

  const measureSkinLabOnMask = (rgba: Uint8ClampedArray): [number, number, number] => {
    const ls: number[] = [];
    const as: number[] = [];
    const bs: number[] = [];
    for (let i = 0; i < skinMask.length; i++) {
      if (!skinMask[i]) continue;
      const idx = i * 4;
      const [l, a, b] = rgbToLab([rgba[idx], rgba[idx + 1], rgba[idx + 2]]);
      ls.push(l);
      as.push(a);
      bs.push(b);
    }
    return [trimmedMean(ls, 0.1), trimmedMean(as, 0.1), trimmedMean(bs, 0.1)];
  };

  // Method 1: Unbalanced Raw under lamp
  const rawLab = measureSkinLabOnMask(relitRgba);
  const rawSeason = classifySeason(rawLab[0], rawLab[1], rawLab[2]);

  // Method 2: Legacy Skin-ROI Gray-World WB (exp01 failure mode: erases true skin undertone)
  let rMean = 0;
  let gMean = 0;
  let bMean = 0;
  let count = 0;
  for (let i = 0; i < skinMask.length; i++) {
    if (!skinMask[i]) continue;
    const idx = i * 4;
    rMean += relitRgba[idx];
    gMean += relitRgba[idx + 1];
    bMean += relitRgba[idx + 2];
    count++;
  }
  rMean /= Math.max(1, count);
  gMean /= Math.max(1, count);
  bMean /= Math.max(1, count);
  const gwRgba = new Uint8ClampedArray(relitRgba.length);
  for (let i = 0; i < relitRgba.length; i += 4) {
    gwRgba[i] = Math.min(255, Math.max(0, Math.round((relitRgba[i] * gMean) / (rMean + 1e-6))));
    gwRgba[i + 1] = relitRgba[i + 1];
    gwRgba[i + 2] = Math.min(255, Math.max(0, Math.round((relitRgba[i + 2] * gMean) / (bMean + 1e-6))));
    gwRgba[i + 3] = 255;
  }
  const gwLab = measureSkinLabOnMask(gwRgba);
  const gwSeason = classifySeason(gwLab[0], gwLab[1], gwLab[2]);

  // Method 3: Beauty AI Planckian Grey-Edge + Bradford CAT
  const rawEst = estimateNonskinIlluminant(relitRgba, width, height, faceHullMask, "grey_edge", 6.0);
  const proj = projectToPlanckianLocus(rawEst);
  const recoveredRgba = applyBradfordWhiteBalance(relitRgba, proj.illuminantLinear);
  const recoveredLab = measureSkinLabOnMask(recoveredRgba);
  const recoveredSeason = classifySeason(recoveredLab[0], recoveredLab[1], recoveredLab[2]);

  // Chromophore invariance check (exp03)
  const relitChromo = extractRelativeChromophoresSrgb(relitRgba, skinMask, width, height);

  return {
    simulatedCctK: targetCctK,
    relitRgba,
    recoveredRgba,
    baselineSeason,
    baselineLab,
    baselineMelaninStd: report.chromophores.melaninSpatialStd,
    baselineHemoglobinStd: report.chromophores.hemoglobinSpatialStd,
    relitMelaninStd: relitChromo.melaninSpatialStd,
    relitHemoglobinStd: relitChromo.hemoglobinSpatialStd,
    methods: [
      {
        method: "unbalanced",
        label: "Ảnh thô (Không cân bằng sáng)",
        skinLab: rawLab,
        deltaEFromDaylight: Number(ciede2000(baselineLab, rawLab).toFixed(2)),
        predictedSeason: rawSeason.season,
        undertone: rawSeason.undertone,
        seasonMatched: rawSeason.season === baselineSeason,
      },
      {
        method: "skin_gw",
        label: "Cân bằng kiểu cũ (Gray-World trên da)",
        skinLab: gwLab,
        deltaEFromDaylight: Number(ciede2000(baselineLab, gwLab).toFixed(2)),
        predictedSeason: gwSeason.season,
        undertone: gwSeason.undertone,
        seasonMatched: gwSeason.season === baselineSeason,
      },
      {
        method: "planckian_bradford",
        label: "Planckian + Bradford D65",
        skinLab: recoveredLab,
        deltaEFromDaylight: Number(ciede2000(baselineLab, recoveredLab).toFixed(2)),
        predictedSeason: recoveredSeason.season,
        undertone: recoveredSeason.undertone,
        seasonMatched: recoveredSeason.season === baselineSeason,
      },
    ],
  };
}
