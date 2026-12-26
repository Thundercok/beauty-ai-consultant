import { MODERATE_UNCERTAINTY_L } from "./analysisConfidence";
import type { AnalysisValidity } from "./analysisValidity";
import { hexToLab, labToRgb, rgbToHex } from "./bradfordCat";
import { classifyItaCategory, classifySeason } from "./faceAnalysis";
import {
  evaluateHonestMakeupAudit,
  type HonestMakeupAuditInput,
  type HonestMakeupAuditResult,
} from "./honestMakeupAudit";
import { blendTargetColorsLab } from "./productMatcher";
import type { ConsultationReport } from "./types";

/** The measured colour plus 10 shifted copies. */
export const SHADE_STABILITY_VARIANT_COUNT = 11;

export interface ColourShift {
  dL: number;
  dA: number;
  dB: number;
}

export interface ShiftedReport {
  shift: ColourShift;
  report: ConsultationReport;
}

export type ShadeStability<T extends string> =
  | { holds: true; tier: T; reasonVi: null }
  | { holds: false; tier: null; reasonVi: string };

export const A_SHIFT = 3;
export const B_SHIFT = 4;
export const L_SHIFT_PER_SIGMA = 2;
/** L* shift used when the photo's own uncertainty number is too small to trust. */
export const L_SHIFT_UNTRUSTED = 28;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function shiftReport(report: ConsultationReport, shift: ColourShift): ConsultationReport {
  const sm = report.skinMetrics;
  const L = clamp(sm.L_star + shift.dL, 5, 98);
  const a = sm.a_star + shift.dA;
  const b = sm.b_star + shift.dB;
  const { itaDeg, category } = classifyItaCategory(L, b);
  const wb = report.whiteBalance;
  const season = classifySeason(
    L,
    a,
    b,
    wb.estimatedCctK,
    wb.brightness
      ? {
          brightnessUncertaintyL: wb.brightness.brightnessUncertaintyL,
          showWhitePaperRetakeTip: wb.brightness.showWhitePaperRetakeTip,
          retakeTipVi: wb.brightness.retakeTipVi,
        }
      : undefined
  );
  // A brightness error moves the lips too; a* / b* shifts describe skin tone only.
  const lipLab: [number, number, number] = [
    clamp(report.lipMetrics.lipBaseLab[0] + shift.dL, 5, 98),
    report.lipMetrics.lipBaseLab[1],
    report.lipMetrics.lipBaseLab[2],
  ];
  const lipBaseHex =
    shift.dL === 0 ? report.lipMetrics.lipBaseHex : rgbToHex(labToRgb(lipLab));
  return {
    ...report,
    skinMetrics: {
      ...sm,
      L_star: L,
      a_star: a,
      b_star: b,
      ITA_deg: Number(itaDeg.toFixed(2)),
      ITA_category: category,
    },
    lipMetrics: { ...report.lipMetrics, lipBaseLab: lipLab, lipBaseHex },
    season,
    blendedTargets: blendTargetColorsLab(season.probabilities),
  };
}

function brightnessSigma(report: ConsultationReport): number {
  return (
    report.whiteBalance.brightness?.brightnessUncertaintyL ??
    report.season.brightnessUncertaintyL ??
    3.2
  );
}

/**
 * True when the photo's brightness cannot be trusted: uncertainty at the moderate limit or above,
 * or the exposure gain hit its limit. A "buy" never holds on such a photo (9 of 19 were right).
 */
export function isBrightnessUntrusted(report: ConsultationReport): boolean {
  return (
    brightnessSigma(report) >= MODERATE_UNCERTAINTY_L ||
    report.whiteBalance.brightness?.exposureGainClamped === true
  );
}

/** The 10 shifted copies: L* +-2 sigma (+-28 when the photo is untrusted), a* +-3, b* +-4, and the 4 corners of L* with b*. */
export function buildShiftedReports(report: ConsultationReport): ShiftedReport[] {
  const sigma = brightnessSigma(report);
  // At or above the moderate limit, or when the exposure gain hit its limit, the photo's own
  // number understates the real error: use a fixed large shift instead.
  const untrusted = isBrightnessUntrusted(report);
  const dL = untrusted ? L_SHIFT_UNTRUSTED : L_SHIFT_PER_SIGMA * sigma;
  const shifts: ColourShift[] = [
    { dL, dA: 0, dB: 0 },
    { dL: -dL, dA: 0, dB: 0 },
    { dL: 0, dA: A_SHIFT, dB: 0 },
    { dL: 0, dA: -A_SHIFT, dB: 0 },
    { dL: 0, dA: 0, dB: B_SHIFT },
    { dL: 0, dA: 0, dB: -B_SHIFT },
    { dL, dA: 0, dB: B_SHIFT },
    { dL, dA: 0, dB: -B_SHIFT },
    { dL: -dL, dA: 0, dB: B_SHIFT },
    { dL: -dL, dA: 0, dB: -B_SHIFT },
  ];
  return shifts.map((shift) => ({ shift, report: shiftReport(report, shift) }));
}

function reasonFor(shift: ColourShift | null): string {
  if (shift === null) return "Kết luận đổi khi màu da đo lệch nhẹ.";
  if (shift.dL !== 0) return "Kết luận đổi khi độ sáng da lệch nhẹ, ảnh chưa đủ chắc.";
  if (shift.dA !== 0) return "Kết luận đổi khi sắc hồng của da lệch nhẹ.";
  return "Kết luận đổi khi sắc vàng của da lệch nhẹ.";
}

/**
 * Judge one shade on the measured colour and on 10 shifted copies.
 * `tierOf` must compute the tier for the report it is given (it gets the shift as 2nd argument,
 * null for the measured report). Holds only if all 11 tiers are equal. Stops at the first miss.
 */
export function judgeShadeStability<T extends string>(
  report: ConsultationReport,
  tierOf: (r: ConsultationReport, shift: ColourShift | null) => T
): ShadeStability<T> {
  const base = tierOf(report, null);
  // A "buy" on a photo whose brightness is not trusted is never held; "consider" and "skip" may be.
  if ((base as string) === "buy" && isBrightnessUntrusted(report)) {
    return {
      holds: false,
      tier: null,
      reasonVi: "Độ sáng ảnh chưa đáng tin, chưa thể chốt nên mua.",
    };
  }
  for (const v of variantsOf(report)) {
    if (tierOf(v.report, v.shift) !== base) {
      return { holds: false, tier: null, reasonVi: reasonFor(v.shift) };
    }
  }
  return { holds: true, tier: base, reasonVi: null };
}

interface ReportCache {
  variants: ShiftedReport[] | null;
  results: Map<string, ShadeStability<string>>;
}
const CACHE = new WeakMap<ConsultationReport, ReportCache>();

function cacheOf(report: ConsultationReport): ReportCache {
  let c = CACHE.get(report);
  if (!c) {
    c = { variants: null, results: new Map() };
    CACHE.set(report, c);
  }
  return c;
}

function variantsOf(report: ConsultationReport): ShiftedReport[] {
  const c = cacheOf(report);
  if (!c.variants) c.variants = buildShiftedReports(report);
  return c.variants;
}

/** Same as judgeShadeStability, evaluated lazily and cached per report and per `key`. */
export function judgeShadeStabilityCached<T extends string>(
  report: ConsultationReport,
  key: string,
  tierOf: (r: ConsultationReport, shift: ColourShift | null) => T
): ShadeStability<T> {
  const c = cacheOf(report);
  const hit = c.results.get(key);
  if (hit) return hit as ShadeStability<T>;
  const result = judgeShadeStability(report, tierOf);
  c.results.set(key, result);
  return result;
}

export interface HardBlock {
  kind: "no_skin" | "validity";
  reasonVi: string;
}

/** The only cases that still give no verdict at all. */
export function hardBlockReason(
  report: ConsultationReport,
  validity: AnalysisValidity | null | undefined
): HardBlock | null {
  if (validity && validity.status === "reject") {
    return {
      kind: "validity",
      reasonVi: validity.message ?? "Ảnh chưa đạt yêu cầu để phân tích.",
    };
  }
  if (report.skinEvidence?.usedRegionFallback === true) {
    return { kind: "no_skin", reasonVi: "Không đo được vùng da trên ảnh." };
  }
  return null;
}

export type StableMakeupAudit =
  | { unclear: false; audit: HonestMakeupAuditResult; reasonVi: null }
  | { unclear: true; audit: HonestMakeupAuditResult; reasonVi: string };

/**
 * Try-on audit with the stability rule. `audit` is always the measured one; when `unclear`,
 * show "Chưa rõ" and no score instead of it. The rendered lip moves with the brightness shift.
 */
export function evaluateStableMakeupAudit(
  input: HonestMakeupAuditInput & { report: ConsultationReport }
): StableMakeupAudit {
  const audit = evaluateHonestMakeupAudit(input);
  const cacheKey = [
    "tryon",
    input.lipstick?.hex ?? "",
    input.lipstick?.texture ?? "",
    input.lipstick?.undertone ?? "",
    input.renderedLipHex,
    input.lipThickness,
    input.blushEnabled ? `${input.blushHex}|${input.blushIntensity ?? ""}` : "noblush",
  ].join("|");
  const stability = judgeShadeStabilityCached(input.report, cacheKey, (r, shift) => {
    if (!shift) return audit.verdictTier;
    const rgb = hexToLabShift(input.renderedLipHex, shift.dL);
    return evaluateHonestMakeupAudit({ ...input, report: r, renderedLipHex: rgb }).verdictTier;
  });
  return stability.holds
    ? { unclear: false, audit, reasonVi: null }
    : { unclear: true, audit, reasonVi: stability.reasonVi };
}

function hexToLabShift(hex: string, dL: number): string {
  if (dL === 0) return hex;
  const [L, a, b] = hexToLab(hex);
  return rgbToHex(labToRgb([clamp(L + dL, 3, 98), a, b]));
}
