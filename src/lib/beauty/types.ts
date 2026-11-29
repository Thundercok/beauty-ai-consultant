export type IlluminantName = "D50" | "D65";
export type WhiteBalanceMethod = "planckian_grey_edge" | "planckian_sog" | "none";
export type OccasionType = "daily" | "office" | "glam";
export type SkinTextureType = "combination" | "oily" | "dry";

export type FaceShapeName = "Oval" | "Round" | "Square" | "Heart" | "Oblong" | "Diamond";

export type SeasonName =
  | "Light Spring"
  | "Warm Spring"
  | "Bright Spring"
  | "Light Summer"
  | "Cool Summer"
  | "Soft Summer"
  | "Warm Autumn"
  | "Soft Autumn"
  | "Deep Autumn"
  | "Bright Winter"
  | "Cool Winter"
  | "Deep Winter";

/** Canonical 3-tier surface texture classification in the extended product schema. */
export type ProductTexture = "matte" | "satin" | "glossy";

/** Specific optical/surface finish types supported by the extended product schema. */
export type ProductFinishType =
  | "velvet_matte"
  | "blur_matte"
  | "true_matte"
  | "powder_matte"
  | "soft_satin"
  | "cream_satin"
  | "luminous_satin"
  | "sheer_balm"
  | "shimmer_pearl"
  | "juicy_tint"
  | "mirror_gloss"
  | "dewy_glow"
  | "water_stain"
  | "natural";

export interface CatalogProduct {
  id: number;
  product_name: string;
  brand: string;
  product_type: string;
  texture_type: string;
  /** Extended schema canonical texture ("matte" | "satin" | "glossy"). */
  texture?: ProductTexture;
  /** Extended schema optical finish type (e.g. "blur_matte", "luminous_satin", "mirror_gloss"). */
  finish?: ProductFinishType;
  hex_color: string;
  shade_name: string;
  undertone: string;
  best_seasons: string;
}

export interface MatchedProduct {
  id: number;
  brand: string;
  name: string;
  shade: string;
  productType: string;
  texture: string;
  /** Extended schema canonical texture ("matte" | "satin" | "glossy"). */
  textureCategory?: ProductTexture;
  /** Extended schema optical finish type. */
  finish?: ProductFinishType;
  hex: string;
  renderedHex?: string;
  /** CIEDE2000 perceptual distance from target color, or null when browsing without a valid analysis */
  deltaE: number | null;
  matchTier: "Exact Match" | "Great Match" | "Close Alternative" | "Distant Shade" | null;
  /** Explicitly distinguishes personalized matches from unanalyzed catalog browse items */
  isPersonalized?: boolean;
  /** Documents exact colorimetric basis used to compute deltaE (or browse-only when unmeasured) */
  similarityBasis?: "ciede2000_d65_kubelka_munk_lip" | "ciede2000_d65_swatch" | "catalog_browse_only";
  /** Optional catalog warnings for missing non-HEX attributes (e.g. UNKNOWN_UNDERTONE) */
  missingMetadataFields?: string[];
  /** Heuristic ranking points (0–100), never a probability of real-world suitability. */
  recommendationScore?: number;
  /** Human-readable metadata signals used by the optional contextual lipstick ranking. */
  recommendationReasons?: string[];
  undertone: string;
  bestSeasons: string;
}

export interface FaceLandmarksBox {
  centerX: number; // normalized [0, 1]
  centerY: number; // normalized [0, 1]
  faceWidth: number; // normalized [0, 1]
  faceHeight: number; // normalized [0, 1]
  jawRatio: number; // jaw width / cheekbone width (~0.70 - 0.96)
  foreheadRatio: number; // forehead width / jaw width (~0.88 - 1.28)
  lipCenterY: number; // normalized [0, 1]
  lipWidth: number; // normalized [0, 1]
}

export type LightingConditionLabel =
  | "daylight"
  | "warm_indoor"
  | "cool_fluorescent"
  | "mixed_cast"
  | "side_lit"
  | "dim";

export interface WhiteBalanceDiagnostics {
  method: WhiteBalanceMethod;
  estimatedCctK: number | null;
  offLocusDeg: number | null;
  illuminantLinear: [number, number, number];
  /** Signed CIE 1960 UCS Duv distance from Planckian locus (+Green above, -Magenta below). */
  signedDuv?: number | null;
  /** Green/magenta residual relative to the Planckian locus (fluorescent/LED cast). */
  duvTint?: "green" | "magenta" | "neutral";
  /** True when a bounded Duv green-magenta adjustment was applied to colorimetric measurement. */
  duvCorrectionApplied?: boolean;
  /** Left-vs-right facial luminance asymmetry [0..1] measured inside the face hull. */
  sideShadowAsymmetry?: number;
  /** True when strong directional shadow triggered illuminated-hemisphere skin weighting. */
  shadowSideFiltered?: boolean;
  /** Classified real-world lighting environment for diagnostics and confidence guidance. */
  lightingCondition?: LightingConditionLabel;
}

export interface VnBeautyLabTransform {
  /** Raw Bradford D65 measured skin CIELAB [L*, a*, b*] prior to Vietnamese beauty calibration. */
  rawLab: [number, number, number];
  /** Transformed CIELAB [L*, a*, b*] calibrated for brighter, cleaner-saturation Vietnamese beauty ideals. */
  adjustedLab: [number, number, number];
  rawHex: string;
  adjustedHex: string;
  rawChroma: number;
  adjustedChroma: number;
  rawHueDeg: number;
  adjustedHueDeg: number;
  rawItaDeg: number;
  adjustedItaDeg: number;
  /** Signed shifts applied in CIELAB / CIELCh space. */
  deltaL: number;
  deltaA: number;
  deltaB: number;
  deltaChroma: number;
  /** Clinical perceptual sallowness index (0.42*b* - 0.20*L*) before vs after transform. */
  sallownessBefore: number;
  sallownessAfter: number;
  /** Relative reduction in excess yellow-dullness perception (%). */
  sallowReductionPct: number;
  /** True when the transformed CIELAB point required gamut pullback to stay strictly inside sRGB. */
  gamutClamped: boolean;
  profileId: "vn_luminous_fresh_v1";
}

export interface SkinMetrics {
  /** Individual Typology Angle (colorimetric descriptor); not a Fitzpatrick phototype. */
  ITA_deg: number;
  /** Coarse ITA° band label only (e.g. "Very Light", "Tan", "Dark"). */
  ITA_category: string;
  L_star: number;
  a_star: number;
  b_star: number;
  Melanin_index: number;
  Hemoglobin_index: number;
  sampleCount: number;
  method: string;
  /** Vietnamese beauty-ideal CIELAB lightness (L*), yellow-blue (b*), and chroma (C*ab) transformation. */
  vnBeautyTransform?: VnBeautyLabTransform;
}

export interface LipMetrics {
  lipBaseLab: [number, number, number];
  lipBaseHex: string;
  lipBorderL: number;
  lipDarknessIndex: number;
  hasDarkLipBorder: boolean;
  coverageRequirement: string;
  recommendedTexture: string;
}

export interface SeasonClassification {
  season: SeasonName;
  secondarySeason: SeasonName;
  confidence: number;
  isBorderline: boolean;
  warmProbability: number;
  probabilities: Record<SeasonName, number>;
  undertone: "Warm (Golden)" | "Cool (Pink/Blue)" | "Neutral";
  skinHueDeg: number;
  skinChroma: number;
  /** The most specific result the evidence supports; show this, not `season`, to people. */
  resolution: SeasonResolution;
}

export type SeasonFamily = "Spring" | "Summer" | "Autumn" | "Winter";

/**
 * How specific a colour verdict the photo supports:
 * - season: one of the 12 seasons is clearly ahead
 * - family: only the family (Spring/Summer/Autumn/Winter) is clear
 * - undertone: only warm vs cool is clear (`warm` says which)
 * - neutral: the skin sits between warm and cool
 */
export interface SeasonResolution {
  level: "season" | "family" | "undertone" | "neutral";
  family: SeasonFamily;
  familyProbability: number;
  warm: boolean;
}

export interface FaceShapeResult {
  primary: FaceShapeName;
  secondary: FaceShapeName;
  probabilities: Record<FaceShapeName, number>;
  ratios: { r1: number; r2: number; r3: number };
}

export interface ChromophoreSummary {
  validPixels: number;
  melaninSpatialStd: number;
  hemoglobinSpatialStd: number;
  melaninDelta: Float32Array;
  hemoglobinDelta: Float32Array;
  shadingDelta: Float32Array;
  validMask: Uint8Array;
  width: number;
  height: number;
}

export interface RelightingMethodMetric {
  method: string;
  label: string;
  skinLab: [number, number, number];
  deltaEFromDaylight: number;
  predictedSeason: SeasonName;
  undertone: SeasonClassification["undertone"];
  seasonMatched: boolean;
}

export interface RelightingExperimentReport {
  simulatedCctK: number;
  relitRgba: Uint8ClampedArray;
  recoveredRgba: Uint8ClampedArray;
  baselineSeason: SeasonName;
  baselineLab: [number, number, number];
  baselineMelaninStd: number;
  baselineHemoglobinStd: number;
  relitMelaninStd: number;
  relitHemoglobinStd: number;
  methods: RelightingMethodMetric[];
}

/** How much of the measured "skin" colour is backed by pixels that really look like skin. */
export interface SkinEvidence {
  /** Pixels inside the face region that passed the HSV skin-colour gate */
  verifiedSkinPixels: number;
  /**
   * How many of verifiedSkinPixels had a clipped camera channel that was rebuilt from the
   * other two. Optional so reports built before highlight recovery still type-check.
   */
  recoveredHighlightPixels?: number;
  /** All pixels inside the face region (eyes, brows and lips excluded) */
  faceRegionPixels: number;
  /** True when too few skin pixels were found and every face-region pixel was averaged instead */
  usedRegionFallback: boolean;
}

/** Deterministic execution & seeded PRNG provenance for reproducible debugging. */
export interface PipelineDeterminismMetadata {
  prngAlgorithm: "mulberry32";
  seed: number;
  seedSource: "explicit" | "content_hash";
  inputHash: string;
  outputHash: string;
  randomDraws: number;
}

export interface ConsultationReport {
  whiteBalance: WhiteBalanceDiagnostics;
  faceShape: FaceShapeResult;
  skinMetrics: SkinMetrics;
  lipMetrics: LipMetrics;
  chromophores: ChromophoreSummary;
  season: SeasonClassification;
  blendedTargets: {
    lip: string;
    blush: string;
    eyeshadow: string;
  };
  advice: {
    contour: string;
    blush: string;
    lip: string;
    eyes: string;
    avoid: string[];
    targetColors: {
      lip: string;
      blush: string;
      eyeshadow: string;
    };
    executionParameters: {
      intensity: string;
      textureStyle: string;
      eyeDepth: string;
      prep: string;
      setting: string;
    };
  };
  landmarkSource: "mediapipe_468" | "fallback_box";
  landmarkCount: number;
  skinEvidence: SkinEvidence;
  determinism?: PipelineDeterminismMetadata;
  neuralLandmarks: Array<[number, number, number]> | null;
  skinMask: Uint8Array;
  faceHullMask: Uint8Array;
  correctedRgba: Uint8ClampedArray;
  originalRgba: Uint8ClampedArray;
  width: number;
  height: number;
}
