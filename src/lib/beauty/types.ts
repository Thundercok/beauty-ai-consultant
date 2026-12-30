export type IlluminantName = "D50" | "D65";
export type WhiteBalanceMethod = "adaptive" | "planckian_grey_edge" | "planckian_sog" | "none";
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

export interface SkinDepthRange {
  minLStar: number;
  maxLStar: number;
  minItaCategory: string;
  maxItaCategory: string;
  labelVi: string;
}

export interface WhitePaperCalibrationDiagnostics {
  detected: boolean;
  side: "left" | "right" | null;
  luma: number | null;
  confidence: number;
  clipped: boolean;
  /** Normalized [0..1] bounding box of the detected white paper card beside the cheek. */
  bounds?: { x: number; y: number; w: number; h: number };
}

export interface BrightnessEstimateDiagnostics {
  exposureGain: number;
  logExposureGain: number;
  scleraLuma: number | null;
  scleraPixelCount: number;
  scleraWeight: number;
  backgroundLuma: number | null;
  backgroundCellCount: number;
  backgroundWeight: number;
  /** Optional detected white paper card held beside the face for calibration. */
  whitePaper?: WhitePaperCalibrationDiagnostics;
  /** Estimated 1-sigma uncertainty in measured skin L* due to exposure ambiguity. */
  brightnessUncertaintyL: number;
  /** True when the skin brightness was picked by the user, replacing the photo's own guess. */
  brightnessFromUser?: boolean;
  /** True when the exposure gain the evidence asked for lay beyond the allowed range (brightness NOT recovered). */
  exposureGainClamped?: boolean;
  /** "dark": photo needs more gain than allowed; "bright": needs less. Null when not clamped. */
  exposureGainClampSide?: "dark" | "bright" | null;
  /** Natural-log gain missing after clamping (0 when recovered). Already added to brightnessUncertaintyL at ~24 L* per unit. */
  unrecoveredLogGain?: number;
  uncertaintyLevel: "low" | "moderate" | "high";
  /** True when brightness uncertainty is high enough to suggest retaking with white paper. */
  showWhitePaperRetakeTip: boolean;
  /** Optional Vietnamese tip shown when brightness uncertainty is high. */
  retakeTipVi: string | null;
  /** Plausible skin-depth interval given brightness uncertainty. */
  skinDepthRange?: SkinDepthRange;
}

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
  /** Which hemisphere of the face image receives stronger illumination ("left" | "right" | "even"). */
  brighterSide?: "left" | "right" | "even";
  /** True when strong directional shadow triggered illuminated-hemisphere skin weighting. */
  shadowSideFiltered?: boolean;
  /** Classified real-world lighting environment for diagnostics and confidence guidance. */
  lightingCondition?: LightingConditionLabel;
  /** Exposure gain and brightness uncertainty diagnostics (populated by the "adaptive" method). */
  brightness?: BrightnessEstimateDiagnostics;
}

export interface VnBeautyTransformResult {
  profileId: "vn_luminous_fresh_v1";
  rawLab: [number, number, number];
  adjustedLab: [number, number, number];
  deltaL: number;
  deltaA: number;
  deltaB: number;
  rawChroma: number;
  adjustedChroma: number;
  rawItaDeg: number;
  adjustedItaDeg: number;
  sallownessBefore: number;
  sallownessAfter: number;
  sallowReductionPct: number;
  rawHex: string;
  adjustedHex: string;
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
  /** Optional Vietnamese luminous-fresh beauty calibration reference (never alters raw L*a*b* measurements). */
  vnBeautyTransform?: VnBeautyTransformResult;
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
  /** Optional 1-sigma skin L* uncertainty from the adaptive lighting engine. */
  brightnessUncertaintyL?: number;
  /** Optional plausible skin-depth range when brightness uncertainty is propagated. */
  skinDepthRange?: SkinDepthRange;
  /** Optional Vietnamese tip suggesting a retake with white paper when uncertainty is high. */
  retakeTipVi?: string | null;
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

export type IlluminantPixelPool = "neutral" | "dim_neutral" | "valid" | "none";

export type IlluminantFallbackReason =
  | "insufficient_valid_pixels"
  | "insufficient_edge_pixels"
  | null;

/** Instrumentation-only telemetry for illuminant estimation (no uncalibrated reliability tier). */
export interface IlluminantEstimationDiagnostics {
  requestedMethod: "adaptive" | "grey_edge" | "sog" | "none";
  effectiveMethod: "adaptive" | "grey_edge" | "sog" | "neutral_fallback" | "none";
  selectedPool: IlluminantPixelPool;
  fallbackReason: IlluminantFallbackReason;
  nonExcludedPixels: number;
  validPixels: number;
  neutralPixels: number;
  dimNeutralPixels: number;
  activePixels: number;
  edgePixels: number;
  /** Fraction [0..1] of valid non-skin pixels passing the near-neutral gate. */
  neutralPixelRatio: number;
  /** Mean HSV saturation [0..1] of pixels in the selected active pool. */
  activeMeanSaturation: number;
}

/** Instrumentation-only telemetry for facial skin pixel selection and filtering. */
export interface SkinSamplingDiagnostics {
  faceRegionPixels: number;
  clippedSourcePixels: number;
  verifiedBeforeFilter: number;
  recoveredHighlightPixels: number;
  postOutlierFilterCount: number;
  finalSampleCount: number;
  /** Fraction [0..1] of pre-filter candidate skin pixels removed by outlier and shadow filters. */
  rejectedOutlierRatio: number;
  /** Count of face-region pixels clipped (<0 or >1 in linear sRGB) after Bradford adaptation. */
  postBradfordClippedPixels: number;
  usedRegionFallback: boolean;
  shadowSideFiltered: boolean;
}

/** Instrumentation-only comparison between raw and Bradford-corrected CIELAB on the final skin sample. */
export interface ColorimetryDiagnostics {
  rawSkinLab: [number, number, number];
  finalSkinLab: [number, number, number];
  wbDeltaLab: [number, number, number];
  wbDeltaE: number;
}

export interface MeasurementDiagnostics {
  illuminant: IlluminantEstimationDiagnostics;
  skinSampling: SkinSamplingDiagnostics;
  colorimetry: ColorimetryDiagnostics;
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

export interface ForeheadHairlineBoundary {
  /** Left-to-right [x, y] points along the detected skin-to-hair boundary. */
  hairlineCurve: Array<[number, number]>;
  /** Left-to-right [x, y] safe upper boundary of verified forehead skin (strictly >= hairline y). */
  foreheadTopCurve: Array<[number, number]>;
  /** Closed polygon covering verified forehead skin between brow arch and foreheadTopCurve. */
  foreheadPolygon: Array<[number, number]>;
  /** Closed polygon strictly above hairlineCurve covering crown hair (disjoint from foreheadPolygon). */
  crownHairPolygon: Array<[number, number]>;
  /** Median Y coordinate of the detected hairline boundary in image pixels. */
  hairlineY: number;
  /** Median Y coordinate of the safe upper forehead boundary in image pixels. */
  foreheadTopY: number;
  /** Median Y coordinate of the eyebrow arch in image pixels. */
  browArchY: number;
  /** Vertical clearance between verified forehead skin and detected hairline (>= 1px). */
  separationMarginPx: number;
  /** True when dark/non-skin hair pixels were detected intruding below the nominal upper forehead rim (e.g. bangs). */
  hasForeheadBangs: boolean;
  /** Fraction [0..1] of upper columns where a distinct skin-to-hair edge was observed. */
  boundaryConfidence: number;
}

export type HairColorFamily =
  | "natural_black"
  | "dark_espresso"
  | "chocolate_brown"
  | "warm_chestnut"
  | "cool_ash_brown"
  | "copper_orange"
  | "blonde_bleached"
  | "burgundy_red";

export interface HairMetrics {
  family: HairColorFamily;
  labelVi: string;
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  warmth: "warm" | "cool" | "neutral";
  /** 85th-percentile CIELAB lightness of real hair pixels under the photo's actual lighting. */
  highlightL?: number;
  sampleCount: number;
  detected: boolean;
}

export type MultiLightFusionStatus =
  | "fused_confirmed"
  | "fused_weighted"
  | "conflict_fallback";

export type LightingEnvironmentKind =
  | "outdoor_daylight"
  | "indoor_warm"
  | "indoor_cool"
  | "indoor_fluorescent"
  | "dim_shadow";

export type SecondPhotoOutdoorCheckStatus =
  | "pass"
  | "fail_cct_warm"
  | "fail_cct_cool"
  | "fail_cct_unknown"
  | "fail_off_locus"
  | "fail_dim"
  | "fail_side_shadow"
  | "fail_no_skin";

export interface SecondPhotoLightingCriterion {
  id: "cct" | "cast" | "exposure" | "shadow" | "skin";
  labelVi: string;
  measuredVi: string;
  targetVi: string;
  passed: boolean;
}

export interface SecondPhotoOutdoorCheckResult {
  /** True ONLY when Photo 2 meets outdoor daylight CCT 5000K–6500K plus clean cast/exposure/shadow/skin gates. */
  passesOutdoorCct: boolean;
  status: SecondPhotoOutdoorCheckStatus;
  cctK: number | null;
  targetRangeK: [number, number];
  /** Distance in Kelvin outside [5000, 6500] (negative = too warm, positive = too cool, 0 = inside band, null = unknown). */
  deltaFromRangeK: number | null;
  reasonCodes: SecondPhotoOutdoorCheckStatus[];
  criteria: SecondPhotoLightingCriterion[];
  headlineVi: string;
  detailVi: string;
  recommendedActionVi: string;
}

export interface MultiLightFusionSummary {
  status: MultiLightFusionStatus;
  badgeVi: string;
  headlineVi: string;
  summaryVi: string;
  /** CIEDE2000 skin distance between Photo 1 and Photo 2 before fusion. */
  preFusionDeltaE00: number;
  /** Lightness L* difference (Photo 2 - Photo 1) before fusion. */
  preFusionDeltaL: number;
  /** Lighting diversity score [0..1]: higher when the two photos come from genuinely different illuminants. */
  lightingDiversityScore: number;
  /** Relative contribution weights [0..1] for Lightness L* (sum to 1). */
  lightnessWeights: [number, number];
  /** Relative contribution weights [0..1] for Chromaticity a* and b* (sum to 1). */
  chromaWeights: [number, number];
  /** Relative contribution weights [0..1] for Lip Lab (sum to 1). */
  lipWeights: [number, number];
  primaryUncertaintyL: number;
  secondUncertaintyL: number;
  fusedUncertaintyL: number;
  primarySeason: SeasonName;
  secondSeason: SeasonName;
  fusedSeason: SeasonName;
  primaryLightingLabelVi: string;
  secondLightingLabelVi: string;
  /** Classified indoor vs outdoor lighting environments for each input photo. */
  primaryEnvironment: LightingEnvironmentKind;
  secondEnvironment: LightingEnvironmentKind;
  /** True when one photo is indoor artificial light and the other is outdoor/natural daylight. */
  isIndoorOutdoorPair: boolean;
  /** Indicates which photo anchored natural lip chroma to prevent lipstick drift during fusion. */
  lipAnchorSource: "primary" | "second" | "balanced";
  lipAnchorNoteVi: string;
  /** Automatic pre-fusion verification that Photo 2 meets outdoor daylight CCT 5000K–6500K. */
  secondPhotoOutdoorCheck?: SecondPhotoOutdoorCheckResult;
  /** Whether each input photo passed the certainty gate on its own (before any fusion). */
  primaryIsCertain?: boolean;
  secondIsCertain?: boolean;
  /** Overall 0-100% reliability score computed after fusion. */
  postFusionConfidenceScore: number;
  /** True only when post-fusion confidence meets the >=75% certainty gate without conflict. */
  meetsCertaintyThreshold: boolean;
  /** Which captured portrait canvas is visually cleanest for Virtual Try-On rendering. */
  selectedDisplaySource: "primary" | "second";
  selectedDisplayReasonVi: string;
}

export type PhotoPoolState = "good" | "need_more";

/** What happened to one photo of the pool. */
export interface PhotoPoolEntry {
  /** Position in the order the photos were added (0-based). */
  index: number;
  /** True when this photo's colour was mixed into the merged result. */
  used: boolean;
  /** Plain-Vietnamese reason when the photo was left out; null when used. */
  reasonVi: string | null;
}

/** Summary of the photo pool that produced a report (state decides the certainty gate). */
export interface PhotoPoolSummary {
  state: PhotoPoolState;
  photoCount: number;
  mergedCount: number;
  photos: PhotoPoolEntry[];
}

export interface ConsultationReport {
  whiteBalance: WhiteBalanceDiagnostics;
  faceShape: FaceShapeResult;
  skinMetrics: SkinMetrics;
  lipMetrics: LipMetrics;
  hairMetrics?: HairMetrics;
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
  /** Instrumentation-only measurement telemetry (illuminant pool, skin filtering, raw vs corrected Lab). */
  measurementDiagnostics?: MeasurementDiagnostics;
  determinism?: PipelineDeterminismMetadata;
  foreheadHairline?: ForeheadHairlineBoundary;
  /** Populated when this report was synthesized by fusing two photos taken under different lighting. */
  fusion?: MultiLightFusionSummary;
  /** Populated when this report comes from the photo pool; its state is the certainty gate. */
  pool?: PhotoPoolSummary;
  neuralLandmarks: Array<[number, number, number]> | null;
  skinMask: Uint8Array;
  faceHullMask: Uint8Array;
  foreheadMask?: Uint8Array;
  hairMask?: Uint8Array;
  correctedRgba: Uint8ClampedArray;
  originalRgba: Uint8ClampedArray;
  width: number;
  height: number;
}
