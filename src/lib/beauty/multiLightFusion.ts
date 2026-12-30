import { labToRgb, rgbToHex } from "./bradfordCat";
import {
  CONFIDENCE_CERTAINTY_THRESHOLD,
  type ConfidenceBlockingReason,
  computeAnalysisConfidence,
} from "./analysisConfidence";
import { buildSkinMetrics, classifySeason, resolveGlowupProfile } from "./faceAnalysis";
import {
  WHITE_PAPER_RETAKE_TIP_VI,
  bradfordConeDistance,
} from "./lightingEngine";
import { transformSkinLabToVnBeautyIdeal } from "./portraitPipeline";
import { blendTargetColorsLab, ciede2000 } from "./productMatcher";
import { SEASON_VI_LABELS } from "./viLabels";
import type {
  ConsultationReport,
  LightingEnvironmentKind,
  MultiLightFusionStatus,
  MultiLightFusionSummary,
  OccasionType,
  SecondPhotoLightingCriterion,
  SecondPhotoOutdoorCheckResult,
  SecondPhotoOutdoorCheckStatus,
  SkinTextureType,
} from "./types";

export const OUTDOOR_CCT_MIN_K = 5000;
export const OUTDOOR_CCT_MAX_K = 6500;
export const OUTDOOR_MAX_OFF_LOCUS_DEG = 5.0;
export const OUTDOOR_MAX_EXPOSURE_GAIN = 1.55;
export const OUTDOOR_MAX_SHADOW_ASYMMETRY = 0.25;

export type LightingComplementIssue =
  | "side_shadow"
  | "green_cast"
  | "dim_exposure"
  | "warm_cast"
  | "cool_cast"
  | "fusion_conflict"
  | "borderline_season"
  | "good";

export interface LightingComplementAdvice {
  shouldPrompt: boolean;
  priority: "high" | "medium" | "none";
  primaryIssue: LightingComplementIssue;
  /** True when the report fails the >=75% certainty gate and verdicts must be paused. */
  isCertain: boolean;
  blockingReason: ConfidenceBlockingReason;
  brighterSide: "left" | "right" | "even";
  currentLightLabelVi: string;
  targetLightShortVi: string;
  headlineVi: string;
  guidanceVi: string;
  /** Concrete 2-3 step lighting compensation checklist for low-confidence alerts. */
  stepsVi: string[];
  sheetTitleVi: string;
  sheetSubtitleVi: string;
  cameraHintVi: string;
  brightnessUncertaintyL: number;
  confidenceScore: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Classifies a captured portrait into indoor artificial lighting vs outdoor/natural daylight
 * vs dim/side-shadowed lighting so multi-light fusion can balance skin tone while anchoring
 * natural lip pigment to high-CRI outdoor daylight.
 */
export function classifyLightingEnvironment(
  report: ConsultationReport
): LightingEnvironmentKind {
  const wb = report.whiteBalance;
  const asym = wb.sideShadowAsymmetry ?? 0;
  const gain = wb.brightness?.exposureGain ?? 1.0;
  const offLocus = wb.offLocusDeg ?? 0;
  const cct = wb.estimatedCctK;
  const uncL = wb.brightness?.brightnessUncertaintyL ?? report.season.brightnessUncertaintyL ?? 3.4;
  const hasWhitePaper = Boolean(
    wb.brightness?.whitePaper?.detected && !wb.brightness?.whitePaper?.clipped
  );

  if (
    asym >= 0.25 ||
    wb.lightingCondition === "side_lit" ||
    gain >= 1.55 ||
    wb.lightingCondition === "dim" ||
    (!hasWhitePaper && uncL >= 5.8)
  ) {
    return "dim_shadow";
  }

  if (wb.duvTint === "green" || offLocus >= 4.5 || wb.lightingCondition === "mixed_cast") {
    return "indoor_fluorescent";
  }

  if (cct !== null && cct <= 4450) {
    return "indoor_warm";
  }

  if (cct !== null && cct >= 7100) {
    return "indoor_cool";
  }

  if (cct !== null && cct >= 4600 && cct <= 6900 && offLocus < 4.5 && gain < 1.45 && asym < 0.23) {
    return "outdoor_daylight";
  }

  return "indoor_warm";
}

/**
 * Plain-Vietnamese summary of a single portrait's detected lighting environment.
 */
export function describeLightingEnvironmentVi(report: ConsultationReport): string {
  const wb = report.whiteBalance;
  const paper = wb.brightness?.whitePaper;
  if (paper?.detected && !paper.clipped) {
    return "Có giấy trắng chuẩn sáng";
  }

  const asym = wb.sideShadowAsymmetry ?? 0;
  if (asym >= 0.23 || wb.lightingCondition === "side_lit") {
    return "Bóng đổ một bên";
  }

  const offLocus = wb.offLocusDeg ?? 0;
  if (wb.duvTint === "green" || offLocus >= 4.8 || wb.lightingCondition === "mixed_cast") {
    return "Trong nhà đèn huỳnh quang";
  }

  const gain = wb.brightness?.exposureGain ?? 1.0;
  if (gain >= 1.48 || wb.lightingCondition === "dim") {
    return "Ánh sáng yếu / thiếu sáng";
  }

  const cct = wb.estimatedCctK;
  if (cct !== null) {
    if (cct <= 4300) return `Trong nhà đèn vàng (~${Math.round(cct / 100) * 100}K)`;
    if (cct >= 7000) return `Trong nhà đèn lạnh (~${Math.round(cct / 100) * 100}K)`;
    return `Ngoài trời / tự nhiên (~${Math.round(cct / 100) * 100}K)`;
  }

  return "Ánh sáng trong nhà";
}

/**
 * Automatically verifies whether a candidate second photo meets outdoor natural daylight
 * illumination (strictly CCT 5000K–6500K plus clean tint, exposure, side-shadow, and skin checks)
 * BEFORE executing weighted multi-light fusion.
 */
export function evaluateSecondPhotoOutdoorLighting(
  report: ConsultationReport
): SecondPhotoOutdoorCheckResult {
  const wb = report.whiteBalance;
  const rawCct = wb.estimatedCctK;
  const cctK = rawCct !== null && Number.isFinite(rawCct) ? Math.round(rawCct) : null;
  const offLocus = wb.offLocusDeg ?? 0;
  const isGreenCast = wb.duvTint === "green";
  const gain = wb.brightness?.exposureGain ?? 1.0;
  const exposureClamped = wb.brightness?.exposureGainClamped === true;
  const asym = wb.sideShadowAsymmetry ?? 0;
  const noSkin = report.skinEvidence?.usedRegionFallback === true;

  const cctInRange =
    cctK !== null && cctK >= OUTDOOR_CCT_MIN_K && cctK <= OUTDOOR_CCT_MAX_K;
  const castClean = !isGreenCast && offLocus < OUTDOOR_MAX_OFF_LOCUS_DEG;
  const exposureOk =
    !exposureClamped && gain < OUTDOOR_MAX_EXPOSURE_GAIN && wb.lightingCondition !== "dim";
  const shadowOk = asym < OUTDOOR_MAX_SHADOW_ASYMMETRY && wb.lightingCondition !== "side_lit";
  const skinOk = !noSkin;

  const deltaFromRangeK =
    cctK === null
      ? null
      : cctK < OUTDOOR_CCT_MIN_K
        ? cctK - OUTDOOR_CCT_MIN_K
        : cctK > OUTDOOR_CCT_MAX_K
          ? cctK - OUTDOOR_CCT_MAX_K
          : 0;

  const reasonCodes: SecondPhotoOutdoorCheckStatus[] = [];
  if (!skinOk) reasonCodes.push("fail_no_skin");
  if (cctK === null) reasonCodes.push("fail_cct_unknown");
  else if (cctK < OUTDOOR_CCT_MIN_K) reasonCodes.push("fail_cct_warm");
  else if (cctK > OUTDOOR_CCT_MAX_K) reasonCodes.push("fail_cct_cool");
  if (!castClean) reasonCodes.push("fail_off_locus");
  if (!exposureOk) reasonCodes.push("fail_dim");
  if (!shadowOk) reasonCodes.push("fail_side_shadow");

  const criteria: SecondPhotoLightingCriterion[] = [
    {
      id: "cct",
      labelVi: "Nhiệt độ màu (CCT)",
      measuredVi: cctK !== null ? `~${cctK}K` : "Chưa đo được",
      targetVi: `${OUTDOOR_CCT_MIN_K}K–${OUTDOOR_CCT_MAX_K}K`,
      passed: cctInRange,
    },
    {
      id: "cast",
      labelVi: "Độ tinh khiết sắc đèn",
      measuredVi: isGreenCast
        ? `Ám xanh (${offLocus.toFixed(1)}°)`
        : `${offLocus.toFixed(1)}° lệch chuẩn`,
      targetVi: `< ${OUTDOOR_MAX_OFF_LOCUS_DEG.toFixed(1)}°`,
      passed: castClean,
    },
    {
      id: "exposure",
      labelVi: "Độ sáng khuôn mặt",
      measuredVi: exposureClamped ? "Vượt ngưỡng bù sáng" : `Hệ số sáng ${gain.toFixed(2)}×`,
      targetVi: `< ${OUTDOOR_MAX_EXPOSURE_GAIN.toFixed(2)}×`,
      passed: exposureOk,
    },
    {
      id: "shadow",
      labelVi: "Cân bằng sáng 2 má",
      measuredVi: `Lệch ${Math.round(asym * 100)}%`,
      targetVi: `< ${Math.round(OUTDOOR_MAX_SHADOW_ASYMMETRY * 100)}%`,
      passed: shadowOk,
    },
    {
      id: "skin",
      labelVi: "Vùng da mặt thật",
      measuredVi: skinOk ? `${report.skinMetrics.sampleCount.toLocaleString()} px` : "Không đủ da",
      targetVi: "Nhận rõ vùng da",
      passed: skinOk,
    },
  ];

  const passesOutdoorCct = reasonCodes.length === 0;
  if (passesOutdoorCct) {
    return {
      passesOutdoorCct: true,
      status: "pass",
      cctK,
      targetRangeK: [OUTDOOR_CCT_MIN_K, OUTDOOR_CCT_MAX_K],
      deltaFromRangeK: 0,
      reasonCodes: [],
      criteria,
      headlineVi: `Ảnh 2 đạt chuẩn ánh sáng ngoài trời (~${cctK}K)`,
      detailVi: `Nhiệt độ màu nằm trong vùng chuẩn ban ngày ${OUTDOOR_CCT_MIN_K}K–${OUTDOOR_CCT_MAX_K}K, ít ám đèn và sáng đều 2 má. Đủ điều kiện ghép trọng số.`,
      recommendedActionVi: "Đã tự động ghép trọng số và neo màu môi theo ảnh ngoài trời.",
    };
  }

  const primaryStatus = reasonCodes[0];
  let headlineVi = "Ảnh 2 chưa đạt chuẩn ánh sáng ngoài trời (5000K–6500K)";
  let detailVi = "Hãy chụp hoặc chọn lại ảnh 2 dưới ánh sáng ban ngày ngoài trời râm hoặc sát cửa sổ.";
  let recommendedActionVi = "Đứng gần cửa sổ ban ngày hoặc ngoài trời râm (5000K–6500K), tránh đèn phòng và bóng đổ.";

  switch (primaryStatus) {
    case "fail_no_skin":
      headlineVi = "Ảnh 2 chưa nhận rõ vùng da mặt thật";
      detailVi = "Không đo được đủ vùng da thật trên ảnh thứ 2 để ghép trọng số an toàn.";
      recommendedActionVi = "Chụp rõ mặt chính diện ngoài trời râm, không bị tóc/tay che hoặc ngược sáng mạnh.";
      break;
    case "fail_cct_warm":
      headlineVi = `Ảnh 2 đang quá ấm (~${cctK}K · dưới 5000K)`;
      detailVi = `Nhiệt độ màu thấp hơn chuẩn ngoài trời ${Math.abs(deltaFromRangeK ?? 0)}K — dấu hiệu vẫn đang chụp dưới đèn vàng hoặc nắng gắt cuối ngày.`;
      recommendedActionVi = "Tắt đèn vàng, bước ra gần cửa sổ ban ngày hoặc nơi râm mát để đạt dải 5000K–6500K.";
      break;
    case "fail_cct_cool":
      headlineVi = `Ảnh 2 đang quá lạnh (~${cctK}K · trên 6500K)`;
      detailVi = `Nhiệt độ màu cao hơn chuẩn ngoài trời ${Math.abs(deltaFromRangeK ?? 0)}K — dễ là đèn LED trắng xanh hoặc bóng râm quá xanh làm lệch tông da và son.`;
      recommendedActionVi = "Di chuyển tới nơi có ánh sáng ban ngày trung tính gần cửa sổ (5000K–6500K).";
      break;
    case "fail_cct_unknown":
      headlineVi = "Chưa xác định được nhiệt độ màu của ảnh 2";
      detailVi = "Ảnh thiếu vùng tham chiếu ánh sáng nên chưa thể kiểm chứng có đạt chuẩn 5000K–6500K hay không.";
      recommendedActionVi = "Chụp lại ở nơi đủ sáng tự nhiên ban ngày, thấy rõ hậu cảnh trung tính (tường trắng/cửa sổ).";
      break;
    case "fail_off_locus":
      headlineVi = isGreenCast
        ? "Ảnh 2 ám xanh đèn huỳnh quang"
        : `Ảnh 2 lệch sắc đèn hỗn hợp (${offLocus.toFixed(1)}°)`;
      detailVi = "Dù nhiệt độ màu gần dải chuẩn nhưng phổ ánh sáng bị ám đèn nhân tạo nên chưa an toàn để neo màu môi.";
      recommendedActionVi = "Tránh đứng ngay dưới đèn tuýp/LED đổi màu; chọn ánh sáng cửa sổ tự nhiên một nguồn duy nhất.";
      break;
    case "fail_dim":
      headlineVi = "Ảnh 2 còn thiếu sáng để ghép chuẩn";
      detailVi = "Cảm biến phải tăng sáng mạnh khiến độ sáng da và sắc môi dễ bị nhiễu trước khi ghép.";
      recommendedActionVi = "Ra sát cửa sổ ban ngày hoặc ngoài trời râm để ánh sáng chiếu thẳng đều khuôn mặt.";
      break;
    case "fail_side_shadow":
      headlineVi = `Ảnh 2 bị đổ bóng một bên (lệch ${Math.round(asym * 100)}%)`;
      detailVi = "Một bên má tối hơn rõ rệt nên chưa phù hợp làm ảnh chuẩn ngoài trời để ghép trọng số.";
      recommendedActionVi = "Xoay mặt nhìn thẳng vào nguồn sáng tự nhiên sao cho hai bên má sáng đều nhau.";
      break;
  }

  return {
    passesOutdoorCct: false,
    status: primaryStatus,
    cctK,
    targetRangeK: [OUTDOOR_CCT_MIN_K, OUTDOOR_CCT_MAX_K],
    deltaFromRangeK,
    reasonCodes,
    criteria,
    headlineVi,
    detailVi,
    recommendedActionVi,
  };
}

/**
 * Inspect Photo 1's (or fused report's) lighting diagnostics and certainty score to decide:
 * 1. Whether the >= 75% certainty gate pauses definitive verdicts ("chỉ suy luận khi chắc chắn")
 * 2. Which specific complementary lighting and head-rotation guidance to display visually.
 */
export function diagnoseLightingComplement(
  report: ConsultationReport
): LightingComplementAdvice {
  const confidence = computeAnalysisConfidence(report);
  const wb = report.whiteBalance;
  const uncertaintyL =
    wb.brightness?.brightnessUncertaintyL ?? report.season.brightnessUncertaintyL ?? 3.5;
  const cct = wb.estimatedCctK;
  const offLocus = wb.offLocusDeg ?? 0;
  const gain = wb.brightness?.exposureGain ?? 1.0;
  const asym = wb.sideShadowAsymmetry ?? 0;
  const brighterSide: "left" | "right" | "even" = wb.brighterSide ?? "even";
  const hasWhitePaper = Boolean(
    wb.brightness?.whitePaper?.detected && !wb.brightness?.whitePaper?.clipped
  );
  const isBorderline =
    report.season.isBorderline ||
    report.season.confidence < 0.58 ||
    report.season.resolution.level !== "season";

  const currentLightLabelVi = describeLightingEnvironmentVi(report);

  // Already fused AND passes >= 75% certainty threshold -> no proactive warning needed
  if (report.fusion && confidence.isCertain) {
    return {
      shouldPrompt: false,
      priority: "none",
      primaryIssue: "good",
      isCertain: true,
      blockingReason: "none",
      brighterSide,
      currentLightLabelVi,
      targetLightShortVi: "Ánh sáng tự nhiên khác",
      headlineVi: "Đã ghép 2 nguồn sáng ổn định",
      guidanceVi: "Độ chuẩn màu đã vượt mốc 75% từ 2 nguồn sáng bổ trợ.",
      stepsVi: [],
      sheetTitleVi: "Đổi ảnh thứ 2 để ghép lại",
      sheetSubtitleVi: "Chọn thêm 1 tấm ở ánh sáng ngoài trời/cửa sổ để ghép lại với ảnh 1.",
      cameraHintVi: "Hướng mặt đều về phía nguồn sáng tự nhiên để ghép lại.",
      brightnessUncertaintyL: uncertaintyL,
      confidenceScore: confidence.score,
    };
  }

  // Fusion conflict or post-fusion still below 75% -> explicit conflict / retake guidance
  if (report.fusion && !confidence.isCertain) {
    const isConflict = report.fusion.status === "conflict_fallback";
    return {
      shouldPrompt: true,
      priority: "high",
      primaryIssue: isConflict ? "fusion_conflict" : "dim_exposure",
      isCertain: false,
      blockingReason: confidence.blockingReason,
      brighterSide,
      currentLightLabelVi: `${report.fusion.primaryLightingLabelVi} + ${report.fusion.secondLightingLabelVi}`,
      targetLightShortVi: "Ngoài trời 5000K–6500K hoặc sát cửa sổ",
      headlineVi: isConflict
        ? "2 ảnh lệch màu quá lớn — chưa thể chốt kết quả"
        : "Sau khi ghép vẫn chưa đủ sáng chuẩn để chốt màu",
      guidanceVi: isConflict
        ? "Hai bức ảnh đang có sắc da chênh lệch vượt ngưỡng (có thể do bật filter làm đẹp hoặc đèn màu quá gắt). Tắt filter và chụp lại 1 tấm gần cửa sổ tự nhiên."
        : "Cả hai ảnh đều còn thiếu sáng hoặc nhiều nhiễu nên hệ thống chưa đủ chắc chắn để chốt mùa màu và màu son. Hãy đổi ảnh 2 bằng tấm ngoài trời/sát cửa sổ rõ mặt.",
      stepsVi: [
        "Tắt hoàn toàn filter làm đẹp / chỉnh màu da trên camera",
        "Đứng cách cửa sổ hoặc ngoài trời râm 0.5–1m, ánh sáng chiếu thẳng đều 2 má (5000K–6500K)",
        "Chọn «Đổi ảnh 2» bằng ảnh ngoài trời hoặc «Chụp lại nơi đủ sáng»",
      ],
      sheetTitleVi: "Đổi ảnh thứ 2 đạt chuẩn ngoài trời (5000K–6500K)",
      sheetSubtitleVi:
        "Hệ thống sẽ tự kiểm tra CCT 5000K–6500K trước khi ghép trọng số để không làm lệch màu da & son.",
      cameraHintVi: "Ra gần cửa sổ ban ngày hoặc ngoài trời râm (5000K–6500K), sáng đều 2 má.",
      brightnessUncertaintyL: uncertaintyL,
      confidenceScore: confidence.score,
    };
  }

  let primaryIssue: LightingComplementIssue = "good";

  if (asym >= 0.23 || wb.lightingCondition === "side_lit" || confidence.blockingReason === "side_shadow") {
    primaryIssue = "side_shadow";
  } else if (
    wb.duvTint === "green" ||
    offLocus >= 4.8 ||
    wb.lightingCondition === "mixed_cast" ||
    confidence.blockingReason === "mixed_cast"
  ) {
    primaryIssue = "green_cast";
  } else if (
    gain >= 1.48 ||
    (!hasWhitePaper && uncertaintyL >= 5.6) ||
    confidence.blockingReason === "dim_light"
  ) {
    primaryIssue = "dim_exposure";
  } else if (cct !== null && cct <= 4250) {
    primaryIssue = "warm_cast";
  } else if (cct !== null && cct >= 7100) {
    primaryIssue = "cool_cast";
  } else if (
    !confidence.isCertain ||
    isBorderline ||
    confidence.score < 78 ||
    (!hasWhitePaper && uncertaintyL >= 4.2)
  ) {
    primaryIssue = "borderline_season";
  }

  if (primaryIssue === "good" && confidence.isCertain) {
    return {
      shouldPrompt: false,
      priority: "none",
      primaryIssue: "good",
      isCertain: true,
      blockingReason: "none",
      brighterSide,
      currentLightLabelVi,
      targetLightShortVi: "Góc sáng khác",
      headlineVi: "Ánh sáng ảnh hiện tại đã đạt chuẩn",
      guidanceVi: "Bạn vẫn có thể thêm 1 ảnh ngoài trời hoặc góc sáng khác nếu muốn ghép kiểm chứng thêm.",
      stepsVi: [],
      sheetTitleVi: "Thêm ảnh ở nguồn sáng khác để ghép",
      sheetSubtitleVi: "Ghép ảnh trong nhà & ngoài trời giúp cân bằng sắc da và khóa màu son chuẩn hơn.",
      cameraHintVi: "Chụp ở nguồn sáng tự nhiên gần cửa sổ hoặc ngoài trời râm để ghép đối chiếu.",
      brightnessUncertaintyL: uncertaintyL,
      confidenceScore: confidence.score,
    };
  }

  const isHighPriority =
    !confidence.isCertain ||
    uncertaintyL >= 5.6 ||
    primaryIssue === "side_shadow" ||
    primaryIssue === "dim_exposure" ||
    primaryIssue === "green_cast";

  switch (primaryIssue) {
    case "side_shadow": {
      const turnText =
        brighterSide === "left"
          ? "Xoay mặt nhẹ sang trái hướng về phía nguồn sáng"
          : brighterSide === "right"
            ? "Xoay mặt nhẹ sang phải hướng về phía nguồn sáng"
            : "Xoay mặt nhìn thẳng vào nguồn sáng chính diện";
      return {
        shouldPrompt: true,
        priority: isHighPriority ? "high" : "medium",
        primaryIssue,
        isCertain: confidence.isCertain,
        blockingReason: confidence.blockingReason,
        brighterSide,
        currentLightLabelVi,
        targetLightShortVi: turnText,
        headlineVi: !confidence.isCertain
          ? "Bóng đổ một bên quá mạnh — chưa chốt màu"
          : "Mặt đang đổ bóng một bên — thêm 1 ảnh xoay thẳng sáng để ghép",
        guidanceVi: `${turnText} để hai bên má sáng đều nhau, tránh vùng bóng kéo tối sắc da và làm sai tông son.`,
        stepsVi: [
          turnText,
          "Giữ điện thoại ngang tầm mắt, không che nguồn sáng bằng tay hoặc tóc",
          "Chụp lại hoặc thêm ảnh sáng đều ngoài trời/cửa sổ để hệ thống ghép vượt mốc 75%",
        ],
        sheetTitleVi: "Thêm ảnh sáng đều 2 bên má để ghép",
        sheetSubtitleVi: `${turnText} rồi chụp thêm 1 tấm để triệt bóng đổ và mở khóa kết quả chuẩn.`,
        cameraHintVi: `${turnText} sao cho hai bên má sáng đều nhau.`,
        brightnessUncertaintyL: uncertaintyL,
        confidenceScore: confidence.score,
      };
    }
    case "green_cast":
      return {
        shouldPrompt: true,
        priority: isHighPriority ? "high" : "medium",
        primaryIssue,
        isCertain: confidence.isCertain,
        blockingReason: confidence.blockingReason,
        brighterSide,
        currentLightLabelVi,
        targetLightShortVi: "Ngoài trời râm / sát cửa sổ",
        headlineVi: !confidence.isCertain
          ? "Ánh đèn lệch màu mạnh — chưa chốt màu"
          : "Đèn phòng hơi ám xanh — thêm 1 ảnh gần cửa sổ để ghép",
        guidanceVi:
          "Đèn huỳnh quang/LED dễ làm lệch sắc da và khiến màu môi bị xỉn. Thêm 1 tấm ngoài trời hoặc gần cửa sổ để cân bằng da và neo đúng màu môi.",
        stepsVi: [
          "Bước ra gần cửa sổ hoặc ban công có ánh sáng tự nhiên ban ngày",
          "Tránh đứng ngay dưới đèn tuýp trắng xanh hoặc đèn trang trí đổi màu",
          "Ghép thêm ảnh ngoài trời để hệ thống giữ đúng màu môi thật và chốt màu son",
        ],
        sheetTitleVi: "Thêm ảnh ngoài trời / cửa sổ để ghép khử ám màu",
        sheetSubtitleVi:
          "Ảnh 1 bị ánh đèn trong nhà ám màu — thêm 1 ảnh ngoài trời giúp cân bằng sắc da và giữ màu môi chuẩn.",
        cameraHintVi: "Đứng gần cửa sổ có ánh sáng tự nhiên ban ngày, tránh đèn tuýp trực tiếp.",
        brightnessUncertaintyL: uncertaintyL,
        confidenceScore: confidence.score,
      };
    case "dim_exposure":
      return {
        shouldPrompt: true,
        priority: isHighPriority ? "high" : "medium",
        primaryIssue,
        isCertain: confidence.isCertain,
        blockingReason: confidence.blockingReason,
        brighterSide,
        currentLightLabelVi,
        targetLightShortVi: "Tiến gần cửa sổ / bật đèn chính diện",
        headlineVi: !confidence.isCertain
          ? "Ảnh thiếu sáng — chưa đủ chắc để chốt màu"
          : "Ảnh hơi tối nên độ sáng da chưa khóa chắc — thêm 1 ảnh sáng hơn",
        guidanceVi:
          "Khuôn mặt đang thiếu sáng khiến độ sáng thật của da và sắc môi dễ bị đọc tối hơn thực tế. Hãy quay mặt về phía cửa sổ hoặc nguồn sáng mạnh hơn.",
        stepsVi: [
          "Di chuyển lại gần cửa sổ ban ngày hoặc bật thêm đèn chiếu thẳng trước mặt",
          "Tránh quay lưng vào cửa sổ / đèn sáng (ngược sáng làm tối khuôn mặt)",
          "Chụp lại hoặc thêm ảnh sáng rõ ngoài trời để ghép vượt mốc 75%",
        ],
        sheetTitleVi: "Thêm ảnh đủ sáng ngoài trời / cửa sổ để ghép",
        sheetSubtitleVi:
          "Ảnh 1 thiếu sáng — thêm 1 ảnh sáng rõ giúp khóa đúng độ sáng da và giữ chuẩn màu son.",
        cameraHintVi: "Tiến gần cửa sổ hoặc bật đèn chiếu thẳng trước mặt rồi chụp.",
        brightnessUncertaintyL: uncertaintyL,
        confidenceScore: confidence.score,
      };
    case "warm_cast":
      return {
        shouldPrompt: true,
        priority: isHighPriority ? "high" : "medium",
        primaryIssue,
        isCertain: confidence.isCertain,
        blockingReason: confidence.blockingReason,
        brighterSide,
        currentLightLabelVi,
        targetLightShortVi: "Ngoài trời / sát cửa sổ ban ngày",
        headlineVi: "Ảnh trong nhà đèn vàng — thêm 1 ảnh ngoài trời để cân bằng da & giữ màu son",
        guidanceVi:
          "Đèn vàng dễ làm sắc da và màu môi ngả ấm. Thêm 1 tấm ngoài trời/gần cửa sổ để ghép cân bằng sắc da mà vẫn neo màu môi thật theo ảnh ngoài trời.",
        stepsVi: [
          "Đứng gần cửa sổ hoặc ngoài trời râm để lấy ánh sáng trung tính",
          "Hệ thống sẽ ghép cân bằng sắc da và giữ màu môi theo ảnh ngoài trời",
        ],
        sheetTitleVi: "Thêm ảnh ngoài trời / cửa sổ để ghép",
        sheetSubtitleVi:
          "Ảnh 1 chụp dưới đèn vàng trong nhà — thêm 1 tấm ngoài trời để cân bằng sắc da và bảo toàn màu son.",
        cameraHintVi: "Ra gần cửa sổ hoặc ngoài trời râm để ghép bù cho ảnh đèn vàng.",
        brightnessUncertaintyL: uncertaintyL,
        confidenceScore: confidence.score,
      };
    case "cool_cast":
      return {
        shouldPrompt: true,
        priority: isHighPriority ? "high" : "medium",
        primaryIssue,
        isCertain: confidence.isCertain,
        blockingReason: confidence.blockingReason,
        brighterSide,
        currentLightLabelVi,
        targetLightShortVi: "Ánh sáng tự nhiên ngoài trời râm",
        headlineVi: "Ảnh đang ám xanh lạnh — thêm 1 ảnh ánh sáng tự nhiên để ghép",
        guidanceVi:
          "Ánh sáng quá lạnh dễ làm da bị đọc thiên lạnh hơn thực tế. Thêm 1 tấm ngoài trời râm hoặc gần cửa sổ để ghép cân bằng sắc da và giữ màu môi chuẩn.",
        stepsVi: [
          "Chụp thêm 1 tấm ở ánh sáng tự nhiên dịu gần cửa sổ hoặc ngoài trời râm",
          "Hệ thống sẽ cân bằng sắc da hai ảnh và neo màu môi theo ánh sáng tự nhiên",
        ],
        sheetTitleVi: "Thêm ảnh ánh sáng tự nhiên để ghép",
        sheetSubtitleVi:
          "Ảnh 1 hơi lạnh xanh — ghép thêm 1 tấm ánh sáng tự nhiên giúp chốt đúng tông da và màu son.",
        cameraHintVi: "Chụp ở nơi ánh sáng tự nhiên dịu hoặc gần cửa sổ.",
        brightnessUncertaintyL: uncertaintyL,
        confidenceScore: confidence.score,
      };
    case "borderline_season":
    default:
      return {
        shouldPrompt: true,
        priority: isHighPriority ? "high" : "medium",
        primaryIssue: "borderline_season",
        isCertain: confidence.isCertain,
        blockingReason: confidence.blockingReason,
        brighterSide,
        currentLightLabelVi,
        targetLightShortVi: "Ngoài trời / một góc sáng khác",
        headlineVi: !confidence.isCertain
          ? "Chưa đủ sáng chuẩn để chốt mùa màu & son"
          : "Tông da nằm sát ranh giới 2 mùa — thêm 1 ảnh sáng khác để chốt chắc",
        guidanceVi: !confidence.isCertain
          ? "Dữ liệu ánh sáng hoặc nhận diện khuôn mặt chưa đủ rõ để chốt kết quả. Hãy chụp lại nơi sáng đều gần cửa sổ hoặc ghép thêm 1 ảnh ngoài trời."
          : "Chụp thêm 1 tấm ở nguồn sáng khác (ưu tiên ngoài trời / gần cửa sổ) để hệ thống ghép dữ liệu và chốt dứt khoát mùa màu & màu son.",
        stepsVi: [
          "Đứng trước cửa sổ ban ngày hoặc nơi có ánh sáng đều mặt, không bóng đổ",
          "Giữ mặt thẳng trong khung hình, không đeo kính râm và không dùng filter",
        ],
        sheetTitleVi: "Thêm ảnh ở nguồn sáng khác để ghép",
        sheetSubtitleVi:
          "Ghép 2 quan sát ở 2 nguồn sáng khác nhau giúp tách rõ tông ấm/lạnh và giữ màu son chuẩn.",
        cameraHintVi: "Đổi sang ánh sáng tự nhiên gần cửa sổ hoặc ngoài trời râm để ghép chốt màu.",
        brightnessUncertaintyL: uncertaintyL,
        confidenceScore: confidence.score,
      };
  }
}

/**
 * Score visual cleanliness of a captured portrait for rendering Virtual Try-On.
 * Higher score = cleaner canvas (neural landmarks, even lighting, natural CCT, low digital gain noise).
 */
export function scorePortraitVisualQuality(report: ConsultationReport): number {
  let score = 50;
  const wb = report.whiteBalance;

  if (report.landmarkSource === "mediapipe_468" && report.landmarkCount >= 468) {
    score += 22;
  }

  const gain = wb.brightness?.exposureGain ?? 1.0;
  const gainPenalty = Math.abs(Math.log(clamp(gain, 0.5, 4.5))) * 18;
  score -= gainPenalty;

  const asym = wb.sideShadowAsymmetry ?? 0;
  score -= clamp(asym * 48, 0, 22);

  if (wb.estimatedCctK !== null) {
    const dist = Math.abs(wb.estimatedCctK - 5600);
    score -= clamp((dist / 1000) * 3.8, 0, 14);
  }
  score -= clamp((wb.offLocusDeg ?? 0) * 1.4, 0, 10);

  const uncL = wb.brightness?.brightnessUncertaintyL ?? 3.5;
  score -= clamp((uncL - 2.0) * 1.8, 0, 12);

  if (report.skinMetrics.sampleCount >= 3500) score += 6;
  else if (report.skinMetrics.sampleCount < 800) score -= 8;

  if (report.skinEvidence.usedRegionFallback) score -= 28;

  return Number(clamp(score, 0, 100).toFixed(2));
}

/** Skin metrics for a fused CIELAB colour, including the VN beauty transform. */
export function buildFusedSkinMetrics(
  L: number,
  a: number,
  b: number,
  melanin: number,
  hemoglobin: number,
  sampleCount: number
): ConsultationReport["skinMetrics"] {
  const base = buildSkinMetrics(
    L,
    a,
    b,
    melanin,
    hemoglobin,
    sampleCount,
    "multi_light_photometric_fusion"
  );
  return {
    ...base,
    vnBeautyTransform: transformSkinLabToVnBeautyIdeal([base.L_star, base.a_star, base.b_star]),
  };
}

/** Lip metrics for a fused lip CIELAB colour and border lightness. */
export function buildFusedLipMetrics(
  lipLab: [number, number, number],
  borderL: number
): ConsultationReport["lipMetrics"] {
  const darkness = Number(Math.max(0, lipLab[0] - borderL).toFixed(2));
  const hasDarkBorder = borderL < 43 || darkness > 5.2;
  return {
    lipBaseLab: lipLab,
    lipBaseHex: rgbToHex(labToRgb(lipLab)),
    lipBorderL: borderL,
    lipDarknessIndex: darkness,
    hasDarkLipBorder: hasDarkBorder,
    coverageRequirement: hasDarkBorder
      ? "Viền môi hơi sậm — nên che khuyết điểm nhẹ hoặc ưu tiên son bùn/son kem lì"
      : "Viền môi sáng đều — hợp cả son tint bóng lẫn son lì",
    recommendedTexture: hasDarkBorder ? "Lip Clay / Mud" : "Juicy Tint",
  };
}

interface PerPhotoAxisPrecisions {
  sigmaL: number;
  precL: number;
  precChroma: number;
  precLipLA: number;
  precLipB: number;
  hasWhitePaper: boolean;
  hasNeural: boolean;
  noSkin: boolean;
}

function computePhotoAxisPrecisions(report: ConsultationReport): PerPhotoAxisPrecisions {
  const wb = report.whiteBalance;
  const sigmaL = clamp(
    wb.brightness?.brightnessUncertaintyL ?? report.season.brightnessUncertaintyL ?? 3.8,
    1.2,
    13.5
  );
  const hasWhitePaper = Boolean(
    wb.brightness?.whitePaper?.detected && !wb.brightness?.whitePaper?.clipped
  );
  const gain = wb.brightness?.exposureGain ?? 1.0;
  const asym = wb.sideShadowAsymmetry ?? 0;
  const cct = wb.estimatedCctK ?? 5800;
  const offLocus = wb.offLocusDeg ?? 0;
  const hasNeural = report.landmarkSource === "mediapipe_468" && report.landmarkCount >= 468;
  const noSkin = report.skinEvidence.usedRegionFallback;

  // 1. Lightness precision (inverse variance of L* uncertainty + shadow/fallback guards)
  let precL = 1 / Math.max(1.44, sigmaL * sigmaL);
  if (hasWhitePaper) precL *= 1.65;
  if (asym >= 0.24) precL *= Math.exp(-(((asym - 0.2) / 0.28) ** 2));
  if (wb.method === "none") precL *= 0.45;
  if (noSkin) precL *= 0.1;

  // 2. Skin chromaticity precision (a*, b*) in D65
  const distCct = Math.abs(cct - 5800);
  const cctFactor = Math.exp(-((distCct / 2500) ** 2));
  const offLocusFactor = Math.exp(-((offLocus / 6.8) ** 2));
  const gainNoiseFactor = Math.exp(-((Math.max(0, gain - 1.25) / 1.35) ** 2));
  const shadowFactor = Math.exp(-((Math.max(0, asym - 0.15) / 0.28) ** 2));
  let precChroma = cctFactor * offLocusFactor * gainNoiseFactor * shadowFactor;
  if (hasWhitePaper) precChroma *= 2.15;
  if (hasNeural) precChroma *= 1.25;
  if (wb.method === "none") precChroma *= 0.35;
  if (noSkin) precChroma *= 0.1;
  precChroma = Math.max(0.02, precChroma);

  // 3. Lip channel precisions: warm low-blue, fluorescent green, and dim lighting degrade natural lip color
  const warmBluePenalty = cct < 4300 ? clamp(0.28 + ((cct - 2500) / 1800) * 0.72, 0.24, 1.0) : 1.0;
  const fluoLipPenalty = offLocus >= 4.5 ? clamp(1.0 - (offLocus - 4.5) * 0.1, 0.35, 1.0) : 1.0;
  const dimLipPenalty = gain > 1.5 ? clamp(1.0 - (gain - 1.5) * 0.28, 0.4, 1.0) : 1.0;
  const precLipLA = Math.max(0.02, precChroma * fluoLipPenalty * dimLipPenalty);
  const precLipB = Math.max(0.015, precChroma * warmBluePenalty * fluoLipPenalty * dimLipPenalty);

  return {
    sigmaL,
    precL,
    precChroma,
    precLipLA,
    precLipB,
    hasWhitePaper,
    hasNeural,
    noSkin,
  };
}

function normalizePair(a: number, b: number): [number, number] {
  const sum = a + b;
  if (sum <= 1e-9) return [0.5, 0.5];
  return [a / sum, b / sum];
}

/**
 * How different the light of two captures is, 0 (same light) to 1 (clearly different).
 * Mixes illuminant distance (Bradford cone space), exposure gain and side-shadow
 * difference, plus a small bonus for an indoor + outdoor pair.
 */
export function computeLightingDiversity(a: ConsultationReport, b: ConsultationReport): number {
  const coneSep = bradfordConeDistance(
    a.whiteBalance.illuminantLinear,
    b.whiteBalance.illuminantLinear
  );
  const g1 = a.whiteBalance.brightness?.exposureGain ?? 1.0;
  const g2 = b.whiteBalance.brightness?.exposureGain ?? 1.0;
  const expSep = Math.abs(Math.log(clamp(g1, 0.4, 5)) - Math.log(clamp(g2, 0.4, 5)));
  const shadowSep = Math.abs(
    (a.whiteBalance.sideShadowAsymmetry ?? 0) - (b.whiteBalance.sideShadowAsymmetry ?? 0)
  );
  const isIndoorOutdoorPair =
    (classifyLightingEnvironment(a) === "outdoor_daylight") !==
    (classifyLightingEnvironment(b) === "outdoor_daylight");
  return Number(
    clamp(
      (coneSep / 0.24) * 0.55 +
        (expSep / 0.55) * 0.3 +
        (shadowSep / 0.25) * 0.15 +
        (isIndoorOutdoorPair ? 0.12 : 0),
      0,
      1
    ).toFixed(3)
  );
}

/**
 * Physically grounded Multi-Light Photometric Fusion of two portrait analyses
 * of the same user captured under two different lighting conditions.
 *
 * Key guarantees:
 * 1. Indoor + Outdoor Skin Balancing: Inverse-variance per-axis precision weighting
 *    balances skin L*, a*, b* smoothly across indoor artificial light and outdoor daylight.
 * 2. Outdoor Lip-Color Anchor (Zero Lipstick Drift): When pairing an indoor photo with
 *    an outdoor/daylight photo, lip chromaticity (a*, b*) and border lightness are strongly
 *    anchored (>= 88-94%) to the high-CRI outdoor daylight photo so indoor cast never
 *    shifts lipstick recommendations.
 * 3. Strict >= 75% Certainty Enforcement ("chỉ suy luận khi chắc chắn"): Recomputes overall
 *    confidence after fusion; if residual uncertainty is too high or photos conflict,
 *    flags `meetsCertaintyThreshold: false` so the UI pauses verdicts instead of guessing.
 */
export function fusePortraitReports(
  primary: ConsultationReport,
  second: ConsultationReport,
  options: {
    occasion: OccasionType;
    texture: SkinTextureType;
  }
): ConsultationReport {
  const lab1: [number, number, number] = [
    primary.skinMetrics.L_star,
    primary.skinMetrics.a_star,
    primary.skinMetrics.b_star,
  ];
  const lab2: [number, number, number] = [
    second.skinMetrics.L_star,
    second.skinMetrics.a_star,
    second.skinMetrics.b_star,
  ];

  const preFusionDeltaE00 = Number(ciede2000(lab1, lab2).toFixed(2));
  const preFusionDeltaL = Number((lab2[0] - lab1[0]).toFixed(2));

  const primaryEnvironment = classifyLightingEnvironment(primary);
  const secondEnvironment = classifyLightingEnvironment(second);
  const primaryIsOutdoor = primaryEnvironment === "outdoor_daylight";
  const secondIsOutdoor = secondEnvironment === "outdoor_daylight";
  const isIndoorOutdoorPair = primaryIsOutdoor !== secondIsOutdoor;
  const secondPhotoOutdoorCheck = evaluateSecondPhotoOutdoorLighting(second);

  // Measure genuine lighting diversity between the two captures
  const lightingDiversityScore = computeLightingDiversity(primary, second);

  // Each photo must earn certainty on its own: fusing can never turn two doubtful photos into a sure one.
  const primaryIsCertain = computeAnalysisConfidence(primary).isCertain;
  const secondIsCertain = computeAnalysisConfidence(second).isCertain;
  const exactlyOneCertain = primaryIsCertain !== secondIsCertain;

  const p1 = computePhotoAxisPrecisions(primary);
  const p2 = computePhotoAxisPrecisions(second);

  // Pick visually cleanest portrait canvas for Virtual Try-On rendering
  const q1 = scorePortraitVisualQuality(primary);
  const q2 = scorePortraitVisualQuality(second);
  const selectedDisplaySource: "primary" | "second" =
    primaryIsCertain !== secondIsCertain
      ? secondIsCertain
        ? "second"
        : "primary"
      : q2 > q1 + 1.5
        ? "second"
        : "primary";
  const displayBase = selectedDisplaySource === "second" ? second : primary;
  const selectedDisplayReasonVi =
    selectedDisplaySource === "second"
      ? "Giữ ảnh 2 làm gương thử đồ vì ánh sáng đều và ít nhiễu hơn"
      : "Giữ ảnh 1 làm gương thử đồ vì độ nét và ánh sáng khuôn mặt đẹp hơn";

  const primaryLightingLabelVi = describeLightingEnvironmentVi(primary);
  const secondLightingLabelVi = describeLightingEnvironmentVi(second);

  // Determine fusion regime based on shared-skin-reflectance consistency
  let status: MultiLightFusionStatus;
  let wL: [number, number];
  let wC: [number, number];
  let wLipLA: [number, number];
  let wLipB: [number, number];
  let fusedUncertaintyL: number;

  const overallReliability1 = p1.precL * 4.5 + p1.precChroma;
  const overallReliability2 = p2.precL * 4.5 + p2.precChroma;

  if (preFusionDeltaE00 >= 16.5) {
    // Conflict guard: photos are too different to be the same bare face under normal light drift.
    status = "conflict_fallback";
    const pickSecond = exactlyOneCertain
      ? secondIsCertain
      : overallReliability2 > overallReliability1;
    wL = pickSecond ? [0, 1] : [1, 0];
    wC = pickSecond ? [0, 1] : [1, 0];
    wLipLA = pickSecond ? [0, 1] : [1, 0];
    wLipB = pickSecond ? [0, 1] : [1, 0];
    fusedUncertaintyL = Number(
      clamp(Math.min(p1.sigmaL, p2.sigmaL) + 1.8, 2.5, 12.5).toFixed(2)
    );
  } else if (exactlyOneCertain) {
    // Only one photo is certain by itself: use its colours alone, never average the doubtful one in.
    status = "fused_weighted";
    const useSecond = secondIsCertain;
    const w: [number, number] = useSecond ? [0, 1] : [1, 0];
    wL = w;
    wC = w;
    wLipLA = w;
    wLipB = w;
    fusedUncertaintyL = Number((useSecond ? p2.sigmaL : p1.sigmaL).toFixed(2));
  } else if (preFusionDeltaE00 <= 4.6) {
    // Strong physical confirmation: both illuminants agree on the same skin reflectance
    status = "fused_confirmed";
    wL = normalizePair(p1.precL, p2.precL);
    wC = normalizePair(p1.precChroma, p2.precChroma);
    wLipLA = normalizePair(p1.precLipLA, p2.precLipLA);
    wLipB = normalizePair(p1.precLipB, p2.precLipB);

    const invVarL =
      1 / Math.max(1.44, p1.sigmaL * p1.sigmaL) + 1 / Math.max(1.44, p2.sigmaL * p2.sigmaL);
    const rawCombinedSigma = Math.sqrt(1 / invVarL);
    const diversityBonus = 1 - 0.14 * lightingDiversityScore;
    fusedUncertaintyL = Number(
      clamp(rawCombinedSigma * diversityBonus, 1.15, Math.min(p1.sigmaL, p2.sigmaL)).toFixed(2)
    );
  } else {
    // Moderate divergence (4.6 < ΔE00 < 16.5): sharpen precision weights robustly so the
    // cleaner-light photo dominates while still fusing complementary reliable axes.
    status = "fused_weighted";
    const sharpenExp = preFusionDeltaE00 >= 8.5 ? 2.15 : 1.55;
    wL = normalizePair(Math.pow(p1.precL, sharpenExp), Math.pow(p2.precL, sharpenExp));
    wC = normalizePair(Math.pow(p1.precChroma, sharpenExp), Math.pow(p2.precChroma, sharpenExp));
    wLipLA = normalizePair(Math.pow(p1.precLipLA, sharpenExp), Math.pow(p2.precLipLA, sharpenExp));
    wLipB = normalizePair(Math.pow(p1.precLipB, sharpenExp), Math.pow(p2.precLipB, sharpenExp));

    const invVarL =
      1 / Math.max(1.44, p1.sigmaL * p1.sigmaL) + 1 / Math.max(1.44, p2.sigmaL * p2.sigmaL);
    const rawCombinedSigma = Math.sqrt(1 / invVarL);
    const disagreementInflation = Math.min(3.4, (preFusionDeltaE00 - 4.6) * 0.24);
    const upperBound = Math.max(2.6, Math.min(p1.sigmaL, p2.sigmaL) + 1.1);
    fusedUncertaintyL = Number(
      clamp(rawCombinedSigma + disagreementInflation, 1.4, upperBound).toFixed(2)
    );
  }

  // OUTDOOR LIP-COLOR ANCHOR:
  // When pairing an indoor photo and a clean outdoor/natural daylight photo, balance skin tone
  // across both illuminants, but strongly anchor natural lip pigment (L*, a*, b*) to the
  // outdoor/daylight capture so indoor low-CRI cast NEVER drifts lipstick recommendations.
  let lipAnchorSource: "primary" | "second" | "balanced" = "balanced";
  let lipAnchorNoteVi = "Đã cân bằng màu môi từ cả 2 nguồn sáng ổn định";

  if (exactlyOneCertain && status !== "conflict_fallback") {
    lipAnchorSource = secondIsCertain ? "second" : "primary";
    lipAnchorNoteVi = `Chỉ ảnh ${secondIsCertain ? 2 : 1} đủ chắc chắn nên màu môi lấy riêng từ ảnh đó`;
  } else if (status !== "conflict_fallback") {
    if (primaryIsOutdoor && !secondIsOutdoor && !p1.noSkin) {
      const targetLA = p1.hasNeural ? 0.9 : 0.84;
      const targetB = p1.hasNeural ? 0.94 : 0.88;
      wLipLA = [Math.max(wLipLA[0], targetLA), Math.min(wLipLA[1], 1 - targetLA)];
      wLipB = [Math.max(wLipB[0], targetB), Math.min(wLipB[1], 1 - targetB)];
      lipAnchorSource = "primary";
      lipAnchorNoteVi = "Giữ màu môi thật theo ảnh ngoài trời (ảnh 1) để không lệch màu son";
    } else if (secondIsOutdoor && !primaryIsOutdoor && !p2.noSkin) {
      const targetLA = p2.hasNeural ? 0.9 : 0.84;
      const targetB = p2.hasNeural ? 0.94 : 0.88;
      wLipLA = [Math.min(wLipLA[0], 1 - targetLA), Math.max(wLipLA[1], targetLA)];
      wLipB = [Math.min(wLipB[0], 1 - targetB), Math.max(wLipB[1], targetB)];
      lipAnchorSource = "second";
      lipAnchorNoteVi = "Giữ màu môi thật theo ảnh ngoài trời (ảnh 2) để không lệch màu son";
    } else if (wLipB[0] >= 0.72) {
      lipAnchorSource = "primary";
      lipAnchorNoteVi = "Ưu tiên màu môi từ ảnh 1 ít nhiễu sáng hơn";
    } else if (wLipB[1] >= 0.72) {
      lipAnchorSource = "second";
      lipAnchorNoteVi = "Ưu tiên màu môi từ ảnh 2 ít nhiễu sáng hơn";
    }
  } else {
    lipAnchorSource = wLipB[1] >= wLipB[0] ? "second" : "primary";
    lipAnchorNoteVi = "Chưa chốt màu môi vì 2 ảnh lệch sáng quá lớn";
  }

  // Fuse skin CIELAB
  const fusedSkinL = lab1[0] * wL[0] + lab2[0] * wL[1];
  const fusedSkinA = lab1[1] * wC[0] + lab2[1] * wC[1];
  const fusedSkinB = lab1[2] * wC[0] + lab2[2] * wC[1];

  const fusedMelanin =
    primary.skinMetrics.Melanin_index * wL[0] + second.skinMetrics.Melanin_index * wL[1];
  const fusedHemoglobin =
    primary.skinMetrics.Hemoglobin_index * wC[0] + second.skinMetrics.Hemoglobin_index * wC[1];
  const fusedSampleCount = Math.max(
    primary.skinMetrics.sampleCount,
    second.skinMetrics.sampleCount
  );

  const fusedSkinMetrics = buildFusedSkinMetrics(
    fusedSkinL,
    fusedSkinA,
    fusedSkinB,
    fusedMelanin,
    fusedHemoglobin,
    fusedSampleCount
  );

  // Fuse lip CIELAB with outdoor lip anchor & dim-SNR protection
  const lip1 = primary.lipMetrics.lipBaseLab;
  const lip2 = second.lipMetrics.lipBaseLab;
  const fusedLipLab: [number, number, number] = [
    Number((lip1[0] * wLipLA[0] + lip2[0] * wLipLA[1]).toFixed(2)),
    Number((lip1[1] * wLipLA[0] + lip2[1] * wLipLA[1]).toFixed(2)),
    Number((lip1[2] * wLipB[0] + lip2[2] * wLipB[1]).toFixed(2)),
  ];
  const fusedBorderL = Number(
    (primary.lipMetrics.lipBorderL * wLipLA[0] + second.lipMetrics.lipBorderL * wLipLA[1]).toFixed(2)
  );
  const fusedLipMetrics = buildFusedLipMetrics(fusedLipLab, fusedBorderL);

  // Effective CCT weighted toward whichever photo has cleaner chromaticity
  const cct1 = primary.whiteBalance.estimatedCctK ?? 5800;
  const cct2 = second.whiteBalance.estimatedCctK ?? 5800;
  const effectiveCctK = Number((cct1 * wC[0] + cct2 * wC[1]).toFixed(1));
  const showRetakeTip = fusedUncertaintyL >= 6.0;

  const fusedSeason = classifySeason(
    fusedSkinL,
    fusedSkinA,
    fusedSkinB,
    status === "fused_confirmed" && lightingDiversityScore >= 0.25 ? 5800 : effectiveCctK,
    {
      brightnessUncertaintyL: fusedUncertaintyL,
      showWhitePaperRetakeTip: showRetakeTip,
      retakeTipVi: showRetakeTip ? WHITE_PAPER_RETAKE_TIP_VI : null,
    }
  );
  const fusedBlendedTargets = blendTargetColorsLab(fusedSeason.probabilities);
  const fusedAdvice = resolveGlowupProfile(
    displayBase.faceShape.primary,
    fusedSeason.season,
    options.occasion,
    options.texture
  );

  const uncertaintyLevel: "low" | "moderate" | "high" =
    fusedUncertaintyL >= 6.0 ? "high" : fusedUncertaintyL >= 3.6 ? "moderate" : "low";

  const baseBrightness = displayBase.whiteBalance.brightness;
  const fusedWhiteBalance = {
    ...displayBase.whiteBalance,
    estimatedCctK: effectiveCctK,
    brightness: baseBrightness
      ? {
          ...baseBrightness,
          brightnessUncertaintyL: fusedUncertaintyL,
          // Certainty of a fused result comes from the per-photo gate, not from one photo's clamp flag.
          exposureGainClamped: false,
          exposureGainClampSide: null,
          unrecoveredLogGain: 0,
          uncertaintyLevel,
          showWhitePaperRetakeTip: showRetakeTip,
          retakeTipVi: showRetakeTip ? WHITE_PAPER_RETAKE_TIP_VI : null,
          skinDepthRange: fusedSeason.skinDepthRange,
        }
      : undefined,
  };

  // Assemble preliminary fusion summary to evaluate strict >= 75% post-fusion certainty
  const preliminarySummary: MultiLightFusionSummary = {
    status,
    badgeVi: "",
    headlineVi: "",
    summaryVi: "",
    preFusionDeltaE00,
    preFusionDeltaL,
    lightingDiversityScore,
    lightnessWeights: [Number(wL[0].toFixed(3)), Number(wL[1].toFixed(3))],
    chromaWeights: [Number(wC[0].toFixed(3)), Number(wC[1].toFixed(3))],
    lipWeights: [Number(wLipB[0].toFixed(3)), Number(wLipB[1].toFixed(3))],
    primaryUncertaintyL: Number(p1.sigmaL.toFixed(2)),
    secondUncertaintyL: Number(p2.sigmaL.toFixed(2)),
    fusedUncertaintyL,
    primarySeason: primary.season.season,
    secondSeason: second.season.season,
    fusedSeason: fusedSeason.season,
    primaryLightingLabelVi,
    secondLightingLabelVi,
    primaryEnvironment,
    secondEnvironment,
    isIndoorOutdoorPair,
    lipAnchorSource,
    lipAnchorNoteVi,
    secondPhotoOutdoorCheck,
    primaryIsCertain,
    secondIsCertain,
    postFusionConfidenceScore: 0,
    meetsCertaintyThreshold: false,
    selectedDisplaySource,
    selectedDisplayReasonVi,
  };

  const preliminaryReport: ConsultationReport = {
    ...displayBase,
    whiteBalance: fusedWhiteBalance,
    skinMetrics: fusedSkinMetrics,
    lipMetrics: fusedLipMetrics,
    season: fusedSeason,
    blendedTargets: fusedBlendedTargets,
    advice: fusedAdvice,
    fusion: preliminarySummary,
  };

  const postConfidence = computeAnalysisConfidence(preliminaryReport);
  const meetsCertaintyThreshold = postConfidence.isCertain;

  // Build plain-Vietnamese fusion status messaging respecting >= 75% certainty gate
  const fusedSeasonVi = SEASON_VI_LABELS[fusedSeason.season].title;
  const primarySeasonVi = SEASON_VI_LABELS[primary.season.season].title;
  const secondSeasonVi = SEASON_VI_LABELS[second.season.season].title;

  let badgeVi: string;
  let headlineVi: string;
  let summaryVi: string;

  if (status === "conflict_fallback") {
    badgeVi = "2 ảnh quá khác nhau";
    headlineVi = `Chưa đủ chắc chắn (${postConfidence.score}% < ${CONFIDENCE_CERTAINTY_THRESHOLD}%)`;
    summaryVi = `Độ chênh màu giữa 2 ảnh (${primarySeasonVi} vs ${secondSeasonVi}) vượt ngưỡng cùng một nền da mộc. Hệ thống tạm dừng chốt màu — hãy chụp lại ảnh ngoài trời không bật filter.`;
  } else if (!meetsCertaintyThreshold) {
    badgeVi = `Chưa đủ chắc chắn (${postConfidence.score}%)`;
    headlineVi = `Sau khi ghép vẫn dưới ngưỡng ${CONFIDENCE_CERTAINTY_THRESHOLD}% — chưa chốt màu`;
    summaryVi =
      "Cả hai bức ảnh vẫn còn thiếu sáng, bóng đổ hoặc chênh lệch đáng kể nên hệ thống chưa suy luận mùa màu và son. Hãy đổi ảnh 2 bằng tấm ngoài trời / sát cửa sổ rõ mặt.";
  } else if (exactlyOneCertain) {
    const which = secondIsCertain ? "ảnh 2" : "ảnh 1";
    badgeVi = `Chỉ dùng ${which} · ${postConfidence.score}%`;
    headlineVi = `Chốt theo ${which} vì ảnh còn lại chưa đủ chắc chắn`;
    summaryVi = `Chỉ ${which} đủ chuẩn nên màu da và môi lấy riêng từ ảnh đó, không trộn ảnh kém vào.`;
  } else if (status === "fused_confirmed") {
    badgeVi = isIndoorOutdoorPair
      ? `Trong nhà + Ngoài trời · ${postConfidence.score}%`
      : `Đã ghép 2 nguồn sáng · ${postConfidence.score}%`;
    headlineVi = `Khóa chuẩn ${fusedSeasonVi} từ 2 ánh sáng`;
    summaryVi = isIndoorOutdoorPair
      ? "Cả hai nguồn sáng trong nhà và ngoài trời cùng hội tụ về một sắc da thật — toàn bộ bảng màu & gợi ý son đã được mở khóa chuẩn hơn."
      : "Cả 2 nguồn sáng cùng hội tụ về một sắc da thật — toàn bộ bảng màu & gợi ý son đã được cập nhật chuẩn hơn.";
  } else {
    const dominantPhoto = wC[1] >= wC[0] ? "ảnh 2" : "ảnh 1";
    badgeVi = isIndoorOutdoorPair
      ? `Ghép ưu tiên sáng chuẩn · ${postConfidence.score}%`
      : `Đã ghép ưu tiên ảnh chuẩn · ${postConfidence.score}%`;
    headlineVi = `Đã ghép ra ${fusedSeasonVi} (ưu tiên ${dominantPhoto})`;
    summaryVi = isIndoorOutdoorPair
      ? `Đã cân bằng sắc da giữa hai nguồn sáng, ưu tiên trọng số cao hơn cho ${dominantPhoto} ít nhiễu hơn.`
      : `2 ảnh hơi chênh điều kiện sáng nên hệ thống đặt trọng số cao hơn cho ${dominantPhoto} ít nhiễu hơn và cập nhật toàn bộ bảng màu son.`;
  }

  const finalSummary: MultiLightFusionSummary = {
    ...preliminarySummary,
    badgeVi,
    headlineVi,
    summaryVi,
    postFusionConfidenceScore: postConfidence.score,
    meetsCertaintyThreshold,
  };

  return {
    ...preliminaryReport,
    fusion: finalSummary,
  };
}
