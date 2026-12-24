import { getAsianAdvice } from "./adviceEngine";
import type {
  FaceShapeName,
  FaceShapeResult,
  OccasionType,
  SeasonClassification,
  SeasonFamily,
  SeasonName,
  SeasonResolution,
  SkinDepthRange,
  SkinMetrics,
  SkinTextureType,
} from "./types";
import { translateItaCategory } from "./viLabels";

export const SEASON_GAUSSIAN_PROTOTYPES: Record<SeasonName, [number, number, number]> = {
  "Light Spring": [72.0, 60.0, 20.0],
  "Warm Spring": [64.0, 64.0, 25.0],
  "Bright Spring": [67.0, 58.0, 27.0],
  "Light Summer": [72.0, 46.0, 16.0],
  "Cool Summer": [63.0, 43.0, 17.0],
  "Soft Summer": [60.0, 49.0, 14.0],
  "Warm Autumn": [57.0, 65.0, 23.0],
  "Soft Autumn": [60.0, 58.0, 16.0],
  "Deep Autumn": [46.0, 60.0, 21.0],
  "Bright Winter": [66.0, 44.0, 24.0],
  "Cool Winter": [56.0, 41.0, 20.0],
  "Deep Winter": [45.0, 44.0, 19.0],
};

const SEASON_SIGMA: [number, number, number] = [9.0, 8.0, 6.0];

const WARM_SEASONS = new Set<SeasonName>([
  "Light Spring",
  "Warm Spring",
  "Bright Spring",
  "Warm Autumn",
  "Soft Autumn",
  "Deep Autumn",
]);

const SHAPE_PARAMETERS: Record<FaceShapeName, { mean: [number, number, number]; std: [number, number, number] }> = {
  Oval: { mean: [1.2, 0.8, 1.0], std: [0.08, 0.05, 0.08] },
  Round: { mean: [1.02, 0.9, 1.0], std: [0.06, 0.05, 0.08] },
  Square: { mean: [1.08, 0.94, 1.0], std: [0.06, 0.04, 0.08] },
  Heart: { mean: [1.18, 0.7, 1.25], std: [0.08, 0.06, 0.1] },
  Oblong: { mean: [1.4, 0.85, 1.0], std: [0.1, 0.06, 0.08] },
  Diamond: { mean: [1.18, 0.72, 0.92], std: [0.08, 0.06, 0.08] },
};

export function classifyFaceShapeFromRatios(r1: number, r2: number, r3: number): FaceShapeResult {
  const ratios: [number, number, number] = [r1, r2, r3];
  const logScores = {} as Record<FaceShapeName, number>;
  let maxLog = -Infinity;

  (Object.keys(SHAPE_PARAMETERS) as FaceShapeName[]).forEach((shape) => {
    const { mean, std } = SHAPE_PARAMETERS[shape];
    const z2 =
      ((ratios[0] - mean[0]) / std[0]) ** 2 +
      ((ratios[1] - mean[1]) / std[1]) ** 2 +
      ((ratios[2] - mean[2]) / std[2]) ** 2;
    const logVal = -0.5 * z2;
    logScores[shape] = logVal;
    if (logVal > maxLog) maxLog = logVal;
  });

  const scores = {} as Record<FaceShapeName, number>;
  let total = 1e-12;
  (Object.keys(logScores) as FaceShapeName[]).forEach((shape) => {
    const score = Math.exp(logScores[shape] - maxLog);
    scores[shape] = score;
    total += score;
  });

  const probabilities = {} as Record<FaceShapeName, number>;
  (Object.keys(scores) as FaceShapeName[]).forEach((shape) => {
    probabilities[shape] = scores[shape] / total;
  });

  const ranked = (Object.keys(probabilities) as FaceShapeName[]).sort(
    (a, b) => probabilities[b] - probabilities[a] || a.localeCompare(b)
  );

  return {
    primary: ranked[0],
    secondary: ranked[1],
    probabilities,
    ratios: { r1, r2, r3 },
  };
}

export function classifyItaCategory(lStar: number, bStar: number): { itaDeg: number; category: string } {
  const itaDeg = (Math.atan((lStar - 50) / (bStar + 1e-5)) * 180) / Math.PI;
  let category: string;
  // ITA° is a colorimetric angle. These labels describe only the ITA band and
  // must never be interpreted as Fitzpatrick phototypes or UV-response classes.
  if (itaDeg > 55) category = "Very Light";
  else if (itaDeg > 41) category = "Light";
  else if (itaDeg > 28) category = "Intermediate";
  else if (itaDeg > 10) category = "Tan";
  else if (itaDeg > -30) category = "Brown";
  else category = "Dark";
  return { itaDeg, category };
}

/**
 * How far the measured skin colour can be off, per feature [L*, hue°, chroma], once the photo
 * has been white-balanced. Fitted on the 5 bundled portraits re-lit from 2700K to 6500K
 * (camera exposure metered on the face, both RGB and cone-space casts): the RMS error grows
 * roughly linearly with the light's distance from daylight in mireds.
 * - floor: residual error of the illuminant estimate in near-daylight photos
 * - per100Mired: extra error for every 100 mired away from D65 (2700K is ~217 mired)
 */
export const SKIN_MEASUREMENT_UNCERTAINTY = {
  floor: [1.5, 2.0, 1.0] as [number, number, number],
  per100Mired: [4.5, 4.5, 4.2] as [number, number, number],
  maxMiredShift: 250,
};

/**
 * Spread of each season's likelihood, widened by the measurement uncertainty for this photo's
 * light. Adding the variances is the Gaussian integral over a measurement that is itself only
 * known to within that error, so posteriors stay honest instead of jumping between seasons when
 * a warm lamp shifts the measured hue by a few degrees.
 */
export function seasonSigmaForLight(illuminantCctK: number | null | undefined): [number, number, number] {
  const { floor, per100Mired, maxMiredShift } = SKIN_MEASUREMENT_UNCERTAINTY;
  const miredShift =
    illuminantCctK && illuminantCctK > 0
      ? Math.min(maxMiredShift, Math.abs(1e6 / illuminantCctK - 1e6 / 6504))
      : 0;
  return SEASON_SIGMA.map((classSigma, k) =>
    Math.hypot(classSigma, floor[k] + (per100Mired[k] * miredShift) / 100)
  ) as [number, number, number];
}

/**
 * Minimum posterior for each level of claim. Calibrated on the 8 bundled portraits re-lit
 * from 2700K to 5000K (64 photos): always naming one of 12 seasons matched the daylight photo's
 * season 63% of the time; with these thresholds 86% of claims match and ~4 in 10 photos are
 * called neutral. Even at its own prototype colour, 10 of the 12 seasons only reach 26–35%,
 * so a single-season claim is rare by design until the classifier separates seasons better.
 */
export const SEASON_CLAIM_THRESHOLDS = {
  season: 0.45,
  family: 0.6,
  undertone: 0.7,
};

const FAMILIES: SeasonFamily[] = ["Spring", "Summer", "Autumn", "Winter"];

export function seasonFamily(season: SeasonName): SeasonFamily {
  return season.split(" ")[1] as SeasonFamily;
}

export function resolveSeasonClaim(
  topSeasonProbability: number,
  probabilities: Record<SeasonName, number>,
  warmProbability: number
): SeasonResolution {
  const familyProb = Object.fromEntries(FAMILIES.map((f) => [f, 0])) as Record<SeasonFamily, number>;
  (Object.keys(probabilities) as SeasonName[]).forEach((name) => {
    familyProb[seasonFamily(name)] += probabilities[name];
  });
  const family = FAMILIES.reduce((best, f) => (familyProb[f] > familyProb[best] ? f : best));
  const familyProbability = Number(familyProb[family].toFixed(4));
  const warm = warmProbability >= 0.5;
  const { season, family: familyMin, undertone } = SEASON_CLAIM_THRESHOLDS;

  let level: SeasonResolution["level"] = "neutral";
  if (topSeasonProbability >= season) level = "season";
  else if (familyProbability >= familyMin) level = "family";
  else if (warmProbability >= undertone || warmProbability <= 1 - undertone) level = "undertone";

  return { level, family, familyProbability, warm };
}

export interface AdaptiveSeasonUncertaintyInput {
  brightnessUncertaintyL: number;
  showWhitePaperRetakeTip?: boolean;
  retakeTipVi?: string | null;
}

/**
 * Compute a plausible skin-depth interval around the measured L* given 1-sigma brightness
 * uncertainty, formatted in Vietnamese for display when lighting brightness is uncertain.
 */
export function buildSkinDepthRange(
  lStar: number,
  bStar: number,
  brightnessUncertaintyL: number
): SkinDepthRange {
  const halfSpan = Math.max(2.0, brightnessUncertaintyL * 1.45);
  const minLStar = Number(Math.max(18, lStar - halfSpan).toFixed(1));
  const maxLStar = Number(Math.min(92, lStar + halfSpan).toFixed(1));
  const minCat = classifyItaCategory(minLStar, bStar).category;
  const maxCat = classifyItaCategory(maxLStar, bStar).category;
  const minVi = translateItaCategory(minCat);
  const maxVi = translateItaCategory(maxCat);
  const labelVi =
    minVi === maxVi
      ? `${minVi} (L* ${minLStar.toFixed(0)}–${maxLStar.toFixed(0)})`
      : `${minVi} – ${maxVi} (L* ${minLStar.toFixed(0)}–${maxLStar.toFixed(0)})`;
  return {
    minLStar,
    maxLStar,
    minItaCategory: minCat,
    maxItaCategory: maxCat,
    labelVi,
  };
}

/**
 * @param illuminantCctK colour temperature of the light the photo was taken under, as estimated
 *   before white balance. The further it is from daylight, the less the measured colour is
 *   trusted. Leave it out for colours that were not measured from a photo.
 * @param adaptiveUncertainty optional brightness uncertainty from the "adaptive" lighting engine.
 *   Omitted by legacy methods ("planckian_grey_edge", "planckian_sog", "none") so their outputs
 *   remain bit-identical.
 */
export function classifySeason(
  lStar: number,
  aStar: number,
  bStar: number,
  illuminantCctK?: number | null,
  adaptiveUncertainty?: AdaptiveSeasonUncertaintyInput
): SeasonClassification {
  const hueDeg = (Math.atan2(bStar, Math.max(aStar, 1e-5)) * 180) / Math.PI;
  const chroma = Math.hypot(aStar, bStar);
  const features: [number, number, number] = [lStar, hueDeg, chroma];

  let sigma: [number, number, number];
  if (adaptiveUncertainty) {
    // Under adaptive lighting, Bradford cone-space correction removes most CCT drift.
    // Keep hue/chroma uncertainty modest when non-skin cues are reliable so warm 2700K
    // mired distance does not over-flatten season probabilities and drift blended lipstick targets;
    // propagate brightnessUncertaintyL explicitly into L*.
    const miredShift =
      illuminantCctK && illuminantCctK > 0
        ? Math.min(250, Math.abs(1e6 / illuminantCctK - 1e6 / 6504))
        : 0;
    const isHighUncertainty = adaptiveUncertainty.brightnessUncertaintyL >= 6.0;
    const cctRate = isHighUncertainty ? 0.12 : 0.015;
    const cctScale = 1 + (cctRate * miredShift) / 100;
    const baseL = SEASON_SIGMA[0] * cctScale;
    const baseH = SEASON_SIGMA[1] * cctScale;
    const baseC = SEASON_SIGMA[2] * cctScale;
    const extraL = Math.max(0, adaptiveUncertainty.brightnessUncertaintyL - 1.5);
    sigma = [
      Math.hypot(baseL, extraL),
      Math.hypot(baseH, 1.4),
      Math.hypot(baseC, 0.9),
    ];
  } else {
    sigma = illuminantCctK === undefined ? SEASON_SIGMA : seasonSigmaForLight(illuminantCctK);
  }

  const logScores = {} as Record<SeasonName, number>;
  let maxLog = -Infinity;
  (Object.keys(SEASON_GAUSSIAN_PROTOTYPES) as SeasonName[]).forEach((name) => {
    const proto = SEASON_GAUSSIAN_PROTOTYPES[name];
    const logVal =
      -0.5 *
      (((features[0] - proto[0]) / sigma[0]) ** 2 +
        ((features[1] - proto[1]) / sigma[1]) ** 2 +
        ((features[2] - proto[2]) / sigma[2]) ** 2);
    logScores[name] = logVal;
    if (logVal > maxLog) maxLog = logVal;
  });

  const expScores = {} as Record<SeasonName, number>;
  let total = 1e-12;
  (Object.keys(logScores) as SeasonName[]).forEach((name) => {
    const val = Math.exp(logScores[name] - maxLog);
    expScores[name] = val;
    total += val;
  });

  const probabilities = {} as Record<SeasonName, number>;
  (Object.keys(expScores) as SeasonName[]).forEach((name) => {
    probabilities[name] = expScores[name] / total;
  });

  const ranked = (Object.keys(probabilities) as SeasonName[]).sort(
    (a, b) => probabilities[b] - probabilities[a] || a.localeCompare(b)
  );
  const primary = ranked[0];
  const secondary = ranked[1];

  let warmProb = 0;
  WARM_SEASONS.forEach((name) => {
    warmProb += probabilities[name];
  });

  let undertone: SeasonClassification["undertone"] = "Neutral";
  if (warmProb >= 0.6) undertone = "Warm (Golden)";
  else if (warmProb <= 0.4) undertone = "Cool (Pink/Blue)";

  const resolution = resolveSeasonClaim(probabilities[primary], probabilities, warmProb);

  if (!adaptiveUncertainty) {
    return {
      season: primary,
      secondarySeason: secondary,
      confidence: Number(probabilities[primary].toFixed(4)),
      isBorderline: resolution.level !== "season",
      resolution,
      warmProbability: Number(warmProb.toFixed(4)),
      probabilities,
      undertone,
      skinHueDeg: Number(hueDeg.toFixed(2)),
      skinChroma: Number(chroma.toFixed(2)),
    };
  }

  const skinDepthRange = buildSkinDepthRange(
    lStar,
    bStar,
    adaptiveUncertainty.brightnessUncertaintyL
  );

  return {
    season: primary,
    secondarySeason: secondary,
    confidence: Number(probabilities[primary].toFixed(4)),
    isBorderline: resolution.level !== "season" || Boolean(adaptiveUncertainty.showWhitePaperRetakeTip),
    resolution,
    warmProbability: Number(warmProb.toFixed(4)),
    probabilities,
    undertone,
    skinHueDeg: Number(hueDeg.toFixed(2)),
    skinChroma: Number(chroma.toFixed(2)),
    brightnessUncertaintyL: adaptiveUncertainty.brightnessUncertaintyL,
    skinDepthRange,
    retakeTipVi: adaptiveUncertainty.showWhitePaperRetakeTip
      ? (adaptiveUncertainty.retakeTipVi ?? null)
      : null,
  };
}

export const OCCASION_MODIFIERS: Record<
  OccasionType,
  { intensity: string; textureStyle: string; eyeDepth: string }
> = {
  daily: {
    intensity: "Nhẹ nhàng đi học",
    textureStyle: "Son tint bóng hoặc son dưỡng có màu đánh lòng môi",
    eyeDepth: "Kẹp mi cong tự nhiên & phớt mắt nâu nhạt",
  },
  office: {
    intensity: "Tươi tắn đi chơi",
    textureStyle: "Son tint mịn mờ hoặc son kem nhung tán mờ viền",
    eyeDepth: "Nhấn nhẹ đuôi mắt nâu & bọng mắt trong veo",
  },
  glam: {
    intensity: "Nổi bật đi tiệc",
    textureStyle: "Son bùn lì mịn hoặc chồng thêm lớp son bóng kính",
    eyeDepth: "Nhấn nhũ mịn giữa bầu mắt & kẻ đuôi mắt nâu mảnh",
  },
};

export const TEXTURE_MODIFIERS: Record<SkinTextureType, { prep: string; setting: string }> = {
  oily: {
    prep: "Chống nắng ráo mịn + cushion bán lì kiềm dầu mỏng nhẹ",
    setting: "Dặm phấn phủ bột kiềm dầu vùng chữ T để bền nền trời nóng ẩm",
  },
  dry: {
    prep: "Kem dưỡng ẩm nhẹ + cushion ẩm mịn căng bóng",
    setting: "Xịt khóa nền cấp ẩm giúp da mịn mướt không bị mốc",
  },
  combination: {
    prep: "Cushion mỏng nhẹ tiệp da, che khuyết điểm mỏng vùng thâm",
    setting: "Phủ nhẹ phấn kiềm dầu vùng mũi & trán, giữ gò má căng tự nhiên",
  },
};

export function resolveGlowupProfile(
  shape: FaceShapeName,
  season: SeasonName,
  occasion: OccasionType,
  texture: SkinTextureType
) {
  const baseAdvice = getAsianAdvice(shape, season);
  return {
    ...baseAdvice,
    executionParameters: {
      ...OCCASION_MODIFIERS[occasion],
      ...TEXTURE_MODIFIERS[texture],
    },
  };
}

export function buildSkinMetrics(
  lStar: number,
  aStar: number,
  bStar: number,
  melaninIndex: number,
  hemoglobinIndex: number,
  sampleCount: number,
  method: string
): SkinMetrics {
  const { itaDeg, category } = classifyItaCategory(lStar, bStar);
  return {
    ITA_deg: Number(itaDeg.toFixed(2)),
    ITA_category: category,
    L_star: Number(lStar.toFixed(2)),
    a_star: Number(aStar.toFixed(2)),
    b_star: Number(bStar.toFixed(2)),
    Melanin_index: Number(melaninIndex.toFixed(2)),
    Hemoglobin_index: Number(hemoglobinIndex.toFixed(2)),
    sampleCount,
    method,
  };
}
