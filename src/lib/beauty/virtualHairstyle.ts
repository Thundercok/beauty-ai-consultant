import {
  hexToRgb,
  labToRgb,
  linearChannelToSrgb,
  rgbToLab,
  srgbChannelToLinear,
} from "./bradfordCat";
import { analyzeNaturalHairColor } from "./hairColorAnalysis";
import { fillPolygonMask } from "./neuralLandmarks";
import type {
  FaceLandmarksBox,
  FaceShapeName,
  ForeheadHairlineBoundary,
  HairMetrics,
} from "./types";

export type HairstyleId =
  | "original"
  | "curtain_bangs"
  | "wispy_bangs"
  | "side_part_layers"
  | "sleek_bob";

export interface HairstylePreset {
  id: HairstyleId;
  labelVi: string;
  shortNoteVi: string;
  bestShapes: readonly FaceShapeName[];
}

export interface VirtualHairstyleOptions {
  enabled?: boolean;
  styleId: HairstyleId;
  /** Target hair dye hex color, or null/undefined to keep the user's natural hair color. */
  colorHex?: string | null;
  /** Hair color tint strength [0..1] (default 0.62). */
  colorStrength?: number;
  /** Style strand overlay opacity [0..1] (default 0.92). */
  styleOpacity?: number;
}

export const HAIRSTYLE_PRESETS: readonly HairstylePreset[] = [
  {
    id: "original",
    labelVi: "Tóc gốc",
    shortNoteVi: "Giữ form hiện tại, chỉ đổi màu nhuộm",
    bestShapes: ["Oval", "Round", "Square", "Heart", "Oblong", "Diamond"],
  },
  {
    id: "curtain_bangs",
    labelVi: "Mái bay ôm mặt",
    shortNoteVi: "Rẽ giữa uốn lơi che thái dương & gò má",
    bestShapes: ["Round", "Square", "Diamond"],
  },
  {
    id: "wispy_bangs",
    labelVi: "Mái thưa Hàn Quốc",
    shortNoteVi: "Tỉa thoáng trên trán, thu gọn trán cao",
    bestShapes: ["Oblong", "Heart", "Oval"],
  },
  {
    id: "side_part_layers",
    labelVi: "Layer rẽ 7:3",
    shortNoteVi: "Đổ mái lệch tạo khối mềm góc hàm",
    bestShapes: ["Square", "Round", "Oval"],
  },
  {
    id: "sleek_bob",
    labelVi: "Bob ngắn gọn hàm",
    shortNoteVi: "Ôm gọn hai bên má xuống cằm sắc nét",
    bestShapes: ["Oval", "Heart", "Diamond"],
  },
];

export function recommendHairstyleForFaceShape(shape: FaceShapeName): HairstyleId {
  switch (shape) {
    case "Round":
    case "Diamond":
      return "curtain_bangs";
    case "Oblong":
    case "Heart":
      return "wispy_bangs";
    case "Square":
      return "side_part_layers";
    case "Oval":
    default:
      return "sleek_bob";
  }
}

export function hasActiveVirtualHairstyle(options?: VirtualHairstyleOptions): boolean {
  if (!options || options.enabled === false) return false;
  const hasCut = options.styleId !== "original";
  const hasColor = Boolean(options.colorHex && options.colorHex.trim().length >= 4);
  return hasCut || hasColor;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Measure the user's real natural hair base RGB from `hairMask` (strictly excluding forehead skin
 * and specular highlight spikes) using anti-glare core CIELAB median — zero randomness.
 */
export function sampleNaturalHairRgb(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  hairMask: Uint8Array | undefined,
  foreheadMask: Uint8Array | undefined,
  skinMask: Uint8Array | undefined
): [number, number, number] {
  const analyzed = analyzeNaturalHairColor({
    rgba,
    width,
    height,
    hairMask,
    foreheadMask,
    skinMask,
  });
  return analyzed.rgb;
}

interface FacialHairAnchors {
  centerX: number;
  faceW: number;
  faceH: number;
  hairlineY: number;
  crownY: number;
  browY: number;
  eyeTopY: number;
  leftTempleX: number;
  rightTempleX: number;
  leftCheekX: number;
  rightCheekX: number;
  leftJawX: number;
  rightJawX: number;
  cheekY: number;
  jawY: number;
  chinY: number;
}

function resolveFacialHairAnchors(
  width: number,
  height: number,
  landmarks: Array<[number, number, number]> | null,
  box: FaceLandmarksBox,
  foreheadHairline?: ForeheadHairlineBoundary | null
): FacialHairAnchors {
  if (landmarks && landmarks.length >= 468) {
    const topForehead = landmarks[10];
    const chin = landmarks[152];
    const leftTemple = landmarks[54] ?? landmarks[21];
    const rightTemple = landmarks[284] ?? landmarks[251];
    const leftCheek = landmarks[234];
    const rightCheek = landmarks[454];
    const leftJaw = landmarks[172];
    const rightJaw = landmarks[397];
    const leftBrow = landmarks[105];
    const rightBrow = landmarks[334];
    const leftEyeTop = landmarks[159];
    const rightEyeTop = landmarks[386];

    const centerX = (leftCheek[0] + rightCheek[0]) * 0.5;
    const faceW = Math.max(24, Math.abs(rightCheek[0] - leftCheek[0]));
    const browY = (leftBrow[1] + rightBrow[1]) * 0.5;
    const eyeTopY = (leftEyeTop[1] + rightEyeTop[1]) * 0.5;
    const chinY = chin[1];
    const nominalTopY = topForehead[1];
    const hairlineY = foreheadHairline
      ? clamp(foreheadHairline.hairlineY, 0, browY - 8)
      : clamp(nominalTopY - faceW * 0.06, 0, browY - 10);
    const faceH = Math.max(30, chinY - hairlineY);
    const crownY = clamp(hairlineY - faceH * 0.14, 0, hairlineY);

    return {
      centerX,
      faceW,
      faceH,
      hairlineY,
      crownY,
      browY,
      eyeTopY,
      leftTempleX: Math.min(leftTemple[0], leftCheek[0]),
      rightTempleX: Math.max(rightTemple[0], rightCheek[0]),
      leftCheekX: leftCheek[0],
      rightCheekX: rightCheek[0],
      leftJawX: leftJaw[0],
      rightJawX: rightJaw[0],
      cheekY: (leftCheek[1] + rightCheek[1]) * 0.5,
      jawY: (leftJaw[1] + rightJaw[1]) * 0.5,
      chinY,
    };
  }

  const cx = box.centerX * width;
  const cy = box.centerY * height;
  const fw = Math.max(24, box.faceWidth * width);
  const fh = Math.max(30, box.faceHeight * height);
  const hairlineY = foreheadHairline
    ? clamp(foreheadHairline.hairlineY, 0, cy - fh * 0.15)
    : Math.max(0, cy - fh * 0.5);

  return {
    centerX: cx,
    faceW: fw,
    faceH: fh,
    hairlineY,
    crownY: Math.max(0, hairlineY - fh * 0.14),
    browY: cy - fh * 0.18,
    eyeTopY: cy - fh * 0.1,
    leftTempleX: cx - fw * 0.48,
    rightTempleX: cx + fw * 0.48,
    leftCheekX: cx - fw * 0.5,
    rightCheekX: cx + fw * 0.5,
    leftJawX: cx - fw * 0.42,
    rightJawX: cx + fw * 0.42,
    cheekY: cy + fh * 0.04,
    jawY: cy + fh * 0.34,
    chinY: cy + fh * 0.5,
  };
}

interface HairLockSpec {
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  /** Half-width in pixels at root (t=0) */
  widthStart: number;
  /** Half-width in pixels at mid (t=0.5) */
  widthMid: number;
  /** Half-width in pixels at tip (t=1) */
  widthEnd: number;
  /** Base opacity multiplier [0..1] */
  opacity: number;
  /** Deterministic phase offset for fine strand texture */
  phase: number;
  /** Slight brightness multiplier for natural layered depth */
  shadeMul: number;
}

function buildLocksForStyle(
  styleId: HairstyleId,
  a: FacialHairAnchors
): HairLockSpec[] {
  const locks: HairLockSpec[] = [];
  const fw = a.faceW;
  const fh = a.faceH;
  const foreheadH = Math.max(12, a.browY - a.hairlineY);

  if (styleId === "curtain_bangs") {
    // Center-parted sweeping curtain bangs that frame temples & cheekbones cleanly
    for (const side of [-1, 1] as const) {
      const templeX = side < 0 ? a.leftTempleX : a.rightTempleX;
      const cheekX = side < 0 ? a.leftCheekX : a.rightCheekX;
      const jawX = side < 0 ? a.leftJawX : a.rightJawX;

      // 5 layered locks per side: inner wispy sweep -> main curtain -> outer cheekbone hug
      const layers = [
        { startOff: 0.02, midOff: 0.32, endX: templeX - side * fw * 0.02, endY: a.browY + fh * 0.1, ws: 0.055, wm: 0.075, we: 0.02, op: 0.88, shade: 1.02 },
        { startOff: 0.04, midOff: 0.42, endX: cheekX - side * fw * 0.03, endY: a.cheekY + fh * 0.06, ws: 0.07, wm: 0.105, we: 0.03, op: 0.94, shade: 0.94 },
        { startOff: 0.07, midOff: 0.5, endX: cheekX + side * fw * 0.02, endY: a.cheekY + fh * 0.18, ws: 0.08, wm: 0.12, we: 0.04, op: 0.95, shade: 0.88 },
        { startOff: 0.12, midOff: 0.56, endX: jawX + side * fw * 0.06, endY: a.jawY + fh * 0.04, ws: 0.08, wm: 0.115, we: 0.045, op: 0.92, shade: 0.84 },
        { startOff: 0.01, midOff: 0.24, endX: a.centerX + side * fw * 0.4, endY: a.browY + fh * 0.02, ws: 0.04, wm: 0.052, we: 0.014, op: 0.72, shade: 1.08 },
      ];

      layers.forEach((l, idx) => {
        locks.push({
          p0x: a.centerX + side * fw * l.startOff,
          p0y: a.crownY + foreheadH * 0.18,
          p1x: a.centerX + side * fw * l.midOff,
          p1y: a.hairlineY + foreheadH * (0.48 + idx * 0.09),
          p2x: l.endX,
          p2y: l.endY,
          widthStart: fw * l.ws,
          widthMid: fw * l.wm,
          widthEnd: fw * l.we,
          opacity: l.op,
          phase: (idx + 1) * 1.7 + (side < 0 ? 0.4 : 2.1),
          shadeMul: l.shade,
        });
      });
    }
  } else if (styleId === "wispy_bangs") {
    // Airy Korean see-through bangs across the forehead stopping cleanly above brow arch
    const strandFractions = [-0.36, -0.25, -0.14, -0.04, 0.05, 0.15, 0.26, 0.37];
    strandFractions.forEach((frac, idx) => {
      const isOuter = Math.abs(frac) > 0.29;
      const rootX = a.centerX + frac * fw * 0.72;
      const tipX = a.centerX + frac * fw * (isOuter ? 1.18 : 1.02);
      const midX = (rootX + tipX) * 0.5 + Math.sign(frac || 1) * fw * 0.025;
      const tipY = isOuter
        ? a.browY + fh * 0.08
        : a.browY - Math.max(2, foreheadH * (0.08 + ((idx % 3) * 0.045)));

      locks.push({
        p0x: rootX,
        p0y: a.crownY + foreheadH * 0.12,
        p1x: midX,
        p1y: a.hairlineY + foreheadH * 0.52,
        p2x: tipX,
        p2y: tipY,
        widthStart: fw * (isOuter ? 0.068 : 0.046),
        widthMid: fw * (isOuter ? 0.078 : 0.044),
        widthEnd: fw * (isOuter ? 0.024 : 0.018),
        opacity: isOuter ? 0.9 : 0.76 + (idx % 2) * 0.08,
        phase: idx * 2.15 + 0.7,
        shadeMul: isOuter ? 0.9 : 0.96 + ((idx % 3) - 1) * 0.05,
      });
    });

    // Soft side temple framing locks so the bangs connect naturally to side hair
    for (const side of [-1, 1] as const) {
      const cheekX = side < 0 ? a.leftCheekX : a.rightCheekX;
      locks.push({
        p0x: a.centerX + side * fw * 0.36,
        p0y: a.crownY + foreheadH * 0.22,
        p1x: cheekX + side * fw * 0.03,
        p1y: a.browY + fh * 0.08,
        p2x: cheekX + side * fw * 0.02,
        p2y: a.cheekY + fh * 0.14,
        widthStart: fw * 0.07,
        widthMid: fw * 0.095,
        widthEnd: fw * 0.032,
        opacity: 0.9,
        phase: side < 0 ? 3.3 : 4.9,
        shadeMul: 0.87,
      });
    }
  } else if (styleId === "side_part_layers") {
    // 7:3 side-part sweep: diagonal sweep from right-of-center across forehead to left temple + layered jaw framing
    const partX = a.centerX + fw * 0.19;
    const sweepLayers = [
      { endX: a.leftTempleX - fw * 0.04, endY: a.browY + fh * 0.06, midX: a.centerX - fw * 0.16, midY: a.hairlineY + foreheadH * 0.55, ws: 0.07, wm: 0.1, we: 0.028, op: 0.93, shade: 0.98 },
      { endX: a.leftCheekX - fw * 0.04, endY: a.cheekY + fh * 0.12, midX: a.centerX - fw * 0.28, midY: a.hairlineY + foreheadH * 0.72, ws: 0.085, wm: 0.125, we: 0.04, op: 0.95, shade: 0.9 },
      { endX: a.leftJawX - fw * 0.05, endY: a.jawY + fh * 0.08, midX: a.leftCheekX - fw * 0.05, midY: a.cheekY + fh * 0.02, ws: 0.08, wm: 0.115, we: 0.048, op: 0.92, shade: 0.84 },
      { endX: a.centerX - fw * 0.26, endY: a.browY - foreheadH * 0.04, midX: a.centerX - fw * 0.02, midY: a.hairlineY + foreheadH * 0.36, ws: 0.045, wm: 0.06, we: 0.016, op: 0.78, shade: 1.06 },
    ];
    sweepLayers.forEach((l, idx) => {
      locks.push({
        p0x: partX - idx * fw * 0.02,
        p0y: a.crownY + foreheadH * 0.12,
        p1x: l.midX,
        p1y: l.midY,
        p2x: l.endX,
        p2y: l.endY,
        widthStart: fw * l.ws,
        widthMid: fw * l.wm,
        widthEnd: fw * l.we,
        opacity: l.op,
        phase: idx * 1.9 + 0.5,
        shadeMul: l.shade,
      });
    });

    // Shorter tucked right side-layer balancing the 7:3 part
    locks.push(
      {
        p0x: partX + fw * 0.04,
        p0y: a.crownY + foreheadH * 0.14,
        p1x: a.rightTempleX + fw * 0.05,
        p1y: a.hairlineY + foreheadH * 0.65,
        p2x: a.rightCheekX + fw * 0.06,
        p2y: a.cheekY + fh * 0.16,
        widthStart: fw * 0.075,
        widthMid: fw * 0.105,
        widthEnd: fw * 0.036,
        opacity: 0.92,
        phase: 5.1,
        shadeMul: 0.92,
      },
      {
        p0x: partX + fw * 0.12,
        p0y: a.crownY + foreheadH * 0.2,
        p1x: a.rightCheekX + fw * 0.08,
        p1y: a.cheekY,
        p2x: a.rightJawX + fw * 0.06,
        p2y: a.jawY + fh * 0.06,
        widthStart: fw * 0.07,
        widthMid: fw * 0.095,
        widthEnd: fw * 0.042,
        opacity: 0.9,
        phase: 6.2,
        shadeMul: 0.85,
      }
    );
  } else if (styleId === "sleek_bob") {
    // Sleek chin-length inward-curving bob hugging both cheeks and jawline crisply
    for (const side of [-1, 1] as const) {
      const templeX = side < 0 ? a.leftTempleX : a.rightTempleX;
      const cheekX = side < 0 ? a.leftCheekX : a.rightCheekX;
      const jawX = side < 0 ? a.leftJawX : a.rightJawX;

      locks.push(
        {
          p0x: a.centerX + side * fw * 0.05,
          p0y: a.crownY + foreheadH * 0.05,
          p1x: templeX + side * fw * 0.08,
          p1y: a.browY + fh * 0.06,
          p2x: jawX + side * fw * 0.03,
          p2y: a.chinY + fh * 0.04,
          widthStart: fw * 0.095,
          widthMid: fw * 0.145,
          widthEnd: fw * 0.085,
          opacity: 0.96,
          phase: side < 0 ? 1.1 : 2.9,
          shadeMul: 0.92,
        },
        {
          p0x: a.centerX + side * fw * 0.14,
          p0y: a.crownY + foreheadH * 0.14,
          p1x: cheekX + side * fw * 0.14,
          p1y: a.cheekY + fh * 0.06,
          p2x: jawX + side * fw * 0.11,
          p2y: a.chinY + fh * 0.09,
          widthStart: fw * 0.09,
          widthMid: fw * 0.15,
          widthEnd: fw * 0.09,
          opacity: 0.95,
          phase: side < 0 ? 3.7 : 5.4,
          shadeMul: 0.85,
        },
        // Subtle inward jaw-tucking tip highlight lock
        {
          p0x: templeX + side * fw * 0.01,
          p0y: a.hairlineY + foreheadH * 0.4,
          p1x: cheekX + side * fw * 0.04,
          p1y: a.cheekY + fh * 0.12,
          p2x: jawX - side * fw * 0.02,
          p2y: a.chinY - fh * 0.01,
          widthStart: fw * 0.048,
          widthMid: fw * 0.065,
          widthEnd: fw * 0.026,
          opacity: 0.82,
          phase: side < 0 ? 6.1 : 7.3,
          shadeMul: 1.05,
        }
      );
    }
  }

  return locks;
}

const LEFT_EYE_GUARD = [
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
];
const RIGHT_EYE_GUARD = [
  263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,
];

function buildEyeGuardMask(
  width: number,
  height: number,
  landmarks: Array<[number, number, number]> | null
): Uint8Array | null {
  if (!landmarks || landmarks.length < 468) return null;
  const mask = new Uint8Array(width * height);
  const leftPoly: Array<[number, number]> = LEFT_EYE_GUARD.map((i) => [
    landmarks[i][0],
    landmarks[i][1],
  ]);
  const rightPoly: Array<[number, number]> = RIGHT_EYE_GUARD.map((i) => [
    landmarks[i][0],
    landmarks[i][1],
  ]);
  fillPolygonMask(mask, width, height, leftPoly, 1);
  fillPolygonMask(mask, width, height, rightPoly, 1);
  return mask;
}

/**
 * Deterministic per-pixel virtual hair color tinting + anatomically anchored hairstyle cut try-on.
 * - Preserves forehead skin strictly when `styleId === "original"` (hair dye never bleeds onto forehead!).
 * - Automatically matches the user's real sampled hair color when trying cuts without dye.
 * - Zero `Math.random()` calls (100% reproducible).
 */
export function applyVirtualHairstyleToRgba(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  landmarks: Array<[number, number, number]> | null,
  box: FaceLandmarksBox,
  options: VirtualHairstyleOptions,
  context?: {
    hairMask?: Uint8Array;
    foreheadMask?: Uint8Array;
    skinMask?: Uint8Array;
    faceHullMask?: Uint8Array;
    foreheadHairline?: ForeheadHairlineBoundary | null;
    hairMetrics?: HairMetrics | null;
  }
): Uint8ClampedArray {
  if (!hasActiveVirtualHairstyle(options)) {
    return sourceRgba;
  }

  const out = new Uint8ClampedArray(sourceRgba);
  const total = width * height;
  const hairMask = context?.hairMask;
  const foreheadMask = context?.foreheadMask;
  const skinMask = context?.skinMask;
  const faceHullMask = context?.faceHullMask;

  const measuredHair: HairMetrics =
    context?.hairMetrics?.detected
      ? context.hairMetrics
      : analyzeNaturalHairColor({
          rgba: sourceRgba,
          width,
          height,
          hairMask,
          foreheadMask,
          skinMask,
          faceHullMask,
        });
  const naturalHairRgb = measuredHair.rgb;
  const [natL, natA, natB] = measuredHair.lab;
  const naturalHighlightL = measuredHair.highlightL ?? Math.min(72, natL + 14);

  const hasDye = Boolean(options.colorHex && options.colorHex.trim().length >= 4);
  const dyeRgb: [number, number, number] | null = hasDye
    ? hexToRgb(options.colorHex!)
    : null;
  const dyeLab: [number, number, number] | null = dyeRgb ? rgbToLab(dyeRgb) : null;
  const colorStrength = clamp(options.colorStrength ?? 0.62, 0.15, 0.95);

  // ---------------------------------------------------------------------------
  // 1. Physically Grounded CIELAB Hair Color Mapping (Zero Color Shift, Zero Fake Lighting)
  //    Preserves 100% of the photo's real shadow depth and environmental reflections.
  // ---------------------------------------------------------------------------
  if (dyeLab && hairMask && hairMask.length === total) {
    const [tgtL, tgtA, tgtB] = dyeLab;
    const highlightThreshold = Math.max(natL + 10, naturalHighlightL - 4);

    for (let i = 0; i < total; i++) {
      if (!hairMask[i]) continue;
      // Hard anatomical separation: NEVER dye verified forehead or facial skin!
      if (foreheadMask && foreheadMask[i]) continue;
      if (skinMask && skinMask[i]) continue;
      if (faceHullMask && faceHullMask[i]) continue;

      const o = i * 4;
      const [srcL, srcA, srcB] = rgbToLab([out[o], out[o + 1], out[o + 2]]);
      // Skip blown-out background pixels accidentally touching hair edges
      if (srcL > 84) continue;

      // Protect deep natural roots & shadows from unnatural flat lifting
      const shadowProtect = clamp((srcL - 3) / 14, 0.22, 1);
      // Naturally desaturate dye on genuine environmental specular highlights (no painted sheen!)
      const highlightChromaAtten =
        1 - clamp((srcL - highlightThreshold) / 28, 0, 0.72);

      // Shift lightness relative to the user's real measured hair core while keeping local shading intact
      const deltaL = (tgtL - natL) * 0.74 * colorStrength * shadowProtect;
      const mappedL = clamp(srcL + deltaL, 2.5, 93);

      // Direct CIELAB chromaticity transfer prevents RGB-space orange/magenta hue drift
      const chromaMix = clamp(
        colorStrength * 0.88 * highlightChromaAtten * (0.45 + 0.55 * shadowProtect),
        0,
        0.92
      );
      const mappedA = srcA * (1 - chromaMix) + tgtA * chromaMix;
      const mappedB = srcB * (1 - chromaMix) + tgtB * chromaMix;

      const [nr, ng, nb] = labToRgb([mappedL, mappedA, mappedB]);
      out[o] = clampByte(nr);
      out[o + 1] = clampByte(ng);
      out[o + 2] = clampByte(nb);
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Anatomically Anchored Multi-Strand Hairstyle Cut Rendering
  //    Inherits true natural hair color & real photo ambient contrast (no fake white highlight stripe)
  // ---------------------------------------------------------------------------
  if (options.styleId !== "original") {
    const anchors = resolveFacialHairAnchors(
      width,
      height,
      landmarks,
      box,
      context?.foreheadHairline ?? null
    );
    const locks = buildLocksForStyle(options.styleId, anchors);
    const styleOpacity = clamp(options.styleOpacity ?? 0.92, 0.35, 1);
    const eyeGuard = buildEyeGuardMask(width, height, landmarks);

    // Compute strand base color in CIELAB so dyed strands match the real hair dye with zero shift
    const strandBaseRgb: [number, number, number] = dyeLab
      ? labToRgb([
          clamp(natL + (dyeLab[0] - natL) * 0.74 * colorStrength, 4, 90),
          natA * (1 - colorStrength * 0.82) + dyeLab[1] * (colorStrength * 0.82),
          natB * (1 - colorStrength * 0.82) + dyeLab[2] * (colorStrength * 0.82),
        ])
      : naturalHairRgb;

    const baseLinR = srgbChannelToLinear(strandBaseRgb[0]);
    const baseLinG = srgbChannelToLinear(strandBaseRgb[1]);
    const baseLinB = srgbChannelToLinear(strandBaseRgb[2]);
    const realContrastSpan = clamp((naturalHighlightL - natL) / 28, 0.12, 0.75);

    // Accumulate coverage & weighted linear hair color so overlapping locks blend smoothly
    const alphaBuf = new Float32Array(total);
    const shadowBuf = new Float32Array(total);
    const colR = new Float32Array(total);
    const colG = new Float32Array(total);
    const colB = new Float32Array(total);

    const SAMPLES = 28;
    const shadowDy = Math.max(2, anchors.faceH * 0.022);

    for (const lock of locks) {
      for (let s = 0; s <= SAMPLES; s++) {
        const t = s / SAMPLES;
        const omt = 1 - t;
        // Quadratic Bezier point & tangent
        const cx = omt * omt * lock.p0x + 2 * omt * t * lock.p1x + t * t * lock.p2x;
        const cy = omt * omt * lock.p0y + 2 * omt * t * lock.p1y + t * t * lock.p2y;

        const tx = 2 * omt * (lock.p1x - lock.p0x) + 2 * t * (lock.p2x - lock.p1x);
        const ty = 2 * omt * (lock.p1y - lock.p0y) + 2 * t * (lock.p2y - lock.p1y);
        const tLen = Math.max(0.001, Math.hypot(tx, ty));
        const nx = -ty / tLen;
        const ny = tx / tLen;

        // Smooth root-to-mid-to-tip width taper
        const halfW =
          t < 0.5
            ? lock.widthStart + (lock.widthMid - lock.widthStart) * (t * 2)
            : lock.widthMid + (lock.widthEnd - lock.widthMid) * ((t - 0.5) * 2);
        const radius = Math.max(1.5, halfW);

        // Root softness & fine tapered tip opacity (ambient-matched subtle sheen, zero fake halo)
        const tipFade = t > 0.72 ? clamp((1 - t) / 0.28, 0.08, 1) : 1;
        const rootFade = t < 0.08 ? clamp(t / 0.08, 0.35, 1) : 1;
        const microSheen = Math.exp(-Math.pow((t - 0.34) / 0.22, 2)) * 0.016 * realContrastSpan;

        const minX = Math.max(0, Math.floor(cx - radius - 2));
        const maxX = Math.min(width - 1, Math.ceil(cx + radius + 2));
        const minY = Math.max(0, Math.floor(cy - radius - 2));
        const maxY = Math.min(height - 1, Math.ceil(cy + radius + shadowDy + 2));

        for (let y = minY; y <= maxY; y++) {
          const row = y * width;
          for (let x = minX; x <= maxX; x++) {
            const pIdx = row + x;
            if (eyeGuard && eyeGuard[pIdx]) continue;

            const dx = x - cx;
            const dy = y - cy;

            // Project onto local normal/tangent so strand texture runs strictly along the lock
            const normalCoord = dx * nx + dy * ny;
            const tangentCoord = dx * (tx / tLen) + dy * (ty / tLen);

            // Subtle contact shadow cast slightly below the lock onto forehead/skin
            const sdx = x - cx;
            const sdy = y - (cy + shadowDy);
            const sDist = Math.hypot(sdx, sdy);
            if (sDist < radius * 1.15) {
              const sFall = (1 - sDist / (radius * 1.15)) * 0.22 * tipFade * lock.opacity;
              if (sFall > shadowBuf[pIdx]) shadowBuf[pIdx] = sFall;
            }

            const dist = Math.hypot(normalCoord, tangentCoord * 0.82);
            if (dist >= radius) continue;

            const u = normalCoord / radius; // [-1..1] across lock width
            const edgeSoft = clamp((1 - Math.abs(dist / radius)) * 2.1, 0, 1);

            // Deterministic micro-strand grooves across the hair lock (zero Math.random!)
            const fineStrand =
              0.5 +
              0.32 * Math.sin(u * 13.5 + lock.phase + t * 2.4) +
              0.18 * Math.cos(u * 25.0 - lock.phase * 1.3);

            // Wispy bangs intentionally let skin breathe in micro-gaps near the tips
            const gapCarve =
              options.styleId === "wispy_bangs" && t > 0.52
                ? clamp((fineStrand - 0.14) / 0.86, 0, 1)
                : 0.72 + 0.28 * fineStrand;

            const cov = clamp(
              edgeSoft * tipFade * rootFade * lock.opacity * styleOpacity * gapCarve,
              0,
              0.96
            );

            if (cov > alphaBuf[pIdx]) {
              const strandTone = lock.shadeMul * (0.84 + 0.26 * fineStrand);
              const specAdd = microSheen * (0.45 + 0.55 * fineStrand) * (1 - u * u * 0.65);
              alphaBuf[pIdx] = cov;
              colR[pIdx] = baseLinR * strandTone + specAdd;
              colG[pIdx] = baseLinG * strandTone + specAdd;
              colB[pIdx] = baseLinB * strandTone + specAdd;
            }
          }
        }
      }
    }

    // Composite contact shadow + multi-strand hair buffer cleanly onto portrait RGBA
    for (let i = 0; i < total; i++) {
      const aHair = alphaBuf[i];
      const aShadow = shadowBuf[i];
      if (aHair <= 0.004 && aShadow <= 0.004) continue;

      const o = i * 4;
      let sr = srgbChannelToLinear(out[o]);
      let sg = srgbChannelToLinear(out[o + 1]);
      let sb = srgbChannelToLinear(out[o + 2]);

      if (aShadow > 0.004 && aHair < 0.85) {
        const darkMul = 1 - aShadow * (1 - aHair);
        sr *= darkMul;
        sg *= darkMul;
        sb *= darkMul;
      }

      if (aHair > 0.004) {
        sr = sr * (1 - aHair) + colR[i] * aHair;
        sg = sg * (1 - aHair) + colG[i] * aHair;
        sb = sb * (1 - aHair) + colB[i] * aHair;
      }

      out[o] = clampByte(linearChannelToSrgb(sr));
      out[o + 1] = clampByte(linearChannelToSrgb(sg));
      out[o + 2] = clampByte(linearChannelToSrgb(sb));
    }
  }

  return out;
}
