import type { ConsultationReport, SeasonName } from "./types";

/** Synthetic ConsultationReport builder shared by pool tests. */
export function makeSyntheticReport(overrides: {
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
