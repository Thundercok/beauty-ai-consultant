import type { Point2D } from "./faceGuideMap";
import type { SpotlightZoneId } from "./faceSpotlight";
import type { FaceLandmarksBox, FaceShapeName, ForeheadHairlineBoundary } from "./types";

export interface WireframeSegment {
  d: string;
  length: number;
  role: "primary" | "secondary" | "strut";
  closed?: boolean;
}

export interface WireframeFacet {
  points: string;
  opacity: number;
}

export interface WireframeNode {
  x: number;
  y: number;
  primary: boolean;
}

export interface AnatomyZoneHighlight {
  zone: SpotlightZoneId;
  paths: WireframeSegment[];
  facets: WireframeFacet[];
  nodes: WireframeNode[];
  anchor: Point2D;
  labelVi: string;
  preferredSide: "left" | "right";
}

export interface FaceAnatomyWireframe {
  width: number;
  height: number;
  hasNeuralLandmarks: boolean;
  midline: WireframeSegment;
  basePolylines: WireframeSegment[];
  baseNodes: WireframeNode[];
  hairlineCurve: Array<[number, number]>;
  zoneHighlights: Record<SpotlightZoneId, AnatomyZoneHighlight>;
  faceBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    centerX: number;
    centerY: number;
  };
}

export interface EditorialCalloutLayout {
  index: number;
  zone: SpotlightZoneId;
  code: string;
  labelVi: string;
  side: "left" | "right";
  anchor: Point2D;
  elbow: Point2D;
  end: Point2D;
  leaderD: string;
  leaderLength: number;
  textAnchor: "start" | "end";
  labelX: number;
  labelY: number;
}

export const SPOTLIGHT_ZONE_SHORT_LABELS: Record<SpotlightZoneId, string> = {
  eyes: "Vùng mắt",
  undereye: "Quầng thâm",
  nose: "Sống mũi",
  cheek_jaw: "Gò má · hàm",
  lips: "Dáng môi",
  skin_cheek: "Nền da",
  hair_frame: "Khung tóc",
};

function clamp(v: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2;
  return Math.max(min, Math.min(max, v));
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function ptLength(pts: Point2D[], closed = false): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += dist(pts[i - 1], pts[i]);
  }
  if (closed && pts.length > 2) {
    len += dist(pts[pts.length - 1], pts[0]);
  }
  return len;
}

function toPolylinePath(pts: Point2D[], closed = false): WireframeSegment {
  if (pts.length === 0) return { d: "", length: 0, role: "primary", closed };
  const parts = pts.map(
    (p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
  );
  if (closed && pts.length > 2) {
    parts.push("Z");
  }
  return {
    d: parts.join(" "),
    length: Math.max(1, ptLength(pts, closed)),
    role: "primary",
    closed,
  };
}

function seg(
  pts: Point2D[],
  role: WireframeSegment["role"] = "primary",
  closed = false
): WireframeSegment {
  const base = toPolylinePath(pts, closed);
  return { ...base, role };
}

function facet(pts: Point2D[], opacity = 0.08): WireframeFacet {
  return {
    points: pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "),
    opacity,
  };
}

function getPt(lm: Array<[number, number, number]>, idx: number): Point2D {
  const safeIdx = Math.max(0, Math.min(lm.length - 1, idx));
  return { x: lm[safeIdx][0], y: lm[safeIdx][1] };
}

function ptsFrom(lm: Array<[number, number, number]>, indices: readonly number[]): Point2D[] {
  return indices.map((i) => getPt(lm, i));
}

/** Canonical MediaPipe 468 anatomical landmark contours & bone ridges. */
const MP_INDICES = {
  oval: [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
    148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  ],
  midline: [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 2, 164, 0, 13, 14, 17, 18, 200, 199, 175, 152],
  leftEye: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  rightEye: [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
  leftEyeUpper: [33, 246, 161, 160, 159, 158, 157, 173, 133],
  rightEyeUpper: [362, 398, 384, 385, 386, 387, 388, 466, 263],
  leftBrowUpper: [70, 63, 105, 66, 107],
  leftBrowLower: [46, 53, 52, 65, 55],
  rightBrowUpper: [300, 293, 334, 296, 336],
  rightBrowLower: [276, 283, 282, 295, 285],
  leftOrbitalUpper: [113, 225, 224, 223, 222, 221, 190],
  rightOrbitalUpper: [342, 445, 444, 443, 442, 441, 414],
  leftTearTroughInner: [133, 155, 154, 153, 145, 144, 163, 7, 33],
  leftTearTroughOuter: [128, 233, 232, 231, 230, 229, 228, 31],
  leftInfraorbitalRim: [128, 121, 120, 119, 118, 117, 111],
  rightTearTroughInner: [362, 382, 381, 380, 374, 373, 390, 249, 263],
  rightTearTroughOuter: [357, 453, 452, 451, 450, 449, 448, 261],
  rightInfraorbitalRim: [357, 350, 349, 348, 347, 346, 340],
  noseBridge: [168, 6, 197, 195, 5, 4, 1],
  noseLeftWall: [168, 193, 122, 188, 114, 217, 198, 209, 49, 48],
  noseRightWall: [168, 417, 351, 412, 343, 437, 420, 429, 279, 278],
  noseAlarBase: [48, 115, 220, 45, 4, 275, 440, 344, 278],
  noseSubBase: [98, 97, 2, 326, 327],
  lipOuter: [
    61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146,
  ],
  lipInner: [
    78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95,
  ],
  lipLine: [61, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 291],
  foreheadMidArc: [54, 104, 69, 108, 151, 337, 299, 333, 284],
  foreheadLowerArc: [127, 70, 63, 105, 66, 107, 9, 336, 296, 334, 293, 300, 356],
  leftZygoma: [234, 127, 116, 117, 118, 119, 100, 126],
  rightZygoma: [454, 356, 345, 346, 347, 348, 329, 355],
  leftCheekPlane: [117, 118, 119, 100, 209, 205, 187, 123],
  rightCheekPlane: [346, 347, 348, 329, 429, 425, 411, 352],
  leftJawArc: [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152],
  rightJawArc: [454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152],
  leftMandibleInner: [123, 147, 187, 212, 214, 192, 138, 172],
  rightMandibleInner: [352, 376, 411, 432, 434, 416, 367, 397],
  chinContour: [172, 135, 169, 170, 140, 171, 175, 396, 369, 395, 394, 364, 397],
  leftBaseNodeIds: [33, 133, 70, 107, 117, 50, 234, 172, 48, 61],
  rightBaseNodeIds: [263, 362, 300, 336, 346, 280, 454, 397, 278, 291],
  centerBaseNodeIds: [10, 151, 9, 168, 6, 4, 1, 2, 0, 17, 152],
} as const;

function buildFallbackSyntheticLandmarks(
  width: number,
  height: number,
  box: FaceLandmarksBox
): {
  pts: Record<string, Point2D>;
  hairlineCurve: Array<[number, number]>;
} {
  const cx = box.centerX * width;
  const cy = box.centerY * height;
  const fw = Math.max(48, box.faceWidth * width);
  const fh = Math.max(60, box.faceHeight * height);
  const rx = fw * 0.5;
  const ry = fh * 0.5;
  const eyeY = cy - ry * 0.14;
  const lipY = box.lipCenterY * height;
  const lipHalfW = Math.max(12, (box.lipWidth * width) * 0.5);
  const lipHalfH = Math.max(6, ry * 0.105);

  const p = {
    foreheadTop: { x: cx, y: cy - ry * 0.88 },
    foreheadMid: { x: cx, y: cy - ry * 0.58 },
    glabella: { x: cx, y: cy - ry * 0.3 },
    nasion: { x: cx, y: eyeY - ry * 0.02 },
    noseTip: { x: cx, y: cy + ry * 0.17 },
    subnasale: { x: cx, y: cy + ry * 0.25 },
    lipTop: { x: cx, y: lipY - lipHalfH },
    lipMid: { x: cx, y: lipY },
    lipBottom: { x: cx, y: lipY + lipHalfH },
    chin: { x: cx, y: cy + ry * 0.92 },
    lTemple: { x: cx - rx * 0.78, y: cy - ry * 0.56 },
    rTemple: { x: cx + rx * 0.78, y: cy - ry * 0.56 },
    lForehead: { x: cx - rx * 0.45, y: cy - ry * 0.8 },
    rForehead: { x: cx + rx * 0.45, y: cy - ry * 0.8 },
    lCheekOut: { x: cx - rx * 0.94, y: cy + ry * 0.02 },
    rCheekOut: { x: cx + rx * 0.94, y: cy + ry * 0.02 },
    lCheekMid: { x: cx - rx * 0.54, y: cy + ry * 0.14 },
    rCheekMid: { x: cx + rx * 0.54, y: cy + ry * 0.14 },
    lJaw: { x: cx - rx * 0.68, y: cy + ry * 0.56 },
    rJaw: { x: cx + rx * 0.68, y: cy + ry * 0.56 },
    lBrowOut: { x: cx - rx * 0.64, y: eyeY - ry * 0.16 },
    lBrowPeak: { x: cx - rx * 0.42, y: eyeY - ry * 0.22 },
    lBrowIn: { x: cx - rx * 0.16, y: eyeY - ry * 0.16 },
    rBrowOut: { x: cx + rx * 0.64, y: eyeY - ry * 0.16 },
    rBrowPeak: { x: cx + rx * 0.42, y: eyeY - ry * 0.22 },
    rBrowIn: { x: cx + rx * 0.16, y: eyeY - ry * 0.16 },
    lEyeOut: { x: cx - rx * 0.58, y: eyeY },
    lEyeTop: { x: cx - rx * 0.39, y: eyeY - ry * 0.07 },
    lEyeIn: { x: cx - rx * 0.2, y: eyeY },
    lEyeBot: { x: cx - rx * 0.39, y: eyeY + ry * 0.065 },
    rEyeIn: { x: cx + rx * 0.2, y: eyeY },
    rEyeTop: { x: cx + rx * 0.39, y: eyeY - ry * 0.07 },
    rEyeOut: { x: cx + rx * 0.58, y: eyeY },
    rEyeBot: { x: cx + rx * 0.39, y: eyeY + ry * 0.065 },
    lTearIn: { x: cx - rx * 0.21, y: eyeY + ry * 0.11 },
    lTearMid: { x: cx - rx * 0.4, y: eyeY + ry * 0.155 },
    lTearOut: { x: cx - rx * 0.6, y: eyeY + ry * 0.115 },
    rTearIn: { x: cx + rx * 0.21, y: eyeY + ry * 0.11 },
    rTearMid: { x: cx + rx * 0.4, y: eyeY + ry * 0.155 },
    rTearOut: { x: cx + rx * 0.6, y: eyeY + ry * 0.115 },
    lNoseAlar: { x: cx - rx * 0.18, y: cy + ry * 0.2 },
    rNoseAlar: { x: cx + rx * 0.18, y: cy + ry * 0.2 },
    lipLeft: { x: cx - lipHalfW, y: lipY },
    lipRight: { x: cx + lipHalfW, y: lipY },
  };

  const hairlineCurve: Array<[number, number]> = [
    [p.lTemple.x, p.lTemple.y + ry * 0.02],
    [p.lForehead.x, p.lForehead.y],
    [p.foreheadTop.x, p.foreheadTop.y],
    [p.rForehead.x, p.rForehead.y],
    [p.rTemple.x, p.rTemple.y + ry * 0.02],
  ];

  return { pts: p, hairlineCurve };
}

/**
 * Builds an editorial, ultra-fine anatomical facial wireframe from canonical MediaPipe 468
 * landmarks (or a clean geometric bone cage fallback when neural landmarks are unavailable).
 * Pure function with zero DOM dependencies so it is deterministic and unit-testable.
 */
export function buildFaceAnatomyWireframe(params: {
  width: number;
  height: number;
  neuralLandmarks: Array<[number, number, number]> | null;
  box: FaceLandmarksBox;
  faceShape: FaceShapeName;
  foreheadHairline?: ForeheadHairlineBoundary | null;
}): FaceAnatomyWireframe {
  const { width, height, neuralLandmarks: lm, box, faceShape, foreheadHairline = null } = params;
  const hasNeural = Boolean(lm && lm.length >= 468);

  if (hasNeural && lm) {
    const oval = ptsFrom(lm, MP_INDICES.oval);
    const minX = Math.min(...oval.map((p) => p.x));
    const maxX = Math.max(...oval.map((p) => p.x));
    const minY = Math.min(...oval.map((p) => p.y));
    const maxY = Math.max(...oval.map((p) => p.y));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    const midline = seg(ptsFrom(lm, MP_INDICES.midline), "strut");

    // Curated architectural full-face anatomical base wireframe (clean, legible, zero spaghetti)
    const basePolylines: WireframeSegment[] = [
      seg(oval, "primary", true),
      seg(ptsFrom(lm, MP_INDICES.foreheadMidArc), "strut"),
      seg(ptsFrom(lm, MP_INDICES.foreheadLowerArc), "strut"),
      seg(ptsFrom(lm, MP_INDICES.leftBrowUpper), "secondary"),
      seg(ptsFrom(lm, MP_INDICES.rightBrowUpper), "secondary"),
      seg(ptsFrom(lm, MP_INDICES.leftEye), "primary", true),
      seg(ptsFrom(lm, MP_INDICES.rightEye), "primary", true),
      seg(ptsFrom(lm, MP_INDICES.leftTearTroughOuter), "strut"),
      seg(ptsFrom(lm, MP_INDICES.rightTearTroughOuter), "strut"),
      seg(ptsFrom(lm, MP_INDICES.noseBridge), "primary"),
      seg(ptsFrom(lm, MP_INDICES.noseLeftWall), "strut"),
      seg(ptsFrom(lm, MP_INDICES.noseRightWall), "strut"),
      seg(ptsFrom(lm, MP_INDICES.noseAlarBase), "secondary"),
      seg(ptsFrom(lm, MP_INDICES.leftZygoma), "strut"),
      seg(ptsFrom(lm, MP_INDICES.rightZygoma), "strut"),
      seg(ptsFrom(lm, MP_INDICES.leftMandibleInner), "strut"),
      seg(ptsFrom(lm, MP_INDICES.rightMandibleInner), "strut"),
      seg(ptsFrom(lm, MP_INDICES.chinContour), "strut"),
      seg(ptsFrom(lm, MP_INDICES.lipOuter), "primary", true),
      seg(ptsFrom(lm, MP_INDICES.lipLine), "secondary"),
      // Subtle geometric diagonal triangulation struts linking key bone anchors
      seg([getPt(lm, 10), getPt(lm, 69), getPt(lm, 105), getPt(lm, 127)], "strut"),
      seg([getPt(lm, 10), getPt(lm, 299), getPt(lm, 334), getPt(lm, 356)], "strut"),
      seg([getPt(lm, 151), getPt(lm, 107), getPt(lm, 168), getPt(lm, 336), getPt(lm, 151)], "strut"),
      seg([getPt(lm, 127), getPt(lm, 117), getPt(lm, 50), getPt(lm, 205), getPt(lm, 172)], "strut"),
      seg([getPt(lm, 356), getPt(lm, 346), getPt(lm, 280), getPt(lm, 425), getPt(lm, 397)], "strut"),
      seg([getPt(lm, 119), getPt(lm, 126), getPt(lm, 209), getPt(lm, 61)], "strut"),
      seg([getPt(lm, 348), getPt(lm, 355), getPt(lm, 429), getPt(lm, 291)], "strut"),
      seg([getPt(lm, 61), getPt(lm, 172), getPt(lm, 17), getPt(lm, 397), getPt(lm, 291)], "strut"),
      seg([getPt(lm, 48), getPt(lm, 50), getPt(lm, 234)], "strut"),
      seg([getPt(lm, 278), getPt(lm, 280), getPt(lm, 454)], "strut"),
    ];

    const baseNodes: WireframeNode[] = [
      ...MP_INDICES.leftBaseNodeIds.map((id) => ({ ...getPt(lm, id), primary: false })),
      ...MP_INDICES.rightBaseNodeIds.map((id) => ({ ...getPt(lm, id), primary: false })),
      ...MP_INDICES.centerBaseNodeIds.map((id) => ({ ...getPt(lm, id), primary: true })),
    ];

    const hairlineCurve: Array<[number, number]> =
      foreheadHairline?.hairlineCurve && foreheadHairline.hairlineCurve.length >= 3
        ? foreheadHairline.hairlineCurve.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
        : ptsFrom(lm, [127, 54, 103, 67, 109, 10, 338, 297, 332, 284, 356]).map((p) => [p.x, p.y]);

    // 7 distinct anatomical wireframe highlights
    const leftEyeOuter = getPt(lm, 33);
    const rightEyeOuter = getPt(lm, 263);

    const eyesHighlight: AnatomyZoneHighlight = {
      zone: "eyes",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.eyes,
      preferredSide: "right",
      anchor: getPt(lm, 263),
      facets: [
        facet(ptsFrom(lm, [33, 246, 161, 160, 159, 158, 157, 173, 133, 190, 221, 222, 223, 224, 225, 113]), 0.1),
        facet(ptsFrom(lm, [362, 398, 384, 385, 386, 387, 388, 466, 263, 342, 445, 444, 443, 442, 441, 414]), 0.1),
      ],
      paths: [
        seg(ptsFrom(lm, MP_INDICES.leftEye), "primary", true),
        seg(ptsFrom(lm, MP_INDICES.rightEye), "primary", true),
        seg(ptsFrom(lm, MP_INDICES.leftOrbitalUpper), "secondary"),
        seg(ptsFrom(lm, MP_INDICES.rightOrbitalUpper), "secondary"),
        seg(ptsFrom(lm, MP_INDICES.leftBrowUpper), "secondary"),
        seg(ptsFrom(lm, MP_INDICES.rightBrowUpper), "secondary"),
        seg([getPt(lm, 33), getPt(lm, 113), getPt(lm, 70)], "strut"),
        seg([getPt(lm, 133), getPt(lm, 190), getPt(lm, 107)], "strut"),
        seg([getPt(lm, 263), getPt(lm, 342), getPt(lm, 300)], "strut"),
        seg([getPt(lm, 362), getPt(lm, 414), getPt(lm, 336)], "strut"),
        seg([getPt(lm, 159), getPt(lm, 223), getPt(lm, 105)], "strut"),
        seg([getPt(lm, 386), getPt(lm, 443), getPt(lm, 334)], "strut"),
      ],
      nodes: [
        { ...leftEyeOuter, primary: true },
        { ...getPt(lm, 133), primary: true },
        { ...getPt(lm, 159), primary: true },
        { ...getPt(lm, 70), primary: false },
        { ...getPt(lm, 105), primary: false },
        { ...getPt(lm, 107), primary: false },
        { ...rightEyeOuter, primary: true },
        { ...getPt(lm, 362), primary: true },
        { ...getPt(lm, 386), primary: true },
        { ...getPt(lm, 300), primary: false },
        { ...getPt(lm, 334), primary: false },
        { ...getPt(lm, 336), primary: false },
      ],
    };

    const undereyeHighlight: AnatomyZoneHighlight = {
      zone: "undereye",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.undereye,
      preferredSide: "right",
      anchor: getPt(lm, 346),
      facets: [
        facet(ptsFrom(lm, [133, 155, 154, 153, 145, 144, 163, 7, 33, 31, 228, 229, 230, 231, 232, 233, 128]), 0.14),
        facet(ptsFrom(lm, [362, 382, 381, 380, 374, 373, 390, 249, 263, 261, 448, 449, 450, 451, 452, 453, 357]), 0.14),
      ],
      paths: [
        seg(ptsFrom(lm, MP_INDICES.leftTearTroughInner), "primary"),
        seg(ptsFrom(lm, MP_INDICES.leftTearTroughOuter), "primary"),
        seg(ptsFrom(lm, MP_INDICES.leftInfraorbitalRim), "secondary"),
        seg(ptsFrom(lm, MP_INDICES.rightTearTroughInner), "primary"),
        seg(ptsFrom(lm, MP_INDICES.rightTearTroughOuter), "primary"),
        seg(ptsFrom(lm, MP_INDICES.rightInfraorbitalRim), "secondary"),
        // Cross-hatch anatomical depth struts connecting lower lid to tear trough & orbital rim
        seg([getPt(lm, 133), getPt(lm, 128)], "strut"),
        seg([getPt(lm, 153), getPt(lm, 231), getPt(lm, 120)], "strut"),
        seg([getPt(lm, 145), getPt(lm, 230), getPt(lm, 119)], "strut"),
        seg([getPt(lm, 144), getPt(lm, 229), getPt(lm, 118)], "strut"),
        seg([getPt(lm, 33), getPt(lm, 31), getPt(lm, 111)], "strut"),
        seg([getPt(lm, 362), getPt(lm, 357)], "strut"),
        seg([getPt(lm, 380), getPt(lm, 451), getPt(lm, 349)], "strut"),
        seg([getPt(lm, 374), getPt(lm, 450), getPt(lm, 348)], "strut"),
        seg([getPt(lm, 373), getPt(lm, 449), getPt(lm, 347)], "strut"),
        seg([getPt(lm, 263), getPt(lm, 261), getPt(lm, 340)], "strut"),
      ],
      nodes: [
        { ...getPt(lm, 133), primary: true },
        { ...getPt(lm, 145), primary: false },
        { ...getPt(lm, 230), primary: true },
        { ...getPt(lm, 119), primary: true },
        { ...getPt(lm, 31), primary: false },
        { ...getPt(lm, 362), primary: true },
        { ...getPt(lm, 374), primary: false },
        { ...getPt(lm, 450), primary: true },
        { ...getPt(lm, 348), primary: true },
        { ...getPt(lm, 261), primary: false },
      ],
    };

    const noseHighlight: AnatomyZoneHighlight = {
      zone: "nose",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.nose,
      preferredSide: "right",
      anchor: getPt(lm, 278),
      facets: [
        facet(ptsFrom(lm, [168, 193, 122, 188, 114, 49, 48, 98, 2, 326, 278, 279, 343, 412, 351, 417]), 0.12),
      ],
      paths: [
        seg(ptsFrom(lm, MP_INDICES.noseBridge), "primary"),
        seg(ptsFrom(lm, MP_INDICES.noseLeftWall), "primary"),
        seg(ptsFrom(lm, MP_INDICES.noseRightWall), "primary"),
        seg(ptsFrom(lm, MP_INDICES.noseAlarBase), "primary"),
        seg(ptsFrom(lm, MP_INDICES.noseSubBase), "secondary"),
        seg([getPt(lm, 6), getPt(lm, 122)], "strut"),
        seg([getPt(lm, 6), getPt(lm, 351)], "strut"),
        seg([getPt(lm, 197), getPt(lm, 114)], "strut"),
        seg([getPt(lm, 197), getPt(lm, 343)], "strut"),
        seg([getPt(lm, 195), getPt(lm, 198)], "strut"),
        seg([getPt(lm, 195), getPt(lm, 420)], "strut"),
        seg([getPt(lm, 4), getPt(lm, 49)], "strut"),
        seg([getPt(lm, 4), getPt(lm, 279)], "strut"),
      ],
      nodes: [
        { ...getPt(lm, 168), primary: true },
        { ...getPt(lm, 6), primary: false },
        { ...getPt(lm, 195), primary: false },
        { ...getPt(lm, 4), primary: true },
        { ...getPt(lm, 1), primary: true },
        { ...getPt(lm, 48), primary: true },
        { ...getPt(lm, 278), primary: true },
        { ...getPt(lm, 2), primary: false },
      ],
    };

    const jawPrimary = faceShape === "Square" || faceShape === "Round" || faceShape === "Oval";
    const cheekJawHighlight: AnatomyZoneHighlight = {
      zone: "cheek_jaw",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.cheek_jaw,
      preferredSide: "left",
      anchor: faceShape === "Heart" ? getPt(lm, 234) : getPt(lm, 172),
      facets: [
        facet(ptsFrom(lm, [234, 127, 117, 50, 187, 172, 132, 93]), 0.1),
        facet(ptsFrom(lm, [454, 356, 346, 280, 411, 397, 361, 323]), 0.1),
      ],
      paths: [
        seg(ptsFrom(lm, MP_INDICES.leftJawArc), jawPrimary ? "primary" : "secondary"),
        seg(ptsFrom(lm, MP_INDICES.rightJawArc), jawPrimary ? "primary" : "secondary"),
        seg(ptsFrom(lm, MP_INDICES.leftZygoma), "primary"),
        seg(ptsFrom(lm, MP_INDICES.rightZygoma), "primary"),
        seg(ptsFrom(lm, MP_INDICES.leftMandibleInner), "secondary"),
        seg(ptsFrom(lm, MP_INDICES.rightMandibleInner), "secondary"),
        seg([getPt(lm, 127), getPt(lm, 50), getPt(lm, 172)], "strut"),
        seg([getPt(lm, 234), getPt(lm, 123), getPt(lm, 214), getPt(lm, 150)], "strut"),
        seg([getPt(lm, 356), getPt(lm, 280), getPt(lm, 397)], "strut"),
        seg([getPt(lm, 454), getPt(lm, 352), getPt(lm, 434), getPt(lm, 379)], "strut"),
      ],
      nodes: [
        { ...getPt(lm, 234), primary: true },
        { ...getPt(lm, 127), primary: false },
        { ...getPt(lm, 50), primary: true },
        { ...getPt(lm, 172), primary: true },
        { ...getPt(lm, 454), primary: true },
        { ...getPt(lm, 356), primary: false },
        { ...getPt(lm, 280), primary: true },
        { ...getPt(lm, 397), primary: true },
        { ...getPt(lm, 152), primary: true },
      ],
    };

    const lipsHighlight: AnatomyZoneHighlight = {
      zone: "lips",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.lips,
      preferredSide: "right",
      anchor: getPt(lm, 291),
      facets: [
        facet(ptsFrom(lm, MP_INDICES.lipOuter), 0.14),
      ],
      paths: [
        seg(ptsFrom(lm, MP_INDICES.lipOuter), "primary", true),
        seg(ptsFrom(lm, MP_INDICES.lipInner), "secondary", true),
        seg(ptsFrom(lm, MP_INDICES.lipLine), "primary"),
        // Philtrum columns linking nose base to Cupid's bow
        seg([getPt(lm, 97), getPt(lm, 37)], "strut"),
        seg([getPt(lm, 2), getPt(lm, 0), getPt(lm, 13), getPt(lm, 14), getPt(lm, 17)], "strut"),
        seg([getPt(lm, 326), getPt(lm, 267)], "strut"),
        // Subtle vertical vermilion cross-ribs
        seg([getPt(lm, 39), getPt(lm, 81)], "strut"),
        seg([getPt(lm, 269), getPt(lm, 311)], "strut"),
        seg([getPt(lm, 181), getPt(lm, 88)], "strut"),
        seg([getPt(lm, 405), getPt(lm, 318)], "strut"),
      ],
      nodes: [
        { ...getPt(lm, 61), primary: true },
        { ...getPt(lm, 37), primary: false },
        { ...getPt(lm, 0), primary: true },
        { ...getPt(lm, 267), primary: false },
        { ...getPt(lm, 291), primary: true },
        { ...getPt(lm, 17), primary: true },
        { ...getPt(lm, 13), primary: false },
      ],
    };

    const skinCheekHighlight: AnatomyZoneHighlight = {
      zone: "skin_cheek",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.skin_cheek,
      preferredSide: "left",
      anchor: getPt(lm, 123),
      facets: [
        facet(ptsFrom(lm, MP_INDICES.leftCheekPlane), 0.12),
        facet(ptsFrom(lm, MP_INDICES.rightCheekPlane), 0.12),
      ],
      paths: [
        seg(ptsFrom(lm, MP_INDICES.leftCheekPlane), "primary", true),
        seg(ptsFrom(lm, MP_INDICES.rightCheekPlane), "primary", true),
        seg([getPt(lm, 118), getPt(lm, 50), getPt(lm, 205)], "secondary"),
        seg([getPt(lm, 123), getPt(lm, 50), getPt(lm, 100)], "strut"),
        seg([getPt(lm, 117), getPt(lm, 50), getPt(lm, 187)], "strut"),
        seg([getPt(lm, 347), getPt(lm, 280), getPt(lm, 425)], "secondary"),
        seg([getPt(lm, 352), getPt(lm, 280), getPt(lm, 329)], "strut"),
        seg([getPt(lm, 346), getPt(lm, 280), getPt(lm, 411)], "strut"),
      ],
      nodes: [
        { ...getPt(lm, 50), primary: true },
        { ...getPt(lm, 117), primary: false },
        { ...getPt(lm, 123), primary: true },
        { ...getPt(lm, 205), primary: false },
        { ...getPt(lm, 280), primary: true },
        { ...getPt(lm, 346), primary: false },
        { ...getPt(lm, 352), primary: true },
        { ...getPt(lm, 425), primary: false },
      ],
    };

    const leftHairPts: Point2D[] = [
      getPt(lm, 103),
      getPt(lm, 54),
      getPt(lm, 21),
      getPt(lm, 162),
      getPt(lm, 127),
      getPt(lm, 234),
      getPt(lm, 93),
    ];
    const rightHairPts: Point2D[] = [
      getPt(lm, 332),
      getPt(lm, 284),
      getPt(lm, 251),
      getPt(lm, 389),
      getPt(lm, 356),
      getPt(lm, 454),
      getPt(lm, 323),
    ];
    const hairlinePts: Point2D[] = hairlineCurve.map(([x, y]) => ({ x, y }));

    const hairFrameHighlight: AnatomyZoneHighlight = {
      zone: "hair_frame",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.hair_frame,
      preferredSide: "left",
      anchor: getPt(lm, 54),
      facets: [],
      paths: [
        seg(hairlinePts, "primary"),
        seg(leftHairPts, "primary"),
        seg(rightHairPts, "primary"),
        seg(ptsFrom(lm, MP_INDICES.foreheadMidArc), "strut"),
        seg([getPt(lm, 10), getPt(lm, 151), getPt(lm, 9)], "strut"),
        seg([getPt(lm, 67), getPt(lm, 69)], "strut"),
        seg([getPt(lm, 297), getPt(lm, 299)], "strut"),
        seg([getPt(lm, 54), getPt(lm, 70)], "strut"),
        seg([getPt(lm, 284), getPt(lm, 300)], "strut"),
      ],
      nodes: [
        ...(hairlinePts.length >= 3
          ? [
              { ...hairlinePts[0], primary: false },
              { ...hairlinePts[Math.floor(hairlinePts.length / 2)], primary: true },
              { ...hairlinePts[hairlinePts.length - 1], primary: false },
            ]
          : []),
        { ...getPt(lm, 54), primary: true },
        { ...getPt(lm, 284), primary: true },
        { ...getPt(lm, 127), primary: false },
        { ...getPt(lm, 356), primary: false },
        { ...getPt(lm, 151), primary: false },
      ],
    };

    return {
      width,
      height,
      hasNeuralLandmarks: true,
      midline,
      basePolylines,
      baseNodes,
      hairlineCurve,
      faceBounds: { minX, maxX, minY, maxY, centerX, centerY },
      zoneHighlights: {
        eyes: eyesHighlight,
        undereye: undereyeHighlight,
        nose: noseHighlight,
        cheek_jaw: cheekJawHighlight,
        lips: lipsHighlight,
        skin_cheek: skinCheekHighlight,
        hair_frame: hairFrameHighlight,
      },
    };
  }

  // Fallback synthetic geometric anatomical wireframe cage derived strictly from FaceLandmarksBox
  const { pts: p, hairlineCurve } = buildFallbackSyntheticLandmarks(width, height, box);
  const minX = p.lCheekOut.x;
  const maxX = p.rCheekOut.x;
  const minY = p.foreheadTop.y;
  const maxY = p.chin.y;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const ovalLoop = [
    p.foreheadTop, p.rForehead, p.rTemple, p.rCheekOut, p.rJaw, p.chin,
    p.lJaw, p.lCheekOut, p.lTemple, p.lForehead,
  ];
  const lEyeLoop = [p.lEyeOut, p.lEyeTop, p.lEyeIn, p.lEyeBot];
  const rEyeLoop = [p.rEyeIn, p.rEyeTop, p.rEyeOut, p.rEyeBot];
  const lipLoop = [p.lipLeft, p.lipTop, p.lipRight, p.lipBottom];

  const basePolylines: WireframeSegment[] = [
    seg(ovalLoop, "primary", true),
    seg([p.lTemple, p.foreheadMid, p.rTemple], "strut"),
    seg([p.lBrowOut, p.lBrowPeak, p.lBrowIn, p.glabella, p.rBrowIn, p.rBrowPeak, p.rBrowOut], "secondary"),
    seg(lEyeLoop, "primary", true),
    seg(rEyeLoop, "primary", true),
    seg([p.lTearIn, p.lTearMid, p.lTearOut], "strut"),
    seg([p.rTearIn, p.rTearMid, p.rTearOut], "strut"),
    seg([p.glabella, p.nasion, p.noseTip, p.subnasale], "primary"),
    seg([p.lNoseAlar, p.noseTip, p.rNoseAlar], "secondary"),
    seg([p.lCheekOut, p.lCheekMid, p.lNoseAlar], "strut"),
    seg([p.rCheekOut, p.rCheekMid, p.rNoseAlar], "strut"),
    seg([p.lCheekMid, p.lJaw], "strut"),
    seg([p.rCheekMid, p.rJaw], "strut"),
    seg(lipLoop, "primary", true),
    seg([p.lipLeft, p.lipMid, p.lipRight], "secondary"),
    seg([p.lipLeft, p.lJaw, p.lipBottom, p.rJaw, p.lipRight], "strut"),
  ];

  const midline = seg([p.foreheadTop, p.foreheadMid, p.glabella, p.nasion, p.noseTip, p.subnasale, p.lipTop, p.lipBottom, p.chin], "strut");
  const baseNodes: WireframeNode[] = [
    { ...p.foreheadTop, primary: true },
    { ...p.glabella, primary: true },
    { ...p.noseTip, primary: true },
    { ...p.chin, primary: true },
    { ...p.lEyeOut, primary: false },
    { ...p.rEyeOut, primary: false },
    { ...p.lCheekOut, primary: false },
    { ...p.rCheekOut, primary: false },
    { ...p.lJaw, primary: false },
    { ...p.rJaw, primary: false },
    { ...p.lipLeft, primary: false },
    { ...p.lipRight, primary: false },
  ];

  const zoneHighlights: Record<SpotlightZoneId, AnatomyZoneHighlight> = {
    eyes: {
      zone: "eyes",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.eyes,
      preferredSide: "right",
      anchor: p.rEyeOut,
      facets: [],
      paths: [
        seg(lEyeLoop, "primary", true),
        seg(rEyeLoop, "primary", true),
        seg([p.lBrowOut, p.lBrowPeak, p.lBrowIn], "secondary"),
        seg([p.rBrowIn, p.rBrowPeak, p.rBrowOut], "secondary"),
      ],
      nodes: [
        { ...p.lEyeOut, primary: true },
        { ...p.lEyeIn, primary: true },
        { ...p.rEyeIn, primary: true },
        { ...p.rEyeOut, primary: true },
      ],
    },
    undereye: {
      zone: "undereye",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.undereye,
      preferredSide: "right",
      anchor: p.rTearOut,
      facets: [
        facet([p.lEyeIn, p.lEyeBot, p.lEyeOut, p.lTearOut, p.lTearMid, p.lTearIn], 0.14),
        facet([p.rEyeIn, p.rEyeBot, p.rEyeOut, p.rTearOut, p.rTearMid, p.rTearIn], 0.14),
      ],
      paths: [
        seg([p.lEyeIn, p.lEyeBot, p.lEyeOut], "primary"),
        seg([p.lTearIn, p.lTearMid, p.lTearOut], "primary"),
        seg([p.rEyeIn, p.rEyeBot, p.rEyeOut], "primary"),
        seg([p.rTearIn, p.rTearMid, p.rTearOut], "primary"),
        seg([p.lEyeBot, p.lTearMid], "strut"),
        seg([p.rEyeBot, p.rTearMid], "strut"),
      ],
      nodes: [
        { ...p.lTearMid, primary: true },
        { ...p.rTearMid, primary: true },
        { ...p.lEyeBot, primary: false },
        { ...p.rEyeBot, primary: false },
      ],
    },
    nose: {
      zone: "nose",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.nose,
      preferredSide: "right",
      anchor: p.rNoseAlar,
      facets: [facet([p.nasion, p.rNoseAlar, p.subnasale, p.lNoseAlar], 0.12)],
      paths: [
        seg([p.glabella, p.nasion, p.noseTip, p.subnasale], "primary"),
        seg([p.nasion, p.lNoseAlar, p.noseTip, p.rNoseAlar, p.nasion], "primary"),
      ],
      nodes: [
        { ...p.nasion, primary: true },
        { ...p.noseTip, primary: true },
        { ...p.lNoseAlar, primary: true },
        { ...p.rNoseAlar, primary: true },
      ],
    },
    cheek_jaw: {
      zone: "cheek_jaw",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.cheek_jaw,
      preferredSide: "left",
      anchor: p.lJaw,
      facets: [],
      paths: [
        seg([p.lCheekOut, p.lJaw, p.chin, p.rJaw, p.rCheekOut], "primary"),
        seg([p.lCheekOut, p.lCheekMid, p.lJaw], "secondary"),
        seg([p.rCheekOut, p.rCheekMid, p.rJaw], "secondary"),
      ],
      nodes: [
        { ...p.lCheekOut, primary: true },
        { ...p.lJaw, primary: true },
        { ...p.chin, primary: true },
        { ...p.rJaw, primary: true },
        { ...p.rCheekOut, primary: true },
      ],
    },
    lips: {
      zone: "lips",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.lips,
      preferredSide: "right",
      anchor: p.lipRight,
      facets: [facet(lipLoop, 0.14)],
      paths: [
        seg(lipLoop, "primary", true),
        seg([p.lipLeft, p.lipMid, p.lipRight], "primary"),
        seg([p.subnasale, p.lipTop, p.lipBottom], "strut"),
      ],
      nodes: [
        { ...p.lipLeft, primary: true },
        { ...p.lipTop, primary: true },
        { ...p.lipRight, primary: true },
        { ...p.lipBottom, primary: true },
      ],
    },
    skin_cheek: {
      zone: "skin_cheek",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.skin_cheek,
      preferredSide: "left",
      anchor: p.lCheekMid,
      facets: [
        facet([p.lTearOut, p.lTearMid, p.lNoseAlar, p.lCheekMid, p.lCheekOut], 0.12),
        facet([p.rTearOut, p.rTearMid, p.rNoseAlar, p.rCheekMid, p.rCheekOut], 0.12),
      ],
      paths: [
        seg([p.lTearOut, p.lTearMid, p.lNoseAlar, p.lCheekMid, p.lCheekOut], "primary", true),
        seg([p.rTearOut, p.rTearMid, p.rNoseAlar, p.rCheekMid, p.rCheekOut], "primary", true),
      ],
      nodes: [
        { ...p.lCheekMid, primary: true },
        { ...p.rCheekMid, primary: true },
      ],
    },
    hair_frame: {
      zone: "hair_frame",
      labelVi: SPOTLIGHT_ZONE_SHORT_LABELS.hair_frame,
      preferredSide: "left",
      anchor: p.lTemple,
      facets: [],
      paths: [
        seg(hairlineCurve.map(([x, y]) => ({ x, y })), "primary"),
        seg([p.lTemple, p.lCheekOut, p.lJaw], "secondary"),
        seg([p.rTemple, p.rCheekOut, p.rJaw], "secondary"),
      ],
      nodes: [
        { ...p.foreheadTop, primary: true },
        { ...p.lTemple, primary: true },
        { ...p.rTemple, primary: true },
      ],
    },
  };

  return {
    width,
    height,
    hasNeuralLandmarks: false,
    midline,
    basePolylines,
    baseNodes,
    hairlineCurve,
    faceBounds: { minX, maxX, minY, maxY, centerX, centerY },
    zoneHighlights,
  };
}

/**
 * Computes crisp editorial hairline leader-line callout positions for up to 3 active spots.
 * Keeps callout indexes strictly outside central facial features, separated vertically to avoid
 * collision, and clear of the top-right floating control bar and bottom-left specimen caption.
 */
export function buildEditorialCalloutLayouts(params: {
  wireframe: FaceAnatomyWireframe;
  zones: readonly SpotlightZoneId[];
  viewBox: { x: number; y: number; w: number; h: number };
  scaleFactor: number;
}): EditorialCalloutLayout[] {
  const { wireframe, zones, viewBox: vb, scaleFactor } = params;
  const safeScale = Math.max(0.25, scaleFactor);
  const unit = 1 / safeScale;

  // Screen-locked sizing (in SVG units)
  const edgePadX = 12 * unit;
  const edgePadTop = Math.min(48 * unit, vb.h * 0.17); // clear top-right toolbar strip
  const edgePadBottom = Math.min(42 * unit, vb.h * 0.15); // clear bottom-left specimen caption
  const shelfW = Math.min(58 * unit, vb.w * 0.22);
  const minSepY = Math.min(40 * unit, vb.h * 0.16);

  const faceMidX = wireframe.faceBounds.centerX;
  const leftOuterX = vb.x + edgePadX;
  const rightOuterX = vb.x + vb.w - edgePadX;

  const drafts = zones.map((zoneId, idx) => {
    const hl = wireframe.zoneHighlights[zoneId];
    const anchor = hl.anchor;

    // Assign natural side from preference, gently balanced so 3 callouts don't crowd one side
    let side: "left" | "right" = hl.preferredSide;
    if (anchor.x < faceMidX - (wireframe.faceBounds.maxX - wireframe.faceBounds.minX) * 0.14) {
      side = "left";
    } else if (
      anchor.x >
      faceMidX + (wireframe.faceBounds.maxX - wireframe.faceBounds.minX) * 0.14
    ) {
      side = "right";
    }

    const desiredY = clamp(anchor.y, vb.y + edgePadTop, vb.y + vb.h - edgePadBottom);

    return {
      index: idx,
      zone: zoneId,
      code: `0${idx + 1}`,
      labelVi: hl.labelVi,
      side,
      anchor,
      endY: desiredY,
    };
  });

  // De-overlap callouts on the same side with guaranteed minimum vertical separation
  const separateSide = (side: "left" | "right") => {
    const group = drafts.filter((d) => d.side === side).sort((a, b) => a.endY - b.endY);
    for (let i = 1; i < group.length; i++) {
      if (group[i].endY - group[i - 1].endY < minSepY) {
        group[i].endY = group[i - 1].endY + minSepY;
      }
    }
    // Pull back upward if last item overflows bottom safe boundary
    if (group.length > 0 && group[group.length - 1].endY > vb.y + vb.h - edgePadBottom) {
      group[group.length - 1].endY = vb.y + vb.h - edgePadBottom;
      for (let i = group.length - 2; i >= 0; i--) {
        if (group[i + 1].endY - group[i].endY < minSepY) {
          group[i].endY = group[i + 1].endY - minSepY;
        }
      }
    }
    for (const d of group) {
      d.endY = clamp(d.endY, vb.y + edgePadTop, vb.y + vb.h - edgePadBottom);
    }
  };

  separateSide("left");
  separateSide("right");

  return drafts.map((d) => {
    const isLeft = d.side === "left";
    // Outer edge of the horizontal shelf sits strictly inside the frame; elbow meets the inner end.
    const endX = isLeft ? leftOuterX : rightOuterX;
    const shelfInnerX = isLeft ? leftOuterX + shelfW : rightOuterX - shelfW;
    const elbow: Point2D = {
      x: isLeft
        ? Math.min(shelfInnerX, Math.max(leftOuterX + 24 * unit, d.anchor.x - 10 * unit))
        : Math.max(shelfInnerX, Math.min(rightOuterX - 24 * unit, d.anchor.x + 10 * unit)),
      y: d.endY,
    };
    const end: Point2D = { x: endX, y: d.endY };
    const leaderPts = [d.anchor, elbow, end];
    const leader = toPolylinePath(leaderPts, false);

    return {
      index: d.index,
      zone: d.zone,
      code: d.code,
      labelVi: d.labelVi,
      side: d.side,
      anchor: d.anchor,
      elbow,
      end,
      leaderD: leader.d,
      leaderLength: leader.length,
      // Align text inward from the safe margin so Vietnamese labels never clip at portrait edges
      textAnchor: isLeft ? "start" : "end",
      labelX: end.x,
      labelY: end.y,
    };
  });
}
