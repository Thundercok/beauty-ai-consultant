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
  illuminantLocusLinearRgb,
  measureFaceSideShadowAsymmetry,
  projectToPlanckianLocus,
} from "./colorConstancy";
import { buildSkinMetrics, classifyFaceShapeFromRatios, classifySeason, resolveGlowupProfile } from "./faceAnalysis";
import {
  type LinearRgb,
  clippedChannels,
  estimateSkinChannelRatios,
  reconstructClippedPixel,
} from "./highlightRecovery";
import {
  FEATURE_POLYGONS,
  INNER_LIP_INDICES,
  OUTER_LIP_INDICES,
  SKIN_LANDMARKS,
  canonicalizeLandmarks,
  computeConvexHull,
  fillPolygonMask,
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
  OccasionType,
  PipelineDeterminismMetadata,
  RelightingExperimentReport,
  SkinTextureType,
  VnBeautyLabTransform,
  WhiteBalanceDiagnostics,
  WhiteBalanceMethod,
} from "./types";

export interface VnBeautyLabTransformOptions {
  /** Upper lightness shoulder ceiling (prevents blowing out already very fair skin). */
  lightnessCeiling: number;
  /** Maximum lightness lift (+ΔL*) for medium/dull complexions (~0.5 cushion shade brighter). */
  maxLightnessLift: number;
  /** Strength of perceptual de-yellowing reduction along the b* axis. */
  deYellowStrength: number;
  /** Target chroma (C*ab) lift ratio to preserve vibrant, fresh vitality instead of washed-out pale skin. */
  chromaBoostRatio: number;
  /** Maximum rosy a* lift to counter sallow cast without looking flushed or artificial. */
  maxRosyLift: number;
}

export const VN_BEAUTY_LAB_TRANSFORM_DEFAULTS: Readonly<VnBeautyLabTransformOptions> = {
  lightnessCeiling: 90.0,
  maxLightnessLift: 4.6,
  deYellowStrength: 0.28,
  chromaBoostRatio: 0.045,
  maxRosyLift: 4.8,
};

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Checks if a CIELAB coordinate falls cleanly inside the sRGB cube without channel clipping.
 * Pulls chroma radially toward the neutral axis if needed so `adjustedLab` and `adjustedHex`
 * remain strictly self-consistent inside sRGB gamut.
 */
function ensureInSrgbGamutLab(
  lab: [number, number, number]
): { lab: [number, number, number]; rgb: [number, number, number]; clamped: boolean } {
  const [L, a, b] = lab;
  const testRgb = labToRgb([L, a, b]);
  const isClipped = (rgb: [number, number, number]) =>
    rgb[0] <= 0.5 || rgb[0] >= 254.5 || rgb[1] <= 0.5 || rgb[1] >= 254.5 || rgb[2] <= 0.5 || rgb[2] >= 254.5;

  if (!isClipped(testRgb)) {
    return { lab: [L, a, b], rgb: testRgb, clamped: false };
  }

  let lo = 0;
  let hi = 1;
  let bestRgb = testRgb;
  let bestLab: [number, number, number] = [L, a, b];
  for (let iter = 0; iter < 12; iter++) {
    const mid = (lo + hi) * 0.5;
    const candidate: [number, number, number] = [L, a * mid, b * mid];
    const rgb = labToRgb(candidate);
    if (isClipped(rgb)) {
      hi = mid;
    } else {
      lo = mid;
      bestRgb = rgb;
      bestLab = candidate;
    }
  }
  return { lab: bestLab, rgb: bestRgb, clamped: true };
}

/**
 * Vietnamese Beauty Ideal CIELAB Color-Space Transformation (`vn_luminous_fresh_v1`).
 *
 * Grounded in East/Southeast Asian preferred facial skin colorimetry in CIELAB:
 * - Lightness (`L*`): applies a highlight-safe shoulder lift (`+ΔL*`) that brightens medium and
 *   dull complexions (~0.5 tone radiant lift) while tapering smoothly near high `L*` to avoid
 *   chalky/blown-out highlights on very fair skin.
 * - Yellow-blue balance (`b*`): uses the perceptual skin sallowness model (`S = 0.42·b* − 0.20·L*`)
 *   to attenuate excess sallow yellow cast (`−Δb*`) while preserving a natural warm-undertone floor
 *   so warm Vietnamese skin never turns grey or ashy.
 * - Saturation & vitality (`C*ab` & `a*`): lifts rosy hemoglobin freshness (`+Δa*`) and chroma
 *   (`C*ab`) so de-yellowing produces clear, luminous, higher-saturation radiance ("sáng hồng tươi")
 *   rather than washed-out desaturation, clamped strictly inside the sRGB gamut.
 */
export function transformSkinLabToVnBeautyIdeal(
  rawSkinLab: [number, number, number],
  overrides?: Partial<VnBeautyLabTransformOptions>
): VnBeautyLabTransform {
  const cfg: VnBeautyLabTransformOptions = {
    ...VN_BEAUTY_LAB_TRANSFORM_DEFAULTS,
    ...overrides,
  };

  const rawL = Math.min(98, Math.max(10, Number.isFinite(rawSkinLab[0]) ? rawSkinLab[0] : 64));
  const rawA = Number.isFinite(rawSkinLab[1]) ? rawSkinLab[1] : 10;
  const rawB = Number.isFinite(rawSkinLab[2]) ? rawSkinLab[2] : 18;

  const rawChroma = Math.hypot(rawA, rawB);
  const rawHueDeg = (Math.atan2(rawB, Math.max(rawA, 1e-5)) * 180) / Math.PI;
  const rawItaDeg = (Math.atan((rawL - 50) / (rawB + 1e-5)) * 180) / Math.PI;
  const sallownessBefore = 0.42 * rawB - 0.2 * rawL;

  // 1) Highlight-safe lightness brightening (+ΔL*)
  const headroom = clampUnit((cfg.lightnessCeiling - rawL) / Math.max(12, cfg.lightnessCeiling - 42));
  const desiredDeltaL =
    rawL >= cfg.lightnessCeiling
      ? 0
      : Math.min(cfg.maxLightnessLift, Math.max(0.45 * headroom, cfg.maxLightnessLift * Math.pow(headroom, 0.72)));
  const targetL = Math.min(cfg.lightnessCeiling, rawL + desiredDeltaL);

  // 2) CIELCh polar de-yellowing (counterclockwise hue rotation -Δh_ab) & saturation lift (+ΔC*ab)
  // Rotating excess yellow hue (> 44°) slightly toward rosy-peach vitality reduces b* (yellowness)
  // while lifting a* (freshness) and preserving/increasing perceptual saturation C*ab.
  const sallowExcess = Math.max(0, rawB - 10.5) + 0.16 * Math.max(0, 68 - rawL);
  const yellowHueExcess = Math.max(0, rawHueDeg - 44);
  const maxHueShiftDeg = 11.5;
  const hueShiftDeg =
    rawB > 11.5
      ? Math.min(maxHueShiftDeg, Math.max(3.5, yellowHueExcess * 0.42 + sallowExcess * cfg.deYellowStrength * 0.85))
      : rawB > 8.5
        ? Math.min(4.0, (rawB - 8.5) * 0.9)
        : 0;
  // Keep warm skin warm (never rotate below a natural 36° warm-rosy floor)
  const targetHueDeg = Math.max(Math.min(rawHueDeg, 36), rawHueDeg - hueShiftDeg);

  // Controlled chroma boost aligned with higher-saturation Vietnamese beauty ideals
  const chromaScale =
    rawChroma < 28
      ? cfg.chromaBoostRatio
      : cfg.chromaBoostRatio * clampUnit((40 - rawChroma) / 12);
  const targetChroma = Math.max(rawChroma * (1 + Math.max(0.03, chromaScale)), rawChroma + 0.45);

  const targetHueRad = (targetHueDeg * Math.PI) / 180;
  let targetA = targetChroma * Math.cos(targetHueRad);
  let targetB = targetChroma * Math.sin(targetHueRad);

  // Guard rosy lift ceiling & warm b* floor so transformation remains realistic across all complexions
  const maxAllowedA = rawA + Math.max(cfg.maxRosyLift, 4.6);
  if (targetA > maxAllowedA) {
    targetA = maxAllowedA;
    targetB = Math.sqrt(Math.max(0, targetChroma * targetChroma - targetA * targetA));
  }
  if (rawB > 11.5) {
    const minWarmFloorB = Math.max(8.5, rawB * 0.78);
    targetB = Math.max(minWarmFloorB, Math.min(rawB - 0.65, targetB));
    // Re-ensure chroma is preserved after warm floor clamp
    const currentC = Math.hypot(targetA, targetB);
    if (currentC < targetChroma && targetA < maxAllowedA) {
      targetA = Math.min(
        maxAllowedA,
        Math.sqrt(Math.max(0, targetChroma * targetChroma - targetB * targetB))
      );
    }
  }

  // Verify sRGB gamut consistency
  const inGamut = ensureInSrgbGamutLab([targetL, targetA, targetB]);
  const [adjL, adjA, adjB] = inGamut.lab;

  const adjustedChroma = Math.hypot(adjA, adjB);
  const adjustedHueDeg = (Math.atan2(adjB, Math.max(adjA, 1e-5)) * 180) / Math.PI;
  const adjustedItaDeg = (Math.atan((adjL - 50) / (adjB + 1e-5)) * 180) / Math.PI;
  const sallownessAfter = 0.42 * adjB - 0.2 * adjL;

  // Positive percentage whenever perceived sallowness moves closer to clear/radiant skin
  const sallowShift = sallownessBefore - sallownessAfter;
  const sallowDenominator = Math.max(3.5, Math.abs(sallownessBefore) + 4.0);
  const sallowReductionPct = Math.min(60, Math.max(0, (sallowShift / sallowDenominator) * 100));

  return {
    rawLab: [roundTo(rawL), roundTo(rawA), roundTo(rawB)],
    adjustedLab: [roundTo(adjL), roundTo(adjA), roundTo(adjB)],
    rawHex: rgbToHex(labToRgb([rawL, rawA, rawB])),
    adjustedHex: rgbToHex(inGamut.rgb),
    rawChroma: roundTo(rawChroma),
    adjustedChroma: roundTo(adjustedChroma),
    rawHueDeg: roundTo(rawHueDeg),
    adjustedHueDeg: roundTo(adjustedHueDeg),
    rawItaDeg: roundTo(rawItaDeg),
    adjustedItaDeg: roundTo(adjustedItaDeg),
    deltaL: roundTo(adjL - rawL),
    deltaA: roundTo(adjA - rawA),
    deltaB: roundTo(adjB - rawB),
    deltaChroma: roundTo(adjustedChroma - rawChroma),
    sallownessBefore: roundTo(sallownessBefore),
    sallownessAfter: roundTo(sallownessAfter),
    sallowReductionPct: roundTo(sallowReductionPct, 1),
    gamutClamped: inGamut.clamped,
    profileId: "vn_luminous_fresh_v1",
  };
}

/**
 * Calibrates seasonal lip and blush target colors slightly in CIELAB using the skin's
 * Vietnamese beauty transformation (brighter clarity + fresher chroma, gently reducing muddy
 * yellow cast on lip/blush targets) so matched cosmetics align with Vietnamese beauty standards
 * while preserving the user's true undertone and season harmony.
 */
export function calibrateTargetsForVnBeautyIdeal(
  rawTargets: { lip: string; blush: string; eyeshadow: string },
  vnTransform: VnBeautyLabTransform
): { lip: string; blush: string; eyeshadow: string } {
  const adjustSwatch = (
    hex: string,
    lScale: number,
    bScale: number,
    chromaBoost: number
  ): string => {
    const [L, a, b] = hexToLab(hex);
    const c = Math.hypot(a, b);
    const newL = Math.min(88, Math.max(24, L + vnTransform.deltaL * lScale));
    const newB = b + vnTransform.deltaB * bScale;
    const scaleA = c > 1 ? (1 + chromaBoost) : 1;
    const newA = a * scaleA;
    const inGamut = ensureInSrgbGamutLab([newL, newA, newB]);
    return rgbToHex(inGamut.rgb);
  };

  return {
    lip: adjustSwatch(rawTargets.lip, 0.22, 0.18, 0.055),
    blush: adjustSwatch(rawTargets.blush, 0.35, 0.25, 0.05),
    eyeshadow: adjustSwatch(rawTargets.eyeshadow, 0.18, 0.15, 0.02),
  };
}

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

function buildNeuralMasks(
  width: number,
  height: number,
  landmarks: Array<[number, number, number]>
) {
  const n = width * height;
  const faceHullMask = new Uint8Array(n);
  const featureExclusionMask = new Uint8Array(n);
  const innerLipMask = new Uint8Array(n);
  const outerLipMask = new Uint8Array(n);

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

  return { faceHullMask, featureExclusionMask, innerLipMask, outerLipMask, ratios: { r1, r2, r3 } };
}

function buildFallbackBoxMasks(width: number, height: number, box: FaceLandmarksBox) {
  const n = width * height;
  const faceHullMask = new Uint8Array(n);
  const featureExclusionMask = new Uint8Array(n);
  const innerLipMask = new Uint8Array(n);
  const outerLipMask = new Uint8Array(n);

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

  const r1 = (box.faceHeight * height) / Math.max(1, box.faceWidth * width);
  return {
    faceHullMask,
    featureExclusionMask,
    innerLipMask,
    outerLipMask,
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
  /** Optional directional lighting asymmetry info for side-lit shadow rejection */
  sideLighting?: {
    asymmetry: number;
    brighterSide: "left" | "right" | "even";
    faceCenterX: number;
  }
) {
  const n = width * height;
  const skinMask = new Uint8Array(n);
  const lVals: number[] = [];
  const aVals: number[] = [];
  const bVals: number[] = [];
  const xCoords: number[] = [];
  let melIndexSum = 0;
  let hemIndexSum = 0;
  let skinCount = 0;

  const acceptIfSkin = (i: number, r: number, g: number, b: number): boolean => {
    const [h, s, v] = rgbToHsvOpenCv(r, g, b);
    if (!((h <= 25 || h >= 170) && s >= 20 && s <= 220 && v >= 55)) return false;
    skinMask[i] = 1;
    const [lStar, aStar, bStar] = rgbToLab([r, g, b]);
    lVals.push(lStar);
    aVals.push(aStar);
    bVals.push(bStar);
    xCoords.push(i % width);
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
  for (let i = 0; i < n; i++) {
    if (!faceHullMask[i] || featureExclusionMask[i]) continue;
    const idx = i * 4;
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
      melIndexSum += 100 * Math.log10(255 / (r + 1));
      hemIndexSum += 100 * Math.log10((r + 1) / (g + 1));
      skinCount++;
    }
  }

  // Reject specular glare (L*>88), deep shadow (L*<20), and localized acne redness spikes
  // (a* > median(a) + 9) when measuring true baseline skin undertone, while keeping skinMask intact.
  let cleanL = lVals;
  let cleanA = aVals;
  let cleanB = bVals;
  let cleanX = xCoords;
  if (lVals.length >= 120) {
    const medA = median(aVals);
    const fL: number[] = [];
    const fA: number[] = [];
    const fB: number[] = [];
    const fX: number[] = [];
    for (let i = 0; i < lVals.length; i++) {
      if (lVals[i] >= 20 && lVals[i] <= 88 && aVals[i] <= medA + 9.0) {
        fL.push(lVals[i]);
        fA.push(aVals[i]);
        fB.push(bVals[i]);
        fX.push(xCoords[i]);
      }
    }
    if (fL.length >= 80) {
      cleanL = fL;
      cleanA = fA;
      cleanB = fB;
      cleanX = fX;
    }
  }

  // Under strong directional side-lighting (asymmetry >= 0.24), the shadowed cheek sits in
  // ambient shadow and drags L* down + shifts hue cool. Preferring the properly illuminated
  // (non-glare, non-clipped) hemisphere recovers true skin tone without bleaching evenly lit
  // deep/tan complexions (which have low left/right asymmetry).
  let shadowSideFiltered = false;
  if (
    sideLighting &&
    sideLighting.asymmetry >= 0.24 &&
    sideLighting.brighterSide !== "even" &&
    cleanL.length >= 160
  ) {
    const litL: number[] = [];
    const litA: number[] = [];
    const litB: number[] = [];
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
      }
    }
    if (litL.length >= 80) {
      cleanL = litL;
      cleanA = litA;
      cleanB = litB;
      shadowSideFiltered = true;
    }
  }

  return {
    skinMask,
    skinL: trimmedMean(cleanL, 0.12),
    skinA: trimmedMean(cleanA, 0.12),
    skinB: trimmedMean(cleanB, 0.12),
    melIndex: melIndexSum / Math.max(1, skinCount),
    hemIndex: hemIndexSum / Math.max(1, skinCount),
    skinCount,
    verifiedSkinCount,
    recoveredHighlightPixels,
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
    ? buildNeuralMasks(width, height, canonicalNeural)
    : buildFallbackBoxMasks(width, height, box);

  const { faceHullMask, featureExclusionMask, innerLipMask, outerLipMask, ratios } = masks;

  let wbDiagnostics: WhiteBalanceDiagnostics;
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
  } else {
    const rawMethod = options.wbMethod === "planckian_grey_edge" ? "grey_edge" : "sog";
    // Ears, neck and the jaw edge sit just outside the face hull. They are skin, not a neutral
    // reference, and left in they pull the estimate warm (6500K light read as ~5900K).
    const margin = Math.round(ILLUMINANT_EXCLUSION_MARGIN * maskBoundsWidth(faceHullMask, width));
    const illuminantExcludeMask = dilateMask(faceHullMask, width, height, margin);
    const rawIll = estimateNonskinIlluminant(originalRgba, width, height, illuminantExcludeMask, rawMethod, 3.5);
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
    sideLighting
  );

  wbDiagnostics = {
    ...wbDiagnostics,
    sideShadowAsymmetry: sideLighting.asymmetry,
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
  const vnBeautyTransform = transformSkinLabToVnBeautyIdeal([
    skinSample.skinL,
    skinSample.skinA,
    skinSample.skinB,
  ]);
  const skinMetrics = {
    ...baseSkinMetrics,
    vnBeautyTransform,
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
      lipRSum += r;
      lipGSum += g;
      lipBSum += b;
      lipCount++;
    } else if (outerLipMask[i]) {
      const idx = i * 4;
      const [l] = rgbToLab([colorimetricRgba[idx], colorimetricRgba[idx + 1], colorimetricRgba[idx + 2]]);
      outerL.push(l);
    }
  }

  // Exclude dark mouth-slit shadow pixels (L* < 18) when enough genuine lip tissue pixels exist
  let validLipL = innerL;
  let validLipA = innerA;
  let validLipB = innerB;
  if (innerL.length >= 20) {
    const fL: number[] = [];
    const fA: number[] = [];
    const fB: number[] = [];
    for (let i = 0; i < innerL.length; i++) {
      if (innerL[i] >= 18) {
        fL.push(innerL[i]);
        fA.push(innerA[i]);
        fB.push(innerB[i]);
      }
    }
    if (fL.length >= 12) {
      validLipL = fL;
      validLipA = fA;
      validLipB = fB;
    }
  }

  const lipBaseLab: [number, number, number] = [
    validLipL.length ? median(validLipL) : 52,
    validLipA.length ? median(validLipA) : 18,
    validLipB.length ? median(validLipB) : 10,
  ];
  const validOuterL = outerL.filter((l) => l >= 18);
  const borderL = validOuterL.length
    ? median(validOuterL)
    : outerL.length
      ? median(outerL)
      : lipBaseLab[0] - 2;
  const lipDarkness = Math.max(0, lipBaseLab[0] - borderL);
  const hasDarkLipBorder = borderL < 43 || lipDarkness > 5.2;
  const lipBaseHex =
    lipCount > 0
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
    wbDiagnostics.estimatedCctK
  );
  const rawBlendedTargets = blendTargetColorsLab(season.probabilities);
  const blendedTargets = calibrateTargetsForVnBeautyIdeal(rawBlendedTargets, vnBeautyTransform);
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
        vnTransform: vnBeautyTransform.adjustedLab,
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

  return {
    whiteBalance: wbDiagnostics,
    faceShape,
    skinMetrics,
    lipMetrics,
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
    determinism,
    neuralLandmarks: canonicalNeural,
    skinMask: skinSample.skinMask,
    faceHullMask,
    correctedRgba,
    originalRgba,
    width,
    height,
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
        label: "Beauty AI (Planckian + Bradford D65)",
        skinLab: recoveredLab,
        deltaEFromDaylight: Number(ciede2000(baselineLab, recoveredLab).toFixed(2)),
        predictedSeason: recoveredSeason.season,
        undertone: recoveredSeason.undertone,
        seasonMatched: recoveredSeason.season === baselineSeason,
      },
    ],
  };
}
