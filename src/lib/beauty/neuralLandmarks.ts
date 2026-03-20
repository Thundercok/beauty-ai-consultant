import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { rgbToLab } from "./bradfordCat";
import { enhancePortraitForLandmarks, type EnhancementStats } from "./imageEnhancement";
import { canonicalFloat, hashRgbaInput } from "./seededPrng";
import type { FaceLandmarksBox, ForeheadHairlineBoundary } from "./types";

export const SKIN_LANDMARKS = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378,
  400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21,
  54, 103, 67, 109,
];

/** Left-to-right upper forehead rim along the MediaPipe 468 face oval. */
export const UPPER_FOREHEAD_INDICES = [54, 103, 67, 109, 10, 338, 297, 332, 284] as const;

/** Left-to-right supra-orbital brow arch indices below the forehead plane. */
export const BROW_ARCH_INDICES = [70, 63, 105, 66, 107, 9, 336, 296, 334, 293, 300] as const;

/** Safe inner forehead & upper cheek landmarks used to sample true facial skin color. */
export const FOREHEAD_SKIN_REFERENCE_INDICES = [151, 108, 337, 69, 299, 50, 280, 101, 330] as const;

export const FEATURE_POLYGONS: number[][] = [
  [33, 160, 158, 133, 153, 144], // Left eye
  [362, 385, 387, 263, 373, 380], // Right eye
  [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], // Outer lips
];

export const INNER_LIP_INDICES = [13, 14, 78, 308, 82, 312];
export const OUTER_LIP_INDICES = [61, 291, 0, 17, 37, 267, 84, 314];

let landmarkerPromise: Promise<FaceLandmarker> | null = null;
let landmarkerReady = false;
let tfliteConsoleFilterInstalled = false;

interface CachedLandmarkEntry {
  landmarks: Array<[number, number, number]> | null;
  enhancement: EnhancementStats;
  faceCount: number;
}

const MAX_LANDMARK_CACHE_ENTRIES = 8;
const landmarkResultCache = new Map<string, CachedLandmarkEntry>();

/**
 * Quantize landmark coordinates to fixed decimal precision to eliminate sub-ULP WASM jitter
 * and normalize -0 before hull/mask rasterization.
 */
export function canonicalizeLandmarks(
  landmarks: Array<[number, number, number]>,
  decimals = 4
): Array<[number, number, number]> {
  return landmarks.map(([x, y, z]) => [
    canonicalFloat(x, decimals),
    canonicalFloat(y, decimals),
    canonicalFloat(z, decimals),
  ]);
}

export function isFaceLandmarkerReady(): boolean {
  return landmarkerReady;
}

export function resetFaceLandmarkerCache(): void {
  landmarkerPromise = null;
  landmarkerReady = false;
  landmarkResultCache.clear();
}

function ensureTfliteInfoConsoleFilter(): void {
  if (tfliteConsoleFilterInstalled || typeof console === "undefined") return;
  tfliteConsoleFilterInstalled = true;
  const originalError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (
      typeof first === "string" &&
      first.startsWith("INFO: Created TensorFlow Lite")
    ) {
      console.info(...args);
      return;
    }
    originalError(...args);
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function getFaceLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    ensureTfliteInfoConsoleFilter();
    const base = import.meta.env.BASE_URL || "/";
    landmarkerPromise = withTimeout(
      (async () => {
        const vision = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
        const instance = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: `${base}mediapipe/face_landmarker.task`,
            delegate: "CPU",
          },
          runningMode: "IMAGE",
          numFaces: 2,
          minFaceDetectionConfidence: 0.35,
          minFacePresenceConfidence: 0.35,
        });
        landmarkerReady = true;
        return instance;
      })(),
      15000,
      "MediaPipe FaceLandmarker init"
    ).catch((err) => {
      landmarkerPromise = null;
      landmarkerReady = false;
      throw err;
    });
  }
  return landmarkerPromise;
}

export async function detectNeuralFaceLandmarks(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<{
  landmarks: Array<[number, number, number]> | null;
  enhancement: EnhancementStats;
  faceCount: number;
}> {
  const frameKey = hashRgbaInput(rgba, width, height).hex;
  const cached = landmarkResultCache.get(frameKey);
  if (cached) {
    return {
      landmarks: cached.landmarks ? cached.landmarks.map(([x, y, z]) => [x, y, z]) : null,
      enhancement: { ...cached.enhancement },
      faceCount: cached.faceCount,
    };
  }

  // Preprocess with bilateral denoising, adaptive low-light contrast, and luma sharpening
  // ONLY for landmark inference — colorimetry continues to use untouched raw/WB pixels.
  const { enhancedRgba, stats } = enhancePortraitForLandmarks(rgba, width, height);

  const landmarker = await getFaceLandmarker();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { landmarks: null, enhancement: stats, faceCount: 0 };

  const imgData = new ImageData(new Uint8ClampedArray(enhancedRgba), width, height);
  ctx.putImageData(imgData, 0, 0);

  const result = landmarker.detect(canvas);
  const faceCount = result.faceLandmarks?.length ?? 0;

  let entry: CachedLandmarkEntry;
  if (faceCount > 1) {
    entry = { landmarks: null, enhancement: stats, faceCount };
  } else {
    const face = result.faceLandmarks?.[0];
    if (!face || face.length < 468) {
      entry = { landmarks: null, enhancement: stats, faceCount: 0 };
    } else {
      const landmarks = canonicalizeLandmarks(
        face.map((lm) => [lm.x * width, lm.y * height, lm.z * width])
      );
      entry = { landmarks, enhancement: stats, faceCount: 1 };
    }
  }

  if (landmarkResultCache.size >= MAX_LANDMARK_CACHE_ENTRIES) {
    const oldestKey = landmarkResultCache.keys().next().value;
    if (oldestKey !== undefined) landmarkResultCache.delete(oldestKey);
  }
  landmarkResultCache.set(frameKey, entry);

  return {
    landmarks: entry.landmarks ? entry.landmarks.map(([x, y, z]) => [x, y, z]) : null,
    enhancement: { ...entry.enhancement },
    faceCount: entry.faceCount,
  };
}

/**
 * Andrew's monotone chain convex hull for 2D points.
 */
export function computeConvexHull(points: Array<[number, number]>): Array<[number, number]> {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: Array<[number, number]> = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Array<[number, number]> = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Scanline-fill a polygon onto a binary Uint8Array mask.
 */
export function fillPolygonMask(
  mask: Uint8Array,
  width: number,
  height: number,
  polygon: Array<[number, number]>,
  fillValue: number
): void {
  if (polygon.length < 3) return;
  let minY = height;
  let maxY = 0;
  for (const [, y] of polygon) {
    if (y < minY) minY = Math.floor(y);
    if (y > maxY) maxY = Math.ceil(y);
  }
  minY = Math.max(0, minY);
  maxY = Math.min(height - 1, maxY);

  for (let y = minY; y <= maxY; y++) {
    const intersections: number[] = [];
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      const spans = (yi > y) !== (yj > y);
      if (spans) {
        const xHit = xi + ((y - yi) * (xj - xi)) / (yj - yi);
        intersections.push(xHit);
      }
    }
    intersections.sort((a, b) => a - b);
    for (let k = 0; k + 1 < intersections.length; k += 2) {
      const xStart = Math.max(0, Math.ceil(intersections[k]));
      const xEnd = Math.min(width - 1, Math.floor(intersections[k + 1]));
      const rowOffset = y * width;
      for (let x = xStart; x <= xEnd; x++) {
        mask[rowOffset + x] = fillValue;
      }
    }
  }
}

function clampCoord(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function samplePatchLab(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number
): [number, number, number] | null {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius));
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = (y * width + x) * 4;
      if (rgba[idx + 3] === 0) continue;
      rSum += rgba[idx];
      gSum += rgba[idx + 1];
      bSum += rgba[idx + 2];
      count++;
    }
  }
  if (count === 0) return null;
  return rgbToLab([rSum / count, gSum / count, bSum / count]);
}

function isPixelLikeForeheadSkin(
  r: number,
  g: number,
  b: number,
  refLab: [number, number, number]
): boolean {
  const [l, a, bVal] = rgbToLab([r, g, b]);
  const dL = l - refLab[0];
  const dA = a - refLab[1];
  const dB = bVal - refLab[2];
  const deltaE = Math.hypot(dL, dA, dB);
  const chromaDrop = Math.hypot(a, bVal) < Math.hypot(refLab[1], refLab[2]) * 0.42;

  // Hair typically exhibits a pronounced luminance drop or sharp departure in chroma/Lab from skin
  if (dL < -15.5) return false;
  if (deltaE > 21.5) return false;
  if (dL < -9.5 && chromaDrop) return false;
  return true;
}

function smoothColumnYs(ys: number[]): number[] {
  if (ys.length <= 2) return ys;
  return ys.map((y, idx) => {
    const left = ys[Math.max(0, idx - 1)];
    const right = ys[Math.min(ys.length - 1, idx + 1)];
    return canonicalFloat(medianNumber([left, y, right]), 2);
  });
}

function scanHairlineColumns(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  upperPts: Array<[number, number]>;
  browPts: Array<[number, number]>;
  faceH: number;
  refLab: [number, number, number];
}): ForeheadHairlineBoundary {
  const { rgba, width, height, upperPts, browPts, faceH, refLab } = params;
  const halfBandX = Math.max(1, Math.round(width * 0.008));
  const separationMarginPx = Math.max(1.5, Math.min(5, faceH * 0.018));
  const crownScanRise = faceH * 0.24;
  const crownBandThickness = Math.max(8, faceH * 0.16);
  const requiredHairRun = Math.max(2, Math.round(faceH * 0.022));

  const rawHairlineYs: number[] = [];
  let detectedEdges = 0;
  let bangsColumns = 0;

  for (let colIdx = 0; colIdx < upperPts.length; colIdx++) {
    const [ux, uy] = upperPts[colIdx];
    const browT = upperPts.length > 1 ? colIdx / (upperPts.length - 1) : 0.5;
    const browPos = browPts[Math.min(browPts.length - 1, Math.round(browT * (browPts.length - 1)))];
    const localBrowY = browPos[1];

    // Start scanning safely above the eyebrow hairs so dark eyebrows are never confused with bangs
    const startY = Math.round(
      clampCoord(localBrowY - Math.max(4, (localBrowY - uy) * 0.24), 0, height - 1)
    );
    const stopY = Math.round(clampCoord(uy - crownScanRise, 0, startY));
    const xCenter = Math.round(clampCoord(ux, 0, width - 1));

    let consecutiveNonSkin = 0;
    let firstNonSkinY: number | null = null;
    let sawSkin = false;
    let detectedY: number | null = null;

    for (let y = startY; y >= stopY; y--) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let cnt = 0;
      const x0 = Math.max(0, xCenter - halfBandX);
      const x1 = Math.min(width - 1, xCenter + halfBandX);
      for (let x = x0; x <= x1; x++) {
        const idx = (y * width + x) * 4;
        rSum += rgba[idx];
        gSum += rgba[idx + 1];
        bSum += rgba[idx + 2];
        cnt++;
      }
      if (cnt === 0) continue;
      const isSkin = isPixelLikeForeheadSkin(rSum / cnt, gSum / cnt, bSum / cnt, refLab);
      if (isSkin) {
        sawSkin = true;
        consecutiveNonSkin = 0;
        firstNonSkinY = null;
      } else {
        if (firstNonSkinY === null) firstNonSkinY = y;
        consecutiveNonSkin++;
        if (consecutiveNonSkin >= requiredHairRun) {
          detectedY = firstNonSkinY;
          break;
        }
      }
    }

    if (detectedY !== null) {
      detectedEdges++;
      if (detectedY > uy + Math.max(3, faceH * 0.025)) {
        bangsColumns++;
      }
      rawHairlineYs.push(clampCoord(detectedY, 0, Math.max(0, localBrowY - 3)));
    } else if (sawSkin) {
      // Bare forehead skin continued all the way to crownScanRise (high forehead or bald):
      // never misclassify that forehead skin as hair — place the hairline at the upper scan ceiling.
      rawHairlineYs.push(stopY);
    } else {
      // Fallback safely at or slightly above the anatomical upper forehead rim
      rawHairlineYs.push(clampCoord(uy, 0, Math.max(0, localBrowY - 3)));
    }
  }

  const smoothedHairlineYs = smoothColumnYs(rawHairlineYs);
  const hairlineCurve: Array<[number, number]> = [];
  const foreheadTopCurve: Array<[number, number]> = [];
  const crownUpperCurve: Array<[number, number]> = [];

  for (let i = 0; i < upperPts.length; i++) {
    const x = canonicalFloat(clampCoord(upperPts[i][0], 0, width - 1), 2);
    const browT = upperPts.length > 1 ? i / (upperPts.length - 1) : 0.5;
    const localBrowY = browPts[Math.min(browPts.length - 1, Math.round(browT * (browPts.length - 1)))][1];
    const hY = canonicalFloat(clampCoord(smoothedHairlineYs[i], 0, Math.max(0, localBrowY - 2)), 2);
    const fTopY = canonicalFloat(
      clampCoord(hY + separationMarginPx, hY, Math.max(hY, localBrowY - 1)),
      2
    );
    const crownTopY = canonicalFloat(Math.max(0, hY - crownBandThickness), 2);

    hairlineCurve.push([x, hY]);
    foreheadTopCurve.push([x, fTopY]);
    crownUpperCurve.push([x, crownTopY]);
  }

  const normalizedBrowCurve: Array<[number, number]> = browPts.map(([bx, by]) => [
    canonicalFloat(clampCoord(bx, 0, width - 1), 2),
    canonicalFloat(clampCoord(by, 0, height - 1), 2),
  ]);

  // Forehead polygon: left-to-right along safe foreheadTopCurve, then right-to-left along brow arch
  const foreheadPolygon: Array<[number, number]> = [
    ...foreheadTopCurve,
    ...[...normalizedBrowCurve].reverse(),
  ];

  // Crown hair polygon: strictly above hairlineCurve (disjoint from foreheadPolygon)
  const crownHairPolygon: Array<[number, number]> = [
    ...crownUpperCurve,
    ...[...hairlineCurve].reverse(),
  ];

  const hairlineY = canonicalFloat(medianNumber(hairlineCurve.map((p) => p[1])), 2);
  const foreheadTopY = canonicalFloat(medianNumber(foreheadTopCurve.map((p) => p[1])), 2);
  const browArchY = canonicalFloat(medianNumber(normalizedBrowCurve.map((p) => p[1])), 2);

  return {
    hairlineCurve,
    foreheadTopCurve,
    foreheadPolygon,
    crownHairPolygon,
    hairlineY,
    foreheadTopY,
    browArchY,
    separationMarginPx: canonicalFloat(separationMarginPx, 2),
    hasForeheadBangs: bangsColumns >= Math.ceil(upperPts.length * 0.45),
    boundaryConfidence: canonicalFloat(detectedEdges / Math.max(1, upperPts.length), 3),
  };
}

/**
 * Separates the anatomical forehead plane from the hairline using both MediaPipe 468
 * upper-forehead/brow landmarks and deterministic upward skin-to-hair edge scanning.
 * Guarantees bare forehead skin is never misclassified as hair and low bangs are
 * cleanly separated above the forehead boundary.
 */
export function separateForeheadFromHairline(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  landmarks: Array<[number, number, number]>
): ForeheadHairlineBoundary {
  const foreheadTop = landmarks[10];
  const chin = landmarks[152];
  const faceH = Math.max(24, Math.hypot(foreheadTop[0] - chin[0], foreheadTop[1] - chin[1]));
  const sampleRadius = Math.max(1, Math.round(faceH * 0.025));

  const lVals: number[] = [];
  const aVals: number[] = [];
  const bVals: number[] = [];
  for (const idx of FOREHEAD_SKIN_REFERENCE_INDICES) {
    const lm = landmarks[idx];
    if (!lm) continue;
    const lab = samplePatchLab(rgba, width, height, lm[0], lm[1], sampleRadius);
    if (!lab) continue;
    lVals.push(lab[0]);
    aVals.push(lab[1]);
    bVals.push(lab[2]);
  }

  const refLab: [number, number, number] =
    lVals.length > 0
      ? [medianNumber(lVals), medianNumber(aVals), medianNumber(bVals)]
      : [65, 10, 15];

  const upperPts: Array<[number, number]> = UPPER_FOREHEAD_INDICES.map((idx) => [
    clampCoord(landmarks[idx][0], 0, width - 1),
    clampCoord(landmarks[idx][1], 0, height - 1),
  ]);
  const browPts: Array<[number, number]> = BROW_ARCH_INDICES.map((idx) => [
    clampCoord(landmarks[idx][0], 0, width - 1),
    clampCoord(landmarks[idx][1], 0, height - 1),
  ]);

  return scanHairlineColumns({
    rgba,
    width,
    height,
    upperPts,
    browPts,
    faceH,
    refLab,
  });
}

/**
 * Fallback forehead-vs-hairline separator when neural 468 landmarks are unavailable.
 */
export function estimateFallbackForeheadHairline(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: FaceLandmarksBox
): ForeheadHairlineBoundary {
  const cx = box.centerX * width;
  const cy = box.centerY * height;
  const rx = Math.max(12, (box.faceWidth * width) / 2);
  const ry = Math.max(16, (box.faceHeight * height) / 2);
  const faceH = ry * 2;
  const sampleRadius = Math.max(1, Math.round(faceH * 0.03));

  const refSamples = [
    samplePatchLab(rgba, width, height, cx, cy - ry * 0.42, sampleRadius),
    samplePatchLab(rgba, width, height, cx - rx * 0.42, cy + ry * 0.1, sampleRadius),
    samplePatchLab(rgba, width, height, cx + rx * 0.42, cy + ry * 0.1, sampleRadius),
  ].filter((v): v is [number, number, number] => v !== null);

  const refLab: [number, number, number] =
    refSamples.length > 0
      ? [
          medianNumber(refSamples.map((s) => s[0])),
          medianNumber(refSamples.map((s) => s[1])),
          medianNumber(refSamples.map((s) => s[2])),
        ]
      : [65, 10, 15];

  const upperPts: Array<[number, number]> = [];
  const browPts: Array<[number, number]> = [];
  const cols = 7;
  for (let i = 0; i < cols; i++) {
    const t = (i / (cols - 1)) * 2 - 1; // [-1 .. 1]
    const x = clampCoord(cx + t * rx * 0.72, 0, width - 1);
    const archCurve = t * t * ry * 0.16;
    const uy = clampCoord(cy - ry * 0.88 + archCurve, 0, height - 1);
    const by = clampCoord(cy - ry * 0.34 + archCurve * 0.45, uy + 4, height - 1);
    upperPts.push([x, uy]);
    browPts.push([x, by]);
  }

  return scanHairlineColumns({
    rgba,
    width,
    height,
    upperPts,
    browPts,
    faceH,
    refLab,
  });
}
