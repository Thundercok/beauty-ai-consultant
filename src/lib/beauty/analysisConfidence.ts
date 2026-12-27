import type { ConsultationReport } from "./types";

export const CONFIDENCE_CERTAINTY_THRESHOLD = 75;

/**
 * Brightness uncertainty (L*) at or above this is "moderate" in the app. A photo at or above it
 * is not certain alone and not used in the photo pool (simulated photos: 9 of 9 used photos at
 * 3.6 or more were off by more than 10 dE00, none of 58 below it by more than 7).
 */
export const MODERATE_UNCERTAINTY_L = 3.6;

export type ConfidenceBlockingReason =
  | "none"
  | "no_skin"
  | "dim_light"
  | "side_shadow"
  | "mixed_cast"
  | "fusion_conflict"
  | "low_confidence";

export interface ConfidenceFactor {
  id: "lighting" | "landmarks" | "skin_area" | "season_clarity";
  label: string;
  valueLabel: string;
  score: number; // 0..100
  status: "good" | "fair" | "warn";
}

export interface AnalysisConfidenceResult {
  score: number; // 0..100
  threshold: number;
  /** True ONLY when certainty meets >= 75%, skin pixels exist, and multi-light fusion did not conflict. */
  isCertain: boolean;
  blockingReason: ConfidenceBlockingReason;
  level: "high" | "medium" | "low";
  label: string;
  lightingNote: string;
  factors: ConfidenceFactor[];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function statusFromScore(score: number): "good" | "fair" | "warn" {
  if (score >= 80) return "good";
  if (score >= 60) return "fair";
  return "warn";
}

/** True when the light has a strong mixed colour cast that a white card does not explain away. */
export function hasSevereMixedCast(report: Pick<ConsultationReport, "whiteBalance">): boolean {
  const wb = report.whiteBalance;
  const cct = wb.estimatedCctK;
  const hasWhitePaper = Boolean(
    wb.brightness?.whitePaper?.detected && !wb.brightness?.whitePaper?.clipped
  );
  return (
    !hasWhitePaper &&
    ((wb.offLocusDeg ?? 0) >= 8.5 ||
      (wb.method === "none" && cct !== null && (cct < 3600 || cct > 7800)))
  );
}

/** Ceiling for the score when the skin colour had to be averaged from non-skin pixels. */
export const MAX_SCORE_WITHOUT_SKIN = 30;

/**
 * Computes an interpretable 0–100% reliability score for the skin & season analysis
 * based on lighting conditions (CCT deviation, off-Planckian cast, underexposure/dimness,
 * directional side shadows), neural landmark coverage, valid skin pixel count, and
 * seasonal classification certainty.
 *
 * Enforces the >= 75% certainty gate ("chỉ suy luận khi chắc chắn"): severely dim
 * captures, harsh one-sided shadows, or conflicting/unverified 2-photo fusions drop
 * strictly below 75% and pause definitive season/lipstick verdicts until lighting is improved.
 */
export function computeAnalysisConfidence(
  report: Pick<
    ConsultationReport,
    "whiteBalance" | "landmarkSource" | "landmarkCount" | "skinMetrics" | "season"
  > &
    Partial<Pick<ConsultationReport, "skinEvidence" | "fusion" | "pool">>
): AnalysisConfidenceResult {
  const wb = report.whiteBalance;
  const cct = wb.estimatedCctK;
  const offLocus = wb.offLocusDeg ?? 0;
  const wbDisabled = wb.method === "none";
  const gain = wb.brightness?.exposureGain ?? 1.0;
  const asym = wb.sideShadowAsymmetry ?? 0;
  const uncertaintyL =
    wb.brightness?.brightnessUncertaintyL ?? report.season.brightnessUncertaintyL ?? 3.2;
  const hasWhitePaper = Boolean(
    wb.brightness?.whitePaper?.detected && !wb.brightness?.whitePaper?.clipped
  );

  // 1. Lighting quality score (45% weight — largest impact on true skin colorimetry)
  let lightingScore = 88;
  let lightingNote = "Ánh sáng cân bằng tốt gần chuẩn ban ngày";
  let lightingValueLabel = "Tự nhiên";

  const isSevereDimSingle =
    !hasWhitePaper &&
    (gain >= 1.65 || uncertaintyL >= 6.0 || wb.lightingCondition === "dim");
  const isStrongShadowSingle =
    asym >= 0.26 || wb.lightingCondition === "side_lit";
  const isSevereMixedCastSingle = hasSevereMixedCast(report);

  if (report.fusion && report.fusion.status !== "conflict_fallback") {
    const fusedSigma = report.fusion.fusedUncertaintyL;
    const diversityBonus = Math.round(report.fusion.lightingDiversityScore * 8);
    const pairBonus = report.fusion.isIndoorOutdoorPair ? 3 : 0;

    if (report.fusion.status === "fused_confirmed") {
      lightingScore = Math.round(
        clamp(
          90 +
            diversityBonus +
            pairBonus -
            Math.max(0, fusedSigma - 2.3) * 5.2,
          48,
          99
        )
      );
      lightingNote = report.fusion.isIndoorOutdoorPair
        ? `Đã ghép cân bằng trong nhà & ngoài trời (${report.fusion.primaryLightingLabelVi} + ${report.fusion.secondLightingLabelVi})`
        : `Đã ghép ổn định từ 2 nguồn sáng (${report.fusion.primaryLightingLabelVi} + ${report.fusion.secondLightingLabelVi})`;
      lightingValueLabel = report.fusion.isIndoorOutdoorPair
        ? "Trong nhà + Ngoài trời"
        : "Ghép 2 sáng (Chuẩn)";
    } else {
      const divergencePenalty = Math.max(0, report.fusion.preFusionDeltaE00 - 5.5) * 2.2;
      lightingScore = Math.round(
        clamp(
          83 +
            Math.round(diversityBonus * 0.6) +
            (report.fusion.isIndoorOutdoorPair ? 2 : 0) -
            divergencePenalty -
            Math.max(0, fusedSigma - 2.8) * 5.5,
          42,
          92
        )
      );
      lightingNote =
        fusedSigma >= 6.0
          ? "Đã ghép 2 ảnh nhưng cả hai nguồn sáng vẫn thiếu ổn định — cần thêm 1 ảnh rõ sáng hơn"
          : "Đã ghép trọng số 2 ảnh — ưu tiên nguồn sáng ít nhiễu hơn";
      lightingValueLabel = "Ghép 2 sáng";
    }
  } else if (report.fusion?.status === "conflict_fallback") {
    lightingScore = 44;
    lightingNote = "2 ảnh lệch sắc da quá lớn — chưa đủ chắc chắn để ghép";
    lightingValueLabel = "2 ảnh lệch mạnh";
  } else if (cct !== null) {
    const roundedCct = Math.round(cct / 100) * 100;
    const distFromIdeal =
      cct >= 5000 && cct <= 6800
        ? 0
        : cct < 5000
          ? 5000 - cct
          : cct - 6800;

    // Gentle penalty for warm/cool indoor lamps when WB is active; heavier when WB is off
    const cctPenalty = wbDisabled
      ? (distFromIdeal / 1000) * 18
      : (distFromIdeal / 1000) * 9.5;
    // Off-Planckian cast (green fluorescent / magenta LED) is harder to invert cleanly
    const offLocusPenalty = Math.max(0, offLocus - 3) * 2.4;
    // Direct physical penalties for underexposure / dimness & harsh side shadows
    const dimPenalty = hasWhitePaper
      ? 0
      : Math.max(0, gain - 1.35) * 30 + Math.max(0, uncertaintyL - 4.6) * 7.2;
    const shadowPenalty = Math.max(0, asym - 0.16) * 135;

    lightingScore = Math.round(
      clamp(98 - cctPenalty - offLocusPenalty - dimPenalty - shadowPenalty, 24, 98)
    );

    if (isStrongShadowSingle) {
      lightingNote = "Khuôn mặt đổ bóng một bên mạnh — xoay thẳng về phía nguồn sáng";
      lightingValueLabel = "Bóng đổ mạnh";
    } else if (isSevereDimSingle) {
      lightingNote = "Ảnh thiếu sáng nên độ sáng thật của da chưa khóa chắc";
      lightingValueLabel = "Thiếu sáng";
    } else if (distFromIdeal === 0 && offLocus <= 5) {
      lightingNote = `Ánh sáng tự nhiên (~${roundedCct}K) cho điều kiện đo màu ổn định nhất`;
      lightingValueLabel = `~${roundedCct}K (Chuẩn)`;
    } else if (cct < 5000) {
      lightingNote = wbDisabled
        ? `Ảnh ám đèn vàng (~${roundedCct}K) và chưa bật khử màu đèn`
        : `Ảnh chụp dưới đèn vàng (~${roundedCct}K) — đã tự khử màu đèn`;
      lightingValueLabel = `~${roundedCct}K (Đèn vàng)`;
    } else if (cct > 6800) {
      lightingNote = wbDisabled
        ? `Ảnh ám đèn lạnh (~${roundedCct}K) và chưa bật khử màu đèn`
        : `Ảnh chụp dưới đèn lạnh (~${roundedCct}K) — đã tự khử màu đèn`;
      lightingValueLabel = `~${roundedCct}K (Đèn lạnh)`;
    } else {
      lightingNote = `Ánh sáng hỗn hợp (lệch sắc ${offLocus.toFixed(1)}°) — nên chụp gần cửa sổ`;
      lightingValueLabel = `~${roundedCct}K (Hỗn hợp)`;
    }
  } else {
    const dimPenalty = hasWhitePaper
      ? 0
      : Math.max(0, gain - 1.35) * 24 + Math.max(0, uncertaintyL - 4.6) * 6;
    const shadowPenalty = Math.max(0, asym - 0.16) * 110;
    lightingScore = Math.round(clamp(62 - dimPenalty - shadowPenalty, 24, 68));
    lightingNote = "Chưa ước lượng được nguồn sáng gốc — nên chụp nơi đủ sáng tự nhiên";
    lightingValueLabel = isStrongShadowSingle
      ? "Bóng đổ mạnh"
      : isSevereDimSingle
        ? "Thiếu sáng"
        : "Chưa rõ";
  }

  // 2. Landmark precision score (25% weight)
  const hasNeural = report.landmarkSource === "mediapipe_468" && report.landmarkCount >= 468;
  const landmarkScore = hasNeural ? 96 : 64;
  const landmarkValueLabel = hasNeural
    ? `${report.landmarkCount} điểm`
    : "Khung ước lượng";

  // 3. Valid skin sample area score (15% weight)
  const px = report.skinMetrics.sampleCount;
  const sampleScore =
    px >= 6000 ? 96 : px >= 2500 ? 86 : px >= 1000 ? 72 : px >= 350 ? 58 : 42;
  const sampleValueLabel = `${px.toLocaleString()} px`;

  // 4. Season margin / clarity score (15% weight)
  const rawSeasonConf = clamp(report.season.confidence, 0, 1);
  const seasonClarityScore = Math.round(
    clamp(55 + rawSeasonConf * 45 - (report.season.isBorderline ? 8 : 0), 48, 98)
  );
  const verdictLevel =
    report.season.resolution?.level ?? (report.season.isBorderline ? "neutral" : "season");
  const seasonValueLabel =
    verdictLevel === "season"
      ? `${Math.round(rawSeasonConf * 100)}% rõ nét`
      : verdictLevel === "family"
        ? "Rõ nhóm mùa"
        : verdictLevel === "undertone"
          ? "Rõ tông ấm/lạnh"
          : "Trung tính";

  const weighted =
    lightingScore * 0.45 +
    landmarkScore * 0.25 +
    sampleScore * 0.15 +
    seasonClarityScore * 0.15;

  // Evidence and physical lighting certainty ceilings:
  // Without real skin pixels, or under severe underexposure/side-shadow/fusion-conflict,
  // the confidence MUST stay below 75% so the engine never guesses a definitive verdict.
  const noSkinEvidence = report.skinEvidence?.usedRegionFallback === true;
  let score = noSkinEvidence
    ? Math.min(MAX_SCORE_WITHOUT_SKIN, Math.round(weighted))
    : Math.round(clamp(weighted, 32, 99));

  if (!noSkinEvidence) {
    if (report.fusion?.status === "conflict_fallback") {
      score = Math.min(score, 62);
    } else if (report.fusion) {
      const fusedSigma = report.fusion.fusedUncertaintyL;
      const bothWeak =
        report.fusion.primaryUncertaintyL >= 5.5 &&
        report.fusion.secondUncertaintyL >= 5.5;
      if (bothWeak || fusedSigma >= 6.0 || report.fusion.preFusionDeltaE00 >= 13.5) {
        const cap = Math.round(
          clamp(
            72 -
              Math.max(0, fusedSigma - 5.5) * 4.2 -
              Math.max(0, report.fusion.preFusionDeltaE00 - 13.5) * 2.4,
            48,
            72
          )
        );
        score = Math.min(score, cap);
      }
    } else {
      if (isStrongShadowSingle) {
        const shadowCap = Math.round(clamp(72 - Math.max(0, asym - 0.26) * 85, 44, 72));
        score = Math.min(score, shadowCap);
      }
      if (isSevereDimSingle) {
        const dimCap = Math.round(
          clamp(
            72 -
              Math.max(0, gain - 1.65) * 16 -
              Math.max(0, uncertaintyL - 6.0) * 3.8,
            40,
            72
          )
        );
        score = Math.min(score, dimCap);
      }
      if (isSevereMixedCastSingle) {
        score = Math.min(score, 72);
      }
    }
  }

  // Brightness not recovered (gain wanted lay beyond the allowed range): never certain.
  // A single photo whose brightness is too uncertain is not certain either, unless a white
  // paper was found and not clipped.
  const tooUncertainSingle =
    !report.fusion && !hasWhitePaper && uncertaintyL >= MODERATE_UNCERTAINTY_L;
  const brightnessNotRecovered =
    !report.fusion && wb.brightness?.exposureGainClamped === true;
  if (brightnessNotRecovered && !noSkinEvidence) {
    score = Math.min(score, CONFIDENCE_CERTAINTY_THRESHOLD - 13);
  } else if (tooUncertainSingle && !noSkinEvidence) {
    score = Math.min(score, CONFIDENCE_CERTAINTY_THRESHOLD - 1);
  }

  // A fused result is certain only if at least one input photo was certain by itself.
  const fusionNoCertainInput =
    !!report.fusion &&
    report.fusion.primaryIsCertain !== true &&
    report.fusion.secondIsCertain !== true;
  if (fusionNoCertainInput && !noSkinEvidence) {
    score = Math.min(score, CONFIDENCE_CERTAINTY_THRESHOLD - 1);
  }

  // The photo pool decides certainty by itself: "good" means certain, "need_more" means not.
  // The score follows so that nothing shows "certain" under 75% or "uncertain" over it.
  if (report.pool && !noSkinEvidence) {
    score =
      report.pool.state === "good"
        ? Math.max(score, CONFIDENCE_CERTAINTY_THRESHOLD)
        : Math.min(score, CONFIDENCE_CERTAINTY_THRESHOLD - 1);
  }

  // A brightness picked by the user is never certain: a self-report does not open the firm page.
  const brightnessFromUser = wb.brightness?.brightnessFromUser === true;
  if (brightnessFromUser && !noSkinEvidence) {
    score = Math.min(score, CONFIDENCE_CERTAINTY_THRESHOLD - 1);
  }

  const isCertain = brightnessFromUser
    ? false
    : report.pool
    ? !noSkinEvidence && report.pool.state === "good"
    : !noSkinEvidence &&
      !brightnessNotRecovered &&
      !tooUncertainSingle &&
      !fusionNoCertainInput &&
      score >= CONFIDENCE_CERTAINTY_THRESHOLD &&
      report.fusion?.status !== "conflict_fallback";

  let blockingReason: ConfidenceBlockingReason = "none";
  if (!isCertain) {
    if (noSkinEvidence) {
      blockingReason = "no_skin";
    } else if (report.fusion?.status === "conflict_fallback") {
      blockingReason = "fusion_conflict";
    } else if (brightnessNotRecovered) {
      blockingReason = wb.brightness?.exposureGainClampSide === "bright" ? "low_confidence" : "dim_light";
    } else if (!report.fusion && isStrongShadowSingle) {
      blockingReason = "side_shadow";
    } else if (!report.fusion && (isSevereDimSingle || tooUncertainSingle)) {
      blockingReason = "dim_light";
    } else if (!report.fusion && isSevereMixedCastSingle) {
      blockingReason = "mixed_cast";
    } else if (fusionNoCertainInput) {
      blockingReason = "dim_light";
    } else if (report.fusion && report.fusion.fusedUncertaintyL >= 6.0) {
      blockingReason = "dim_light";
    } else {
      blockingReason = "low_confidence";
    }
  }

  const level: AnalysisConfidenceResult["level"] =
    score >= 82 ? "high" : score >= CONFIDENCE_CERTAINTY_THRESHOLD ? "medium" : "low";
  const label = noSkinEvidence
    ? "Không tìm thấy vùng da để đo"
    : !isCertain
      ? "Chưa đủ chắc chắn (<75%)"
      : level === "high"
        ? "Ảnh rõ nét"
        : "Đủ chuẩn chốt màu";

  return {
    score,
    threshold: CONFIDENCE_CERTAINTY_THRESHOLD,
    isCertain,
    blockingReason,
    level,
    label,
    lightingNote,
    factors: [
      {
        id: "lighting",
        label: "Ánh sáng gốc",
        valueLabel: lightingValueLabel,
        score: lightingScore,
        status: statusFromScore(lightingScore),
      },
      {
        id: "landmarks",
        label: "Nhận diện mặt",
        valueLabel: landmarkValueLabel,
        score: landmarkScore,
        status: statusFromScore(landmarkScore),
      },
      {
        id: "skin_area",
        label: "Vùng da đo",
        valueLabel: sampleValueLabel,
        score: sampleScore,
        status: statusFromScore(sampleScore),
      },
      {
        id: "season_clarity",
        label: "Độ rõ mùa màu",
        valueLabel: seasonValueLabel,
        score: seasonClarityScore,
        status: statusFromScore(seasonClarityScore),
      },
    ],
  };
}
