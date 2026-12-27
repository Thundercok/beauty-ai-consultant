import { labToRgb, rgbToHex } from "./bradfordCat";
import { rebuildReportFromLab } from "./shadeStability";
import type { BrightnessEstimateDiagnostics, ConsultationReport } from "./types";

export interface SkinShade {
  id: string;
  /** Position 1 (fairest) to 9 (deepest). */
  position: number;
  lab: [number, number, number];
  hex: string;
}

const SHADE_COUNT = 9;
const L_FAIR = 86;
const L_DEEP = 30;

/** 9 swatches from fair to deep, evenly spaced in L*, with natural skin hue and chroma. */
export const SKIN_SHADES: readonly SkinShade[] = Array.from({ length: SHADE_COUNT }, (_, i) => {
  const t = i / (SHADE_COUNT - 1);
  const lab: [number, number, number] = [
    L_FAIR + (L_DEEP - L_FAIR) * t,
    Number((8 + 6 * t).toFixed(1)),
    Number((14 + 8 * t).toFixed(1)),
  ];
  return { id: `skin-${i + 1}`, position: i + 1, lab, hex: rgbToHex(labToRgb(lab)) };
});

/** A pick is taken as right within 2 sigma = 6 L*. */
export const PICKED_BRIGHTNESS_SIGMA_L = 3;
/** Offset of the exposure model: a wrong brightness scales (L + 16), a* and b* together. */
const EXPOSURE_OFFSET = 16;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function scaleLab(lab: [number, number, number], k: number): [number, number, number] {
  return [clamp((lab[0] + EXPOSURE_OFFSET) * k - EXPOSURE_OFFSET, 3, 98), lab[1] * k, lab[2] * k];
}

function pickedBrightness(
  existing: BrightnessEstimateDiagnostics | undefined
): BrightnessEstimateDiagnostics {
  return {
    exposureGain: 1,
    logExposureGain: 0,
    scleraLuma: null,
    scleraPixelCount: 0,
    scleraWeight: 0,
    backgroundLuma: null,
    backgroundCellCount: 0,
    backgroundWeight: 0,
    ...existing,
    brightnessUncertaintyL: PICKED_BRIGHTNESS_SIGMA_L,
    exposureGainClamped: false,
    exposureGainClampSide: null,
    unrecoveredLogGain: 0,
    uncertaintyLevel: "low",
    showWhitePaperRetakeTip: false,
    retakeTipVi: null,
    brightnessFromUser: true,
  };
}

/**
 * Replace the photo's brightness guess with the shade the user picked. A wrong brightness is a
 * wrong exposure, so skin and lip Lab scale together. Unknown id: the report comes back as is.
 */
export function applySkinShadePick(report: ConsultationReport, id: string): ConsultationReport {
  const shade = SKIN_SHADES.find((s) => s.id === id);
  if (!shade) return report;
  const sm = report.skinMetrics;
  const k = (shade.lab[0] + EXPOSURE_OFFSET) / (sm.L_star + EXPOSURE_OFFSET);
  const skin = scaleLab([sm.L_star, sm.a_star, sm.b_star], k);
  const lip = scaleLab(report.lipMetrics.lipBaseLab, k);
  const whiteBalance = {
    ...report.whiteBalance,
    brightness: pickedBrightness(report.whiteBalance.brightness),
  };
  const out = rebuildReportFromLab(report, skin, lip, whiteBalance);
  const depth = out.season.skinDepthRange;
  if (depth && out.whiteBalance.brightness) {
    out.whiteBalance.brightness.skinDepthRange = depth;
  }
  return out;
}
