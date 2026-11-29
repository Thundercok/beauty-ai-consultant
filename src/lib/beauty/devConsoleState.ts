import {
  DEFAULT_PIPELINE_SEED,
  createSeededPrng,
  fnv1a32,
  normalizeSeed,
  toHex32,
} from "./seededPrng";
import type {
  ConsultationReport,
  FaceLandmarksBox,
  IlluminantName,
  LightingConditionLabel,
  OccasionType,
  PipelineDeterminismMetadata,
  SkinTextureType,
  WhiteBalanceMethod,
} from "./types";

export const FIXED_SUITE_SEED = "12345";

export interface ShortcutKeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  targetTagName?: string | null;
  isContentEditable?: boolean;
}

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Matches keyboard shortcuts that toggle the Development Console overlay:
 * - Ctrl+Shift+D or Cmd+Shift+D
 * - Alt+Shift+D
 * - Ctrl+` (Backquote)
 * Ignores keystrokes while typing inside editable form fields.
 */
export function isDevConsoleShortcut(event: ShortcutKeyEventLike): boolean {
  const tag = event.targetTagName ? event.targetTagName.toUpperCase() : "";
  if (event.isContentEditable || EDITABLE_TAGS.has(tag)) {
    return false;
  }
  const keyLower = event.key.toLowerCase();
  const isCtrlOrMeta = event.ctrlKey || event.metaKey;

  if (isCtrlOrMeta && event.shiftKey && !event.altKey && (keyLower === "d" || event.code === "KeyD")) {
    return true;
  }
  if (event.altKey && event.shiftKey && !isCtrlOrMeta && (keyLower === "d" || event.code === "KeyD")) {
    return true;
  }
  if (event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && (event.code === "Backquote" || event.key === "`")) {
    return true;
  }
  return false;
}

export interface PrngStreamPreview {
  stage: "root" | "color_transform" | "landmarks" | "skin_sampling";
  streamSeedHex: string;
  sampleDraws: string[];
}

export interface DevPrngStateSummary {
  algorithm: "mulberry32";
  activeSeed: number;
  activeSeedHex: string;
  seedSource: "explicit" | "content_hash" | "default";
  overrideInput: string | null;
  inputHash: string | null;
  outputHash: string | null;
  randomDraws: number;
  streams: PrngStreamPreview[];
}

function previewStream(
  stage: PrngStreamPreview["stage"],
  prng: ReturnType<typeof createSeededPrng>,
  count = 3
): PrngStreamPreview {
  const draws: string[] = [];
  for (let i = 0; i < count; i++) {
    draws.push(prng.next().toFixed(6));
  }
  return {
    stage,
    streamSeedHex: toHex32(prng.seed),
    sampleDraws: draws,
  };
}

/**
 * Build a pure, non-mutating snapshot of the active seeded PRNG state and its
 * per-stage forked streams for troubleshooting.
 */
export function buildPrngPreviewState(
  overrideSeed: string | null,
  reportDeterminism?: PipelineDeterminismMetadata | null
): DevPrngStateSummary {
  const trimmedOverride = overrideSeed !== null && overrideSeed.trim().length > 0 ? overrideSeed.trim() : null;

  let activeSeed: number;
  let seedSource: DevPrngStateSummary["seedSource"];
  if (reportDeterminism) {
    activeSeed = reportDeterminism.seed;
    seedSource = reportDeterminism.seedSource;
  } else if (trimmedOverride !== null) {
    activeSeed = normalizeSeed(trimmedOverride);
    seedSource = "explicit";
  } else {
    activeSeed = DEFAULT_PIPELINE_SEED;
    seedSource = "default";
  }

  const root = createSeededPrng(activeSeed);
  const colorFork = root.fork("color_transform");
  const landmarksFork = root.fork("landmarks");
  const skinFork = root.fork("skin_sampling");

  return {
    algorithm: reportDeterminism?.prngAlgorithm ?? "mulberry32",
    activeSeed,
    activeSeedHex: toHex32(activeSeed),
    seedSource,
    overrideInput: trimmedOverride,
    inputHash: reportDeterminism?.inputHash ?? null,
    outputHash: reportDeterminism?.outputHash ?? null,
    randomDraws: reportDeterminism?.randomDraws ?? 0,
    streams: [
      previewStream("root", root, 3),
      previewStream("color_transform", colorFork, 3),
      previewStream("landmarks", landmarksFork, 3),
      previewStream("skin_sampling", skinFork, 3),
    ],
  };
}

export interface DevPipelineParameters {
  wbMethod: WhiteBalanceMethod;
  catalogIlluminant: IlluminantName;
  occasion: OccasionType;
  texture: SkinTextureType;
  landmarkStatus: "loading" | "neural" | "fallback";
  faceDetection: string;
  imageWidth: number | null;
  imageHeight: number | null;
  sourceLabel: string | null;
  faceBox: FaceLandmarksBox;
}

export interface SeededSuitePresetOutcome {
  presetId: string;
  label: string;
  subtitle: string;
  status: "ok" | "error";
  error?: string;
  seed: number;
  inputHash: string;
  outputHash: string;
  estimatedCctK: number | null;
  offLocusDeg: number | null;
  signedDuv: number | null;
  duvTint: "green" | "magenta" | "neutral";
  duvCorrectionApplied: boolean;
  sideShadowAsymmetry: number;
  shadowSideFiltered: boolean;
  lightingCondition: LightingConditionLabel;
  skinLab: [number, number, number];
  itaDeg: number;
  season: string;
  resolutionLevel: string;
  undertone: string;
  faceShape: string;
  landmarkSource: "mediapipe_468" | "fallback_box";
  landmarkCount: number;
  verifiedSkinPixels: number;
  targetLipHex: string;
  durationMs: number;
}

export interface SeededSuiteSummary {
  suiteSeed: string;
  normalizedSeed: number;
  wbMethod: WhiteBalanceMethod;
  suiteHash: string;
  totalPresets: number;
  passedPresets: number;
  rows: SeededSuitePresetOutcome[];
}

export function summarizeSeededSuiteRun(
  rows: SeededSuitePresetOutcome[],
  suiteSeed: string,
  wbMethod: WhiteBalanceMethod
): SeededSuiteSummary {
  const ordered = [...rows].sort((a, b) => a.presetId.localeCompare(b.presetId));
  const digestPayload = ordered
    .map((r) => `${r.presetId}:${r.status}:${r.inputHash}:${r.outputHash}:${r.season}`)
    .join("|");
  return {
    suiteSeed,
    normalizedSeed: normalizeSeed(suiteSeed),
    wbMethod,
    suiteHash: toHex32(fnv1a32(`${wbMethod}:${normalizeSeed(suiteSeed)}:${digestPayload}`)),
    totalPresets: rows.length,
    passedPresets: rows.filter((r) => r.status === "ok").length,
    rows,
  };
}

export function diffSeededSuiteRuns(
  previous: SeededSuiteSummary | null,
  current: SeededSuiteSummary
): {
  comparable: boolean;
  identical: boolean;
  changedPresetIds: string[];
} {
  if (!previous) {
    return { comparable: false, identical: true, changedPresetIds: [] };
  }
  const prevById = new Map(previous.rows.map((r) => [r.presetId, r]));
  const changedPresetIds: string[] = [];
  for (const row of current.rows) {
    const prev = prevById.get(row.presetId);
    if (!prev || prev.outputHash !== row.outputHash || prev.status !== row.status) {
      changedPresetIds.push(row.presetId);
    }
  }
  return {
    comparable: true,
    identical: changedPresetIds.length === 0 && previous.suiteHash === current.suiteHash,
    changedPresetIds,
  };
}

export interface LightingBiasInputPoint {
  id: string;
  label: string;
  estimatedCctK: number | null;
  signedDuv: number | null;
  offLocusDeg: number | null;
  duvTint: "green" | "magenta" | "neutral";
  duvCorrectionApplied: boolean;
  lightingCondition: LightingConditionLabel;
}

export interface LightingBiasChartPoint {
  id: string;
  label: string;
  cctK: number;
  signedDuv: number;
  offLocusDeg: number | null;
  duvTint: "green" | "magenta" | "neutral";
  duvCorrectionApplied: boolean;
  lightingCondition: LightingConditionLabel;
  /** Normalized X in [0, 1] across [cctMin, cctMax] */
  xNorm: number;
  /** Normalized Y in [0, 1] across [duvMin, duvMax] (1 = top +Green, 0 = bottom -Magenta) */
  yNorm: number;
  inAnsiNeutralBand: boolean;
  clamped: boolean;
}

export interface LightingBiasChartData {
  domain: {
    cctMin: number;
    cctMax: number;
    duvMin: number;
    duvMax: number;
    d65CctK: number;
    ansiNeutralDuvLimit: number;
  };
  points: LightingBiasChartPoint[];
  summary: {
    count: number;
    meanCctK: number | null;
    cctBiasFromD65K: number | null;
    cctSpreadK: number | null;
    meanSignedDuv: number | null;
    duvSpread: number | null;
    meanXNorm: number | null;
    meanYNorm: number | null;
    ansiInBandCount: number;
    tintBiasStatus: "green_bias" | "magenta_bias" | "balanced" | "none";
    cctBiasStatus: "warm_drift" | "cool_drift" | "neutral_d65" | "none";
    diagnosisText: string;
  };
}

const CHART_CCT_MIN = 2500;
const CHART_CCT_MAX = 9000;
const CHART_DUV_MIN = -0.02;
const CHART_DUV_MAX = 0.02;
const CHART_D65_CCT = 6504;
const ANSI_DUV_LIMIT = 0.006;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * Computes pure normalized coordinates and lighting-bias diagnostics across processed
 * portraits for the DevConsole CCT (Kelvin) vs Signed Duv (CIE 1960 UCS) scatter chart.
 */
export function buildLightingBiasChartData(
  inputs: readonly LightingBiasInputPoint[]
): LightingBiasChartData {
  const points: LightingBiasChartPoint[] = [];

  for (const item of inputs) {
    if (item.estimatedCctK === null || !Number.isFinite(item.estimatedCctK)) continue;
    const cctK = item.estimatedCctK;
    // Fallback to approximate Duv from offLocusDeg if signedDuv wasn't supplied
    const rawSignedDuv =
      item.signedDuv !== null && Number.isFinite(item.signedDuv)
        ? item.signedDuv
        : item.offLocusDeg !== null && Number.isFinite(item.offLocusDeg)
          ? Number(
              (
                (item.duvTint === "magenta" ? -1 : item.duvTint === "green" ? 1 : 0) *
                Math.min(0.02, item.offLocusDeg * 0.0022)
              ).toFixed(4)
            )
          : 0;

    const rawX = (cctK - CHART_CCT_MIN) / (CHART_CCT_MAX - CHART_CCT_MIN);
    const rawY = (rawSignedDuv - CHART_DUV_MIN) / (CHART_DUV_MAX - CHART_DUV_MIN);
    const clamped = rawX < 0 || rawX > 1 || rawY < 0 || rawY > 1;

    points.push({
      id: item.id,
      label: item.label,
      cctK: Number(cctK.toFixed(1)),
      signedDuv: Number(rawSignedDuv.toFixed(4)),
      offLocusDeg: item.offLocusDeg,
      duvTint: item.duvTint,
      duvCorrectionApplied: item.duvCorrectionApplied,
      lightingCondition: item.lightingCondition,
      xNorm: Number(clamp01(rawX).toFixed(4)),
      yNorm: Number(clamp01(rawY).toFixed(4)),
      inAnsiNeutralBand: Math.abs(rawSignedDuv) <= ANSI_DUV_LIMIT,
      clamped,
    });
  }

  const domain = {
    cctMin: CHART_CCT_MIN,
    cctMax: CHART_CCT_MAX,
    duvMin: CHART_DUV_MIN,
    duvMax: CHART_DUV_MAX,
    d65CctK: CHART_D65_CCT,
    ansiNeutralDuvLimit: ANSI_DUV_LIMIT,
  };

  if (points.length === 0) {
    return {
      domain,
      points: [],
      summary: {
        count: 0,
        meanCctK: null,
        cctBiasFromD65K: null,
        cctSpreadK: null,
        meanSignedDuv: null,
        duvSpread: null,
        meanXNorm: null,
        meanYNorm: null,
        ansiInBandCount: 0,
        tintBiasStatus: "none",
        cctBiasStatus: "none",
        diagnosisText: "No active white-balance samples (WB may be disabled).",
      },
    };
  }

  const ccts = points.map((p) => p.cctK);
  const duvs = points.map((p) => p.signedDuv);
  const meanCctK = Number((ccts.reduce((a, b) => a + b, 0) / points.length).toFixed(1));
  const meanSignedDuv = Number((duvs.reduce((a, b) => a + b, 0) / points.length).toFixed(4));
  const cctBiasFromD65K = Number((meanCctK - CHART_D65_CCT).toFixed(1));
  const cctSpreadK = Number((Math.max(...ccts) - Math.min(...ccts)).toFixed(1));
  const duvSpread = Number((Math.max(...duvs) - Math.min(...duvs)).toFixed(4));
  const ansiInBandCount = points.filter((p) => p.inAnsiNeutralBand).length;

  const tintBiasStatus: LightingBiasChartData["summary"]["tintBiasStatus"] =
    meanSignedDuv > 0.003
      ? "green_bias"
      : meanSignedDuv < -0.003
        ? "magenta_bias"
        : "balanced";

  const cctBiasStatus: LightingBiasChartData["summary"]["cctBiasStatus"] =
    meanCctK < 5600 ? "warm_drift" : meanCctK > 7200 ? "cool_drift" : "neutral_d65";

  const tintPhrase =
    tintBiasStatus === "green_bias"
      ? "Green (+Duv) skew detected"
      : tintBiasStatus === "magenta_bias"
        ? "Magenta (-Duv) skew detected"
        : "Tint balanced near Planckian locus";

  const cctPhrase =
    cctBiasStatus === "warm_drift"
      ? `mean CCT ${Math.round(meanCctK)}K (warm vs D65)`
      : cctBiasStatus === "cool_drift"
        ? `mean CCT ${Math.round(meanCctK)}K (cool vs D65)`
        : `mean CCT ${Math.round(meanCctK)}K (near D65)`;

  return {
    domain,
    points,
    summary: {
      count: points.length,
      meanCctK,
      cctBiasFromD65K,
      cctSpreadK,
      meanSignedDuv,
      duvSpread,
      meanXNorm: Number(clamp01((meanCctK - CHART_CCT_MIN) / (CHART_CCT_MAX - CHART_CCT_MIN)).toFixed(4)),
      meanYNorm: Number(clamp01((meanSignedDuv - CHART_DUV_MIN) / (CHART_DUV_MAX - CHART_DUV_MIN)).toFixed(4)),
      ansiInBandCount,
      tintBiasStatus,
      cctBiasStatus,
      diagnosisText: `${tintPhrase} · ${cctPhrase}.`,
    },
  };
}

export interface DevDiagnosticsSnapshot {
  prng: DevPrngStateSummary;
  pipelineParams: DevPipelineParameters;
  measurements: {
    estimatedCctK: number | null;
    offLocusDeg: number | null;
    signedDuv: number | null;
    duvTint: "green" | "magenta" | "neutral";
    duvCorrectionApplied: boolean;
    sideShadowAsymmetry: number;
    shadowSideFiltered: boolean;
    lightingCondition: LightingConditionLabel;
    skinLab: [number, number, number];
    vnBeautyIdealLab: [number, number, number] | null;
    vnBeautyDeltas: {
      deltaL: number;
      deltaA: number;
      deltaB: number;
      deltaChroma: number;
      sallowReductionPct: number;
    } | null;
    itaDeg: number;
    season: string;
    resolutionLevel: string;
    warmProbability: number;
    faceShape: string;
    landmarkSource: string;
    landmarkCount: number;
    verifiedSkinPixels: number;
    recoveredHighlightPixels: number;
    usedRegionFallback: boolean;
  } | null;
  seededSuite?: SeededSuiteSummary | null;
}

export function buildDevDiagnosticsSnapshot(
  overrideSeed: string | null,
  params: DevPipelineParameters,
  report: ConsultationReport | null,
  seededSuite?: SeededSuiteSummary | null
): DevDiagnosticsSnapshot {
  const prng = buildPrngPreviewState(overrideSeed, report?.determinism ?? null);
  const vnTransform = report?.skinMetrics.vnBeautyTransform ?? null;
  return {
    prng,
    pipelineParams: params,
    measurements: report
      ? {
          estimatedCctK: report.whiteBalance.estimatedCctK,
          offLocusDeg: report.whiteBalance.offLocusDeg,
          signedDuv: report.whiteBalance.signedDuv ?? null,
          duvTint: report.whiteBalance.duvTint ?? "neutral",
          duvCorrectionApplied: Boolean(report.whiteBalance.duvCorrectionApplied),
          sideShadowAsymmetry: report.whiteBalance.sideShadowAsymmetry ?? 0,
          shadowSideFiltered: Boolean(report.whiteBalance.shadowSideFiltered),
          lightingCondition: report.whiteBalance.lightingCondition ?? "daylight",
          skinLab: [
            report.skinMetrics.L_star,
            report.skinMetrics.a_star,
            report.skinMetrics.b_star,
          ],
          vnBeautyIdealLab: vnTransform ? vnTransform.adjustedLab : null,
          vnBeautyDeltas: vnTransform
            ? {
                deltaL: vnTransform.deltaL,
                deltaA: vnTransform.deltaA,
                deltaB: vnTransform.deltaB,
                deltaChroma: vnTransform.deltaChroma,
                sallowReductionPct: vnTransform.sallowReductionPct,
              }
            : null,
          itaDeg: report.skinMetrics.ITA_deg,
          season: report.season.season,
          resolutionLevel: report.season.resolution.level,
          warmProbability: report.season.warmProbability,
          faceShape: report.faceShape.primary,
          landmarkSource: report.landmarkSource,
          landmarkCount: report.landmarkCount,
          verifiedSkinPixels: report.skinEvidence.verifiedSkinPixels,
          recoveredHighlightPixels: report.skinEvidence.recoveredHighlightPixels ?? 0,
          usedRegionFallback: report.skinEvidence.usedRegionFallback,
        }
      : null,
    seededSuite: seededSuite ?? null,
  };
}
