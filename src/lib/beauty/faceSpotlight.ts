import type { FaceGuideZoneId, Point2D } from "./faceGuideMap";
import type { FaceLandmarksBox, FaceShapeName, ForeheadHairlineBoundary } from "./types";

export type SpotlightZoneId =
  | "eyes"
  | "undereye"
  | "nose"
  | "cheek_jaw"
  | "lips"
  | "skin_cheek"
  | "hair_frame";

export interface SpotlightEllipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotateDeg?: number;
}

export interface SpotlightRegionGeometry {
  zone: SpotlightZoneId;
  /** Mapped FaceGuideZoneId used when the user flips from issue highlight to makeup fix blueprint. */
  guideZone: FaceGuideZoneId;
  /** One or two anatomical highlight shapes anchored directly to MediaPipe 468 landmarks. */
  ellipses: SpotlightEllipse[];
  /** Primary interactive pin location in image pixel space. */
  pin: Point2D;
}

export interface FaceSpotlightMap {
  width: number;
  height: number;
  hasNeuralLandmarks: boolean;
  /** Optional separated hairline curve in pixel space for clean hair-arch editorial annotations. */
  hairlineCurve?: Array<[number, number]>;
  regions: Record<SpotlightZoneId, SpotlightRegionGeometry>;
}

export interface FaceViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  viewBox: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pt(lm: Array<[number, number, number]>, idx: number): Point2D {
  return { x: lm[idx][0], y: lm[idx][1] };
}

function mid(a: Point2D, b: Point2D): Point2D {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes an exact pixel-locked viewport transform that centers the user's entire face
 * (forehead through chin) inside any container size without cutting off lips/chin or wasting
 * headroom on background ceilings. Produces identical coordinate mapping for both <canvas>
 * and SVG overlays (`viewBox`).
 */
export function computeSmartFaceViewport(params: {
  imgW: number;
  imgH: number;
  frameW: number;
  frameH: number;
  neuralLandmarks: Array<[number, number, number]> | null;
  box: FaceLandmarksBox;
}): FaceViewportTransform | null {
  const { imgW, imgH, frameW, frameH, neuralLandmarks: lm, box } = params;
  if (imgW <= 0 || imgH <= 0 || frameW <= 0 || frameH <= 0) {
    return null;
  }

  let faceCx: number;
  let faceCy: number;
  let faceW: number;
  let faceH: number;

  if (lm && lm.length >= 468) {
    const leftCheek = pt(lm, 234);
    const rightCheek = pt(lm, 454);
    const forehead = pt(lm, 10);
    const chin = pt(lm, 152);
    faceW = Math.max(24, dist(leftCheek, rightCheek));
    faceH = Math.max(30, dist(forehead, chin));
    faceCx = (leftCheek.x + rightCheek.x) / 2;
    // Upward nudge (6% of faceH) preserves forehead & hairline crown while keeping lips & chin safely framed
    faceCy = (forehead.y + chin.y) / 2 - faceH * 0.06;
  } else {
    faceCx = box.centerX * imgW;
    faceCy = box.centerY * imgH;
    faceW = Math.max(36, box.faceWidth * imgW);
    faceH = Math.max(44, box.faceHeight * imgH);
  }

  // Minimum scale fills container edge-to-edge (no bars)
  const coverScale = Math.max(frameW / imgW, frameH / imgH);
  // Gentle smart framing when face is small in a wide webcam room, never cropping forehead/hairline or chin
  const fitFaceScale = Math.min(frameH / (faceH * 1.64), frameW / (faceW * 1.75));
  const scale = clamp(fitFaceScale, coverScale, coverScale * 1.65);

  const renderedW = imgW * scale;
  const renderedH = imgH * scale;
  const offsetX = clamp(frameW * 0.5 - faceCx * scale, frameW - renderedW, 0);
  const offsetY = clamp(frameH * 0.5 - faceCy * scale, frameH - renderedH, 0);

  const vbX = -offsetX / scale;
  const vbY = -offsetY / scale;
  const vbW = frameW / scale;
  const vbH = frameH / scale;

  return {
    scale,
    offsetX,
    offsetY,
    viewBox: `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`,
  };
}

/**
 * Computes anatomically accurate spotlight cutout & highlight ring coordinates in image pixel space
 * directly from the 468-point MediaPipe Face Mesh (with clean fallback-box scaling when neural
 * landmarks are unavailable).
 */
export function buildFaceSpotlightMap(params: {
  width: number;
  height: number;
  neuralLandmarks: Array<[number, number, number]> | null;
  box: FaceLandmarksBox;
  faceShape: FaceShapeName;
  foreheadHairline?: ForeheadHairlineBoundary | null;
}): FaceSpotlightMap {
  const { width, height, neuralLandmarks: lm, box, faceShape, foreheadHairline = null } = params;
  const hasNeural = Boolean(lm && lm.length >= 468);

  let faceW: number;
  let faceH: number;
  let cx: number;

  let foreheadTop: Point2D;
  let leftTemple: Point2D;
  let rightTemple: Point2D;
  let leftCheekOuter: Point2D;
  let rightCheekOuter: Point2D;
  let leftCheekMid: Point2D;
  let rightCheekMid: Point2D;
  let leftJaw: Point2D;
  let rightJaw: Point2D;
  let chin: Point2D;

  let leftEyeOuter: Point2D;
  let leftEyeInner: Point2D;
  let leftEyeTop: Point2D;
  let leftEyeBottom: Point2D;
  let rightEyeOuter: Point2D;
  let rightEyeInner: Point2D;
  let rightEyeTop: Point2D;
  let rightEyeBottom: Point2D;

  let noseBridgeTop: Point2D;
  let noseTip: Point2D;
  let noseLeftAlar: Point2D;
  let noseRightAlar: Point2D;

  let lipLeft: Point2D;
  let lipRight: Point2D;
  let lipTop: Point2D;
  let lipBottom: Point2D;

  if (hasNeural && lm) {
    leftCheekOuter = pt(lm, 234);
    rightCheekOuter = pt(lm, 454);
    foreheadTop = pt(lm, 10);
    chin = pt(lm, 152);
    faceW = Math.max(24, dist(leftCheekOuter, rightCheekOuter));
    faceH = Math.max(30, dist(foreheadTop, chin));
    cx = (leftCheekOuter.x + rightCheekOuter.x) / 2;

    leftTemple = pt(lm, 54);
    rightTemple = pt(lm, 284);
    leftCheekMid = pt(lm, 50);
    rightCheekMid = pt(lm, 280);
    leftJaw = pt(lm, 172);
    rightJaw = pt(lm, 397);

    leftEyeOuter = pt(lm, 33);
    leftEyeInner = pt(lm, 133);
    leftEyeTop = pt(lm, 159);
    leftEyeBottom = pt(lm, 145);

    rightEyeInner = pt(lm, 362);
    rightEyeOuter = pt(lm, 263);
    rightEyeTop = pt(lm, 386);
    rightEyeBottom = pt(lm, 374);

    noseBridgeTop = pt(lm, 6);
    noseTip = pt(lm, 1);
    noseLeftAlar = pt(lm, 48);
    noseRightAlar = pt(lm, 278);

    lipLeft = pt(lm, 61);
    lipRight = pt(lm, 291);
    lipTop = pt(lm, 0);
    lipBottom = pt(lm, 17);
  } else {
    cx = box.centerX * width;
    const cy = box.centerY * height;
    faceW = Math.max(36, box.faceWidth * width);
    faceH = Math.max(44, box.faceHeight * height);
    const rx = faceW / 2;
    const ry = faceH / 2;

    foreheadTop = { x: cx, y: cy - ry * 0.88 };
    chin = { x: cx, y: cy + ry * 0.92 };
    leftCheekOuter = { x: cx - rx * 0.94, y: cy + ry * 0.04 };
    rightCheekOuter = { x: cx + rx * 0.94, y: cy + ry * 0.04 };
    leftTemple = { x: cx - rx * 0.78, y: cy - ry * 0.56 };
    rightTemple = { x: cx + rx * 0.78, y: cy - ry * 0.56 };
    leftCheekMid = { x: cx - rx * 0.52, y: cy + ry * 0.14 };
    rightCheekMid = { x: cx + rx * 0.52, y: cy + ry * 0.14 };
    leftJaw = { x: cx - rx * 0.68, y: cy + ry * 0.56 };
    rightJaw = { x: cx + rx * 0.68, y: cy + ry * 0.56 };

    const eyeY = cy - ry * 0.14;
    leftEyeOuter = { x: cx - rx * 0.56, y: eyeY };
    leftEyeInner = { x: cx - rx * 0.2, y: eyeY };
    leftEyeTop = { x: cx - rx * 0.38, y: eyeY - ry * 0.07 };
    leftEyeBottom = { x: cx - rx * 0.38, y: eyeY + ry * 0.06 };

    rightEyeInner = { x: cx + rx * 0.2, y: eyeY };
    rightEyeOuter = { x: cx + rx * 0.56, y: eyeY };
    rightEyeTop = { x: cx + rx * 0.38, y: eyeY - ry * 0.07 };
    rightEyeBottom = { x: cx + rx * 0.38, y: eyeY + ry * 0.06 };

    noseBridgeTop = { x: cx, y: eyeY };
    noseTip = { x: cx, y: cy + ry * 0.17 };
    noseLeftAlar = { x: cx - rx * 0.17, y: cy + ry * 0.19 };
    noseRightAlar = { x: cx + rx * 0.17, y: cy + ry * 0.19 };

    const lipY = box.lipCenterY * height;
    const lipHalfW = Math.max(10, (box.lipWidth * width) / 2);
    const lipHalfH = Math.max(5, ry * 0.11);
    lipLeft = { x: cx - lipHalfW, y: lipY };
    lipRight = { x: cx + lipHalfW, y: lipY };
    lipTop = { x: cx, y: lipY - lipHalfH };
    lipBottom = { x: cx, y: lipY + lipHalfH };
  }

  // 1. Eyes (upper eyelid & outer canthus)
  const leftEyeCenter = mid(leftEyeOuter, leftEyeInner);
  const rightEyeCenter = mid(rightEyeOuter, rightEyeInner);
  const leftEyeW = Math.max(10, dist(leftEyeOuter, leftEyeInner));
  const rightEyeW = Math.max(10, dist(rightEyeOuter, rightEyeInner));
  const leftEyeH = Math.max(6, dist(leftEyeTop, leftEyeBottom));
  const rightEyeH = Math.max(6, dist(rightEyeTop, rightEyeBottom));

  const eyesRegion: SpotlightRegionGeometry = {
    zone: "eyes",
    guideZone: "eyes",
    ellipses: [
      {
        cx: leftEyeCenter.x,
        cy: leftEyeCenter.y - leftEyeH * 0.25,
        rx: leftEyeW * 0.72,
        ry: Math.max(leftEyeH * 1.15, leftEyeW * 0.42),
      },
      {
        cx: rightEyeCenter.x,
        cy: rightEyeCenter.y - rightEyeH * 0.25,
        rx: rightEyeW * 0.72,
        ry: Math.max(rightEyeH * 1.15, rightEyeW * 0.42),
      },
    ],
    pin: {
      x: rightEyeOuter.x + rightEyeW * 0.15,
      y: rightEyeTop.y - leftEyeH * 0.4,
    },
  };

  // 2. Under-eye tear trough
  const underEyeOffsetY = faceW * 0.052;
  const undereyeRegion: SpotlightRegionGeometry = {
    zone: "undereye",
    guideZone: "eyes",
    ellipses: [
      {
        cx: leftEyeBottom.x,
        cy: leftEyeBottom.y + underEyeOffsetY,
        rx: leftEyeW * 0.62,
        ry: Math.max(faceW * 0.055, leftEyeH * 0.85),
        rotateDeg: 8,
      },
      {
        cx: rightEyeBottom.x,
        cy: rightEyeBottom.y + underEyeOffsetY,
        rx: rightEyeW * 0.62,
        ry: Math.max(faceW * 0.055, rightEyeH * 0.85),
        rotateDeg: -8,
      },
    ],
    pin: {
      x: leftEyeBottom.x,
      y: leftEyeBottom.y + underEyeOffsetY,
    },
  };

  // 3. Nose bridge & alar wings
  const noseCenter = mid(noseBridgeTop, noseTip);
  const alarWidth = Math.max(faceW * 0.2, dist(noseLeftAlar, noseRightAlar));
  const noseHeight = Math.max(faceH * 0.24, dist(noseBridgeTop, noseTip));
  const noseRegion: SpotlightRegionGeometry = {
    zone: "nose",
    guideZone: "nose",
    ellipses: [
      {
        cx: noseCenter.x,
        cy: noseCenter.y + noseHeight * 0.04,
        rx: alarWidth * 0.68,
        ry: noseHeight * 0.72,
      },
    ],
    pin: {
      x: noseCenter.x,
      y: noseTip.y - noseHeight * 0.16,
    },
  };

  // 4. Cheek & Jawline fullness / face-shape anchor
  const leftCheekJawAnchor =
    faceShape === "Square"
      ? mid(leftCheekMid, leftJaw)
      : faceShape === "Heart"
        ? mid(leftTemple, leftCheekOuter)
        : mid(leftCheekMid, leftCheekOuter);
  const rightCheekJawAnchor =
    faceShape === "Square"
      ? mid(rightCheekMid, rightJaw)
      : faceShape === "Heart"
        ? mid(rightTemple, rightCheekOuter)
        : mid(rightCheekMid, rightCheekOuter);

  const cheekJawRegion: SpotlightRegionGeometry = {
    zone: "cheek_jaw",
    guideZone: "cheek_jaw",
    ellipses: [
      {
        cx: leftCheekJawAnchor.x,
        cy: leftCheekJawAnchor.y,
        rx: faceW * 0.18,
        ry: faceH * 0.15,
        rotateDeg: -16,
      },
      {
        cx: rightCheekJawAnchor.x,
        cy: rightCheekJawAnchor.y,
        rx: faceW * 0.18,
        ry: faceH * 0.15,
        rotateDeg: 16,
      },
    ],
    pin: {
      x: leftCheekJawAnchor.x,
      y: leftCheekJawAnchor.y,
    },
  };

  // 5. Lips & lip border
  const lipCenter = mid(lipLeft, lipRight);
  const lipW = Math.max(14, dist(lipLeft, lipRight));
  const lipH = Math.max(8, dist(lipTop, lipBottom));
  const lipsRegion: SpotlightRegionGeometry = {
    zone: "lips",
    guideZone: "lips",
    ellipses: [
      {
        cx: lipCenter.x,
        cy: (lipTop.y + lipBottom.y) / 2,
        rx: lipW * 0.66,
        ry: Math.max(lipH * 0.92, lipW * 0.28),
      },
    ],
    pin: {
      x: lipRight.x + faceW * 0.04,
      y: lipCenter.y,
    },
  };

  // 6. Skin tone / cheek surface / lighting cast
  const skinCheekRegion: SpotlightRegionGeometry = {
    zone: "skin_cheek",
    guideZone: "cheek_jaw",
    ellipses: [
      {
        cx: leftCheekMid.x,
        cy: leftCheekMid.y,
        rx: faceW * 0.2,
        ry: faceH * 0.13,
      },
      {
        cx: rightCheekMid.x,
        cy: rightCheekMid.y,
        rx: faceW * 0.2,
        ry: faceH * 0.13,
      },
    ],
    pin: {
      x: rightCheekMid.x,
      y: rightCheekMid.y,
    },
  };

  // 7. Hair & face-framing zone: hugs the actual hair curtain right outside the temple-to-cheek
  // silhouette (strictly clear of bare forehead skin, and never drifting out into background walls)
  const hairRx = faceW * 0.062;
  const hairRy = faceH * 0.21;
  const foreheadLeftX = foreheadHairline?.foreheadTopCurve[0]?.[0] ?? leftTemple.x;
  const foreheadRightX =
    foreheadHairline?.foreheadTopCurve[foreheadHairline.foreheadTopCurve.length - 1]?.[0] ??
    rightTemple.x;
  const leftHairCx = clamp(
    Math.min(leftCheekOuter.x - faceW * 0.032, foreheadLeftX - hairRx * 0.65),
    hairRx,
    width - hairRx
  );
  const rightHairCx = clamp(
    Math.max(rightCheekOuter.x + faceW * 0.032, foreheadRightX + hairRx * 0.65),
    hairRx,
    width - hairRx
  );
  const hairlineAnchorY = foreheadHairline
    ? Math.min(foreheadHairline.hairlineY, leftTemple.y)
    : leftTemple.y;
  const leftHairCy = clamp(hairlineAnchorY * 0.42 + leftJaw.y * 0.58, height * 0.16, height * 0.8);
  const rightHairCy = clamp(hairlineAnchorY * 0.42 + rightJaw.y * 0.58, height * 0.16, height * 0.8);
  const hairFrameRegion: SpotlightRegionGeometry = {
    zone: "hair_frame",
    guideZone: "hair",
    ellipses: [
      {
        cx: leftHairCx,
        cy: leftHairCy,
        rx: hairRx,
        ry: hairRy,
        rotateDeg: 6,
      },
      {
        cx: rightHairCx,
        cy: rightHairCy,
        rx: hairRx,
        ry: hairRy,
        rotateDeg: -6,
      },
    ],
    pin: {
      x: leftHairCx,
      y: leftHairCy - hairRy * 0.45,
    },
  };

  return {
    width,
    height,
    hasNeuralLandmarks: hasNeural,
    hairlineCurve: foreheadHairline?.hairlineCurve,
    regions: {
      eyes: eyesRegion,
      undereye: undereyeRegion,
      nose: noseRegion,
      cheek_jaw: cheekJawRegion,
      lips: lipsRegion,
      skin_cheek: skinCheekRegion,
      hair_frame: hairFrameRegion,
    },
  };
}
