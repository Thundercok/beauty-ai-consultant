import test from "node:test";
import assert from "node:assert/strict";
import { computeAnalysisConfidence } from "./analysisConfidence";
import { stabilizeLipLabUnderLowBlue } from "./lightingEngine";
import {
  OUTDOOR_CCT_MAX_K,
  OUTDOOR_CCT_MIN_K,
  diagnoseLightingComplement,
  evaluateSecondPhotoOutdoorLighting,
  fusePortraitReports,
  scorePortraitVisualQuality,
} from "./multiLightFusion";
import type { ConsultationReport, SeasonName } from "./types";

function makeSyntheticReport(overrides: {
  skinLab?: [number, number, number];
  lipLab?: [number, number, number];
  cctK?: number;
  illuminantLinear?: [number, number, number];
  offLocusDeg?: number;
  duvTint?: "green" | "magenta" | "neutral";
  exposureGain?: number;
  brightnessUncertaintyL?: number;
  sideShadowAsymmetry?: number;
  lightingCondition?: ConsultationReport["whiteBalance"]["lightingCondition"];
  season?: SeasonName;
  seasonConfidence?: number;
  isBorderline?: boolean;
  landmarkSource?: "mediapipe_468" | "fallback_box";
  whitePaperDetected?: boolean;
}): ConsultationReport {
  const skinLab = overrides.skinLab ?? [65, 11, 14];
  const lipLab = overrides.lipLab ?? [52, 20, 9];
  const cctK = overrides.cctK ?? 5800;
  const uncertaintyL = overrides.brightnessUncertaintyL ?? 2.4;
  const gain = overrides.exposureGain ?? 1.02;
  const seasonName = overrides.season ?? "Soft Summer";

  const probs: Record<SeasonName, number> = {
    "Light Spring": 0.02,
    "Warm Spring": 0.02,
    "Bright Spring": 0.02,
    "Light Summer": 0.14,
    "Cool Summer": 0.22,
    "Soft Summer": 0.44,
    "Soft Autumn": 0.06,
    "Warm Autumn": 0.02,
    "Deep Autumn": 0.01,
    "Bright Winter": 0.02,
    "Cool Winter": 0.02,
    "Deep Winter": 0.01,
  };

  return {
    whiteBalance: {
      method: "adaptive",
      estimatedCctK: cctK,
      offLocusDeg: overrides.offLocusDeg ?? 1.1,
      illuminantLinear: overrides.illuminantLinear ?? [1.0, 1.0, 1.0],
      signedDuv: overrides.duvTint === "green" ? 0.008 : 0.0005,
      duvTint: overrides.duvTint ?? "neutral",
      duvCorrectionApplied: overrides.duvTint === "green",
      sideShadowAsymmetry: overrides.sideShadowAsymmetry ?? 0.06,
      shadowSideFiltered: (overrides.sideShadowAsymmetry ?? 0.06) >= 0.22,
      lightingCondition: overrides.lightingCondition ?? "daylight",
      brightness: {
        exposureGain: gain,
        logExposureGain: Math.log(gain),
        scleraLuma: 0.29,
        scleraPixelCount: 48,
        scleraWeight: 1.8,
        backgroundLuma: 0.6,
        backgroundCellCount: 24,
        backgroundWeight: 1.1,
        whitePaper: overrides.whitePaperDetected
          ? {
              detected: true,
              side: "right",
              luma: 0.76,
              confidence: 0.9,
              clipped: false,
            }
          : {
              detected: false,
              side: null,
              luma: null,
              confidence: 0,
              clipped: false,
            },
        brightnessUncertaintyL: uncertaintyL,
        uncertaintyLevel:
          uncertaintyL >= 6 ? "high" : uncertaintyL >= 3.6 ? "moderate" : "low",
        showWhitePaperRetakeTip: uncertaintyL >= 6 && !overrides.whitePaperDetected,
        retakeTipVi: null,
      },
    },
    faceShape: {
      primary: "Oval",
      secondary: "Heart",
      probabilities: {
        Oval: 0.65,
        Heart: 0.12,
        Round: 0.08,
        Square: 0.05,
        Oblong: 0.05,
        Diamond: 0.05,
      },
      ratios: { r1: 1.38, r2: 0.78, r3: 1.05 },
    },
    skinMetrics: {
      L_star: skinLab[0],
      a_star: skinLab[1],
      b_star: skinLab[2],
      ITA_deg: 46,
      ITA_category: "Light",
      Melanin_index: 0.29,
      Hemoglobin_index: 0.33,
      sampleCount: 4800,
      method: "mediapipe_468_face_hull_hsv_trimmed_mean",
    },
    lipMetrics: {
      lipBaseLab: lipLab,
      lipBaseHex: "#B56F75",
      lipBorderL: lipLab[0] - 3,
      lipDarknessIndex: 3,
      hasDarkLipBorder: false,
      coverageRequirement: "Viền môi sáng đều",
      recommendedTexture: "Juicy Tint",
    },
    chromophores: {
      validPixels: 4800,
      melaninSpatialStd: 0.04,
      hemoglobinSpatialStd: 0.05,
      melaninDelta: new Float32Array(4),
      hemoglobinDelta: new Float32Array(4),
      shadingDelta: new Float32Array(4),
      validMask: new Uint8Array(4),
      width: 2,
      height: 2,
    },
    season: {
      season: seasonName,
      secondarySeason: "Cool Summer",
      confidence: overrides.seasonConfidence ?? 0.78,
      isBorderline: overrides.isBorderline ?? false,
      warmProbability: 0.3,
      probabilities: probs,
      undertone: "Cool (Pink/Blue)",
      skinHueDeg: 52,
      skinChroma: Math.hypot(skinLab[1], skinLab[2]),
      resolution: {
        level: overrides.isBorderline ? "family" : "season",
        family: "Summer",
        familyProbability: 0.8,
        warm: false,
      },
      brightnessUncertaintyL: uncertaintyL,
    },
    blendedTargets: {
      lip: "#B36374",
      blush: "#E0AEBE",
      eyeshadow: "#9E848E",
    },
    advice: {
      contour: "",
      blush: "",
      lip: "",
      eyes: "",
      avoid: [],
      targetColors: { lip: "#B36374", blush: "#E0AEBE", eyeshadow: "#9E848E" },
      executionParameters: {
        intensity: "",
        textureStyle: "",
        eyeDepth: "",
        prep: "",
        setting: "",
      },
    },
    landmarkSource: overrides.landmarkSource ?? "mediapipe_468",
    landmarkCount: overrides.landmarkSource === "fallback_box" ? 0 : 478,
    skinEvidence: {
      verifiedSkinPixels: 4800,
      faceRegionPixels: 6200,
      usedRegionFallback: false,
    },
    neuralLandmarks: null,
    skinMask: new Uint8Array(4),
    faceHullMask: new Uint8Array(4),
    correctedRgba: new Uint8ClampedArray(16),
    originalRgba: new Uint8ClampedArray(16),
    width: 2,
    height: 2,
  };
}

test("diagnoseLightingComplement recommends specific complementary lighting for weak conditions and stays quiet on clean daylight", () => {
  const warmPhoto = makeSyntheticReport({
    cctK: 3100,
    illuminantLinear: [1.32, 0.96, 0.42],
    brightnessUncertaintyL: 3.4,
  });
  const warmAdvice = diagnoseLightingComplement(warmPhoto);
  assert.equal(warmAdvice.shouldPrompt, true);
  assert.equal(warmAdvice.primaryIssue, "warm_cast");
  assert.ok(warmAdvice.guidanceVi.includes("cửa sổ") || warmAdvice.guidanceVi.includes("đèn trắng"));

  const sideShadowPhoto = makeSyntheticReport({
    sideShadowAsymmetry: 0.34,
    lightingCondition: "side_lit",
    brightnessUncertaintyL: 5.8,
  });
  const shadowAdvice = diagnoseLightingComplement(sideShadowPhoto);
  assert.equal(shadowAdvice.shouldPrompt, true);
  assert.equal(shadowAdvice.primaryIssue, "side_shadow");
  assert.equal(shadowAdvice.priority, "high");

  const dimPhoto = makeSyntheticReport({
    exposureGain: 2.1,
    brightnessUncertaintyL: 6.4,
    lightingCondition: "dim",
  });
  const dimAdvice = diagnoseLightingComplement(dimPhoto);
  assert.equal(dimAdvice.shouldPrompt, true);
  assert.equal(dimAdvice.primaryIssue, "dim_exposure");

  const greenPhoto = makeSyntheticReport({
    duvTint: "green",
    offLocusDeg: 7.2,
    lightingCondition: "mixed_cast",
  });
  assert.equal(diagnoseLightingComplement(greenPhoto).primaryIssue, "green_cast");

  const cleanDaylight = makeSyntheticReport({
    cctK: 5750,
    brightnessUncertaintyL: 2.1,
    seasonConfidence: 0.85,
    isBorderline: false,
  });
  const cleanAdvice = diagnoseLightingComplement(cleanDaylight);
  assert.equal(cleanAdvice.shouldPrompt, false);
  assert.equal(cleanAdvice.primaryIssue, "good");
});

test("fusePortraitReports fuses warm indoor + daylight shots, tightens uncertainty, protects lip b*, and picks cleaner try-on canvas", () => {
  const warmIndoor = makeSyntheticReport({
    skinLab: [63.8, 11.4, 15.2],
    lipLab: [51.0, 20.5, 13.8], // Warm lamp still slightly biased lip b* yellow
    cctK: 2900,
    illuminantLinear: [1.36, 0.95, 0.38],
    exposureGain: 1.45,
    brightnessUncertaintyL: 3.4,
    sideShadowAsymmetry: 0.18,
  });

  const windowDaylight = makeSyntheticReport({
    skinLab: [65.2, 10.6, 13.6],
    lipLab: [52.2, 19.6, 8.6], // Clean daylight lip b*
    cctK: 5800,
    illuminantLinear: [1.0, 1.0, 1.0],
    exposureGain: 1.03,
    brightnessUncertaintyL: 2.5,
    sideShadowAsymmetry: 0.05,
  });

  const fused = fusePortraitReports(warmIndoor, windowDaylight, {
    occasion: "daily",
    texture: "combination",
  });

  assert.ok(fused.fusion, "Fused report must carry fusion metadata");
  assert.equal(fused.fusion!.status, "fused_confirmed");
  assert.ok(
    fused.fusion!.lightingDiversityScore >= 0.4,
    `Expected strong lighting diversity between 2900K and 5800K, got ${fused.fusion!.lightingDiversityScore}`
  );
  assert.ok(
    fused.fusion!.fusedUncertaintyL < windowDaylight.whiteBalance.brightness!.brightnessUncertaintyL,
    "Fused uncertainty must be strictly tighter than either single photo when both agree"
  );
  assert.ok(
    fused.fusion!.lipWeights[1] > 0.72,
    `Daylight photo must dominate lip b* over warm 2900K photo, got ${fused.fusion!.lipWeights[1]}`
  );
  assert.ok(
    fused.lipMetrics.lipBaseLab[2] < 10.2,
    `Fused lip b* should stay close to clean daylight (8.6), got ${fused.lipMetrics.lipBaseLab[2]}`
  );
  assert.equal(
    fused.fusion!.selectedDisplaySource,
    "second",
    "Cleaner daylight portrait should be selected as Virtual Try-On canvas"
  );
  assert.ok(scorePortraitVisualQuality(windowDaylight) > scorePortraitVisualQuality(warmIndoor));

  // Confidence must jump cleanly after multi-light confirmation
  const warmConf = computeAnalysisConfidence(warmIndoor);
  const fusedConf = computeAnalysisConfidence(fused);
  assert.ok(
    fusedConf.score > warmConf.score,
    `Fused confidence (${fusedConf.score}) must exceed single warm-light confidence (${warmConf.score})`
  );
  assert.equal(diagnoseLightingComplement(fused).shouldPrompt, false);
});

test("fusePortraitReports robustly down-weights a noisy dim photo when paired with a clean daylight photo", () => {
  const noisyDim = makeSyntheticReport({
    skinLab: [55.0, 14.5, 20.5], // ~8.5 ΔE00 drifted due to dim warm room
    lipLab: [44.0, 23.0, 16.0],
    cctK: 2700,
    illuminantLinear: [1.4, 0.94, 0.34],
    exposureGain: 2.4,
    brightnessUncertaintyL: 8.2,
    sideShadowAsymmetry: 0.32,
  });

  const cleanDaylight = makeSyntheticReport({
    skinLab: [64.8, 10.2, 13.0],
    lipLab: [52.5, 19.5, 8.8],
    cctK: 5700,
    illuminantLinear: [1.0, 1.0, 1.0],
    exposureGain: 1.04,
    brightnessUncertaintyL: 2.2,
    sideShadowAsymmetry: 0.04,
  });

  const fused = fusePortraitReports(noisyDim, cleanDaylight, {
    occasion: "daily",
    texture: "combination",
  });

  assert.equal(fused.fusion!.status, "fused_weighted");
  assert.ok(
    fused.fusion!.lightnessWeights[1] >= 0.85,
    `Clean daylight must strongly dominate L*, got weight ${fused.fusion!.lightnessWeights[1]}`
  );
  assert.ok(
    Math.abs(fused.skinMetrics.L_star - cleanDaylight.skinMetrics.L_star) < 1.5,
    "Noisy dim photo must not drag fused skin L* away from clean daylight"
  );
});

test("fusePortraitReports flags extreme incompatibility (>16.5 ΔE00) instead of fabricating an average skin tone", () => {
  const fairPerson = makeSyntheticReport({
    skinLab: [72.0, 8.5, 12.0],
    cctK: 5800,
    brightnessUncertaintyL: 2.0,
  });
  const deepFiltered = makeSyntheticReport({
    skinLab: [46.0, 18.0, 26.0],
    cctK: 3400,
    brightnessUncertaintyL: 6.2,
  });

  const fused = fusePortraitReports(fairPerson, deepFiltered, {
    occasion: "daily",
    texture: "combination",
  });

  assert.equal(fused.fusion!.status, "conflict_fallback");
  assert.equal(fused.fusion!.lightnessWeights[0], 1);
  assert.equal(fused.fusion!.lightnessWeights[1], 0);
  assert.equal(fused.skinMetrics.L_star, 72.0);
});

test("stabilizeLipLabUnderLowBlue also stabilizes dim-light and green-cast lips while leaving clean D65 untouched", () => {
  const skinLab: [number, number, number] = [64, 11, 15];

  const cleanD65 = stabilizeLipLabUnderLowBlue({
    measuredLipLab: [52, 20, 9],
    rawMedianLipSrgb: [175, 105, 102],
    skinLab,
    blueChannelGain: 1.02,
    exposureGain: 1.02,
    offLocusDeg: 0.8,
  });
  assert.equal(cleanD65.adjusted, false);

  const dimLip = stabilizeLipLabUnderLowBlue({
    measuredLipLab: [46, 26, 18],
    rawMedianLipSrgb: [48, 25, 22],
    skinLab,
    blueChannelGain: 1.15,
    exposureGain: 2.35,
    offLocusDeg: 1.5,
  });
  assert.equal(dimLip.adjusted, true);
  assert.ok(dimLip.lipLab[2] < 18, "Dim-light lip b* noise should shrink gently toward skin-conditioned prior");

  const greenCastLip = stabilizeLipLabUnderLowBlue({
    measuredLipLab: [52, 12, 17],
    rawMedianLipSrgb: [150, 125, 90],
    skinLab,
    blueChannelGain: 1.1,
    exposureGain: 1.05,
    offLocusDeg: 8.5,
  });
  assert.equal(greenCastLip.adjusted, true);
  assert.ok(greenCastLip.lipLab[1] > 12, "Green-cast depressed lip a* should be pulled gently back toward natural lip prior");
});

test("fusePortraitReports balances indoor + outdoor skin while anchoring natural lip color to outdoor daylight and enforcing >=75% certainty", () => {
  const indoorWarm = makeSyntheticReport({
    skinLab: [64.0, 11.2, 15.6],
    lipLab: [48.5, 23.2, 15.4], // Indoor tungsten heavily shifts lip warm/brown
    cctK: 3000,
    illuminantLinear: [1.34, 0.96, 0.42],
    exposureGain: 1.25,
    brightnessUncertaintyL: 3.4,
    sideShadowAsymmetry: 0.1,
  });

  const outdoorDaylight = makeSyntheticReport({
    skinLab: [65.4, 10.4, 13.4],
    lipLab: [53.0, 19.2, 7.8], // True outdoor neutral-cool rosy lip
    cctK: 5800,
    illuminantLinear: [1.0, 1.0, 1.0],
    exposureGain: 1.02,
    brightnessUncertaintyL: 2.4,
    sideShadowAsymmetry: 0.05,
  });

  const fused = fusePortraitReports(indoorWarm, outdoorDaylight, {
    occasion: "daily",
    texture: "combination",
  });

  assert.equal(fused.fusion!.isIndoorOutdoorPair, true);
  assert.equal(fused.fusion!.lipAnchorSource, "second");
  assert.ok(
    fused.fusion!.lipWeights[1] >= 0.9,
    `Outdoor photo must anchor lip b* (>= 0.90), got ${fused.fusion!.lipWeights[1]}`
  );
  assert.ok(
    Math.abs(fused.lipMetrics.lipBaseLab[2] - outdoorDaylight.lipMetrics.lipBaseLab[2]) <= 0.7,
    `Fused lip b* (${fused.lipMetrics.lipBaseLab[2]}) must stay anchored to outdoor lip (7.8)`
  );
  // Skin tone still balances across both indoor and outdoor measurements
  assert.ok(
    fused.fusion!.chromaWeights[0] > 0.12 && fused.fusion!.chromaWeights[1] > 0.5,
    `Skin chromaticity should balance both lights, got ${JSON.stringify(fused.fusion!.chromaWeights)}`
  );
  assert.equal(fused.fusion!.meetsCertaintyThreshold, true);
  assert.ok(fused.fusion!.postFusionConfidenceScore >= 75);
});

test("fusePortraitReports refuses to lock verdict (<75% certainty) when two dim photos remain uncertain or conflict", () => {
  const dimOne = makeSyntheticReport({
    skinLab: [56.0, 11.5, 16.0],
    cctK: 3100,
    illuminantLinear: [1.35, 0.95, 0.4],
    exposureGain: 2.3,
    brightnessUncertaintyL: 9.2,
    sideShadowAsymmetry: 0.3,
  });
  const dimTwo = makeSyntheticReport({
    skinLab: [62.5, 10.0, 12.2],
    cctK: 3300,
    illuminantLinear: [1.3, 0.96, 0.45],
    exposureGain: 2.1,
    brightnessUncertaintyL: 8.8,
    sideShadowAsymmetry: 0.28,
  });

  const fusedDim = fusePortraitReports(dimOne, dimTwo, {
    occasion: "daily",
    texture: "combination",
  });
  const dimConf = computeAnalysisConfidence(fusedDim);
  assert.equal(fusedDim.fusion!.meetsCertaintyThreshold, false);
  assert.equal(dimConf.isCertain, false);
  assert.ok(dimConf.score < 75, `Expected dim+dim fused score < 75, got ${dimConf.score}`);

  // Directional shadow advice reflects brighterSide hemisphere
  const leftLitShadow = makeSyntheticReport({
    skinLab: [63, 10.5, 14.5],
    sideShadowAsymmetry: 0.34,
  });
  leftLitShadow.whiteBalance.brighterSide = "left";
  const advice = diagnoseLightingComplement(leftLitShadow);
  assert.equal(advice.isCertain, false);
  assert.equal(advice.brighterSide, "left");
  assert.ok(advice.targetLightShortVi.includes("trái"));
});


function withClampedDarkness(r: ConsultationReport): ConsultationReport {
  return {
    ...r,
    whiteBalance: {
      ...r.whiteBalance,
      brightness: {
        ...r.whiteBalance.brightness!,
        exposureGain: 4.6,
        logExposureGain: Math.log(4.6),
        exposureGainClamped: true,
        exposureGainClampSide: "dark",
        unrecoveredLogGain: 0.2,
      },
    },
  };
}

test("two uncertain photos never fuse into a certain result and ask for another photo", () => {
  const badA = withClampedDarkness(makeSyntheticReport({ skinLab: [60, 11, 14], exposureGain: 4.6, brightnessUncertaintyL: 2.1 }));
  const badB = withClampedDarkness(makeSyntheticReport({ skinLab: [61, 11.5, 14.5], exposureGain: 4.6, brightnessUncertaintyL: 2.1 }));
  assert.equal(computeAnalysisConfidence(badA).isCertain, false);
  assert.equal(computeAnalysisConfidence(badB).isCertain, false);
  const fused = fusePortraitReports(badA, badB, { occasion: "daily", texture: "combination" });
  assert.equal(fused.fusion!.meetsCertaintyThreshold, false);
  assert.equal(computeAnalysisConfidence(fused).isCertain, false);
  assert.ok(fused.fusion!.summaryVi.length > 0);
});

test("exactly one certain photo: fused result uses that photo's colours alone, in either order", () => {
  const good = makeSyntheticReport({ skinLab: [64.8, 10.2, 13.0], lipLab: [52.5, 19.5, 8.8] });
  const bad = withClampedDarkness(makeSyntheticReport({ skinLab: [58, 12, 16], lipLab: [45, 22, 12], exposureGain: 4.6 }));
  assert.equal(computeAnalysisConfidence(good).isCertain, true);
  for (const [a, b] of [[good, bad], [bad, good]] as const) {
    const fused = fusePortraitReports(a, b, { occasion: "daily", texture: "combination" });
    assert.equal(fused.skinMetrics.L_star, good.skinMetrics.L_star);
    assert.equal(fused.skinMetrics.a_star, good.skinMetrics.a_star);
    assert.equal(fused.skinMetrics.b_star, good.skinMetrics.b_star);
    assert.deepEqual(fused.lipMetrics.lipBaseLab, good.lipMetrics.lipBaseLab);
    assert.equal(fused.fusion!.meetsCertaintyThreshold, true);
    assert.equal(computeAnalysisConfidence(fused).isCertain, true);
  }
});

test("evaluateSecondPhotoOutdoorLighting passes strictly inside 5000K-6500K clean daylight including boundaries", () => {
  for (const cct of [OUTDOOR_CCT_MIN_K, 5800, OUTDOOR_CCT_MAX_K]) {
    const clean = makeSyntheticReport({
      cctK: cct,
      offLocusDeg: 1.2,
      exposureGain: 1.05,
      sideShadowAsymmetry: 0.08,
    });
    const res = evaluateSecondPhotoOutdoorLighting(clean);
    assert.equal(res.passesOutdoorCct, true, `Expected ${cct}K to pass`);
    assert.equal(res.status, "pass");
    assert.equal(res.deltaFromRangeK, 0);
    assert.equal(res.reasonCodes.length, 0);
    assert.equal(res.criteria.every((c) => c.passed), true);
  }
});

test("evaluateSecondPhotoOutdoorLighting rejects warm, cool, unknown CCT, green cast, dim, side shadow, and missing skin", () => {
  const warm = makeSyntheticReport({ cctK: 4200, offLocusDeg: 1.0, exposureGain: 1.0, sideShadowAsymmetry: 0.05 });
  const warmRes = evaluateSecondPhotoOutdoorLighting(warm);
  assert.equal(warmRes.passesOutdoorCct, false);
  assert.equal(warmRes.status, "fail_cct_warm");
  assert.equal(warmRes.deltaFromRangeK, -800);
  assert.equal(warmRes.criteria.find((c) => c.id === "cct")?.passed, false);

  const cool = makeSyntheticReport({ cctK: 7200, offLocusDeg: 1.0, exposureGain: 1.0, sideShadowAsymmetry: 0.05 });
  const coolRes = evaluateSecondPhotoOutdoorLighting(cool);
  assert.equal(coolRes.passesOutdoorCct, false);
  assert.equal(coolRes.status, "fail_cct_cool");
  assert.equal(coolRes.deltaFromRangeK, 700);

  const unknown = makeSyntheticReport({ cctK: 5800 });
  unknown.whiteBalance.estimatedCctK = null;
  const unknownRes = evaluateSecondPhotoOutdoorLighting(unknown);
  assert.equal(unknownRes.passesOutdoorCct, false);
  assert.equal(unknownRes.status, "fail_cct_unknown");
  assert.equal(unknownRes.deltaFromRangeK, null);

  const greenCast = makeSyntheticReport({ cctK: 5600, offLocusDeg: 6.2 });
  greenCast.whiteBalance.duvTint = "green";
  const greenRes = evaluateSecondPhotoOutdoorLighting(greenCast);
  assert.equal(greenRes.passesOutdoorCct, false);
  assert.ok(greenRes.reasonCodes.includes("fail_off_locus"));

  const dim = withClampedDarkness(makeSyntheticReport({ cctK: 5600, exposureGain: 1.9 }));
  const dimRes = evaluateSecondPhotoOutdoorLighting(dim);
  assert.equal(dimRes.passesOutdoorCct, false);
  assert.ok(dimRes.reasonCodes.includes("fail_dim"));

  const shadow = makeSyntheticReport({ cctK: 5600, sideShadowAsymmetry: 0.31 });
  const shadowRes = evaluateSecondPhotoOutdoorLighting(shadow);
  assert.equal(shadowRes.passesOutdoorCct, false);
  assert.ok(shadowRes.reasonCodes.includes("fail_side_shadow"));

  const noSkin = makeSyntheticReport({ cctK: 5600 });
  noSkin.skinEvidence = { ...noSkin.skinEvidence, usedRegionFallback: true };
  const noSkinRes = evaluateSecondPhotoOutdoorLighting(noSkin);
  assert.equal(noSkinRes.passesOutdoorCct, false);
  assert.equal(noSkinRes.status, "fail_no_skin");
});

test("fusePortraitReports attaches secondPhotoOutdoorCheck metadata accurately", () => {
  const indoor = makeSyntheticReport({ cctK: 3200, illuminantLinear: [1.3, 0.96, 0.45] });
  const outdoorOk = makeSyntheticReport({ cctK: 5800, illuminantLinear: [1.0, 1.0, 1.0] });
  const fusedOk = fusePortraitReports(indoor, outdoorOk, { occasion: "daily", texture: "combination" });
  assert.equal(fusedOk.fusion?.secondPhotoOutdoorCheck?.passesOutdoorCct, true);
  assert.equal(fusedOk.fusion?.secondPhotoOutdoorCheck?.cctK, 5800);

  const indoorWarm2 = makeSyntheticReport({ cctK: 3600, illuminantLinear: [1.26, 0.97, 0.52] });
  const fusedFail = fusePortraitReports(indoor, indoorWarm2, { occasion: "daily", texture: "combination" });
  assert.equal(fusedFail.fusion?.secondPhotoOutdoorCheck?.passesOutdoorCct, false);
  assert.equal(fusedFail.fusion?.secondPhotoOutdoorCheck?.status, "fail_cct_warm");
});
