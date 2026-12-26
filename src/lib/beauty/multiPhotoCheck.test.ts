import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTwoPhotoConsistency } from "./multiPhotoCheck";
import type { ConsultationReport, SeasonName } from "./types";

function makeStubReport(params: {
  lab: [number, number, number];
  season: SeasonName;
  undertone: "Warm (Golden)" | "Cool (Pink/Blue)" | "Neutral";
  uncertaintyL: number;
  whitePaperDetected?: boolean;
}): ConsultationReport {
  return {
    whiteBalance: {
      method: "adaptive",
      estimatedCctK: 5600,
      offLocusDeg: 1.2,
      illuminantLinear: [1, 1, 1],
      brightness: {
        exposureGain: 1,
        logExposureGain: 0,
        scleraLuma: 0.3,
        scleraPixelCount: 80,
        scleraWeight: 2.0,
        backgroundLuma: 0.62,
        backgroundCellCount: 10,
        backgroundWeight: 1.2,
        whitePaper: {
          detected: Boolean(params.whitePaperDetected),
          side: params.whitePaperDetected ? "right" : null,
          luma: params.whitePaperDetected ? 0.78 : null,
          confidence: params.whitePaperDetected ? 0.9 : 0,
          clipped: false,
        },
        brightnessUncertaintyL: params.uncertaintyL,
        uncertaintyLevel:
          params.uncertaintyL >= 6 ? "high" : params.uncertaintyL >= 3.6 ? "moderate" : "low",
        showWhitePaperRetakeTip: params.uncertaintyL >= 6,
        retakeTipVi: null,
      },
    },
    skinMetrics: {
      ITA_deg: 35,
      ITA_category: "Intermediate",
      L_star: params.lab[0],
      a_star: params.lab[1],
      b_star: params.lab[2],
      Melanin_index: 20,
      Hemoglobin_index: 12,
      sampleCount: 1000,
      method: "test",
    },
    season: {
      season: params.season,
      secondarySeason: params.season,
      confidence: 0.75,
      isBorderline: false,
      warmProbability: params.undertone === "Warm (Golden)" ? 0.8 : 0.2,
      probabilities: {} as Record<SeasonName, number>,
      undertone: params.undertone,
      skinHueDeg: 58,
      skinChroma: 18,
      resolution: {
        level: "season",
        family: "Autumn",
        familyProbability: 0.8,
        warm: params.undertone === "Warm (Golden)",
      },
      brightnessUncertaintyL: params.uncertaintyL,
    },
  } as unknown as ConsultationReport;
}

test("evaluateTwoPhotoConsistency confirms stable agreement and reduces combined uncertainty", () => {
  const r1 = makeStubReport({
    lab: [64.2, 11.4, 17.8],
    season: "Warm Autumn",
    undertone: "Warm (Golden)",
    uncertaintyL: 3.4,
  });
  const r2 = makeStubReport({
    lab: [65.1, 11.1, 18.2],
    season: "Warm Autumn",
    undertone: "Warm (Golden)",
    uncertaintyL: 3.1,
  });

  const check = evaluateTwoPhotoConsistency(r1, r2);
  assert.equal(check.status, "confirmed");
  assert.equal(check.badgeVi, "Khớp ổn định");
  assert.equal(check.sameSeason, true);
  assert.ok(check.deltaE00 < 2.0);
  assert.ok(check.combinedUncertaintyL < r1.whiteBalance.brightness!.brightnessUncertaintyL);
});

test("evaluateTwoPhotoConsistency prefers white-paper calibrated second photo when lighting differs", () => {
  const dimPrimary = makeStubReport({
    lab: [51.0, 9.8, 12.2],
    season: "Deep Winter",
    undertone: "Cool (Pink/Blue)",
    uncertaintyL: 7.4,
    whitePaperDetected: false,
  });
  const calibratedSecond = makeStubReport({
    lab: [62.5, 11.8, 18.4],
    season: "Warm Autumn",
    undertone: "Warm (Golden)",
    uncertaintyL: 1.9,
    whitePaperDetected: true,
  });

  const check = evaluateTwoPhotoConsistency(dimPrimary, calibratedSecond);
  assert.equal(check.status, "mismatch");
  assert.equal(check.badgeVi, "Lệch ánh sáng");
  assert.equal(check.secondWhitePaper, true);
  assert.equal(check.recommendedSource, "second");
  assert.equal(check.recommendedLabelVi, "Ưu tiên ảnh thứ 2");
});
