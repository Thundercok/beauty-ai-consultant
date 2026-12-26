import assert from "node:assert/strict";
import test from "node:test";
import { computeAnalysisConfidence } from "./analysisConfidence";
import type { ConsultationReport, SeasonName } from "./types";

function makeBaseReport(
  overrides: Partial<
    Pick<
      ConsultationReport,
      "whiteBalance" | "landmarkSource" | "landmarkCount" | "skinMetrics" | "season"
    >
  > = {}
) {
  const emptyProbs = {} as Record<SeasonName, number>;
  return {
    whiteBalance: {
      method: "planckian_grey_edge" as const,
      estimatedCctK: 5800,
      offLocusDeg: 1.5,
      illuminantLinear: [1, 1, 1] as [number, number, number],
    },
    landmarkSource: "mediapipe_468" as const,
    landmarkCount: 478,
    skinMetrics: {
      ITA_deg: 46,
      ITA_category: "Light",
      L_star: 68,
      a_star: 10,
      b_star: 15,
      Melanin_index: 120,
      Hemoglobin_index: 40,
      sampleCount: 8200,
      method: "mediapipe",
    },
    season: {
      season: "Warm Spring" as const,
      secondarySeason: "Light Spring" as const,
      confidence: 0.78,
      isBorderline: false,
      warmProbability: 0.82,
      probabilities: emptyProbs,
      undertone: "Warm (Golden)" as const,
      skinHueDeg: 56,
      skinChroma: 18,
      resolution: { level: "season" as const, family: "Spring" as const, familyProbability: 0.9, warm: true },
    },
    ...overrides,
  };
}

test("computeAnalysisConfidence rewards daylight + 478 landmarks with high score", () => {
  const res = computeAnalysisConfidence(makeBaseReport());
  assert.ok(res.score >= 88 && res.score <= 99, `Expected high score, got ${res.score}`);
  assert.equal(res.level, "high");
  assert.equal(res.factors.length, 4);
});

test("computeAnalysisConfidence drops noticeably under harsh warm cast without WB or fallback box", () => {
  const daylight = computeAnalysisConfidence(makeBaseReport());
  const warmWithWb = computeAnalysisConfidence(
    makeBaseReport({
      whiteBalance: {
        method: "planckian_grey_edge",
        estimatedCctK: 3000,
        offLocusDeg: 4.5,
        illuminantLinear: [1.3, 0.95, 0.55],
      },
    })
  );
  const harshNoWbFallback = computeAnalysisConfidence(
    makeBaseReport({
      whiteBalance: {
        method: "none",
        estimatedCctK: 2800,
        offLocusDeg: 11,
        illuminantLinear: [1.4, 0.9, 0.45],
      },
      landmarkSource: "fallback_box",
      landmarkCount: 0,
      skinMetrics: {
        ...makeBaseReport().skinMetrics,
        sampleCount: 400,
      },
    })
  );

  assert.ok(
    daylight.score > warmWithWb.score,
    `Expected daylight (${daylight.score}) > warmWithWb (${warmWithWb.score})`
  );
  assert.ok(
    warmWithWb.score > harshNoWbFallback.score,
    `Expected warmWithWb (${warmWithWb.score}) > harshNoWbFallback (${harshNoWbFallback.score})`
  );
  assert.equal(harshNoWbFallback.level, "low");
  assert.equal(harshNoWbFallback.isCertain, false);
});

test("computeAnalysisConfidence pauses certainty (<75%) under severe dim light or harsh side shadow", () => {
  const clean = computeAnalysisConfidence(makeBaseReport());
  assert.equal(clean.isCertain, true);
  assert.equal(clean.blockingReason, "none");

  const dimPhoto = computeAnalysisConfidence(
    makeBaseReport({
      whiteBalance: {
        method: "adaptive",
        estimatedCctK: 5200,
        offLocusDeg: 2.0,
        illuminantLinear: [1.02, 1.0, 0.96],
        lightingCondition: "dim",
        brightness: {
          exposureGain: 2.15,
          logExposureGain: Math.log(2.15),
          scleraLuma: 0.11,
          scleraPixelCount: 120,
          scleraWeight: 0.4,
          backgroundLuma: 0.14,
          backgroundCellCount: 16,
          backgroundWeight: 0.3,
          brightnessUncertaintyL: 7.4,
          uncertaintyLevel: "high",
          showWhitePaperRetakeTip: true,
          retakeTipVi: null,
        },
      },
    })
  );
  assert.ok(dimPhoto.score < 75, `Expected dim photo score < 75, got ${dimPhoto.score}`);
  assert.equal(dimPhoto.isCertain, false);
  assert.equal(dimPhoto.blockingReason, "dim_light");

  const sideShadowPhoto = computeAnalysisConfidence(
    makeBaseReport({
      whiteBalance: {
        method: "adaptive",
        estimatedCctK: 5600,
        offLocusDeg: 1.8,
        illuminantLinear: [1.0, 1.0, 1.0],
        sideShadowAsymmetry: 0.34,
        brighterSide: "left",
        lightingCondition: "side_lit",
      },
    })
  );
  assert.ok(
    sideShadowPhoto.score < 75,
    `Expected strong side-shadow score < 75, got ${sideShadowPhoto.score}`
  );
  assert.equal(sideShadowPhoto.isCertain, false);
  assert.equal(sideShadowPhoto.blockingReason, "side_shadow");
});

