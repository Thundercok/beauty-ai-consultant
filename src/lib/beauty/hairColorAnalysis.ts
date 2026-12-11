import { labToRgb, rgbToHex, rgbToLab } from "./bradfordCat";
import type {
  ConsultationReport,
  HairColorFamily,
  HairMetrics,
  SeasonClassification,
} from "./types";

export type { HairColorFamily };
export type DetectedHairColor = HairMetrics;

export interface HairColorHarmonyAssessment {
  status: "harmonious" | "clashing";
  noteVi: string;
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1))));
  return sorted[idx];
}

function trimmedMedian(values: number[], trimLow = 0.12, trimHigh = 0.2): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const start = Math.floor(sorted.length * trimLow);
  const end = Math.max(start + 1, sorted.length - Math.floor(sorted.length * trimHigh));
  const core = sorted.slice(start, end);
  const mid = Math.floor(core.length / 2);
  return core.length % 2 === 0 ? (core[mid - 1] + core[mid]) / 2 : core[mid];
}

function isLikelySkinRgb(r: number, g: number, b: number): boolean {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return r > 85 && g > 55 && r > g && cr >= 133 && cr <= 173 && cb >= 78 && cb <= 128;
}

export function classifyHairLab(lab: [number, number, number]): {
  family: HairColorFamily;
  labelVi: string;
  warmth: "warm" | "cool" | "neutral";
} {
  const [L, a, b] = lab;
  const chroma = Math.hypot(a, b);

  // Jet black & natural dark Asian hair (low lightness, low-to-moderate chroma)
  if (L <= 24 && chroma < 14) {
    return { family: "natural_black", labelVi: "Đen tự nhiên", warmth: "neutral" };
  }
  if (L <= 33 && chroma < 16) {
    return {
      family: "dark_espresso",
      labelVi: "Đen nâu trầm",
      warmth: b > 10 ? "warm" : "neutral",
    };
  }
  // Bleached / bright blonde
  if (L >= 60 && b >= 14) {
    return { family: "blonde_bleached", labelVi: "Vàng tẩy sáng", warmth: "warm" };
  }
  // Copper / bright orange-brown
  if (a >= 11 && b >= 14 && L > 27) {
    return { family: "copper_orange", labelVi: "Nâu cam đồng", warmth: "warm" };
  }
  // Burgundy / wine / plum red
  if (a >= 13 && b < 12 && L > 23) {
    return { family: "burgundy_red", labelVi: "Đỏ rượu trầm", warmth: "cool" };
  }
  // Cool ash / smoky grey-brown
  if (b <= 7.5 && L > 26) {
    return { family: "cool_ash_brown", labelVi: "Nâu khói lạnh", warmth: "cool" };
  }
  // Warm chestnut / golden brown
  if (b >= 15 && L > 33) {
    return { family: "warm_chestnut", labelVi: "Nâu hạt dẻ ấm", warmth: "warm" };
  }
  return { family: "chocolate_brown", labelVi: "Nâu sô-cô-la", warmth: "neutral" };
}

export interface NaturalHairAnalysisInput {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  hairMask?: Uint8Array;
  foreheadMask?: Uint8Array;
  skinMask?: Uint8Array;
  faceHullMask?: Uint8Array;
}

/**
 * Deterministic natural hair color analyzer used by both `portraitPipeline` and `virtualHairstyle`.
 * - Strictly excludes forehead skin, face hull, skinMask, skin-like RGB, and bright background glare.
 * - Rejects top specular glare pixels so warm lamp reflections on dark black hair never cause
 *   false warm-brown/orange color shifts.
 */
export function analyzeNaturalHairColor(input: NaturalHairAnalysisInput): HairMetrics {
  const { rgba, width, height, hairMask, foreheadMask, skinMask, faceHullMask } = input;
  const total = width * height;
  const samples: Array<[number, number, number]> = [];

  if (hairMask && hairMask.length === total) {
    for (let i = 0; i < total; i += 2) {
      if (!hairMask[i]) continue;
      if (foreheadMask && foreheadMask[i]) continue;
      if (skinMask && skinMask[i]) continue;
      if (faceHullMask && faceHullMask[i]) continue;

      const o = i * 4;
      if (rgba[o + 3] === 0) continue;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      if (isLikelySkinRgb(r, g, b)) continue;

      const lab = rgbToLab([r, g, b]);
      // Exclude blown-out walls / light fixtures bleeding near the hair boundary
      if (lab[0] > 78) continue;
      samples.push(lab);
    }
  }

  if (samples.length < 18 && faceHullMask && faceHullMask.length === total) {
    // Fallback: sample dark non-skin hair curtains closely flanking the face hull
    let minFaceX = width;
    let maxFaceX = 0;
    let minFaceY = height;
    let maxFaceY = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        if (faceHullMask[y * width + x]) {
          if (x < minFaceX) minFaceX = x;
          if (x > maxFaceX) maxFaceX = x;
          if (y < minFaceY) minFaceY = y;
          if (y > maxFaceY) maxFaceY = y;
        }
      }
    }

    if (maxFaceX > minFaceX && maxFaceY > minFaceY) {
      const fw = maxFaceX - minFaceX;
      const bandW = Math.max(8, Math.round(fw * 0.24));
      const y0 = Math.max(0, Math.floor(minFaceY - (maxFaceY - minFaceY) * 0.14));
      const y1 = Math.min(height - 1, Math.ceil(maxFaceY));

      for (let y = y0; y <= y1; y += 2) {
        for (
          let x = Math.max(0, minFaceX - bandW);
          x <= Math.min(width - 1, maxFaceX + bandW);
          x += 2
        ) {
          const inLeftBand = x < minFaceX;
          const inRightBand = x > maxFaceX;
          const inCrownBand = y < minFaceY && x >= minFaceX && x <= maxFaceX;
          if (!inLeftBand && !inRightBand && !inCrownBand) continue;
          const idx = y * width + x;
          if (
            faceHullMask[idx] ||
            (foreheadMask && foreheadMask[idx]) ||
            (skinMask && skinMask[idx])
          ) {
            continue;
          }

          const o = idx * 4;
          if (rgba[o + 3] === 0) continue;
          const r = rgba[o];
          const g = rgba[o + 1];
          const b = rgba[o + 2];
          if (isLikelySkinRgb(r, g, b)) continue;
          const lab = rgbToLab([r, g, b]);
          if (lab[0] > 58) continue;
          samples.push(lab);
        }
      }
    }
  }

  if (samples.length < 10) {
    const fallbackLab: [number, number, number] = [18, 1.2, 2.6];
    const fallbackRgb = labToRgb(fallbackLab);
    return {
      family: "natural_black",
      labelVi: "Đen tự nhiên",
      hex: rgbToHex(fallbackRgb),
      rgb: fallbackRgb,
      lab: fallbackLab,
      warmth: "neutral",
      highlightL: 28,
      sampleCount: samples.length,
      detected: false,
    };
  }

  // Sort samples by lightness so we reject high-glare specular spikes cleanly
  const sortedByL = [...samples].sort((p, q) => p[0] - q[0]);
  const allLs = sortedByL.map((s) => s[0]);
  const highlightL = Number(percentileSorted(allLs, 0.85).toFixed(2));

  // If genuine dark hair core (L* <= 35) accounts for >= 35% of hair pixels, anchor chromaticity
  // to the non-glare lower core so warm lamp sheen never shifts black hair toward orange-brown.
  const darkCore = sortedByL.filter((s) => s[0] <= 35);
  const coreSamples =
    darkCore.length >= Math.max(12, Math.floor(sortedByL.length * 0.35))
      ? darkCore
      : sortedByL.slice(
          Math.floor(sortedByL.length * 0.08),
          Math.max(1, Math.ceil(sortedByL.length * 0.82))
        );

  const medLab: [number, number, number] = [
    Number(trimmedMedian(coreSamples.map((s) => s[0]), 0.12, 0.2).toFixed(2)),
    Number(trimmedMedian(coreSamples.map((s) => s[1]), 0.15, 0.15).toFixed(2)),
    Number(trimmedMedian(coreSamples.map((s) => s[2]), 0.15, 0.15).toFixed(2)),
  ];
  const rgb = labToRgb(medLab);
  const classified = classifyHairLab(medLab);

  return {
    ...classified,
    hex: rgbToHex(rgb),
    rgb,
    lab: medLab,
    highlightL,
    sampleCount: samples.length,
    detected: true,
  };
}

/**
 * Deterministic real hair color measurement directly from the user's white-balanced portrait.
 */
export function detectHairColorFromReport(report: ConsultationReport): DetectedHairColor {
  return analyzeNaturalHairColor({
    rgba: report.correctedRgba,
    width: report.width,
    height: report.height,
    hairMask: report.hairMask,
    foreheadMask: report.foreheadMask,
    skinMask: report.skinMask,
    faceHullMask: report.faceHullMask,
  });
}

/**
 * Assess whether the user's ACTUAL detected hair color clashes with their measured skin undertone.
 * Natural black / dark espresso / chocolate brown are recognized as harmonious natural bases
 * (never hallucinated as clashing bleached/orange hair).
 */
export function assessHairColorHarmony(
  detected: DetectedHairColor,
  season: SeasonClassification
): HairColorHarmonyAssessment {
  const undertone = season.undertone;

  if (
    (detected.family === "copper_orange" || detected.family === "blonde_bleached") &&
    (undertone === "Cool (Pink/Blue)" || undertone === "Neutral")
  ) {
    return {
      status: "clashing",
      noteVi: "Ánh vàng cam sáng trên tóc đang kéo nền da tối và kém đều màu.",
    };
  }

  if (detected.family === "warm_chestnut" && undertone === "Cool (Pink/Blue)") {
    return {
      status: "clashing",
      noteVi: "Sắc nâu ấm sát mặt đang chọi với nền da thiên lạnh.",
    };
  }

  if (
    (detected.family === "cool_ash_brown" || detected.family === "burgundy_red") &&
    undertone === "Warm (Golden)"
  ) {
    return {
      status: "clashing",
      noteVi: "Ánh khói/đỏ lạnh trên tóc dễ làm nền da ấm trông xám mệt.",
    };
  }

  return {
    status: "harmonious",
    noteVi: "Màu tóc hiện tại đang ăn khớp tự nhiên với nền da.",
  };
}
