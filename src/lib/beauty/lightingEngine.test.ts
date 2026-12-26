import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  BRADFORD_INV_MATRIX,
  BRADFORD_MATRIX,
  SRGB_TO_XYZ_MATRIX,
  XYZ_TO_SRGB_MATRIX,
  labToRgb,
  linearChannelToSrgb,
  mat3Mul,
  mat3Vec,
  srgbChannelToLinear,
} from "./bradfordCat";
import { computeAnalysisConfidence } from "./analysisConfidence";
import { illuminantLocusLinearRgb } from "./colorConstancy";
import {
  LEFT_EYE_CONTOUR_INDICES,
  LEFT_IRIS_CENTER_INDEX,
  LEFT_IRIS_PERIMETER_INDICES,
  RIGHT_EYE_CONTOUR_INDICES,
  RIGHT_IRIS_CENTER_INDEX,
  RIGHT_IRIS_PERIMETER_INDICES,
  WHITE_PAPER_RETAKE_TIP_VI,
  bradfordConeDistance,
  stabilizeLipLabUnderLowBlue,
} from "./lightingEngine";
import { createLocalProfileStore, DEFAULT_USER_PREFERENCES } from "./localProfileStore";
import { runPortraitAnalysisPipeline } from "./portraitPipeline";
import { ciede2000, matchProducts } from "./productMatcher";
import type { CatalogProduct, FaceLandmarksBox, WhiteBalanceMethod } from "./types";

const W = 240;
const H = 240;

/** Load real lipstick catalog from data/product_database.csv for top-10 agreement checks. */
function loadLipstickCatalog(): CatalogProduct[] {
  const csvPath = path.resolve(process.cwd(), "data/product_database.csv");
  const raw = fs.readFileSync(csvPath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const products: CatalogProduct[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let j = 0; j < lines[i].length; j++) {
      const ch = lines[i][j];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cols.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    if (cols.length < 10) continue;
    products.push({
      id: i,
      product_name: cols[0],
      brand: cols[1],
      product_type: cols[2],
      texture_type: cols[3],
      hex_color: cols[6],
      shade_name: cols[7],
      undertone: cols[8],
      best_seasons: cols[9],
    });
  }
  return products;
}

const CATALOG = loadLipstickCatalog();

interface PortraitSpec {
  id: string;
  skinLab: [number, number, number];
  lipLab: [number, number, number];
  bgBright: [number, number, number]; // linear RGB of brightest neutral room wall/panel
  bgMid: [number, number, number];    // linear RGB of secondary room surface
  bgAccent: [number, number, number]; // linear RGB of colored decor/curtain
  scleraLuma?: number;                // realistic recessed eye-socket sclera linear luma (~0.26–0.34)
  faceScale?: number;
}

const EIGHT_PORTRAITS: PortraitSpec[] = [
  {
    id: "p1_fair_cool",
    skinLab: [73, 12.2, 12.5],
    lipLab: [54, 21, 9],
    bgBright: [0.68, 0.68, 0.68],
    bgMid: [0.30, 0.30, 0.31],
    bgAccent: [0.18, 0.24, 0.36],
    scleraLuma: 0.32,
  },
  {
    id: "p2_fair_warm",
    skinLab: [72, 10.0, 18.2],
    lipLab: [55, 19, 13],
    bgBright: [0.64, 0.63, 0.61],
    bgMid: [0.36, 0.33, 0.29],
    bgAccent: [0.32, 0.24, 0.16],
    scleraLuma: 0.31,
  },
  {
    id: "p3_light_cool",
    skinLab: [65, 12.8, 12.0],
    lipLab: [50, 22, 8],
    bgBright: [0.60, 0.61, 0.62],
    bgMid: [0.25, 0.26, 0.27],
    bgAccent: [0.22, 0.28, 0.24],
    scleraLuma: 0.29,
  },
  {
    id: "p4_med_warm",
    skinLab: [61, 11.4, 21.5],
    lipLab: [49, 20, 14],
    bgBright: [0.65, 0.65, 0.63],
    bgMid: [0.31, 0.30, 0.29],
    bgAccent: [0.16, 0.32, 0.14],
    scleraLuma: 0.30,
  },
  {
    id: "p5_med_soft",
    skinLab: [59, 9.6, 13.8],
    lipLab: [48, 17, 10],
    bgBright: [0.58, 0.58, 0.58],
    bgMid: [0.26, 0.26, 0.27],
    bgAccent: [0.35, 0.22, 0.18],
    scleraLuma: 0.28,
  },
  {
    id: "p6_tan_warm",
    skinLab: [54, 10.6, 19.8],
    lipLab: [45, 18, 12],
    bgBright: [0.66, 0.65, 0.64],
    bgMid: [0.22, 0.22, 0.23],
    bgAccent: [0.28, 0.18, 0.15],
    scleraLuma: 0.31,
  },
  {
    id: "p7_deep_warm_golden",
    skinLab: [47, 10.4, 19.6],
    lipLab: [40, 16, 11],
    bgBright: [0.62, 0.62, 0.61],
    bgMid: [0.23, 0.23, 0.23],
    bgAccent: [0.20, 0.26, 0.18],
    scleraLuma: 0.29,
  },
  {
    id: "p8_deep_cool_pink",
    skinLab: [47, 14.5, 13.2],
    lipLab: [39, 19, 7],
    bgBright: [0.60, 0.60, 0.61],
    bgMid: [0.20, 0.20, 0.22],
    bgAccent: [0.18, 0.18, 0.32],
    scleraLuma: 0.30,
  },
];

/** Build 478 MediaPipe-compatible landmarks for a portrait centered at (W/2, H/2). */
function buildSyntheticLandmarks478(scale = 1.0): {
  landmarks: Array<[number, number, number]>;
  box: FaceLandmarksBox;
  faceRx: number;
  faceRy: number;
  leftEye: { cx: number; cy: number; rx: number; ry: number; irisR: number };
  rightEye: { cx: number; cy: number; rx: number; ry: number; irisR: number };
  lip: { cx: number; cy: number; rx: number; ry: number };
} {
  const cx = W / 2;
  const cy = H / 2;
  const faceRx = 56 * scale;
  const faceRy = 74 * scale;

  const landmarks: Array<[number, number, number]> = Array.from({ length: 478 }, () => [cx, cy, 0]);

  // Face oval (SKIN_LANDMARKS) clockwise around oval
  const ovalIndices = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378,
    400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21,
    54, 103, 67, 109,
  ];
  for (let k = 0; k < ovalIndices.length; k++) {
    const ang = -Math.PI / 2 + (2 * Math.PI * k) / ovalIndices.length;
    landmarks[ovalIndices[k]] = [cx + Math.cos(ang) * faceRx, cy + Math.sin(ang) * faceRy, 0];
  }

  // Brow arch & forehead reference points
  const browIndices = [70, 63, 105, 66, 107, 9, 336, 296, 334, 293, 300];
  browIndices.forEach((idx, k) => {
    const t = (k / (browIndices.length - 1)) * 2 - 1;
    landmarks[idx] = [cx + t * faceRx * 0.68, cy - faceRy * 0.34, 0];
  });
  const refPts: Array<[number, number, number]> = [
    [151, 0, -0.58],
    [108, -0.25, -0.55],
    [337, 0.25, -0.55],
    [69, -0.35, -0.48],
    [299, 0.35, -0.48],
    [50, -0.42, 0.08],
    [280, 0.42, 0.08],
    [101, -0.3, 0.05],
    [330, 0.3, 0.05],
  ];
  for (const [idx, ox, oy] of refPts) {
    landmarks[idx] = [cx + ox * faceRx, cy + oy * faceRy, 0];
  }

  // Eyes (almond polygons) + irises (468..477)
  const eyeY = cy - faceRy * 0.16;
  const eyeOffsetX = faceRx * 0.38;
  const eyeRx = faceRx * 0.22;
  const eyeRy = faceRy * 0.085;
  const irisR = Math.min(eyeRx * 0.34, eyeRy * 0.85);

  const placeEye = (
    ecx: number,
    ecy: number,
    contour: readonly number[],
    irisCenter: number,
    irisPerim: readonly number[]
  ) => {
    contour.forEach((idx, k) => {
      const ang = Math.PI - (2 * Math.PI * k) / contour.length;
      landmarks[idx] = [ecx + Math.cos(ang) * eyeRx, ecy + Math.sin(ang) * eyeRy, 0];
    });
    landmarks[irisCenter] = [ecx, ecy, 0];
    irisPerim.forEach((idx, k) => {
      const ang = (Math.PI / 2) * k;
      landmarks[idx] = [ecx + Math.cos(ang) * irisR, ecy + Math.sin(ang) * irisR, 0];
    });
  };

  placeEye(cx - eyeOffsetX, eyeY, LEFT_EYE_CONTOUR_INDICES, LEFT_IRIS_CENTER_INDEX, LEFT_IRIS_PERIMETER_INDICES);
  placeEye(cx + eyeOffsetX, eyeY, RIGHT_EYE_CONTOUR_INDICES, RIGHT_IRIS_CENTER_INDEX, RIGHT_IRIS_PERIMETER_INDICES);

  // Lips
  const lipCy = cy + faceRy * 0.42;
  const lipRx = faceRx * 0.33;
  const lipRy = faceRy * 0.1;
  const outerLip = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
  outerLip.forEach((idx, k) => {
    const ang = Math.PI + (2 * Math.PI * k) / outerLip.length;
    landmarks[idx] = [cx + Math.cos(ang) * lipRx, lipCy + Math.sin(ang) * lipRy, 0];
  });
  const innerLip = [13, 14, 78, 308, 82, 312];
  innerLip.forEach((idx, k) => {
    const ang = (2 * Math.PI * k) / innerLip.length;
    landmarks[idx] = [cx + Math.cos(ang) * lipRx * 0.55, lipCy + Math.sin(ang) * lipRy * 0.4, 0];
  });

  const box: FaceLandmarksBox = {
    centerX: 0.5,
    centerY: 0.5,
    faceWidth: (faceRx * 2) / W,
    faceHeight: (faceRy * 2) / H,
    jawRatio: 0.8,
    foreheadRatio: 1.0,
    lipCenterY: lipCy / H,
    lipWidth: (lipRx * 2) / W,
  };

  return {
    landmarks,
    box,
    faceRx,
    faceRy,
    leftEye: { cx: cx - eyeOffsetX, cy: eyeY, rx: eyeRx, ry: eyeRy, irisR },
    rightEye: { cx: cx + eyeOffsetX, cy: eyeY, rx: eyeRx, ry: eyeRy, irisR },
    lip: { cx, cy: lipCy, rx: lipRx, ry: lipRy },
  };
}

/** Render a realistic D65 portrait in linear RGB, then encode to 8-bit sRGB RGBA. */
function renderPortrait(spec: PortraitSpec) {
  const geom = buildSyntheticLandmarks478(spec.faceScale ?? 1.0);
  const skinSrgb = labToRgb(spec.skinLab);
  const skinLin: [number, number, number] = [
    srgbChannelToLinear(skinSrgb[0]),
    srgbChannelToLinear(skinSrgb[1]),
    srgbChannelToLinear(skinSrgb[2]),
  ];
  const lipSrgb = labToRgb(spec.lipLab);
  const lipLin: [number, number, number] = [
    srgbChannelToLinear(lipSrgb[0]),
    srgbChannelToLinear(lipSrgb[1]),
    srgbChannelToLinear(lipSrgb[2]),
  ];

  const linBuf = new Float32Array(W * H * 3);
  const cx = W / 2;
  const cy = H / 2;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const pIdx = (y * W + x) * 3;
      const noise = (((x * 17 + y * 31) % 13) - 6) * 0.0025;

      // Background room: bright neutral wall panels + midtone grey tiles + small accent corner
      let r: number, g: number, b: number;
      const tileX = x >> 4;
      const tileY = y >> 4;
      if (x < W * 0.24 || x > W * 0.76) {
        if ((tileX + tileY) % 3 === 0) {
          [r, g, b] = spec.bgBright;
        } else if (y > H * 0.68 && x > W * 0.78) {
          [r, g, b] = spec.bgAccent;
        } else {
          [r, g, b] = spec.bgMid;
        }
      } else if (y < H * 0.14) {
        [r, g, b] = spec.bgBright;
      } else {
        [r, g, b] = spec.bgMid;
      }

      // Crown hair cap strictly above upper forehead
      const hairDx = (x - cx) / (geom.faceRx * 1.16);
      const hairDy = (y - (cy - geom.faceRy * 0.55)) / (geom.faceRy * 0.65);
      if (hairDx * hairDx + hairDy * hairDy <= 1 && y < cy - geom.faceRy * 0.72) {
        r = 0.035;
        g = 0.028;
        b = 0.024;
      }

      // Face oval with subtle natural cheek curvature shading (very gentle: ~0.95-1.02)
      const fdx = (x - cx) / geom.faceRx;
      const fdy = (y - cy) / geom.faceRy;
      if (fdx * fdx + fdy * fdy <= 1) {
        const shade = 1.0 - 0.06 * (fdx * fdx + fdy * fdy * 0.6);
        r = skinLin[0] * shade + noise;
        g = skinLin[1] * shade + noise;
        b = skinLin[2] * shade + noise;

        // Lips
        const ldx = (x - geom.lip.cx) / geom.lip.rx;
        const ldy = (y - geom.lip.cy) / geom.lip.ry;
        if (ldx * ldx + ldy * ldy <= 1) {
          r = lipLin[0] + noise;
          g = lipLin[1] + noise;
          b = lipLin[2] + noise;
        }

        // Left & right eyes: sclera (~0.56 linear luma, very slightly ivory) + dark iris
        for (const eye of [geom.leftEye, geom.rightEye]) {
          const edx = (x - eye.cx) / eye.rx;
          const edy = (y - eye.cy) / eye.ry;
          if (edx * edx + edy * edy <= 1) {
            const distIris = Math.hypot(x - eye.cx, y - eye.cy);
            if (distIris <= eye.irisR) {
              r = 0.03;
              g = 0.022;
              b = 0.018;
            } else {
              // Slight orbital lid shadow near upper eyelid, realistic eye-socket sclera (~0.30)
              const lidShade = edy < -0.55 ? 0.84 : 1.0;
              const baseSclera = spec.scleraLuma ?? 0.30;
              r = baseSclera * 1.01 * lidShade + noise * 0.5;
              g = baseSclera * 1.0 * lidShade + noise * 0.5;
              b = baseSclera * 0.985 * lidShade + noise * 0.5;
            }
          }
        }
      }

      linBuf[pIdx] = Math.max(0, r);
      linBuf[pIdx + 1] = Math.max(0, g);
      linBuf[pIdx + 2] = Math.max(0, b);
    }
  }

  return { linBuf, geom };
}

function encodeLinearToRgba(linBuf: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    out[i * 4] = Math.round(linearChannelToSrgb(Math.min(1, Math.max(0, linBuf[i * 3]))));
    out[i * 4 + 1] = Math.round(linearChannelToSrgb(Math.min(1, Math.max(0, linBuf[i * 3 + 1]))));
    out[i * 4 + 2] = Math.round(linearChannelToSrgb(Math.min(1, Math.max(0, linBuf[i * 3 + 2]))));
    out[i * 4 + 3] = 255;
  }
  return out;
}

function buildBradfordShiftMatrix(targetIlluminantLinear: [number, number, number]): number[][] {
  const lms = (rgb: [number, number, number]) =>
    mat3Vec(BRADFORD_MATRIX, mat3Vec(SRGB_TO_XYZ_MATRIX, rgb));
  const from = lms(illuminantLocusLinearRgb(6504));
  const to = lms(targetIlluminantLinear);
  const scale = [
    [to[0] / from[0], 0, 0],
    [0, to[1] / from[1], 0],
    [0, 0, to[2] / from[2]],
  ];
  let m = mat3Mul(
    XYZ_TO_SRGB_MATRIX,
    mat3Mul(BRADFORD_INV_MATRIX, mat3Mul(scale, mat3Mul(BRADFORD_MATRIX, SRGB_TO_XYZ_MATRIX)))
  );
  // Highlight-safe auto-exposure scaling so no channel blows out to 255
  const peak = Math.max(...m.map((row) => row[0] + row[1] + row[2]));
  if (peak > 1) {
    m = m.map((row) => row.map((v) => v / peak));
  }
  return m;
}

function applyMatrixAndGain(
  linBuf: Float32Array,
  mat: number[][],
  gain = 1.0
): Uint8ClampedArray {
  const relit = new Float32Array(linBuf.length);
  for (let i = 0; i < W * H; i++) {
    const r = linBuf[i * 3];
    const g = linBuf[i * 3 + 1];
    const b = linBuf[i * 3 + 2];
    relit[i * 3] = Math.max(0, (mat[0][0] * r + mat[0][1] * g + mat[0][2] * b) * gain);
    relit[i * 3 + 1] = Math.max(0, (mat[1][0] * r + mat[1][1] * g + mat[1][2] * b) * gain);
    relit[i * 3 + 2] = Math.max(0, (mat[2][0] * r + mat[2][1] * g + mat[2][2] * b) * gain);
  }
  return encodeLinearToRgba(relit);
}

/** Simulate all 7 lighting conditions on a D65 linear portrait. */
function simulateLights(linBuf: Float32Array): Record<string, Uint8ClampedArray> {
  const idMat = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  // 1. 1/4 brightness
  const quarterBright = applyMatrixAndGain(linBuf, idMat, 0.25);

  // 2. 1/2 brightness
  const halfBright = applyMatrixAndGain(linBuf, idMat, 0.5);

  // 3. Side shadow: strong directional ramp across scene (1.0x on left -> 0.16x on right)
  const sideLin = new Float32Array(linBuf.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = Math.min(1, Math.max(0, (x - W * 0.24) / (W * 0.52)));
      // Smooth harsh side-shadow curve dropping right half into deep shadow
      const factor = 1.0 - 0.82 * (t * t * (3 - 2 * t));
      const idx = (y * W + x) * 3;
      sideLin[idx] = linBuf[idx] * factor;
      sideLin[idx + 1] = linBuf[idx + 1] * factor;
      sideLin[idx + 2] = linBuf[idx + 2] * factor;
    }
  }
  const sideShadow = encodeLinearToRgba(sideLin);

  // 4. Mixed warm/cool: warm 2700K on left, cool 8000K on right
  const mWarm = buildBradfordShiftMatrix(illuminantLocusLinearRgb(2700));
  const mCool = buildBradfordShiftMatrix(illuminantLocusLinearRgb(8000));
  const mixedLin = new Float32Array(linBuf.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = Math.min(1, Math.max(0, (x - W * 0.22) / (W * 0.56)));
      const idx = (y * W + x) * 3;
      const r = linBuf[idx];
      const g = linBuf[idx + 1];
      const b = linBuf[idx + 2];
      const rw = mWarm[0][0] * r + mWarm[0][1] * g + mWarm[0][2] * b;
      const gw = mWarm[1][0] * r + mWarm[1][1] * g + mWarm[1][2] * b;
      const bw = mWarm[2][0] * r + mWarm[2][1] * g + mWarm[2][2] * b;
      const rc = mCool[0][0] * r + mCool[0][1] * g + mCool[0][2] * b;
      const gc = mCool[1][0] * r + mCool[1][1] * g + mCool[1][2] * b;
      const bc = mCool[2][0] * r + mCool[2][1] * g + mCool[2][2] * b;
      mixedLin[idx] = Math.max(0, rw * (1 - t) + rc * t);
      mixedLin[idx + 1] = Math.max(0, gw * (1 - t) + gc * t);
      mixedLin[idx + 2] = Math.max(0, bw * (1 - t) + bc * t);
    }
  }
  const mixedWarmCool = encodeLinearToRgba(mixedLin);

  // 5. Warm 2700K
  const warm2700 = applyMatrixAndGain(linBuf, mWarm, 1.0);

  // 6. Green LED (4800K with +18% green spike)
  const base4800 = illuminantLocusLinearRgb(4800);
  const greenLedIll: [number, number, number] = [
    base4800[0] * 0.9,
    base4800[1] * 1.16,
    base4800[2] * 0.88,
  ];
  const greenLed = applyMatrixAndGain(linBuf, buildBradfordShiftMatrix(greenLedIll), 1.0);

  // 7. Cool 9000K
  const cool9000 = applyMatrixAndGain(
    linBuf,
    buildBradfordShiftMatrix(illuminantLocusLinearRgb(9000)),
    1.0
  );

  return {
    "1/4 brightness": quarterBright,
    "1/2 brightness": halfBright,
    "Side shadow": sideShadow,
    "Mixed warm/cool": mixedWarmCool,
    "Warm 2700K": warm2700,
    "Green LED": greenLed,
    "Cool 9000K": cool9000,
  };
}

function top10LipstickOverlap(
  baseReport: ReturnType<typeof runPortraitAnalysisPipeline>,
  testReport: ReturnType<typeof runPortraitAnalysisPipeline>
): number {
  const baseTop = matchProducts(baseReport.blendedTargets.lip, CATALOG, {
    productType: "lipstick",
    lipBaseLab: baseReport.lipMetrics.lipBaseLab,
    topK: 10,
    userSeason: baseReport.season.season,
    userUndertone: baseReport.season.undertone,
  });
  const testTop = matchProducts(testReport.blendedTargets.lip, CATALOG, {
    productType: "lipstick",
    lipBaseLab: testReport.lipMetrics.lipBaseLab,
    topK: 10,
    userSeason: testReport.season.season,
    userUndertone: testReport.season.undertone,
  });
  const baseIds = new Set(baseTop.map((p) => p.id));
  const shared = testTop.filter((p) => baseIds.has(p.id)).length;
  return shared / Math.max(1, baseTop.length);
}

test("adaptive lighting beats or matches prototype across all 7 simulated lights and recovers Cool 9000K lipstick agreement", () => {
  const PROTOTYPE_TARGETS: Record<string, number> = {
    "1/4 brightness": 3.2,
    "1/2 brightness": 5.5,
    "Side shadow": 6.6,
    "Mixed warm/cool": 4.8,
    "Warm 2700K": 4.1,
    "Green LED": 4.8,
    "Cool 9000K": 2.7, // must match/beat current 2.7 (prototype regressed to 2.8)
  };

  const lightNames = Object.keys(PROTOTYPE_TARGETS);
  const currentDe: Record<string, number[]> = Object.fromEntries(lightNames.map((k) => [k, []]));
  const adaptiveDe: Record<string, number[]> = Object.fromEntries(lightNames.map((k) => [k, []]));
  const currentSeasonMatch: Record<string, number> = Object.fromEntries(lightNames.map((k) => [k, 0]));
  const adaptiveSeasonMatch: Record<string, number> = Object.fromEntries(lightNames.map((k) => [k, 0]));
  const currentLipOverlap: Record<string, number[]> = Object.fromEntries(lightNames.map((k) => [k, []]));
  const adaptiveLipOverlap: Record<string, number[]> = Object.fromEntries(lightNames.map((k) => [k, []]));

  const neutralShifts: number[] = [];

  for (const spec of EIGHT_PORTRAITS) {
    const { linBuf, geom } = renderPortrait(spec);
    const neutralRgba = encodeLinearToRgba(linBuf);

    const run = (rgba: Uint8ClampedArray, wbMethod: WhiteBalanceMethod) =>
      runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
        wbMethod,
        occasion: "daily",
        texture: "combination",
        neuralLandmarks: geom.landmarks,
      });

    const uneditedNone = run(neutralRgba, "none");
    const uneditedCurrent = run(neutralRgba, "planckian_grey_edge");
    const uneditedAdaptive = run(neutralRgba, "adaptive");

    const baseLabNone: [number, number, number] = [
      uneditedNone.skinMetrics.L_star,
      uneditedNone.skinMetrics.a_star,
      uneditedNone.skinMetrics.b_star,
    ];
    const baseLabAdaptive: [number, number, number] = [
      uneditedAdaptive.skinMetrics.L_star,
      uneditedAdaptive.skinMetrics.a_star,
      uneditedAdaptive.skinMetrics.b_star,
    ];
    neutralShifts.push(ciede2000(baseLabNone, baseLabAdaptive));

    const litVariants = simulateLights(linBuf);
    for (const light of lightNames) {
      const curRep = run(litVariants[light], "planckian_grey_edge");
      const adpRep = run(litVariants[light], "adaptive");

      const curLab: [number, number, number] = [
        curRep.skinMetrics.L_star,
        curRep.skinMetrics.a_star,
        curRep.skinMetrics.b_star,
      ];
      const adpLab: [number, number, number] = [
        adpRep.skinMetrics.L_star,
        adpRep.skinMetrics.a_star,
        adpRep.skinMetrics.b_star,
      ];

      currentDe[light].push(ciede2000(baseLabNone, curLab));
      adaptiveDe[light].push(ciede2000(baseLabNone, adpLab));

      if (curRep.season.season === uneditedCurrent.season.season) currentSeasonMatch[light]++;
      if (adpRep.season.season === uneditedAdaptive.season.season) adaptiveSeasonMatch[light]++;

      currentLipOverlap[light].push(top10LipstickOverlap(uneditedCurrent, curRep));
      adaptiveLipOverlap[light].push(top10LipstickOverlap(uneditedAdaptive, adpRep));
    }
  }

  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

  // Print clean diagnostic summary table for transparent reporting
  console.log("\n=== 8-PORTRAIT SIMULATED LIGHTING BENCHMARK ===");
  for (const light of lightNames) {
    const cAvg = avg(currentDe[light]);
    const aAvg = avg(adaptiveDe[light]);
    const aMax = Math.max(...adaptiveDe[light]);
    const cSeas = ((currentSeasonMatch[light] / EIGHT_PORTRAITS.length) * 100).toFixed(0);
    const aSeas = ((adaptiveSeasonMatch[light] / EIGHT_PORTRAITS.length) * 100).toFixed(0);
    const cLip = (avg(currentLipOverlap[light]) * 100).toFixed(0);
    const aLip = (avg(adaptiveLipOverlap[light]) * 100).toFixed(0);
    console.log(
      `${light.padEnd(16)} | dE00: ${cAvg.toFixed(2)} -> ${aAvg.toFixed(2)} (max ${aMax.toFixed(2)}, target <= ${PROTOTYPE_TARGETS[light]}) | Season: ${cSeas}% -> ${aSeas}% | Lip10: ${cLip}% -> ${aLip}%`
    );
  }
  const avgNeutral = avg(neutralShifts);
  console.log(`Untouched neutral shift (adaptive vs none): avg ${avgNeutral.toFixed(2)} dE00 (max ${Math.max(...neutralShifts).toFixed(2)})`);

  // Assertions against every Done-When target
  assert.ok(
    avgNeutral < 2.0,
    `Untouched neutral average shift ${avgNeutral.toFixed(2)} must be < 2.0 dE00`
  );

  for (const light of lightNames) {
    const aAvg = avg(adaptiveDe[light]);
    assert.ok(
      aAvg <= PROTOTYPE_TARGETS[light],
      `${light}: adaptive avg dE00 ${aAvg.toFixed(2)} exceeded target ${PROTOTYPE_TARGETS[light]}`
    );
  }

  // Side shadow worst portrait must stay far below the prototype's ~20 dE00 failure
  const sideMax = Math.max(...adaptiveDe["Side shadow"]);
  assert.ok(
    sideMax < 10.0,
    `Side shadow worst portrait shifted ${sideMax.toFixed(2)} dE00 (must stay well below 20)`
  );

  // Cool 9000K lipstick top-10 agreement must be >= 79%
  const coolLipAgree = avg(adaptiveLipOverlap["Cool 9000K"]);
  assert.ok(
    coolLipAgree >= 0.79,
    `Cool 9000K lipstick top-10 agreement ${(coolLipAgree * 100).toFixed(1)}% must be >= 79%`
  );

  // Warm 2700K lipstick top-10 agreement must be >= 80%
  const warmLipAgree = avg(adaptiveLipOverlap["Warm 2700K"]);
  assert.ok(
    warmLipAgree >= 0.8,
    `Warm 2700K lipstick top-10 agreement ${(warmLipAgree * 100).toFixed(1)}% must be >= 80%`
  );
});

test("stabilizeLipLabUnderLowBlue anchors uncertain b* to skin-typical lip colour under warm light while leaving normal light untouched", () => {
  // Deep red lips under 2700K warm light: raw blue collapses near zero (6/255), biasing recovered b* yellow (+16.5)
  const warmRes = stabilizeLipLabUnderLowBlue({
    measuredLipLab: [40.2, 19.1, 16.5],
    rawMedianLipSrgb: [115, 52, 6],
    skinLab: [47, 14.5, 13.2],
    blueChannelGain: 7.5,
  });
  assert.equal(warmRes.adjusted, true);
  assert.ok(warmRes.blueUncertainty >= 0.7, `Expected high blue uncertainty, got ${warmRes.blueUncertainty}`);
  // Reliable R/G axes (L*, a*) remain intact while uncertain b* moves toward typical lip b* (~8.6)
  assert.ok(Math.abs(warmRes.lipLab[0] - 40.2) < 0.5, "L* should remain anchored to reliable R/G channels");
  assert.ok(Math.abs(warmRes.lipLab[1] - 19.1) < 0.5, "a* should remain anchored to reliable R/G channels");
  assert.ok(
    warmRes.lipLab[2] < 11.5 && warmRes.lipLab[2] > 7.5,
    `b* should shrink toward typical lip b* (~8.6), got ${warmRes.lipLab[2].toFixed(2)}`
  );

  // Normal daylight / cool light: blue gain <= 1.2 -> untouched
  const normalRes = stabilizeLipLabUnderLowBlue({
    measuredLipLab: [50.0, 21.0, 8.5],
    rawMedianLipSrgb: [152, 96, 88],
    skinLab: [65, 12.8, 12.0],
    blueChannelGain: 1.0,
  });
  assert.equal(normalRes.adjusted, false);
  assert.deepEqual(normalRes.lipLab, [50.0, 21.0, 8.5]);
});

test("deep skin (L* ~ 47) stays within 6 L* at 1/4 brightness and preserves golden vs pink undertones", () => {
  const deepWarm = EIGHT_PORTRAITS.find((p) => p.id === "p7_deep_warm_golden")!;
  const deepCool = EIGHT_PORTRAITS.find((p) => p.id === "p8_deep_cool_pink")!;

  const runQuarter = (spec: PortraitSpec) => {
    const { linBuf, geom } = renderPortrait(spec);
    const neutral = encodeLinearToRgba(linBuf);
    const quarter = simulateLights(linBuf)["1/4 brightness"];
    const base = runPortraitAnalysisPipeline(neutral, W, H, geom.box, {
      wbMethod: "none",
      occasion: "daily",
      texture: "combination",
      neuralLandmarks: geom.landmarks,
    });
    const adp = runPortraitAnalysisPipeline(quarter, W, H, geom.box, {
      wbMethod: "adaptive",
      occasion: "daily",
      texture: "combination",
      neuralLandmarks: geom.landmarks,
    });
    return { base, adp };
  };

  const wRes = runQuarter(deepWarm);
  const cRes = runQuarter(deepCool);

  const wDiffL = Math.abs(wRes.adp.skinMetrics.L_star - wRes.base.skinMetrics.L_star);
  const cDiffL = Math.abs(cRes.adp.skinMetrics.L_star - cRes.base.skinMetrics.L_star);

  assert.ok(wDiffL <= 6.0, `Deep warm 1/4 brightness L* drift ${wDiffL.toFixed(2)} exceeded 6 L*`);
  assert.ok(cDiffL <= 6.0, `Deep cool 1/4 brightness L* drift ${cDiffL.toFixed(2)} exceeded 6 L*`);

  // Golden vs pink undertones stay clearly separated
  assert.ok(
    wRes.adp.season.skinHueDeg - cRes.adp.season.skinHueDeg >= 10,
    `Expected golden vs pink hue separation >= 10°, got warm=${wRes.adp.season.skinHueDeg}°, cool=${cRes.adp.season.skinHueDeg}°`
  );
  assert.equal(wRes.adp.season.undertone, "Warm (Golden)");
  assert.equal(cRes.adp.season.undertone, "Cool (Pink/Blue)");
});

test("dark room with nothing white in frame does not turn deep skin pale (<= 3 L*) and flags high uncertainty when cues are weak", () => {
  const darkRoomDeep: PortraitSpec = {
    id: "dark_room_deep_no_white",
    skinLab: [47, 10.6, 19.2],
    lipLab: [40, 16, 11],
    bgBright: [0.14, 0.13, 0.12], // dark matte charcoal/wood wall — nothing white in frame!
    bgMid: [0.09, 0.085, 0.08],
    bgAccent: [0.07, 0.06, 0.055],
  };

  // Case A: normal face with visible sclera in a dark room (nothing white in background)
  const { linBuf, geom } = renderPortrait(darkRoomDeep);
  const rgba = encodeLinearToRgba(linBuf);
  const base = runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
    wbMethod: "none",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: geom.landmarks,
  });
  const adpWithEyes = runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
    wbMethod: "adaptive",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: geom.landmarks,
  });
  const driftWithEyes = Math.abs(adpWithEyes.skinMetrics.L_star - base.skinMetrics.L_star);
  assert.ok(
    driftWithEyes <= 3.0,
    `Dark room (with eyes) deep skin shifted ${driftWithEyes.toFixed(2)} L* (must be <= 3 L*)`
  );

  // Case B: dark room with nothing white AND no sclera landmarks (e.g., eyes closed/small/fallback)
  const adpNoEyes = runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
    wbMethod: "adaptive",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: null,
  });
  const driftNoEyes = Math.abs(adpNoEyes.skinMetrics.L_star - base.skinMetrics.L_star);
  assert.ok(
    driftNoEyes <= 3.0,
    `Dark room (no eyes, no white) deep skin shifted ${driftNoEyes.toFixed(2)} L* (must be <= 3 L*)`
  );
  assert.equal(adpNoEyes.whiteBalance.brightness?.uncertaintyLevel, "high");
  assert.equal(adpNoEyes.whiteBalance.brightness?.showWhitePaperRetakeTip, true);
  assert.equal(adpNoEyes.season.retakeTipVi, WHITE_PAPER_RETAKE_TIP_VI);
  assert.ok(
    adpNoEyes.season.skinDepthRange &&
      adpNoEyes.season.skinDepthRange.maxLStar - adpNoEyes.season.skinDepthRange.minLStar >= 12,
    "High brightness uncertainty must produce a meaningful skin-depth range"
  );
});

test("small face downweights sclera reliability cleanly and still produces a valid answer", () => {
  const smallSpec: PortraitSpec = {
    ...EIGHT_PORTRAITS[3],
    id: "small_face",
    faceScale: 0.28, // tiny eyes (< 10 eye-white pixels)
  };
  const { linBuf, geom } = renderPortrait(smallSpec);
  const rgba = encodeLinearToRgba(linBuf);
  const report = runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
    wbMethod: "adaptive",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: geom.landmarks,
  });

  assert.ok(report.whiteBalance.brightness, "Adaptive method must report brightness diagnostics");
  assert.ok(
    report.whiteBalance.brightness.scleraWeight < 0.25,
    `Small face sclera weight ${report.whiteBalance.brightness.scleraWeight} should be strongly downweighted`
  );
  assert.ok(Number.isFinite(report.skinMetrics.L_star));
  assert.ok(Boolean(report.season.season));
});

test("Bradford cone distance handles warm light without RGB blue-channel distortion", () => {
  const d65 = illuminantLocusLinearRgb(6504);
  const warm2700 = illuminantLocusLinearRgb(2700);
  const cool9000 = illuminantLocusLinearRgb(9000);
  assert.equal(Number(bradfordConeDistance(d65, d65).toFixed(6)), 0);
  assert.ok(bradfordConeDistance(d65, warm2700) > bradfordConeDistance(d65, cool9000));
});

test("legacy methods planckian_grey_edge, planckian_sog, and none remain unchanged and preferences default to adaptive", async () => {
  const { linBuf, geom } = renderPortrait(EIGHT_PORTRAITS[1]);
  const rgba = simulateLights(linBuf)["Warm 2700K"];

  for (const method of ["planckian_grey_edge", "planckian_sog", "none"] as const) {
    const r1 = runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
      wbMethod: method,
      occasion: "daily",
      texture: "combination",
      neuralLandmarks: geom.landmarks,
    });
    const r2 = runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
      wbMethod: method,
      occasion: "daily",
      texture: "combination",
      neuralLandmarks: geom.landmarks,
    });
    assert.equal(r1.whiteBalance.method, method);
    assert.equal(r1.whiteBalance.brightness, undefined);
    assert.equal(r1.season.brightnessUncertaintyL, undefined);
    assert.equal(r1.season.skinDepthRange, undefined);
    assert.equal(r1.determinism?.outputHash, r2.determinism?.outputHash);
  }

  // Saved preferences default to "adaptive" and round-trip all 4 methods
  assert.equal(DEFAULT_USER_PREFERENCES.wbMethod, "adaptive");
  const mem = new Map<string, string>();
  const store = createLocalProfileStore({
    indexedDB: null,
    storage: {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
      removeItem: (k) => {
        mem.delete(k);
      },
    },
  });
  const init = await store.loadSnapshot();
  assert.equal(init.preferences.wbMethod, "adaptive");
  for (const m of ["planckian_grey_edge", "planckian_sog", "none", "adaptive"] as const) {
    const next = await store.setPreferences({ wbMethod: m });
    assert.equal(next.preferences.wbMethod, m);
  }
});

test("held white paper beside cheek is detected in dark room & warm 2700K, slashing error and uncertainty", () => {
  // Deep skin portrait in a dark room with NO neural landmarks (worst-case ambiguous dark room)
  const darkRoomSpec: PortraitSpec = {
    ...EIGHT_PORTRAITS[5], // deep warm skin
    id: "dark_room_with_paper",
    bgBright: [0.06, 0.055, 0.055],
    bgMid: [0.05, 0.048, 0.048],
    bgAccent: [0.07, 0.05, 0.045],
  };
  const { linBuf, geom } = renderPortrait(darkRoomSpec);
  const daylightRgba = encodeLinearToRgba(linBuf);
  const baseDaylight = runPortraitAnalysisPipeline(daylightRgba, W, H, geom.box, {
    wbMethod: "none",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: geom.landmarks,
  });
  const baseLab: [number, number, number] = [
    baseDaylight.skinMetrics.L_star,
    baseDaylight.skinMetrics.a_star,
    baseDaylight.skinMetrics.b_star,
  ];

  // Add a matte white paper card (rho = 0.78) beside the right cheek in linear scene space
  const linWithPaper = new Float32Array(linBuf);
  const px0 = Math.round(W * 0.73);
  const px1 = Math.round(W * 0.94);
  const py0 = Math.round(H * 0.34);
  const py1 = Math.round(H * 0.64);
  for (let y = py0; y <= py1; y++) {
    for (let x = px0; x <= px1; x++) {
      const idx = (y * W + x) * 3;
      linWithPaper[idx] = 0.78;
      linWithPaper[idx + 1] = 0.78;
      linWithPaper[idx + 2] = 0.78;
    }
  }

  // Case A: 1/4 brightness dark room WITH white paper (even with fallback box, no eye landmarks!)
  const idMat = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const dimNoPaper = applyMatrixAndGain(linBuf, idMat, 0.25);
  const dimWithPaper = applyMatrixAndGain(linWithPaper, idMat, 0.25);

  const repNoPaper = runPortraitAnalysisPipeline(dimNoPaper, W, H, geom.box, {
    wbMethod: "adaptive",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: null,
  });
  const repWithPaper = runPortraitAnalysisPipeline(dimWithPaper, W, H, geom.box, {
    wbMethod: "adaptive",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: null,
  });

  assert.equal(repNoPaper.whiteBalance.brightness?.whitePaper?.detected, false);
  assert.equal(repNoPaper.whiteBalance.brightness?.showWhitePaperRetakeTip, true);

  assert.equal(repWithPaper.whiteBalance.brightness?.whitePaper?.detected, true);
  assert.equal(repWithPaper.whiteBalance.brightness?.whitePaper?.side, "right");
  assert.equal(repWithPaper.whiteBalance.brightness?.whitePaper?.clipped, false);
  assert.equal(repWithPaper.whiteBalance.brightness?.showWhitePaperRetakeTip, false);
  assert.ok(
    (repWithPaper.whiteBalance.brightness?.brightnessUncertaintyL ?? 99) < 3.5,
    `White paper calibration should drop uncertainty below 3.5 L*, got ${repWithPaper.whiteBalance.brightness?.brightnessUncertaintyL}`
  );

  const deNoPaper = ciede2000(baseLab, [
    repNoPaper.skinMetrics.L_star,
    repNoPaper.skinMetrics.a_star,
    repNoPaper.skinMetrics.b_star,
  ]);
  const deWithPaper = ciede2000(baseLab, [
    repWithPaper.skinMetrics.L_star,
    repWithPaper.skinMetrics.a_star,
    repWithPaper.skinMetrics.b_star,
  ]);
  assert.ok(
    deWithPaper < 3.5 && deWithPaper < deNoPaper * 0.4,
    `White paper in 1/4 dark room should slash ΔE00 dramatically: noPaper=${deNoPaper.toFixed(2)}, withPaper=${deWithPaper.toFixed(2)}`
  );

  // Case B: Warm 2700K at 1/2 brightness WITH white paper
  const mWarm = buildBradfordShiftMatrix(illuminantLocusLinearRgb(2700));
  const warmDimWithPaper = applyMatrixAndGain(linWithPaper, mWarm, 0.5);
  const repWarmPaper = runPortraitAnalysisPipeline(warmDimWithPaper, W, H, geom.box, {
    wbMethod: "adaptive",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: geom.landmarks,
  });
  assert.equal(repWarmPaper.whiteBalance.brightness?.whitePaper?.detected, true);
  const deWarmPaper = ciede2000(baseLab, [
    repWarmPaper.skinMetrics.L_star,
    repWarmPaper.skinMetrics.a_star,
    repWarmPaper.skinMetrics.b_star,
  ]);
  assert.ok(
    deWarmPaper < 4.5,
    `White paper under dim Warm 2700K should recover accurate skin color (ΔE00=${deWarmPaper.toFixed(2)})`
  );
});

test("uniform white studio wall does NOT false-trigger white-paper card detection", () => {
  const studioWallSpec: PortraitSpec = {
    ...EIGHT_PORTRAITS[0],
    id: "uniform_white_wall",
    bgBright: [0.76, 0.76, 0.76],
    bgMid: [0.76, 0.76, 0.76],
    bgAccent: [0.76, 0.76, 0.76],
  };
  const { linBuf, geom } = renderPortrait(studioWallSpec);
  const rgba = encodeLinearToRgba(linBuf);
  const report = runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
    wbMethod: "adaptive",
    occasion: "daily",
    texture: "combination",
    neuralLandmarks: geom.landmarks,
  });

  assert.equal(
    report.whiteBalance.brightness?.whitePaper?.detected,
    false,
    "A plain uniform white wall behind the face must NOT be mistaken for a held paper card"
  );
});


test("a portrait darkened to 18% records that exposure was NOT recovered, adds the missing L* and is never certain (dim_light)", () => {
  const idMat = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (const id of ["p3_light_cool", "p5_med_soft", "p7_deep_warm_golden"]) {
    const spec = EIGHT_PORTRAITS.find((p) => p.id === id)!;
    const { linBuf, geom } = renderPortrait(spec);
    const run = (rgba: Uint8ClampedArray) =>
      runPortraitAnalysisPipeline(rgba, W, H, geom.box, {
        wbMethod: "adaptive",
        occasion: "daily",
        texture: "combination",
        neuralLandmarks: geom.landmarks,
      });

    const normal = run(encodeLinearToRgba(linBuf));
    assert.equal(
      normal.whiteBalance.brightness?.exposureGainClamped,
      false,
      `${id}: a normally exposed photo must not be flagged as clamped`
    );
    assert.equal(normal.whiteBalance.brightness?.unrecoveredLogGain, 0);

    const dark = run(applyMatrixAndGain(linBuf, idMat, 0.18));
    const b = dark.whiteBalance.brightness!;
    assert.equal(b.exposureGainClamped, true, `${id}: gain wanted beyond the limit must be recorded`);
    assert.ok((b.unrecoveredLogGain ?? 0) > 0, `${id}: missing log gain must be recorded, got ${b.unrecoveredLogGain}`);
    assert.ok(
      b.brightnessUncertaintyL >= 24 * (b.unrecoveredLogGain ?? 0),
      `${id}: uncertainty ${b.brightnessUncertaintyL} must include 24 L* x ${b.unrecoveredLogGain}`
    );
    const conf = computeAnalysisConfidence(dark);
    assert.equal(conf.isCertain, false, `${id}: dark photo must not be certain (score ${conf.score})`);
    assert.equal(conf.blockingReason, "dim_light");
  }
});
