import {
  BRADFORD_INV_MATRIX,
  BRADFORD_MATRIX,
  SRGB_TO_XYZ_MATRIX,
  WHITEPOINTS,
  XYZ_TO_SRGB_MATRIX,
  linearChannelToSrgb,
  mat3Vec,
  srgbChannelToLinear,
} from "./bradfordCat";
import {
  applyNaturalDaylightRelighting,
  buildBradfordRgbMatrix,
  computeSignedDuv,
  estimateNonskinIlluminantWithDiagnostics,
  normalizeIlluminantLuma,
  projectToPlanckianLocus,
} from "./colorConstancy";
import { fillPolygonMask } from "./neuralLandmarks";
import type {
  BrightnessEstimateDiagnostics,
  IlluminantEstimationDiagnostics,
  WhiteBalanceDiagnostics,
  WhitePaperCalibrationDiagnostics,
} from "./types";

/** Canonical MediaPipe 478 eye contour and iris landmark indices. */
export const LEFT_EYE_CONTOUR_INDICES = [
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
] as const;

export const RIGHT_EYE_CONTOUR_INDICES = [
  362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398,
] as const;

export const LEFT_IRIS_CENTER_INDEX = 468;
export const LEFT_IRIS_PERIMETER_INDICES = [469, 470, 471, 472] as const;
export const RIGHT_IRIS_CENTER_INDEX = 473;
export const RIGHT_IRIS_PERIMETER_INDICES = [474, 475, 476, 477] as const;

/** Reference linear D65 luminance of recessed eye-socket sclera in well-exposed sRGB photos (~sRGB 149, L* 61.6). */
export const REF_SCLERA_LUMA = 0.30;
/** Reference linear D65 luminance of a well-exposed matte white/light neutral surface (~sRGB 207, L* 83). */
export const REF_BG_WHITE_LUMA = 0.62;
/** Reference linear D65 luminance of a matte white A4 paper held beside the face (~sRGB 229, L* 90.8). */
export const REF_WHITE_PAPER_LUMA = 0.78;

/** Safe range of the log exposure gain the colour pipeline is allowed to apply. */
export const MIN_LOG_EXPOSURE_GAIN = Math.log(0.65);
export const MAX_LOG_EXPOSURE_GAIN = Math.log(4.6);
/** About 24 L* per unit of natural-log exposure around midtone skin. */
export const UNRECOVERED_L_STAR_PER_LOG_GAIN = 24;

/** Short Vietnamese tip displayed when brightness uncertainty is high. */
export const WHITE_PAPER_RETAKE_TIP_VI =
  "Ánh sáng chưa rõ — thử chụp lại khi cầm tờ giấy trắng cạnh mặt để đo độ sáng da chuẩn hơn.";

const D65_LMS = mat3Vec(BRADFORD_MATRIX, WHITEPOINTS.D65);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = clamp(Math.floor(sorted.length * p), 0, sorted.length - 1);
  return sorted[idx];
}

function linearLuma(rgb: [number, number, number]): number {
  return 0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.072175 * rgb[2];
}

/** Convert linear sRGB to Bradford cone responses (LMS). */
export function linearRgbToBradfordLms(rgb: [number, number, number]): [number, number, number] {
  const xyz = mat3Vec(SRGB_TO_XYZ_MATRIX, rgb);
  return mat3Vec(BRADFORD_MATRIX, xyz);
}

/** Convert Bradford cone responses (LMS) back to linear sRGB. */
export function bradfordLmsToLinearRgb(lms: [number, number, number]): [number, number, number] {
  const xyz = mat3Vec(BRADFORD_INV_MATRIX, lms);
  return mat3Vec(XYZ_TO_SRGB_MATRIX, xyz);
}

/**
 * Represent an illuminant's chromaticity as a log cone-response offset relative to D65
 * in Bradford LMS space. Comparing, averaging, and shrinking illuminants in log-LMS
 * avoids the warm-light blue overshoot caused by linear RGB arithmetic.
 */
export function illuminantToBradfordLogOffset(
  illuminantRgb: [number, number, number]
): [number, number, number] {
  const norm = normalizeIlluminantLuma(illuminantRgb);
  const lms = linearRgbToBradfordLms(norm);
  return [
    Math.log(Math.max(lms[0], 1e-5) / D65_LMS[0]),
    Math.log(Math.max(lms[1], 1e-5) / D65_LMS[1]),
    Math.log(Math.max(lms[2], 1e-5) / D65_LMS[2]),
  ];
}

/** Invert a Bradford log-LMS offset back to a luma-normalized linear sRGB illuminant. */
export function bradfordLogOffsetToIlluminantRgb(
  delta: [number, number, number]
): [number, number, number] {
  const lms: [number, number, number] = [
    D65_LMS[0] * Math.exp(clamp(delta[0], -2.2, 2.2)),
    D65_LMS[1] * Math.exp(clamp(delta[1], -2.2, 2.2)),
    D65_LMS[2] * Math.exp(clamp(delta[2], -2.2, 2.2)),
  ];
  return normalizeIlluminantLuma(bradfordLmsToLinearRgb(lms));
}

/** Euclidean distance between two illuminants in Bradford log-cone space. */
export function bradfordConeDistance(
  illA: [number, number, number],
  illB: [number, number, number]
): number {
  const a = illuminantToBradfordLogOffset(illA);
  const b = illuminantToBradfordLogOffset(illB);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function logOffsetNorm(d: [number, number, number]): number {
  return Math.hypot(d[0], d[1], d[2]);
}

function logOffsetDiffNorm(
  a: [number, number, number],
  b: [number, number, number]
): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export interface EyeScleraSample {
  usable: boolean;
  pixelCount: number;
  eyeHeightPx: number;
  centerX: number;
  medianLinearRgb: [number, number, number];
  luma: number;
  chromaticityStd: number;
  clippedFraction: number;
}

export interface ScleraCueResult {
  left: EyeScleraSample;
  right: EyeScleraSample;
  totalPixels: number;
  reliability: number;
  /** Best linear RGB representing sclera under key light (lit-side eye when side-shadowed). */
  exposureRgb: [number, number, number] | null;
  /** Best illuminant chromaticity estimate from sclera in linear RGB. */
  illuminantLinear: [number, number, number] | null;
  /** Per-eye chromaticity distance in Bradford log-LMS (detects mixed left/right lights). */
  interEyeConeDiff: number;
  /** Ratio max(leftLuma, rightLuma) / min(leftLuma, rightLuma) when both eyes are usable. */
  interEyeLumaRatio: number;
  brighterEye: "left" | "right" | "even";
}

function emptyEyeSample(): EyeScleraSample {
  return {
    usable: false,
    pixelCount: 0,
    eyeHeightPx: 0,
    centerX: 0,
    medianLinearRgb: [0, 0, 0],
    luma: 0,
    chromaticityStd: 1,
    clippedFraction: 0,
  };
}

function sampleSingleEyeSclera(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  landmarks: Array<[number, number, number]>,
  contourIndices: readonly number[],
  irisCenterIdx: number,
  irisPerimeterIndices: readonly number[]
): EyeScleraSample {
  const poly: Array<[number, number]> = [];
  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  for (const idx of contourIndices) {
    const lm = landmarks[idx];
    if (!lm) return emptyEyeSample();
    const x = clamp(lm[0], 0, width - 1);
    const y = clamp(lm[1], 0, height - 1);
    poly.push([x, y]);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const eyeW = maxX - minX;
  const eyeH = maxY - minY;
  const centerX = 0.5 * (minX + maxX);
  if (eyeW < 6 || eyeH < 2.2) return emptyEyeSample();

  // Compute iris disk to exclude pupil + colored iris + limbal ring
  let irisCx = centerX;
  let irisCy = 0.5 * (minY + maxY);
  let irisR = eyeW * 0.34;

  if (landmarks.length > Math.max(irisCenterIdx, ...irisPerimeterIndices)) {
    const c = landmarks[irisCenterIdx];
    irisCx = c[0];
    irisCy = c[1];
    let maxDist = 0;
    for (const pIdx of irisPerimeterIndices) {
      const p = landmarks[pIdx];
      const d = Math.hypot(p[0] - irisCx, p[1] - irisCy);
      if (d > maxDist) maxDist = d;
    }
    if (maxDist > 1) {
      irisR = clamp(maxDist * 1.16, eyeW * 0.2, eyeW * 0.44);
    }
  }

  // Rasterize eye polygon inside its tight bounding box
  const bx0 = Math.max(0, Math.floor(minX));
  const bx1 = Math.min(width - 1, Math.ceil(maxX));
  const by0 = Math.max(0, Math.floor(minY));
  const by1 = Math.min(height - 1, Math.ceil(maxY));
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  if (bw <= 2 || bh <= 2) return emptyEyeSample();

  const localPoly: Array<[number, number]> = poly.map(([x, y]) => [x - bx0, y - by0]);
  const eyeMask = new Uint8Array(bw * bh);
  fillPolygonMask(eyeMask, bw, bh, localPoly, 1);

  // When eye is large enough, inset by 1px vertically to avoid eyelashes & waterline
  const insetLid = eyeH >= 8;
  const irisR2 = irisR * irisR;

  interface RawEyePx {
    r: number;
    g: number;
    b: number;
    y: number;
  }
  const candidates: RawEyePx[] = [];
  let totalNonIris = 0;
  let clippedCount = 0;

  for (let ly = 0; ly < bh; ly++) {
    const gy = by0 + ly;
    for (let lx = 0; lx < bw; lx++) {
      const li = ly * bw + lx;
      if (!eyeMask[li]) continue;
      if (insetLid) {
        if (ly === 0 || ly === bh - 1 || !eyeMask[(ly - 1) * bw + lx] || !eyeMask[(ly + 1) * bw + lx]) {
          continue;
        }
      }
      const gx = bx0 + lx;
      const dx = gx - irisCx;
      const dy = gy - irisCy;
      if (dx * dx + dy * dy <= irisR2) continue;

      totalNonIris++;
      const o = (gy * width + gx) * 4;
      const sr = rgba[o];
      const sg = rgba[o + 1];
      const sb = rgba[o + 2];
      if (sr >= 250 || sg >= 250 || sb >= 250) {
        clippedCount++;
        continue;
      }
      const lr = srgbChannelToLinear(sr);
      const lg = srgbChannelToLinear(sg);
      const lb = srgbChannelToLinear(sb);
      const yLin = linearLuma([lr, lg, lb]);
      if (yLin < 0.006) continue;
      candidates.push({ r: lr, g: lg, b: lb, y: yLin });
    }
  }

  if (candidates.length < 4) {
    return {
      ...emptyEyeSample(),
      eyeHeightPx: eyeH,
      centerX,
      clippedFraction: totalNonIris > 0 ? clippedCount / totalNonIris : 0,
    };
  }

  candidates.sort((a, b) => a.y - b.y);
  // Keep upper-diffuse sclera band [p40..p92]: rejects dark lid/lash shadows & bright wet speculars
  const loIdx = Math.floor(candidates.length * 0.4);
  const hiIdx = Math.max(loIdx + 1, Math.ceil(candidates.length * 0.92));
  const band = candidates.slice(loIdx, hiIdx);

  const medRgb: [number, number, number] = [
    median(band.map((p) => p.r)),
    median(band.map((p) => p.g)),
    median(band.map((p) => p.b)),
  ];
  const medDelta = illuminantToBradfordLogOffset(medRgb);

  // Filter chromatic outliers (pink caruncle, eyeshadow bleed) in Bradford log-LMS space
  const clean: RawEyePx[] = [];
  const coneDiffs: number[] = [];
  for (const px of band) {
    const d = illuminantToBradfordLogOffset([px.r, px.g, px.b]);
    const dist = logOffsetDiffNorm(d, medDelta);
    if (dist <= 0.24) {
      clean.push(px);
      coneDiffs.push(dist);
    }
  }

  const finalSet = clean.length >= 4 ? clean : band;
  const finalRgb: [number, number, number] = [
    median(finalSet.map((p) => p.r)),
    median(finalSet.map((p) => p.g)),
    median(finalSet.map((p) => p.b)),
  ];
  const rmsStd =
    coneDiffs.length > 0
      ? Math.sqrt(coneDiffs.reduce((s, d) => s + d * d, 0) / coneDiffs.length)
      : 0.2;

  return {
    usable: finalSet.length >= 4,
    pixelCount: finalSet.length,
    eyeHeightPx: eyeH,
    centerX,
    medianLinearRgb: finalRgb,
    luma: linearLuma(finalRgb),
    chromaticityStd: rmsStd,
    clippedFraction: totalNonIris > 0 ? clippedCount / totalNonIris : 0,
  };
}

/**
 * Sample eye whites (sclera) from MediaPipe 478 landmarks (with iris exclusion).
 * Automatically downweights reliability on small faces with too few eye-white pixels.
 */
export function sampleScleraCue(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  landmarks: Array<[number, number, number]> | null
): ScleraCueResult {
  if (!landmarks || landmarks.length < 468) {
    return {
      left: emptyEyeSample(),
      right: emptyEyeSample(),
      totalPixels: 0,
      reliability: 0,
      exposureRgb: null,
      illuminantLinear: null,
      interEyeConeDiff: 0,
      interEyeLumaRatio: 1,
      brighterEye: "even",
    };
  }

  const left = sampleSingleEyeSclera(
    rgba,
    width,
    height,
    landmarks,
    LEFT_EYE_CONTOUR_INDICES,
    LEFT_IRIS_CENTER_INDEX,
    LEFT_IRIS_PERIMETER_INDICES
  );
  const right = sampleSingleEyeSclera(
    rgba,
    width,
    height,
    landmarks,
    RIGHT_EYE_CONTOUR_INDICES,
    RIGHT_IRIS_CENTER_INDEX,
    RIGHT_IRIS_PERIMETER_INDICES
  );

  const totalPixels = (left.usable ? left.pixelCount : 0) + (right.usable ? right.pixelCount : 0);
  if (!left.usable && !right.usable) {
    return {
      left,
      right,
      totalPixels: 0,
      reliability: 0,
      exposureRgb: null,
      illuminantLinear: null,
      interEyeConeDiff: 0,
      interEyeLumaRatio: 1,
      brighterEye: "even",
    };
  }

  const usableEyes = [left, right].filter((e) => e.usable);
  const avgEyeH = usableEyes.reduce((s, e) => s + e.eyeHeightPx, 0) / usableEyes.length;
  const avgStd = usableEyes.reduce((s, e) => s + e.chromaticityStd, 0) / usableEyes.length;
  const maxClipped = Math.max(...usableEyes.map((e) => e.clippedFraction));

  // Strong reliability penalty on small faces (few sclera pixels or tiny eye opening)
  const pixelFactor = clamp((totalPixels - 10) / 60, 0, 1);
  const heightFactor = clamp((avgEyeH - 3.2) / 5.5, 0, 1);
  const stdFactor = clamp(1 - avgStd / 0.34, 0.25, 1);
  const clipFactor = clamp(1 - Math.max(0, maxClipped - 0.15) / 0.5, 0.2, 1);
  const reliability = Number((pixelFactor * heightFactor * stdFactor * clipFactor).toFixed(4));

  let interEyeConeDiff = 0;
  let interEyeLumaRatio = 1;
  let brighterEye: "left" | "right" | "even" = "even";
  let exposureRgb: [number, number, number];
  let illuminantLinear: [number, number, number];

  if (left.usable && right.usable) {
    interEyeConeDiff = bradfordConeDistance(left.medianLinearRgb, right.medianLinearRgb);
    const hiL = Math.max(left.luma, right.luma);
    const loL = Math.max(1e-5, Math.min(left.luma, right.luma));
    interEyeLumaRatio = hiL / loL;

    if (interEyeLumaRatio >= 1.24) {
      brighterEye = left.luma >= right.luma ? "left" : "right";
      // Under strong side shadow, anchor exposure to the lit-side eye (avoids shadow bias)
      exposureRgb = brighterEye === "left" ? left.medianLinearRgb : right.medianLinearRgb;
    } else {
      const wL = left.pixelCount;
      const wR = right.pixelCount;
      const wSum = wL + wR;
      exposureRgb = [
        (left.medianLinearRgb[0] * wL + right.medianLinearRgb[0] * wR) / wSum,
        (left.medianLinearRgb[1] * wL + right.medianLinearRgb[1] * wR) / wSum,
        (left.medianLinearRgb[2] * wL + right.medianLinearRgb[2] * wR) / wSum,
      ];
    }

    // Illuminant chromaticity in Bradford log-LMS (favoring higher-SNR / lit eye slightly)
    const dL = illuminantToBradfordLogOffset(left.medianLinearRgb);
    const dR = illuminantToBradfordLogOffset(right.medianLinearRgb);
    const wL = left.pixelCount * Math.sqrt(Math.max(0.02, left.luma));
    const wR = right.pixelCount * Math.sqrt(Math.max(0.02, right.luma));
    const wSum = wL + wR + 1e-8;
    illuminantLinear = bradfordLogOffsetToIlluminantRgb([
      (dL[0] * wL + dR[0] * wR) / wSum,
      (dL[1] * wL + dR[1] * wR) / wSum,
      (dL[2] * wL + dR[2] * wR) / wSum,
    ]);
  } else {
    const only = left.usable ? left : right;
    brighterEye = left.usable ? "left" : "right";
    exposureRgb = only.medianLinearRgb;
    illuminantLinear = normalizeIlluminantLuma(only.medianLinearRgb);
  }

  return {
    left,
    right,
    totalPixels,
    reliability,
    exposureRgb,
    illuminantLinear,
    interEyeConeDiff,
    interEyeLumaRatio,
    brighterEye,
  };
}

export interface BackgroundSurfaceCueResult {
  usable: boolean;
  neutralCellCount: number;
  brightClusterCellCount: number;
  brightRgb: [number, number, number] | null;
  brightLuma: number;
  medianLuma: number;
  /** Ratio of brightest neutral cluster to overall neutral background median. */
  dynamicContrastRatio: number;
  illuminantLinear: [number, number, number] | null;
  offLocusDeg: number;
  signedDuv: number;
  reliability: number;
  /** True when the brightest neutral region is near clipping (limits darkening confidence). */
  nearClipped: boolean;
}

/**
 * Sample the brightest neutral background surface outside the face+hair exclusion mask
 * using a spatial patch grid so single specular pixels or colored walls do not hijack
 * the brightness or illuminant estimate.
 */
export function sampleBrightBackgroundCue(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  excludeMask: Uint8Array,
  hairMask?: Uint8Array
): BackgroundSurfaceCueResult {
  const gridCols = 16;
  const gridRows = 16;
  const cellW = Math.max(4, Math.floor(width / gridCols));
  const cellH = Math.max(4, Math.floor(height / gridRows));

  interface NeutralCell {
    rgb: [number, number, number];
    luma: number;
    offLocusDeg: number;
    signedDuv: number;
    homogeneity: number;
    nearClipped: boolean;
  }

  const cells: NeutralCell[] = [];

  for (let gy = 0; gy < gridRows; gy++) {
    const y0 = Math.floor((gy * height) / gridRows);
    const y1 = Math.floor(((gy + 1) * height) / gridRows);
    for (let gx = 0; gx < gridCols; gx++) {
      const x0 = Math.floor((gx * width) / gridCols);
      const x1 = Math.floor(((gx + 1) * width) / gridCols);
      const cellArea = Math.max(1, (x1 - x0) * (y1 - y0));
      const minPixels = Math.max(10, Math.floor(cellArea * 0.22));

      const rs: number[] = [];
      const gs: number[] = [];
      const bs: number[] = [];
      const ys: number[] = [];
      let clippedPx = 0;
      let totalValidAreaPx = 0;

      // Subsample step 1 on small frames, 2 on large frames for speed
      const step = cellW > 32 || cellH > 32 ? 2 : 1;
      for (let y = y0; y < y1; y += step) {
        const row = y * width;
        for (let x = x0; x < x1; x += step) {
          const i = row + x;
          if (excludeMask[i] || (hairMask && hairMask[i])) continue;
          totalValidAreaPx++;
          const o = i * 4;
          const sr = rgba[o];
          const sg = rgba[o + 1];
          const sb = rgba[o + 2];
          if (sr >= 249 || sg >= 249 || sb >= 249) {
            clippedPx++;
            continue;
          }
          const lr = srgbChannelToLinear(sr);
          const lg = srgbChannelToLinear(sg);
          const lb = srgbChannelToLinear(sb);
          const yLin = linearLuma([lr, lg, lb]);
          if (yLin < 0.005) continue;
          rs.push(lr);
          gs.push(lg);
          bs.push(lb);
          ys.push(yLin);
        }
      }

      const scaledMin = Math.max(8, Math.floor(minPixels / (step * step)));
      if (rs.length < scaledMin) continue;
      const clippedRatio = totalValidAreaPx > 0 ? clippedPx / totalValidAreaPx : 0;
      if (clippedRatio > 0.35) continue;

      const medRgb: [number, number, number] = [median(rs), median(gs), median(bs)];
      const medLuma = linearLuma(medRgb);
      if (medLuma < 0.01) continue;

      // Reject saturated non-illuminant surfaces (colored curtains, foliage, painted walls)
      // while allowing white/grey surfaces under 2200K–11500K + Green LED casts.
      const proj = projectToPlanckianLocus(medRgb, 2200, 11500, 301);
      const duv = computeSignedDuv(proj.rawIlluminantLinear, proj.illuminantLinear, proj.cctKelvin);
      const isGreenLedBand = duv > 0.001 && proj.cctKelvin >= 3200;
      const maxOffLocus = isGreenLedBand ? 14.5 : 7.5;
      if (proj.offLocusDeg > maxOffLocus) continue;

      const sortedY = [...ys].sort((a, b) => a - b);
      const iqr = percentile(sortedY, 0.75) - percentile(sortedY, 0.25);
      const relSpread = iqr / Math.max(medLuma, 0.02);
      const homogeneity = clamp(1 - relSpread / 0.9, 0.2, 1);

      cells.push({
        rgb: medRgb,
        luma: medLuma,
        offLocusDeg: proj.offLocusDeg,
        signedDuv: duv,
        homogeneity,
        nearClipped: clippedRatio > 0.08 || Math.max(...medRgb) > 0.88,
      });
    }
  }

  if (cells.length === 0) {
    return {
      usable: false,
      neutralCellCount: 0,
      brightClusterCellCount: 0,
      brightRgb: null,
      brightLuma: 0,
      medianLuma: 0,
      dynamicContrastRatio: 1,
      illuminantLinear: null,
      offLocusDeg: 0,
      signedDuv: 0,
      reliability: 0,
      nearClipped: false,
    };
  }

  cells.sort((a, b) => b.luma - a.luma);
  const allLumas = cells.map((c) => c.luma);
  const medianLuma = median(allLumas);

  // Brightest neutral cluster: top 18% of neutral cells (clamped to [2, 12] when available)
  const topCount = Math.min(cells.length, Math.max(Math.min(2, cells.length), Math.ceil(cells.length * 0.18)));
  const topCells = cells.slice(0, Math.min(12, topCount));

  const brightRgb: [number, number, number] = [
    median(topCells.map((c) => c.rgb[0])),
    median(topCells.map((c) => c.rgb[1])),
    median(topCells.map((c) => c.rgb[2])),
  ];
  const brightLuma = linearLuma(brightRgb);
  const projBright = projectToPlanckianLocus(brightRgb, 2200, 11500, 301);
  const signedDuv = computeSignedDuv(
    projBright.rawIlluminantLinear,
    projBright.illuminantLinear,
    projBright.cctKelvin
  );

  const avgHomog = topCells.reduce((s, c) => s + c.homogeneity, 0) / topCells.length;
  const countFactor = clamp(cells.length / 8, 0.15, 1);
  const offLocusPenalty = clamp(1 - Math.max(0, projBright.offLocusDeg - 4) / 14, 0.35, 1);
  const reliability = Number((countFactor * avgHomog * offLocusPenalty).toFixed(4));
  const nearClipped = topCells.filter((c) => c.nearClipped).length >= Math.ceil(topCells.length * 0.5);

  return {
    usable: true,
    neutralCellCount: cells.length,
    brightClusterCellCount: topCells.length,
    brightRgb,
    brightLuma,
    medianLuma,
    dynamicContrastRatio: brightLuma / Math.max(medianLuma, 0.01),
    illuminantLinear: normalizeIlluminantLuma(brightRgb),
    offLocusDeg: projBright.offLocusDeg,
    signedDuv,
    reliability,
    nearClipped,
  };
}

export interface WhitePaperCueResult {
  detected: boolean;
  side: "left" | "right" | null;
  paperRgb: [number, number, number] | null;
  paperLuma: number | null;
  illuminantLinear: [number, number, number] | null;
  offLocusDeg: number;
  signedDuv: number;
  confidence: number;
  clipped: boolean;
  bounds?: { x: number; y: number; w: number; h: number };
}

/**
 * Detect a matte white paper card held beside the left or right cheek.
 * Uses pure physical/geometric cues (planar homogeneity, Planckian/Green-LED neutrality,
 * localized cheek-side placement, sharp card boundary, and anti-wall perimeter check) so
 * uniform white/grey studio walls and skin pixels never false-trigger calibration.
 */
export function detectWhitePaperReference(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  faceHullMask: Uint8Array,
  hairMask?: Uint8Array
): WhitePaperCueResult {
  const none: WhitePaperCueResult = {
    detected: false,
    side: null,
    paperRgb: null,
    paperLuma: null,
    illuminantLinear: null,
    offLocusDeg: 0,
    signedDuv: 0,
    confidence: 0,
    clipped: false,
  };

  if (width < 48 || height < 48 || rgba.length < width * height * 4) {
    return none;
  }

  // 1. Locate face bounding box from faceHullMask
  let faceMinX = width;
  let faceMaxX = -1;
  let faceMinY = height;
  let faceMaxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (faceHullMask[row + x]) {
        if (x < faceMinX) faceMinX = x;
        if (x > faceMaxX) faceMaxX = x;
        if (y < faceMinY) faceMinY = y;
        if (y > faceMaxY) faceMaxY = y;
      }
    }
  }
  const faceW = faceMaxX - faceMinX;
  const faceH = faceMaxY - faceMinY;
  if (faceW < 16 || faceH < 16) return none;

  // 2. Partition frame into a 24x24 patch grid (ignoring face hull + small 2px cheek rim & hair)
  const gridCols = 24;
  const gridRows = 24;

  interface GridPatch {
    gx: number;
    gy: number;
    valid: boolean;
    isPaperCandidate: boolean;
    rgb: [number, number, number];
    delta: [number, number, number];
    luma: number;
    homogeneity: number;
    offLocusDeg: number;
    signedDuv: number;
    clippedRatio: number;
    touchesFace: boolean;
  }

  const grid: GridPatch[] = new Array(gridCols * gridRows);
  const facePad = Math.max(2, Math.round(faceW * 0.025));

  for (let gy = 0; gy < gridRows; gy++) {
    const y0 = Math.floor((gy * height) / gridRows);
    const y1 = Math.floor(((gy + 1) * height) / gridRows);
    for (let gx = 0; gx < gridCols; gx++) {
      const x0 = Math.floor((gx * width) / gridCols);
      const x1 = Math.floor(((gx + 1) * width) / gridCols);
      const cellW = Math.max(1, x1 - x0);
      const cellH = Math.max(1, y1 - y0);
      const step = cellW > 20 || cellH > 20 ? 2 : 1;

      const rs: number[] = [];
      const gs: number[] = [];
      const bs: number[] = [];
      const ys: number[] = [];
      const allRs: number[] = [];
      const allGs: number[] = [];
      const allBs: number[] = [];
      let totalNonFace = 0;
      let hairPx = 0;
      let clippedPx = 0;
      let facePx = 0;

      for (let y = y0; y < y1; y += step) {
        const row = y * width;
        for (let x = x0; x < x1; x += step) {
          const i = row + x;
          // Reject face pixels + tight rim around face hull so cheek skin never contaminates card
          const nearFace =
            faceHullMask[i] ||
            (x >= facePad && faceHullMask[i - facePad]) ||
            (x + facePad < width && faceHullMask[i + facePad]);
          if (nearFace) {
            facePx++;
            continue;
          }

          const o = i * 4;
          const sr = rgba[o];
          const sg = rgba[o + 1];
          const sb = rgba[o + 2];
          const lr = srgbChannelToLinear(sr);
          const lg = srgbChannelToLinear(sg);
          const lb = srgbChannelToLinear(sb);
          allRs.push(lr);
          allGs.push(lg);
          allBs.push(lb);

          if (hairMask && hairMask[i]) {
            hairPx++;
            continue;
          }

          totalNonFace++;
          if (sr >= 249 || sg >= 249 || sb >= 249) {
            clippedPx++;
          }
          const yLin = linearLuma([lr, lg, lb]);
          rs.push(lr);
          gs.push(lg);
          bs.push(lb);
          ys.push(yLin);
        }
      }

      const idx = gy * gridCols + gx;
      const cellSamples = Math.max(1, Math.ceil(cellW / step) * Math.ceil(cellH / step));
      const minValid = Math.max(6, Math.floor(cellSamples * 0.4));

      if (rs.length < minValid) {
        // Dark hair or dark side-room cells beside the cheek cannot be paper candidates,
        // but they still provide real edge/background contrast around a held white card.
        if (allRs.length >= minValid) {
          const bgRgb: [number, number, number] = [median(allRs), median(allGs), median(allBs)];
          grid[idx] = {
            gx,
            gy,
            valid: true,
            isPaperCandidate: false,
            rgb: bgRgb,
            delta: illuminantToBradfordLogOffset(bgRgb),
            luma: linearLuma(bgRgb),
            homogeneity: 0,
            offLocusDeg: 90,
            signedDuv: 0,
            clippedRatio: 0,
            touchesFace: facePx > 0,
          };
          continue;
        }
        grid[idx] = {
          gx,
          gy,
          valid: false,
          isPaperCandidate: false,
          rgb: [0, 0, 0],
          delta: [0, 0, 0],
          luma: 0,
          homogeneity: 0,
          offLocusDeg: 90,
          signedDuv: 0,
          clippedRatio: 0,
          touchesFace: facePx > 0,
        };
        continue;
      }

      const medRgb: [number, number, number] = [median(rs), median(gs), median(bs)];
      const medLuma = linearLuma(medRgb);
      const clippedRatio = totalNonFace > 0 ? clippedPx / totalNonFace : 0;
      const hairRatio = allRs.length > 0 ? hairPx / allRs.length : 0;
      const sortedY = [...ys].sort((a, b) => a - b);
      const iqr = percentile(sortedY, 0.75) - percentile(sortedY, 0.25);
      const relSpread = iqr / Math.max(medLuma, 0.02);
      const homogeneity = clamp(1 - relSpread / 0.55, 0, 1);

      const proj = projectToPlanckianLocus(medRgb, 2200, 11500, 241);
      const signedDuv = computeSignedDuv(
        proj.rawIlluminantLinear,
        proj.illuminantLinear,
        proj.cctKelvin
      );
      const isGreenLed = signedDuv > 0.001 && proj.cctKelvin >= 3200;
      const maxOffLocus = isGreenLed ? 13.5 : 7.5;
      const minSignedDuv = proj.cctKelvin < 3400 ? -0.009 : -0.005;

      // Reject pinkish/reddish skin or hands, hair-heavy cells, and textured/dark surfaces
      const isPaperCandidate =
        hairRatio <= 0.25 &&
        medLuma >= 0.045 &&
        homogeneity >= 0.78 &&
        proj.offLocusDeg <= maxOffLocus &&
        signedDuv >= minSignedDuv;

      grid[idx] = {
        gx,
        gy,
        valid: true,
        isPaperCandidate,
        rgb: medRgb,
        delta: illuminantToBradfordLogOffset(medRgb),
        luma: medLuma,
        homogeneity,
        offLocusDeg: proj.offLocusDeg,
        signedDuv,
        clippedRatio,
        touchesFace: facePx > 0,
      };
    }
  }

  // 3. Connected-component clustering across all flat neutral cells
  const visited = new Uint8Array(gridCols * gridRows);
  const faceCenterX = 0.5 * (faceMinX + faceMaxX);
  const cheekBandTop = faceMinY + 0.06 * faceH;
  const cheekBandBot = Math.min(height, faceMaxY + 0.34 * faceH);
  const leftZoneMinX = Math.max(0, faceMinX - 0.98 * faceW);
  const rightZoneMaxX = Math.min(width, faceMaxX + 0.98 * faceW);

  let bestResult: WhitePaperCueResult = none;
  let bestScore = 0;

  for (let start = 0; start < grid.length; start++) {
    const seed = grid[start];
    if (!seed.isPaperCandidate || visited[start]) continue;

    // BFS connected component of matching flat neutral patches
    const queue: number[] = [start];
    const component: GridPatch[] = [];
    const compSet = new Set<number>();
    visited[start] = 1;
    compSet.add(start);

    while (queue.length > 0) {
      const curIdx = queue.shift()!;
      const cur = grid[curIdx];
      component.push(cur);

      const neighbors = [
        cur.gx > 0 ? curIdx - 1 : -1,
        cur.gx + 1 < gridCols ? curIdx + 1 : -1,
        cur.gy > 0 ? curIdx - gridCols : -1,
        cur.gy + 1 < gridRows ? curIdx + gridCols : -1,
      ];
      for (const nIdx of neighbors) {
        if (nIdx < 0 || visited[nIdx]) continue;
        const nb = grid[nIdx];
        if (!nb.isPaperCandidate) continue;
        const lumaRatio = Math.max(cur.luma, nb.luma) / Math.max(1e-5, Math.min(cur.luma, nb.luma));
        const coneDiff = logOffsetDiffNorm(cur.delta, nb.delta);
        if (lumaRatio <= 1.24 && coneDiff <= 0.085) {
          visited[nIdx] = 1;
          compSet.add(nIdx);
          queue.push(nIdx);
        }
      }
    }

    // Must be a localized card (not a tiny speck and not a giant full-frame wall)
    const totalCells = gridCols * gridRows;
    const areaFrac = component.length / totalCells;
    if (component.length < 4 || areaFrac > 0.24) continue;

    // Bounding box and side check
    let minGx = gridCols;
    let maxGx = -1;
    let minGy = gridRows;
    let maxGy = -1;
    let leftCheekCells = 0;
    let rightCheekCells = 0;
    let leftOfCenterCells = 0;
    let rightOfCenterCells = 0;

    for (const c of component) {
      if (c.gx < minGx) minGx = c.gx;
      if (c.gx > maxGx) maxGx = c.gx;
      if (c.gy < minGy) minGy = c.gy;
      if (c.gy > maxGy) maxGy = c.gy;

      const cxPx = ((c.gx + 0.5) / gridCols) * width;
      const cyPx = ((c.gy + 0.5) / gridRows) * height;
      if (cxPx < faceCenterX) leftOfCenterCells++;
      else rightOfCenterCells++;

      if (cyPx >= cheekBandTop && cyPx <= cheekBandBot) {
        if (cxPx >= leftZoneMinX && cxPx <= faceMinX + 0.04 * faceW) {
          leftCheekCells++;
        } else if (cxPx >= faceMaxX - 0.04 * faceW && cxPx <= rightZoneMaxX) {
          rightCheekCells++;
        }
      }
    }

    // A held white paper card sits on ONE side of the face (not wrapping continuously around the head)
    if (leftOfCenterCells > 0 && rightOfCenterCells > 0) continue;
    const cheekOverlap = Math.max(leftCheekCells, rightCheekCells);
    if (cheekOverlap < 3) continue;
    const side: "left" | "right" = leftCheekCells >= rightCheekCells ? "left" : "right";

    // Card must be reasonably compact/planar (not a thin irregular wall sliver)
    const bboxCells = (maxGx - minGx + 1) * (maxGy - minGy + 1);
    const fillRatio = component.length / Math.max(1, bboxCells);
    if (fillRatio < 0.5) continue;

    // Aggregate cluster color & flatness
    const compRgb: [number, number, number] = [
      median(component.map((c) => c.rgb[0])),
      median(component.map((c) => c.rgb[1])),
      median(component.map((c) => c.rgb[2])),
    ];
    const compLuma = linearLuma(compRgb);
    const compDelta = illuminantToBradfordLogOffset(compRgb);
    const avgHomog = component.reduce((s, c) => s + c.homogeneity, 0) / component.length;
    if (avgHomog < 0.82) continue;

    // Internal luminance consistency across the card
    const compLumas = component.map((c) => c.luma).sort((a, b) => a - b);
    const cardSpread =
      (percentile(compLumas, 0.85) - percentile(compLumas, 0.15)) / Math.max(compLuma, 0.02);
    if (cardSpread > 0.24) continue;

    // 4. Anti-wall check: compare against outer background cells outside this component
    let outerValid = 0;
    let outerMatching = 0;
    const outerLumas: number[] = [];

    for (let i = 0; i < grid.length; i++) {
      if (compSet.has(i)) continue;
      const cell = grid[i];
      if (!cell.valid) continue;
      outerValid++;
      outerLumas.push(cell.luma);
      const lRatio = Math.max(compLuma, cell.luma) / Math.max(1e-5, Math.min(compLuma, cell.luma));
      const cDiff = logOffsetDiffNorm(compDelta, cell.delta);
      if (lRatio <= 1.2 && cDiff <= 0.085) {
        outerMatching++;
      }
    }

    if (outerValid < 8) continue;
    const outerMatchRatio = outerMatching / outerValid;
    // Uniform white/grey wall matches >= 42% of the outer background -> reject!
    if (outerMatchRatio >= 0.42) continue;

    // White paper must not be darker than the room background median
    const outerMedLuma = median(outerLumas);
    if (compLuma < outerMedLuma * 0.96) continue;

    // 5. Boundary edge contrast check: card must exhibit a distinct edge against adjacent background
    let borderCount = 0;
    let borderLumaDiffSum = 0;
    let borderConeDiffSum = 0;
    const seenBorder = new Set<number>();

    for (const c of component) {
      const idx = c.gy * gridCols + c.gx;
      const nbs = [
        c.gx > 0 ? idx - 1 : -1,
        c.gx + 1 < gridCols ? idx + 1 : -1,
        c.gy > 0 ? idx - gridCols : -1,
        c.gy + 1 < gridRows ? idx + gridCols : -1,
      ];
      for (const nIdx of nbs) {
        if (nIdx < 0 || compSet.has(nIdx) || seenBorder.has(nIdx)) continue;
        seenBorder.add(nIdx);
        const nb = grid[nIdx];
        if (!nb.valid || nb.touchesFace) continue;
        borderCount++;
        borderLumaDiffSum += Math.abs(compLuma - nb.luma) / Math.max(compLuma, 0.02);
        borderConeDiffSum += logOffsetDiffNorm(compDelta, nb.delta);
      }
    }

    if (borderCount < 2) continue;
    const meanBorderLumaContrast = borderLumaDiffSum / borderCount;
    const meanBorderConeContrast = borderConeDiffSum / borderCount;
    if (meanBorderLumaContrast < 0.16 && meanBorderConeContrast < 0.08) continue;

    // Compute final confidence score
    const projCard = projectToPlanckianLocus(compRgb, 2200, 11500, 301);
    const cardDuv = computeSignedDuv(
      projCard.rawIlluminantLinear,
      projCard.illuminantLinear,
      projCard.cctKelvin
    );
    const avgClipped = component.reduce((s, c) => s + c.clippedRatio, 0) / component.length;
    const isClipped = avgClipped > 0.25 || Math.max(...compRgb) > 0.95;

    const areaFactor = clamp((component.length - 3) / 14, 0.45, 1);
    const wallSeparationFactor = clamp(1 - outerMatchRatio / 0.45, 0.35, 1);
    const edgeFactor = clamp(
      Math.max(meanBorderLumaContrast / 0.32, meanBorderConeContrast / 0.16),
      0.5,
      1
    );
    const neutralityFactor = clamp(1 - Math.max(0, projCard.offLocusDeg - 3) / 13, 0.45, 1);
    const confidence = Number(
      clamp(
        areaFactor * avgHomog * wallSeparationFactor * edgeFactor * neutralityFactor * (isClipped ? 0.55 : 1),
        0,
        0.98
      ).toFixed(4)
    );

    const score = confidence * Math.sqrt(cheekOverlap);
    if (confidence >= 0.45 && score > bestScore) {
      bestScore = score;
      bestResult = {
        detected: true,
        side,
        paperRgb: compRgb,
        paperLuma: compLuma,
        illuminantLinear: normalizeIlluminantLuma(compRgb),
        offLocusDeg: projCard.offLocusDeg,
        signedDuv: cardDuv,
        confidence,
        clipped: isClipped,
        bounds: {
          x: Number((minGx / gridCols).toFixed(3)),
          y: Number((minGy / gridRows).toFixed(3)),
          w: Number(((maxGx - minGx + 1) / gridCols).toFixed(3)),
          h: Number(((maxGy - minGy + 1) / gridRows).toFixed(3)),
        },
      };
    }
  }

  return bestResult;
}

export interface AdaptiveLightingResult {
  colorimetricRgba: Uint8ClampedArray;
  correctedRgba: Uint8ClampedArray;
  colorimetricMatrix: number[][];
  wbDiagnostics: WhiteBalanceDiagnostics;
  illuminantDiagnostics: IlluminantEstimationDiagnostics;
  brightness: BrightnessEstimateDiagnostics;
  /** True when left/right sclera detected strong split warm/cool lighting across the face. */
  splitIlluminantApplied: boolean;
}

/**
 * Compute adaptive Bradford chromatic adaptation + non-skin exposure recovery
 * + calibrated brightness uncertainty.
 *
 * Strictly obeys:
 * 1. Brightness estimated ONLY from sclera (MediaPipe iris landmarks) & bright neutral background.
 * 2. Skin pixels are NEVER used to infer exposure gain.
 * 3. Illuminants compared, fused, and shrunk in Bradford log-LMS cone space.
 * 4. Bayesian shrinkage toward identity (D65, gain=1.0) when evidence is weak.
 */
export function runAdaptiveLightingEngine(params: {
  originalRgba: Uint8ClampedArray;
  width: number;
  height: number;
  faceHullMask: Uint8Array;
  illuminantExcludeMask: Uint8Array;
  hairMask?: Uint8Array;
  neuralLandmarks: Array<[number, number, number]> | null;
}): AdaptiveLightingResult {
  const {
    originalRgba,
    width,
    height,
    faceHullMask,
    illuminantExcludeMask,
    hairMask,
    neuralLandmarks,
  } = params;

  // 1. Gather independent non-skin cues (white paper card beside face + eye sclera + background)
  const paper = detectWhitePaperReference(
    originalRgba,
    width,
    height,
    faceHullMask,
    hairMask
  );
  const paperUsable = paper.detected && !paper.clipped && paper.confidence >= 0.45 && paper.paperRgb !== null;

  const sclera = sampleScleraCue(originalRgba, width, height, neuralLandmarks);
  const bg = sampleBrightBackgroundCue(
    originalRgba,
    width,
    height,
    illuminantExcludeMask,
    hairMask
  );
  const geEstimate = estimateNonskinIlluminantWithDiagnostics(
    originalRgba,
    width,
    height,
    illuminantExcludeMask,
    "grey_edge",
    3.5
  );

  // 2. Fuse illuminant chromaticity in Bradford log-LMS cone space
  const deltaPaper =
    paperUsable && paper.illuminantLinear
      ? illuminantToBradfordLogOffset(paper.illuminantLinear)
      : null;
  const deltaSclera = sclera.illuminantLinear
    ? illuminantToBradfordLogOffset(sclera.illuminantLinear)
    : null;
  const deltaBg = bg.illuminantLinear
    ? illuminantToBradfordLogOffset(bg.illuminantLinear)
    : null;
  const geRawDelta = illuminantToBradfordLogOffset(geEstimate.illuminantLinear);
  const geHasRealSignal =
    (geEstimate.diagnostics.effectiveMethod === "grey_edge" ||
      geEstimate.diagnostics.effectiveMethod === "sog") &&
    geEstimate.diagnostics.validPixels >= 80 &&
    (geEstimate.diagnostics.effectiveMethod === "sog" || geEstimate.diagnostics.edgePixels >= 24);
  const deltaGe = geHasRealSignal ? geRawDelta : null;

  // Base cue weights for chromaticity
  const wPaper = deltaPaper ? paper.confidence * 4.2 : 0;
  let wSclera = deltaSclera ? sclera.reliability * 2.4 : 0;
  let wBg = deltaBg ? bg.reliability * 1.55 : 0;
  let wGe =
    deltaGe
      ? geEstimate.diagnostics.effectiveMethod === "grey_edge"
        ? 1.15
        : 0.7
      : 0;

  // Cross-check cues in Bradford cone space:
  // If a held white paper card is confirmed beside the cheek, it measures the EXACT incident
  // light hitting the face — downweight mismatched distant background/grey-edge cues.
  let colorCueDisagreement = 0;
  if (deltaPaper) {
    if (deltaBg) {
      const dPB = logOffsetDiffNorm(deltaPaper, deltaBg);
      if (dPB > 0.12) {
        wBg *= Math.exp(-(((dPB - 0.12) / 0.12) ** 2));
      }
    }
    if (deltaGe) {
      const dPG = logOffsetDiffNorm(deltaPaper, deltaGe);
      if (dPG > 0.12) {
        wGe *= Math.exp(-(((dPG - 0.12) / 0.12) ** 2));
      }
    }
    if (deltaSclera) {
      const dPS = logOffsetDiffNorm(deltaPaper, deltaSclera);
      colorCueDisagreement = Math.min(0.18, dPS * 0.5);
      if (dPS > 0.18) {
        wSclera *= Math.exp(-(((dPS - 0.18) / 0.18) ** 2));
      }
    }
  } else if (deltaSclera && sclera.reliability >= 0.3) {
    let scleraBgAgree = false;
    if (deltaBg) {
      const dSB = logOffsetDiffNorm(deltaSclera, deltaBg);
      colorCueDisagreement = Math.max(colorCueDisagreement, dSB);
      scleraBgAgree = bg.reliability >= 0.3 && dSB <= 0.18;
      if (dSB > 0.14) {
        const penalty = Math.exp(-(((dSB - 0.14) / 0.14) ** 2));
        wBg *= penalty;
      }
    }
    if (deltaGe) {
      const dSG = logOffsetDiffNorm(deltaSclera, deltaGe);
      if (!scleraBgAgree) {
        colorCueDisagreement = Math.max(colorCueDisagreement, dSG * 0.75);
      }
      if (dSG > 0.16) {
        const penalty = Math.exp(-(((dSG - 0.16) / 0.16) ** 2));
        wGe *= penalty;
      }
    }
  } else if (deltaBg && deltaGe) {
    const dBG = logOffsetDiffNorm(deltaBg, deltaGe);
    colorCueDisagreement = dBG * 0.85;
    if (dBG > 0.22 && bg.reliability >= 0.5) {
      wGe *= Math.exp(-(((dBG - 0.22) / 0.18) ** 2));
    }
  }

  // Bayesian shrinkage toward D65 (delta = [0, 0, 0]): weak evidence -> little correction
  const totalColorWeight = wPaper + wSclera + wBg + wGe;
  const colorPriorPrecision = deltaPaper
    ? 0.08
    : totalColorWeight > 1.2 && colorCueDisagreement < 0.18
      ? 0.14
      : 0.42 + 1.4 * Math.max(0, colorCueDisagreement - 0.14);

  let fusedDelta: [number, number, number] = [0, 0, 0];
  if (totalColorWeight > 1e-4) {
    const denom = totalColorWeight + colorPriorPrecision;
    for (let c = 0; c < 3; c++) {
      fusedDelta[c] =
        ((deltaPaper ? deltaPaper[c] * wPaper : 0) +
          (deltaSclera ? deltaSclera[c] * wSclera : 0) +
          (deltaBg ? deltaBg[c] * wBg : 0) +
          (deltaGe ? deltaGe[c] * wGe : 0)) /
        denom;
    }
  }

  // Decompose fused illuminant into extended Planckian CCT + bounded Duv off-locus component
  const rawFusedRgb = bradfordLogOffsetToIlluminantRgb(fusedDelta);
  const proj = projectToPlanckianLocus(rawFusedRgb, 2200, 11500, 321);
  const signedDuv = computeSignedDuv(
    proj.rawIlluminantLinear,
    proj.illuminantLinear,
    proj.cctKelvin
  );

  let duvTint: "green" | "magenta" | "neutral" = "neutral";
  if (signedDuv >= 0.0025) duvTint = "green";
  else if (signedDuv <= -0.0025) duvTint = "magenta";

  // Check whether off-locus Duv tint is corroborated by sclera or dual non-skin consensus
  let scleraConfirmsGreen = false;
  if (sclera.illuminantLinear && sclera.reliability >= 0.25) {
    const sProj = projectToPlanckianLocus(sclera.illuminantLinear, 2200, 11500, 201);
    const sDuv = computeSignedDuv(sProj.rawIlluminantLinear, sProj.illuminantLinear, sProj.cctKelvin);
    scleraConfirmsGreen = sDuv >= 0.0025;
  }
  const bgAndGeConfirmGreen =
    bg.usable &&
    bg.signedDuv >= 0.0025 &&
    deltaGe !== null &&
    (() => {
      const gProj = projectToPlanckianLocus(geEstimate.illuminantLinear, 2200, 11500, 201);
      return computeSignedDuv(gProj.rawIlluminantLinear, gProj.illuminantLinear, gProj.cctKelvin) >= 0.002;
    })();

  // Blend between Planckian locus and full 2D Bradford delta (preserving Green LED correction
  // when corroborated, while rejecting colored walls when uncorroborated).
  const planckDelta = illuminantToBradfordLogOffset(proj.illuminantLinear);
  const offLocusDelta: [number, number, number] = [
    fusedDelta[0] - planckDelta[0],
    fusedDelta[1] - planckDelta[1],
    fusedDelta[2] - planckDelta[2],
  ];

  const paperConfirmsGreen = paperUsable && paper.signedDuv >= 0.0025;

  let offLocusTrust = 0;
  if (proj.offLocusDeg >= 0.35 && proj.offLocusDeg <= 16.5) {
    if (duvTint === "green") {
      if (paperConfirmsGreen || scleraConfirmsGreen || bgAndGeConfirmGreen) {
        offLocusTrust = proj.offLocusDeg <= 12.5 ? 0.94 : clamp(1 - (proj.offLocusDeg - 12.5) / 5, 0.2, 0.94);
      } else if (proj.offLocusDeg <= 6.5) {
        offLocusTrust = 0.55;
      } else {
        offLocusTrust = 0.18;
      }
    } else if (duvTint === "magenta") {
      offLocusTrust = (paperUsable || sclera.reliability >= 0.45) && proj.offLocusDeg <= 8 ? 0.65 : 0.2;
    }
  }

  const finalDelta: [number, number, number] = [
    planckDelta[0] + clamp(offLocusDelta[0], -0.32, 0.32) * offLocusTrust,
    planckDelta[1] + clamp(offLocusDelta[1], -0.32, 0.32) * offLocusTrust,
    planckDelta[2] + clamp(offLocusDelta[2], -0.32, 0.32) * offLocusTrust,
  ];
  const finalIlluminantLinear = bradfordLogOffsetToIlluminantRgb(finalDelta);
  const duvCorrectionApplied =
    offLocusTrust > 0.1 && logOffsetNorm(offLocusDelta) > 0.015;

  // 3. Estimate exposure gain AFTER Bradford chromatic adaptation (strictly from sclera + BG, NEVER skin)
  const catMatrix = buildBradfordRgbMatrix(finalIlluminantLinear);
  const adaptRgb = (rgb: [number, number, number]): [number, number, number] => [
    Math.max(0, catMatrix[0][0] * rgb[0] + catMatrix[0][1] * rgb[1] + catMatrix[0][2] * rgb[2]),
    Math.max(0, catMatrix[1][0] * rgb[0] + catMatrix[1][1] * rgb[1] + catMatrix[1][2] * rgb[2]),
    Math.max(0, catMatrix[2][0] * rgb[0] + catMatrix[2][1] * rgb[1] + catMatrix[2][2] * rgb[2]),
  ];

  const adaptedPaperLuma =
    paper.paperRgb !== null ? linearLuma(adaptRgb(paper.paperRgb)) : null;
  const adaptedScleraLuma = sclera.exposureRgb
    ? linearLuma(adaptRgb(sclera.exposureRgb))
    : null;
  const adaptedBgLuma = bg.brightRgb ? linearLuma(adaptRgb(bg.brightRgb)) : null;

  // Held white-paper exposure cue (highest precision reference when present & unclipped)
  let gPaper = 0;
  let wExpPaper = 0;
  if (paperUsable && adaptedPaperLuma !== null && adaptedPaperLuma > 0.02) {
    gPaper = Math.log(REF_WHITE_PAPER_LUMA / clamp(adaptedPaperLuma, 0.02, 0.96));
    if (gPaper < 0) {
      gPaper *= 0.65;
    }
    wExpPaper = paper.confidence * 4.0;
  }

  // Sclera exposure cue
  let gSclera = 0;
  let wExpSclera = 0;
  if (adaptedScleraLuma !== null && adaptedScleraLuma > 0.01 && sclera.reliability > 0.05) {
    gSclera = Math.log(REF_SCLERA_LUMA / clamp(adaptedScleraLuma, 0.02, 0.95));
    // Avoid aggressively darkening bright well-lit portraits just because sclera is bright
    if (gSclera < 0) {
      gSclera *= 0.55;
    }
    wExpSclera = sclera.reliability * 2.5;
  }

  // Brightest neutral background exposure cue (with dark-room no-white guard!)
  let gBg = 0;
  let wExpBg = 0;
  if (adaptedBgLuma !== null && adaptedBgLuma > 0.01 && bg.usable) {
    gBg = Math.log(REF_BG_WHITE_LUMA / clamp(adaptedBgLuma, 0.02, 0.96));
    wExpBg = bg.reliability * 1.45;

    if (wExpPaper >= 1.5) {
      // A confirmed white paper card sits in the face's exact light plane; keep distant walls gentle
      wExpBg *= 0.25;
    } else if (adaptedScleraLuma !== null && sclera.reliability >= 0.25) {
      // Physical consistency rule: a matte white surface (rho ~0.62) under the same light
      // is noticeably brighter than recessed eye-socket sclera (rho ~0.30, nominal ratio ~2.05).
      // If background is barely brighter than (or darker than) sclera, there is NO white surface
      // in frame -> gate down BG exposure weight. If >3.2x brighter, it is a backlit window/sky.
      const bgToScleraRatio = adaptedBgLuma / Math.max(adaptedScleraLuma, 0.01);
      if (bgToScleraRatio < 1.35) {
        const gate = clamp((bgToScleraRatio - 0.85) / 0.5, 0, 1);
        wExpBg *= gate * gate;
      } else if (bgToScleraRatio > 3.2) {
        const gate = clamp(1 - (bgToScleraRatio - 3.2) / 2.2, 0.08, 1);
        wExpBg *= gate;
      }
    } else {
      // No reliable sclera (small face or fallback box):
      // A dark room with dark walls and no clear white surface is ambiguous between
      // "dark room wall at normal exposure" and "underexposed white wall". Never bleach deep skin!
      if (adaptedBgLuma < 0.24) {
        const hasStrongWhiteContrast =
          bg.dynamicContrastRatio >= 2.15 && adaptedBgLuma >= 0.14;
        const darkWallGuard = hasStrongWhiteContrast
          ? clamp((adaptedBgLuma - 0.09) / 0.2, 0.18, 0.55)
          : clamp((adaptedBgLuma - 0.14) / 0.28, 0.02, 0.07);
        wExpBg *= darkWallGuard;
      } else if (adaptedBgLuma < 0.38 && bg.dynamicContrastRatio < 1.35) {
        wExpBg *= 0.35;
      }
    }

    // Do not darken well-exposed daylight portraits when a bright white backdrop exceeds 0.62
    if (gBg < 0) {
      gBg *= bg.nearClipped ? 0.25 : 0.45;
    }
  }

  // Check exposure cue agreement
  let expDisagreement = 0;
  if (wExpPaper >= 1.5) {
    if (wExpSclera > 0.3) {
      // Eye sockets are naturally shaded under overhead room lamps relative to a cheek-held card;
      // keep disagreement bounded so a confirmed matte white card delivers low brightness uncertainty.
      expDisagreement = Math.min(0.16, Math.abs(gPaper - gSclera) * 0.14);
      if (Math.abs(gPaper - gSclera) > 0.45) {
        wExpSclera *= 0.32;
      }
    }
  } else if (wExpSclera > 0.2 && wExpBg > 0.2) {
    expDisagreement = Math.abs(gSclera - gBg);
    // If BG wants to boost much harder than sclera (dim background wall), downweight BG further
    if (gBg > gSclera + 0.35) {
      wExpBg *= Math.exp(-(((gBg - gSclera - 0.35) / 0.45) ** 2));
    }
  }

  const totalExpWeight = wExpPaper + wExpSclera + wExpBg;
  const rawLogGain =
    totalExpWeight > 1e-4
      ? (gPaper * wExpPaper + gSclera * wExpSclera + gBg * wExpBg) / totalExpWeight
      : 0;

  // Bayesian shrinkage toward logGain = 0 (gain = 1.0: assume most photos are already fine).
  // Natural eye-socket & wall-reflectance variation is ~±0.25 log units; shrink small deviations
  // gently so untouched photos barely move, while letting genuine underexposure (>=0.5 log units,
  // e.g. 1/2 or 1/4 brightness) recover cleanly when evidence is strong.
  const basePriorPrecision =
    wExpPaper >= 1.5
      ? 0.08
      : totalExpWeight >= 1.5 && expDisagreement < 0.38
        ? 0.16
        : 0.55 + 1.2 * expDisagreement;
  const normalPhotoPriorBoost =
    wExpPaper >= 1.5
      ? 0.12 * Math.exp(-((Math.abs(rawLogGain) / 0.24) ** 2))
      : 0.72 * Math.exp(-((Math.abs(rawLogGain) / 0.32) ** 2));
  const expPriorPrecision = basePriorPrecision + normalPhotoPriorBoost;

  let logExposureGain = 0;
  if (totalExpWeight > 1e-4) {
    logExposureGain =
      (gPaper * wExpPaper + gSclera * wExpSclera + gBg * wExpBg) /
      (totalExpWeight + expPriorPrecision);
  }

  // The correction is limited to a safe range. When the gain the evidence asks for lies beyond
  // either limit, the brightness is NOT recovered: record how much is missing so the
  // uncertainty and the certainty gate can reflect it instead of reporting a confident number.
  const wantedLogExposureGain = logExposureGain;
  logExposureGain = clamp(logExposureGain, MIN_LOG_EXPOSURE_GAIN, MAX_LOG_EXPOSURE_GAIN);
  const unrecoveredLogGain = Number(Math.abs(wantedLogExposureGain - logExposureGain).toFixed(4));
  const exposureGainClamped = unrecoveredLogGain > 0;
  const exposureGainClampSide: "dark" | "bright" | null = !exposureGainClamped
    ? null
    : wantedLogExposureGain > logExposureGain
      ? "dark"
      : "bright";
  const exposureGain = Math.exp(logExposureGain);

  // 4. Compute calibrated brightness uncertainty in L* units
  // ~24 L* per unit natural-log exposure around midtone skin
  const effectiveInfo =
    totalExpWeight +
    (wExpPaper >= 1.5 ? 2.4 : 0) +
    (sclera.reliability >= 0.4 && wExpBg >= 0.5 ? 0.8 : 0);
  const rawSigmaLogG = Math.sqrt(
    0.045 / Math.max(0.18, effectiveInfo) +
      0.22 * expDisagreement * expDisagreement +
      (wExpPaper >= 1.5
        ? 0
        : sclera.interEyeLumaRatio > 1.35
          ? 0.015 * Math.min(2, sclera.interEyeLumaRatio - 1.35)
          : 0)
  );
  // Extra uncertainty when neither white paper, sclera, nor a confirmed bright white background is present
  const noWhitePenaltyL =
    wExpPaper >= 1.5
      ? 0
      : wExpBg < 0.18 && wExpSclera < 0.6
        ? 4.2
        : wExpBg < 0.18 && adaptedBgLuma !== null && adaptedBgLuma < 0.24
          ? 1.8
          : 0;
  const brightnessUncertaintyL = Number(
    (
      clamp(rawSigmaLogG * 22 + noWhitePenaltyL, 1.4, 13.5) +
      UNRECOVERED_L_STAR_PER_LOG_GAIN * unrecoveredLogGain
    ).toFixed(2)
  );

  const uncertaintyLevel: BrightnessEstimateDiagnostics["uncertaintyLevel"] =
    brightnessUncertaintyL >= 6.0
      ? "high"
      : brightnessUncertaintyL >= 3.6
        ? "moderate"
        : "low";
  const showWhitePaperRetakeTip =
    uncertaintyLevel === "high" && !(paper.detected && !paper.clipped);

  // 5. Build colorimetric image (Bradford CAT + exposure gain; optional split-light adaptation)
  const colorimetricMatrix: number[][] = catMatrix.map((row) =>
    row.map((v) => v * exposureGain)
  );

  // Detect split warm/cool lighting OR strong left/right side shadow across the face
  // when BOTH eyes have clean sclera samples.
  const hasSplitChroma = sclera.interEyeConeDiff >= 0.13;
  const hasSplitLuma = sclera.interEyeLumaRatio >= 1.28;
  const canSplitAdapt =
    sclera.left.usable &&
    sclera.right.usable &&
    sclera.left.pixelCount >= 12 &&
    sclera.right.pixelCount >= 12 &&
    (hasSplitChroma || hasSplitLuma) &&
    Math.abs(sclera.right.centerX - sclera.left.centerX) >= 12;

  const colorimetricRgba = new Uint8ClampedArray(originalRgba.length);

  if (canSplitAdapt) {
    const dLeft = illuminantToBradfordLogOffset(sclera.left.medianLinearRgb);
    const dRight = illuminantToBradfordLogOffset(sclera.right.medianLinearRgb);
    // Shrink each side gently toward fusedDelta to prevent noise amplification
    const chromaShrink = hasSplitChroma ? 0.78 : 0.42;
    const shrinkSide = (d: [number, number, number]): [number, number, number] => [
      finalDelta[0] + (d[0] - finalDelta[0]) * chromaShrink,
      finalDelta[1] + (d[1] - finalDelta[1]) * chromaShrink,
      finalDelta[2] + (d[2] - finalDelta[2]) * chromaShrink,
    ];
    const leftIll = bradfordLogOffsetToIlluminantRgb(shrinkSide(dLeft));
    const rightIll = bradfordLogOffsetToIlluminantRgb(shrinkSide(dRight));

    // Bounded per-side exposure equalization: gently lift the shadowed eye/cheek side
    // toward the key-lit side's calibrated exposure without bleaching deep skin.
    let leftGain = exposureGain;
    let rightGain = exposureGain;
    if (hasSplitLuma && sclera.left.luma > 0.012 && sclera.right.luma > 0.012) {
      const litLuma = Math.max(sclera.left.luma, sclera.right.luma);
      const ratioL = clamp(litLuma / sclera.left.luma, 1.0, 2.2);
      const ratioR = clamp(litLuma / sclera.right.luma, 1.0, 2.2);
      // Dampened lift (0.65 exponent) preserves natural facial shape while cutting shadow ΔE
      leftGain = clamp(exposureGain * Math.pow(ratioL, 0.58), exposureGain * 0.88, exposureGain * 1.55);
      rightGain = clamp(exposureGain * Math.pow(ratioR, 0.58), exposureGain * 0.88, exposureGain * 1.55);
    }

    const mLeft = buildBradfordRgbMatrix(leftIll).map((row) => row.map((v) => v * leftGain));
    const mRight = buildBradfordRgbMatrix(rightIll).map((row) => row.map((v) => v * rightGain));
    const xL = Math.min(sclera.left.centerX, sclera.right.centerX);
    const xR = Math.max(sclera.left.centerX, sclera.right.centerX);
    const leftIsFirst = sclera.left.centerX <= sclera.right.centerX;
    const mA = leftIsFirst ? mLeft : mRight;
    const mB = leftIsFirst ? mRight : mLeft;
    const spanX = Math.max(1, xR - xL);

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const t = clamp((x - xL) / spanX, 0, 1);
        const o = (row + x) * 4;
        const lr = srgbChannelToLinear(originalRgba[o]);
        const lg = srgbChannelToLinear(originalRgba[o + 1]);
        const lb = srgbChannelToLinear(originalRgba[o + 2]);

        const nrA = mA[0][0] * lr + mA[0][1] * lg + mA[0][2] * lb;
        const ngA = mA[1][0] * lr + mA[1][1] * lg + mA[1][2] * lb;
        const nbA = mA[2][0] * lr + mA[2][1] * lg + mA[2][2] * lb;

        const nrB = mB[0][0] * lr + mB[0][1] * lg + mB[0][2] * lb;
        const ngB = mB[1][0] * lr + mB[1][1] * lg + mB[1][2] * lb;
        const nbB = mB[2][0] * lr + mB[2][1] * lg + mB[2][2] * lb;

        const nr = clamp(nrA + (nrB - nrA) * t, 0, 1);
        const ng = clamp(ngA + (ngB - ngA) * t, 0, 1);
        const nb = clamp(nbA + (nbB - nbA) * t, 0, 1);

        colorimetricRgba[o] = Math.round(linearChannelToSrgb(nr));
        colorimetricRgba[o + 1] = Math.round(linearChannelToSrgb(ng));
        colorimetricRgba[o + 2] = Math.round(linearChannelToSrgb(nb));
        colorimetricRgba[o + 3] = originalRgba[o + 3];
      }
    }
  } else {
    for (let i = 0; i < originalRgba.length; i += 4) {
      const lr = srgbChannelToLinear(originalRgba[i]);
      const lg = srgbChannelToLinear(originalRgba[i + 1]);
      const lb = srgbChannelToLinear(originalRgba[i + 2]);

      const nr = clamp(
        colorimetricMatrix[0][0] * lr + colorimetricMatrix[0][1] * lg + colorimetricMatrix[0][2] * lb,
        0,
        1
      );
      const ng = clamp(
        colorimetricMatrix[1][0] * lr + colorimetricMatrix[1][1] * lg + colorimetricMatrix[1][2] * lb,
        0,
        1
      );
      const nb = clamp(
        colorimetricMatrix[2][0] * lr + colorimetricMatrix[2][1] * lg + colorimetricMatrix[2][2] * lb,
        0,
        1
      );

      colorimetricRgba[i] = Math.round(linearChannelToSrgb(nr));
      colorimetricRgba[i + 1] = Math.round(linearChannelToSrgb(ng));
      colorimetricRgba[i + 2] = Math.round(linearChannelToSrgb(nb));
      colorimetricRgba[i + 3] = originalRgba[i + 3];
    }
  }

  // 6. Build natural display preview (soft exposure + natural daylight relighting)
  const displayGain = clamp(1 + (exposureGain - 1) * 0.72, 0.78, 2.8);
  let displaySource = originalRgba;
  if (Math.abs(displayGain - 1) > 0.04) {
    displaySource = new Uint8ClampedArray(originalRgba.length);
    for (let i = 0; i < originalRgba.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const lin = srgbChannelToLinear(originalRgba[i + c]) * displayGain;
        const soft = lin <= 0.85 ? lin : 0.85 + (0.15 * (lin - 0.85)) / (lin - 0.85 + 0.15);
        displaySource[i + c] = Math.round(linearChannelToSrgb(clamp(soft, 0, 1)));
      }
      displaySource[i + 3] = originalRgba[i + 3];
    }
  }
  const correctedRgba = applyNaturalDaylightRelighting(displaySource, width, height, {
    planckianIlluminant: proj.illuminantLinear,
    rawIlluminant: finalIlluminantLinear,
    cctKelvin: proj.cctKelvin,
    faceHullMask,
  });

  const whitePaperDiag: WhitePaperCalibrationDiagnostics = {
    detected: paper.detected,
    side: paper.side,
    luma: adaptedPaperLuma !== null ? Number(adaptedPaperLuma.toFixed(4)) : null,
    confidence: paper.confidence,
    clipped: paper.clipped,
    bounds: paper.bounds,
  };

  const brightness: BrightnessEstimateDiagnostics = {
    exposureGain: Number(exposureGain.toFixed(3)),
    logExposureGain: Number(logExposureGain.toFixed(4)),
    scleraLuma: adaptedScleraLuma !== null ? Number(adaptedScleraLuma.toFixed(4)) : null,
    scleraPixelCount: sclera.totalPixels,
    scleraWeight: Number(wExpSclera.toFixed(3)),
    backgroundLuma: adaptedBgLuma !== null ? Number(adaptedBgLuma.toFixed(4)) : null,
    backgroundCellCount: bg.brightClusterCellCount,
    backgroundWeight: Number(wExpBg.toFixed(3)),
    whitePaper: whitePaperDiag,
    brightnessUncertaintyL,
    exposureGainClamped,
    exposureGainClampSide,
    unrecoveredLogGain,
    uncertaintyLevel,
    showWhitePaperRetakeTip,
    retakeTipVi: showWhitePaperRetakeTip ? WHITE_PAPER_RETAKE_TIP_VI : null,
  };

  const wbDiagnostics: WhiteBalanceDiagnostics = {
    method: "adaptive",
    estimatedCctK: Number(proj.cctKelvin.toFixed(1)),
    offLocusDeg: Number(proj.offLocusDeg.toFixed(2)),
    illuminantLinear: finalIlluminantLinear,
    signedDuv,
    duvTint,
    duvCorrectionApplied,
    brightness,
  };

  const illuminantDiagnostics: IlluminantEstimationDiagnostics = {
    ...geEstimate.diagnostics,
    requestedMethod: "adaptive",
    effectiveMethod: totalColorWeight > 0.15 ? "adaptive" : geEstimate.diagnostics.effectiveMethod,
  };

  return {
    colorimetricRgba,
    correctedRgba,
    colorimetricMatrix,
    wbDiagnostics,
    illuminantDiagnostics,
    brightness,
    splitIlluminantApplied: canSplitAdapt,
  };
}

/**
 * 2D directional shadow-plane filtering for adaptive skin sampling.
 * Fits log(L*) ~ c0 + gx*nx + gy*ny over clean facial skin pixels.
 * When a strong directional shadow gradient is present (side, diagonal, or 3/4 shadow),
 * selects skin pixels on the well-illuminated (non-specular) side so the shadowed cheek
 * does not drag measured skin L* down by 15–20 ΔE00.
 * Under even lighting (including evenly lit deep skin), returns the indices unchanged.
 */
export function selectLitSkinIndicesAdaptive(params: {
  cleanL: number[];
  cleanIndices: number[];
  width: number;
  height: number;
  sideShadowAsymmetry: number;
}): {
  selectedPositions: number[];
  shadowFiltered: boolean;
  gradientSpanLog: number;
} {
  const { cleanL, cleanIndices, width, sideShadowAsymmetry } = params;
  const n = cleanL.length;
  const allPos = Array.from({ length: n }, (_, i) => i);
  if (n < 120) {
    return { selectedPositions: allPos, shadowFiltered: false, gradientSpanLog: 0 };
  }

  let minX = width;
  let maxX = 0;
  let minY = Infinity;
  let maxY = -1;
  for (let i = 0; i < n; i++) {
    const idx = cleanIndices[i];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanX = Math.max(4, maxX - minX);
  const spanY = Math.max(4, maxY - minY);
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);

  // Fit ordinary least squares plane: log(max(L*, 5)) ~ c0 + gx * nx + gy * ny
  let s11 = 0, s12 = 0, s13 = 0;
  let s22 = 0, s23 = 0, s33 = 0;
  let b1 = 0, b2 = 0, b3 = 0;

  for (let i = 0; i < n; i++) {
    const idx = cleanIndices[i];
    const x = idx % width;
    const y = (idx - x) / width;
    const nx = (2 * (x - cx)) / spanX;
    const ny = (2 * (y - cy)) / spanY;
    const z = Math.log(Math.max(5, cleanL[i]));

    s11 += 1;
    s12 += nx;
    s13 += ny;
    s22 += nx * nx;
    s23 += nx * ny;
    s33 += ny * ny;

    b1 += z;
    b2 += nx * z;
    b3 += ny * z;
  }

  // Solve symmetric 3x3 system via Cramer's rule
  const det =
    s11 * (s22 * s33 - s23 * s23) -
    s12 * (s12 * s33 - s23 * s13) +
    s13 * (s12 * s23 - s22 * s13);

  if (Math.abs(det) < 1e-8) {
    return { selectedPositions: allPos, shadowFiltered: false, gradientSpanLog: 0 };
  }

  const detGx =
    s11 * (b2 * s33 - s23 * b3) -
    b1 * (s12 * s33 - s23 * s13) +
    s13 * (s12 * b3 - b2 * s13);
  const detGy =
    s11 * (s22 * b3 - b2 * s23) -
    s12 * (s12 * b3 - b2 * s13) +
    b1 * (s12 * s23 - s22 * s13);

  const gx = detGx / det;
  const gy = detGy / det;
  // Total log(L*) span across the face along the illumination direction (2 units from -1 to +1)
  // Note: L* ~ Y^(1/3), so d(log Y) ~ 3 * d(log L*). A 1.4x luminance drop => d(log L*) ~ 0.11.
  const gradMag = Math.hypot(gx, gy);
  const gradientSpanLog = 2 * gradMag;

  // Trigger only when genuine directional shading exists (never on evenly lit deep skin)
  if (gradientSpanLog < 0.12 && sideShadowAsymmetry < 0.17) {
    return { selectedPositions: allPos, shadowFiltered: false, gradientSpanLog };
  }

  const dirX = gradMag > 1e-6 ? gx / gradMag : 1;
  const dirY = gradMag > 1e-6 ? gy / gradMag : 0;

  // Stronger directional shadow -> concentrate tighter onto the key-lit cheek/forehead zone
  // (avoids including the falloff ramp near the nose bridge and shadowed cheek)
  const projThresholds =
    gradientSpanLog >= 0.24 || sideShadowAsymmetry >= 0.3
      ? [0.32, 0.16, 0.0]
      : [0.18, 0.04, -0.05];

  for (const thresh of projThresholds) {
    const lit: number[] = [];
    for (let i = 0; i < n; i++) {
      const idx = cleanIndices[i];
      const x = idx % width;
      const y = (idx - x) / width;
      const nx = (2 * (x - cx)) / spanX;
      const ny = (2 * (y - cy)) / spanY;
      const proj = nx * dirX + ny * dirY;
      if (proj >= thresh) {
        lit.push(i);
      }
    }
    if (lit.length >= Math.max(70, Math.floor(n * 0.16))) {
      return {
        selectedPositions: lit,
        shadowFiltered: true,
        gradientSpanLog,
      };
    }
  }

  return { selectedPositions: allPos, shadowFiltered: false, gradientSpanLog };
}

/**
 * Estimate a typical bare-lip CIELAB color from measured D65 skin Lab.
 * Natural lips sit ~10–15 L* deeper than cheek skin, carry higher hemoglobin a*,
 * and sit cooler/less yellow on b* (~0.65× skin b*).
 */
export function estimateTypicalLipLabFromSkin(
  skinLab: [number, number, number]
): [number, number, number] {
  const typicalL = clamp(skinLab[0] - 12.5, 32, 62);
  const typicalA = clamp(skinLab[1] + 7.5, 13, 25);
  const typicalB = clamp(skinLab[2] * 0.65, 5.5, 16.5);
  return [typicalL, typicalA, typicalB];
}

/**
 * Stabilize recovered lip Lab under warm/low-blue lighting (e.g. 2700K tungsten).
 * Deep red lips reflect very little blue light, so under warm illumination the raw 8-bit
 * blue channel collapses near zero while red and green stay strong. Multiplying that
 * near-zero blue channel by a large Bradford warm-light gain amplifies quantization noise
 * and biases b* yellow, shifting lipstick picks.
 *
 * When raw lip blue is near zero under strong blue amplification, treat b* as uncertain
 * and shrink it toward the typical lip b* for the measured skin tone while keeping the
 * reliable red/green-driven L* and a* channels intact.
 */
export function stabilizeLipLabUnderLowBlue(params: {
  measuredLipLab: [number, number, number];
  rawMedianLipSrgb: [number, number, number];
  skinLab: [number, number, number];
  blueChannelGain: number;
  exposureGain?: number;
  offLocusDeg?: number;
}): {
  lipLab: [number, number, number];
  blueUncertainty: number;
  adjusted: boolean;
} {
  const {
    measuredLipLab,
    rawMedianLipSrgb,
    skinLab,
    blueChannelGain,
    exposureGain = 1.0,
    offLocusDeg = 0,
  } = params;
  const [rawR, rawG, rawB] = rawMedianLipSrgb;

  // 1. Warm-light low-blue collapse (e.g. 2700K tungsten amplifying near-zero 8-bit blue)
  const gainFactor = clamp((blueChannelGain - 1.35) / 2.2, 0, 1);
  const rawBlueLow = clamp((42 - rawB) / 34, 0, 1);
  const blueToRedRatio = rawB / Math.max(1, rawR);
  const ratioLow = clamp((0.26 - blueToRedRatio) / 0.18, 0, 1);
  const warmBlueUncertainty =
    gainFactor > 0.01
      ? clamp(
          Math.max(rawBlueLow * (0.45 + 0.55 * gainFactor), ratioLow * gainFactor * 0.85),
          0,
          0.85
        )
      : 0;

  // 2. Dim-light 8-bit quantization noise on dark lips (e.g. 1/4 brightness + high gain)
  const rawLipLuma = 0.2126 * rawR + 0.7152 * rawG + 0.0722 * rawB;
  const dimGainFactor = clamp((exposureGain - 1.55) / 1.8, 0, 1);
  const dimDarkFactor = clamp((62 - rawLipLuma) / 42, 0, 1);
  const dimNoiseUncertainty = clamp(dimGainFactor * dimDarkFactor * 0.42, 0, 0.42);

  // 3. Strong off-locus green/magenta fluorescent cast damping on lip a*/b*
  const offLocusUncertainty = clamp((offLocusDeg - 4.2) / 11.0, 0, 0.28);

  const bShrink = clamp(
    Math.max(warmBlueUncertainty, dimNoiseUncertainty, offLocusUncertainty * 0.85),
    0,
    0.85
  );

  if (bShrink < 0.08 && offLocusUncertainty < 0.08) {
    return { lipLab: measuredLipLab, blueUncertainty: 0, adjusted: false };
  }

  const [typicalL, typicalA, typicalB] = estimateTypicalLipLabFromSkin(skinLab);

  // R and G channels stay reliable unless raw G is near zero (dark/warm) or strong off-locus cast
  const rawGreenLow = clamp((24 - rawG) / 20, 0, 1) * gainFactor;
  const reliableLBlend = clamp(Math.max(rawGreenLow * 0.45, dimNoiseUncertainty * 0.48), 0, 0.35);
  const reliableABlend = clamp(
    Math.max(rawGreenLow * 0.45, dimNoiseUncertainty * 0.55, offLocusUncertainty * 0.82),
    0,
    0.35
  );

  const outL = measuredLipLab[0] * (1 - reliableLBlend) + typicalL * reliableLBlend;
  const outA = measuredLipLab[1] * (1 - reliableABlend) + typicalA * reliableABlend;
  const outB = measuredLipLab[2] * (1 - bShrink) + typicalB * bShrink;

  return {
    lipLab: [outL, outA, outB],
    blueUncertainty: Number(bShrink.toFixed(3)),
    adjusted: true,
  };
}
