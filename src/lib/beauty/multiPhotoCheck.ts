import { ciede2000 } from "./productMatcher";
import { SEASON_VI_LABELS } from "./viLabels";
import type { ConsultationReport, SeasonFamily, SeasonName } from "./types";

export type TwoPhotoCheckStatus = "confirmed" | "close" | "mismatch";

export interface TwoPhotoConsistencyReport {
  status: TwoPhotoCheckStatus;
  badgeVi: string;
  headlineVi: string;
  summaryVi: string;
  deltaE00: number;
  deltaL: number;
  sameSeason: boolean;
  sameFamily: boolean;
  sameUndertone: boolean;
  primarySeason: SeasonName;
  secondSeason: SeasonName;
  primaryUncertaintyL: number;
  secondUncertaintyL: number;
  combinedUncertaintyL: number;
  primaryWhitePaper: boolean;
  secondWhitePaper: boolean;
  recommendedSource: "primary" | "second" | "either";
  recommendedLabelVi: string;
}

function seasonToFamily(season: SeasonName): SeasonFamily {
  if (season.includes("Spring")) return "Spring";
  if (season.includes("Summer")) return "Summer";
  if (season.includes("Autumn")) return "Autumn";
  return "Winter";
}

/**
 * Compare two portrait analyses of the same user (e.g., an optional 2nd selfie
 * taken in a different room or holding white paper) to tell everyday shoppers
 * whether their tone verdict is stable across lighting.
 */
export function evaluateTwoPhotoConsistency(
  primary: ConsultationReport,
  second: ConsultationReport
): TwoPhotoConsistencyReport {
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

  const deltaE00 = Number(ciede2000(lab1, lab2).toFixed(2));
  const deltaL = Number((lab2[0] - lab1[0]).toFixed(2));

  const primarySeason = primary.season.season;
  const secondSeason = second.season.season;
  const sameSeason = primarySeason === secondSeason;
  const sameFamily = seasonToFamily(primarySeason) === seasonToFamily(secondSeason);
  const sameUndertone = primary.season.undertone === second.season.undertone;

  const primaryUncertaintyL =
    primary.whiteBalance.brightness?.brightnessUncertaintyL ??
    primary.season.brightnessUncertaintyL ??
    3.5;
  const secondUncertaintyL =
    second.whiteBalance.brightness?.brightnessUncertaintyL ??
    second.season.brightnessUncertaintyL ??
    3.5;

  const primaryWhitePaper = Boolean(
    primary.whiteBalance.brightness?.whitePaper?.detected &&
      !primary.whiteBalance.brightness?.whitePaper?.clipped
  );
  const secondWhitePaper = Boolean(
    second.whiteBalance.brightness?.whitePaper?.detected &&
      !second.whiteBalance.brightness?.whitePaper?.clipped
  );

  // Inverse-variance combined uncertainty when the two shots agree reasonably
  const invVar =
    1 / Math.max(1.5, primaryUncertaintyL * primaryUncertaintyL) +
    1 / Math.max(1.5, secondUncertaintyL * secondUncertaintyL);
  const rawCombinedSigma = Math.sqrt(1 / invVar);
  const disagreementInflation = deltaE00 > 4 ? (deltaE00 - 4) * 0.35 : 0;
  const combinedUncertaintyL = Number(
    Math.max(1.2, Math.min(12, rawCombinedSigma + disagreementInflation)).toFixed(2)
  );

  let recommendedSource: "primary" | "second" | "either" = "either";
  if (secondWhitePaper && !primaryWhitePaper) {
    recommendedSource = "second";
  } else if (primaryWhitePaper && !secondWhitePaper) {
    recommendedSource = "primary";
  } else if (secondUncertaintyL + 0.8 < primaryUncertaintyL) {
    recommendedSource = "second";
  } else if (primaryUncertaintyL + 0.8 < secondUncertaintyL) {
    recommendedSource = "primary";
  }

  let status: TwoPhotoCheckStatus;
  let badgeVi: string;
  let headlineVi: string;
  let summaryVi: string;

  const season1Vi = SEASON_VI_LABELS[primarySeason].title;
  const season2Vi = SEASON_VI_LABELS[secondSeason].title;

  if (deltaE00 <= 3.8 && (sameFamily || sameUndertone)) {
    status = "confirmed";
    badgeVi = "Khớp ổn định";
    headlineVi = sameSeason
      ? `Cả 2 ảnh đều ra ${season1Vi}`
      : `2 ảnh khớp rất sát (${season1Vi})`;
    summaryVi =
      "Màu da đo được gần như không đổi giữa 2 ảnh — bạn có thể yên tâm chọn son theo kết quả này.";
  } else if (deltaE00 <= 7.0 && sameUndertone) {
    status = "close";
    badgeVi = "Gần khớp";
    headlineVi = `Cùng sắc da, hơi chênh độ sáng giữa 2 ảnh`;
    summaryVi =
      recommendedSource === "second"
        ? `Ảnh thứ 2 (${season2Vi}) có ánh sáng rõ hơn — nên ưu tiên dùng ảnh này.`
        : recommendedSource === "primary"
          ? `Ảnh đầu tiên (${season1Vi}) có ánh sáng rõ hơn — nên giữ kết quả hiện tại.`
          : "Hai ảnh chỉ lệch nhẹ độ sáng, nhóm màu gợi ý vẫn giữ ổn định.";
  } else {
    status = "mismatch";
    badgeVi = "Lệch ánh sáng";
    headlineVi = `2 ảnh lệch sáng rõ (${season1Vi} vs ${season2Vi})`;
    summaryVi =
      recommendedSource === "second"
        ? "Ảnh thứ 2 chuẩn sáng hơn (ít nhiễu ánh đèn) — bấm chuyển sang ảnh thứ 2 để lấy màu chuẩn hơn."
        : recommendedSource === "primary"
          ? "Ảnh hiện tại có ánh sáng đều hơn ảnh thứ 2 — nên giữ kết quả hiện tại."
          : "Hai nguồn đèn khác nhau khá nhiều — thử chụp lại cạnh cửa sổ hoặc cầm tờ giấy trắng cạnh má.";
  }

  const recommendedLabelVi =
    recommendedSource === "second"
      ? "Ưu tiên ảnh thứ 2"
      : recommendedSource === "primary"
        ? "Giữ ảnh hiện tại"
        : "Cả 2 ảnh đều ổn";

  return {
    status,
    badgeVi,
    headlineVi,
    summaryVi,
    deltaE00,
    deltaL,
    sameSeason,
    sameFamily,
    sameUndertone,
    primarySeason,
    secondSeason,
    primaryUncertaintyL,
    secondUncertaintyL,
    combinedUncertaintyL,
    primaryWhitePaper,
    secondWhitePaper,
    recommendedSource,
    recommendedLabelVi,
  };
}
