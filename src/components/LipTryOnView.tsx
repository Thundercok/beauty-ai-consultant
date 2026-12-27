import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Columns2,
  ExternalLink,
  Eye,
  Heart,
  Search,
  Share2,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { hexToLab, hexToRgb, rgbToHex, rgbToLab } from "../lib/beauty/bradfordCat";
import { evaluateStableMakeupAudit } from "../lib/beauty/shadeStability";
import { answerShadeAlone } from "../lib/beauty/prePurchaseChecker";
import { DEFAULT_KS, TEXTURE_KS_MAP, kubelkaMunkLipBlend } from "../lib/beauty/kubelkaMunk";
import {
  buildCompareBuyingVerdict,
  resolveCompareSlotSelection,
  type CompareSlot,
  type TryOnMode,
} from "../lib/beauty/lipCompareState";
import { ciede2000 } from "../lib/beauty/productMatcher";
import { getPersonalStyleGuide } from "../lib/beauty/personalStyleGuide";
import {
  FULL_FACE_LOOK_PRESETS,
  type FullFaceLookPreset,
  type FullFacePresetId,
} from "../lib/beauty/quickTryOn";
import {
  HAIRSTYLE_PRESETS,
  hasActiveVirtualHairstyle,
  recommendHairstyleForFaceShape,
  type HairstyleId,
  type VirtualHairstyleOptions,
} from "../lib/beauty/virtualHairstyle";
import {
  deltaEToMatchPercent,
  mixLipstickPigmentHex,
  type BlushPlacementId,
  type EyelinerStyleId,
  type VirtualMakeupOptions,
} from "../lib/beauty/virtualMakeup";
import {
  buildVnShopLinks,
  estimateProductPriceVn,
  evaluateVnStudentTraits,
  type PriceTierId,
  type VnBeautyStyleId,
} from "../lib/beauty/vnBeautyGuide";
import type { ConsultationReport, FaceLandmarksBox, MatchedProduct } from "../lib/beauty/types";
import { HonestMakeupVerdictCard } from "./HonestMakeupVerdictCard";
import { LipCompareSliderPortrait, type SliderSideSpec } from "./LipCompareSliderPortrait";
import { PortraitCanvas } from "./PortraitCanvas";

type MakeupLayerTab = "lip" | "blush" | "eyeshadow" | "hair";

interface LipTryOnViewProps {
  report: ConsultationReport;
  faceBox: FaceLandmarksBox;
  selectedLipstick: MatchedProduct | null;
  availableLipsticks: MatchedProduct[];
  availableBlushes: MatchedProduct[];
  availableEyeshadows: MatchedProduct[];
  onSelectLipstick: (product: MatchedProduct) => void;
  lipEnabled: boolean;
  onLipEnabledChange: (enabled: boolean) => void;
  blushEnabled: boolean;
  onBlushEnabledChange: (enabled: boolean) => void;
  selectedBlushId: number | null;
  onSelectBlushId: (id: number) => void;
  eyeshadowEnabled: boolean;
  onEyeshadowEnabledChange: (enabled: boolean) => void;
  selectedEyeshadowId: number | null;
  onSelectEyeshadowId: (id: number) => void;
  initialMode?: TryOnMode;
  initialCompareBProduct?: MatchedProduct | null;
  compareRequestKey?: number;
  initialHairColorHex?: string | null;
  initialHairstyleId?: HairstyleId | null;
  hairRequestKey?: number;
  initialBeautyStyleId?: VnBeautyStyleId | null;
  beautyStyleRequestKey?: number;
  initialEyeshadowHexOverride?: string | null;
  initialEyeshadowLabelOverride?: string | null;
  eyeshadowRequestKey?: number;
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onOpenDupes?: (product: MatchedProduct | null) => void;
  onOpenShareCard?: (makeup: VirtualMakeupOptions, lookNote: string) => void;
  onOpenExpertSettings?: () => void;
  onNotify?: (message: string) => void;
}

const FINISH_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "Juicy Tint", label: "Tint bóng" },
  { id: "Velvet Tint", label: "Kem nhung" },
  { id: "Matte Lipstick", label: "Son lì" },
  { id: "Dewy Balm", label: "Son dưỡng" },
];

const LIP_INTENSITY_PRESETS: Array<{ id: string; label: string; value: number }> = [
  { id: "light", label: "Nhẹ · Lòng môi", value: 0.45 },
  { id: "natural", label: "Vừa · Tự nhiên", value: 0.95 },
  { id: "full", label: "Đậm · Full môi", value: 1.7 },
];

const BLUSH_INTENSITY_PRESETS: Array<{ id: string; label: string; value: number }> = [
  { id: "light", label: "Phớt nhẹ", value: 0.16 },
  { id: "natural", label: "Tự nhiên", value: 0.27 },
  { id: "full", label: "Rõ sắc", value: 0.38 },
];

const EYE_INTENSITY_PRESETS: Array<{ id: string; label: string; value: number }> = [
  { id: "light", label: "Trong trẻo", value: 0.18 },
  { id: "natural", label: "Có chiều sâu", value: 0.32 },
  { id: "full", label: "Sắc nét", value: 0.46 },
];

const BUDGET_FILTERS: Array<{ id: PriceTierId; label: string }> = [
  { id: "all", label: "Mọi giá" },
  { id: "under_200k", label: "Dưới 200k" },
  { id: "mid_200_350k", label: "200–350k" },
  { id: "luxury_350k_plus", label: "Trên 350k" },
];

const HAIR_STRENGTH_PRESETS: Array<{ id: string; label: string; value: number }> = [
  { id: "soft", label: "Nhẹ", value: 0.42 },
  { id: "balanced", label: "Vừa", value: 0.64 },
  { id: "bold", label: "Rõ màu", value: 0.84 },
];

const BLUSH_PLACEMENT_OPTIONS: Array<{ id: BlushPlacementId; label: string }> = [
  { id: "cheekbone", label: "Gò má" },
  { id: "apple", label: "Bầu má" },
  { id: "sunkissed", label: "Say nắng" },
  { id: "temple_drape", label: "Thái dương" },
];

const EYELINER_STYLE_OPTIONS: Array<{ id: EyelinerStyleId; label: string }> = [
  { id: "none", label: "Không kẻ" },
  { id: "natural", label: "Sát mi" },
  { id: "puppy", label: "Cụp cún" },
  { id: "winged", label: "Đuôi mèo" },
];

const EYELINER_SHADE_OPTIONS: Array<{ hex: string; label: string }> = [
  { hex: "#241C1A", label: "Đen nâu" },
  { hex: "#5A3D31", label: "Nâu trà" },
];

const LIP_MIX_RATIO_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0.25, label: "25%" },
  { value: 0.5, label: "50%" },
  { value: 0.75, label: "75%" },
];

/** The lipstick's own answer, the same one HeldAnswersPanel and the checker give. */
function lipstickAlone(product: MatchedProduct | null | undefined, report: ConsultationReport | null | undefined) {
  if (!product || !report) return null;
  return answerShadeAlone(
    {
      id: product.id,
      brand: product.brand,
      name: product.name,
      shade: product.shade,
      productType: product.productType,
      hex: product.hex,
      textureType: product.texture,
      undertone: product.undertone,
    },
    report
  );
}

export const LipTryOnView: React.FC<LipTryOnViewProps> = ({
  report,
  faceBox,
  selectedLipstick,
  availableLipsticks,
  availableBlushes,
  availableEyeshadows,
  onSelectLipstick,
  lipEnabled,
  onLipEnabledChange,
  blushEnabled,
  onBlushEnabledChange,
  selectedBlushId,
  onSelectBlushId,
  eyeshadowEnabled,
  onEyeshadowEnabledChange,
  selectedEyeshadowId,
  onSelectEyeshadowId,
  initialMode = "single",
  initialCompareBProduct = null,
  compareRequestKey = 0,
  initialHairColorHex = null,
  initialHairstyleId = null,
  hairRequestKey = 0,
  initialBeautyStyleId = null,
  beautyStyleRequestKey = 0,
  initialEyeshadowHexOverride = null,
  initialEyeshadowLabelOverride = null,
  eyeshadowRequestKey = 0,
  savedIds,
  onToggleSave,
  onOpenDupes,
  onOpenShareCard,
  onOpenExpertSettings,
  onNotify,
}) => {
  const curatedShades = useMemo(() => {
    if (availableLipsticks.length <= 12) return availableLipsticks;
    const picked: MatchedProduct[] = [];
    const usedIds = new Set<number>();

    if (selectedLipstick) {
      picked.push(selectedLipstick);
      usedIds.add(selectedLipstick.id);
    }

    for (const item of availableLipsticks) {
      if (picked.length >= 4) break;
      if (!usedIds.has(item.id)) {
        picked.push(item);
        usedIds.add(item.id);
      }
    }

    const candidates = availableLipsticks.filter((item) => !usedIds.has(item.id));
    while (picked.length < 12 && candidates.length > 0) {
      let bestIdx = 0;
      let bestMinDist = -1;
      for (let i = 0; i < candidates.length; i++) {
        const candLab = hexToLab(candidates[i].renderedHex ?? candidates[i].hex);
        let minDist = Infinity;
        for (const p of picked) {
          const d = ciede2000(candLab, hexToLab(p.renderedHex ?? p.hex));
          if (d < minDist) minDist = d;
        }
        if (minDist > bestMinDist) {
          bestMinDist = minDist;
          bestIdx = i;
        }
      }
      const [chosen] = candidates.splice(bestIdx, 1);
      picked.push(chosen);
    }
    return picked;
  }, [availableLipsticks, selectedLipstick]);

  const productA = selectedLipstick ?? curatedShades[0] ?? null;

  const [tryOnMode, setTryOnMode] = useState<TryOnMode>(initialMode);
  const [activeLayer, setActiveLayer] = useState<MakeupLayerTab>("lip");
  const [activePresetId, setActivePresetId] = useState<FullFacePresetId | null>(null);
  const [splitPct, setSplitPct] = useState(50);
  const [activeSlot, setActiveSlot] = useState<CompareSlot>("A");
  const [secondShadeId, setSecondShadeId] = useState<number | null>(
    initialCompareBProduct?.id ?? null
  );
  const [explicitCompareB, setExplicitCompareB] = useState<MatchedProduct | null>(
    initialCompareBProduct
  );

  const [shadeQuery, setShadeQuery] = useState("");
  const [budgetFilter, setBudgetFilter] = useState<PriceTierId>("all");
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const [customTexture, setCustomTexture] = useState<string | null>(null);
  const [thicknessOverride, setThicknessOverride] = useState<number | null>(null);
  const [blushIntensity, setBlushIntensity] = useState<number>(0.27);
  const [blushPlacement, setBlushPlacement] = useState<BlushPlacementId>("cheekbone");
  const [eyeshadowIntensity, setEyeshadowIntensity] = useState<number>(0.32);
  const [eyelinerStyle, setEyelinerStyle] = useState<EyelinerStyleId>("none");
  const [eyelinerHex, setEyelinerHex] = useState<string>("#241C1A");
  const [lipMixEnabled, setLipMixEnabled] = useState(false);
  const [lipMixPickingSecond, setLipMixPickingSecond] = useState(false);
  const [lipMixProductId, setLipMixProductId] = useState<number | null>(null);
  const [lipMixRatio, setLipMixRatio] = useState<number>(0.4);
  const [compareBare, setCompareBare] = useState(false);
  const [holdingBare, setHoldingBare] = useState(false);
  const [zoomToLips, setZoomToLips] = useState(false);

  // Virtual Hairstyle & Hair-Color state
  const recommendedHairstyle = useMemo(
    () => recommendHairstyleForFaceShape(report.faceShape.primary),
    [report.faceShape.primary]
  );
  const seasonHairGuide = useMemo(
    () => getPersonalStyleGuide(report.season.season).hair,
    [report.season.season]
  );
  const [hairstyleId, setHairstyleId] = useState<HairstyleId>(initialHairstyleId ?? "original");
  const [hairColorHex, setHairColorHex] = useState<string | null>(initialHairColorHex);
  const [hairColorStrength, setHairColorStrength] = useState<number>(0.64);
  const [eyeshadowHexOverride, setEyeshadowHexOverride] = useState<string | null>(
    initialEyeshadowHexOverride
  );
  const [eyeshadowLabelOverride, setEyeshadowLabelOverride] = useState<string | null>(
    initialEyeshadowLabelOverride
  );

  // Sync external Original-vs-Dupe compare requests from DupeFinderView or SavedDrawer
  useEffect(() => {
    if (compareRequestKey > 0 && initialCompareBProduct) {
      setTryOnMode("compare_two");
      setActiveLayer("lip");
      setSecondShadeId(initialCompareBProduct.id);
      setExplicitCompareB(initialCompareBProduct);
      setActiveSlot("B");
      setCompareBare(false);
    }
  }, [compareRequestKey, initialCompareBProduct]);

  // Sync external "Thử tóc" request from Verdict -> Style Guide
  useEffect(() => {
    if (hairRequestKey > 0) {
      setTryOnMode("single");
      setActiveLayer("hair");
      setCompareBare(false);
      setZoomToLips(false);
      setHairstyleId((prev) =>
        initialHairstyleId ?? (prev === "original" ? recommendedHairstyle : prev)
      );
      if (initialHairColorHex !== undefined) {
        setHairColorHex(initialHairColorHex);
      }
    }
  }, [hairRequestKey, initialHairColorHex, initialHairstyleId, recommendedHairstyle]);

  // Sync external "Thử layout" request from Verdict -> Vietnamese Beauty Style Guide
  useEffect(() => {
    if (beautyStyleRequestKey > 0 && initialBeautyStyleId) {
      setTryOnMode("single");
      setActiveLayer("lip");
      setCompareBare(false);
      onLipEnabledChange(true);
      onBlushEnabledChange(true);
      if (initialBeautyStyleId === "han_viet") {
        setCustomTexture("Juicy Tint");
        setThicknessOverride(0.55);
        setBlushPlacement("apple");
        setBlushIntensity(0.2);
        onEyeshadowEnabledChange(false);
        setEyelinerStyle("natural");
      } else if (initialBeautyStyleId === "douyin_vn") {
        setCustomTexture("Mirror Gloss");
        setThicknessOverride(0.95);
        setBlushPlacement("sunkissed");
        setBlushIntensity(0.32);
        onEyeshadowEnabledChange(true);
        setEyeshadowIntensity(0.32);
        setEyelinerStyle("puppy");
      } else {
        setCustomTexture("Velvet Tint");
        setThicknessOverride(1.1);
        setBlushPlacement("cheekbone");
        setBlushIntensity(0.25);
        onEyeshadowEnabledChange(true);
        setEyeshadowIntensity(0.28);
        setEyelinerStyle("winged");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beautyStyleRequestKey, initialBeautyStyleId]);

  // Sync external seasonal eyeshadow pairing request from Verdict -> Fixes
  useEffect(() => {
    if (eyeshadowRequestKey > 0) {
      setEyeshadowHexOverride(initialEyeshadowHexOverride);
      setEyeshadowLabelOverride(initialEyeshadowLabelOverride);
      if (initialEyeshadowHexOverride) {
        setTryOnMode("single");
        setActiveLayer("eyeshadow");
        onEyeshadowEnabledChange(true);
        setCompareBare(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eyeshadowRequestKey, initialEyeshadowHexOverride, initialEyeshadowLabelOverride]);

  const productB = useMemo(() => {
    if (explicitCompareB && explicitCompareB.id === secondShadeId) {
      return explicitCompareB;
    }
    const found = availableLipsticks.find((s) => s.id === secondShadeId);
    if (found && found.id !== productA?.id) return found;
    return curatedShades.find((s) => s.id !== productA?.id) ?? availableLipsticks[1] ?? productA;
  }, [explicitCompareB, curatedShades, availableLipsticks, secondShadeId, productA]);

  const isCompareTwo = tryOnMode === "compare_two";
  const isBareVsLip = tryOnMode === "bare_vs_lip";
  const focusedLipProduct = isCompareTwo && activeSlot === "B" ? productB : productA;

  const activeBlush =
    availableBlushes.find((b) => b.id === selectedBlushId) ?? availableBlushes[0] ?? null;
  const activeEyeshadow =
    availableEyeshadows.find((e) => e.id === selectedEyeshadowId) ??
    availableEyeshadows[0] ??
    null;

  const focusedProduct =
    !isCompareTwo && activeLayer === "blush"
      ? activeBlush
      : !isCompareTwo && activeLayer === "eyeshadow"
        ? activeEyeshadow
        : focusedLipProduct;

  const effectiveTexture = customTexture ?? focusedLipProduct?.texture ?? "Juicy Tint";
  const ksDefaults = TEXTURE_KS_MAP[effectiveTexture] ?? DEFAULT_KS;
  const effectiveThickness = thicknessOverride ?? ksDefaults.thickness;

  const isBareSingleActive = tryOnMode === "single" && (compareBare || holdingBare);
  const effectiveBlushHex = activeBlush?.hex ?? report.blendedTargets.blush;
  const effectiveEyeshadowHex =
    eyeshadowHexOverride ?? activeEyeshadow?.hex ?? report.blendedTargets.eyeshadow;
  const bestAiLipstick = availableLipsticks[0] ?? null;
  const bestAiBlush = availableBlushes[0] ?? null;
  const bestAiEyeshadow = availableEyeshadows[0] ?? null;

  const displayedLipShades = useMemo(() => {
    const q = shadeQuery.trim().toLowerCase();
    const isFiltering = q.length > 0 || budgetFilter !== "all" || showAllCatalog;
    const source = isFiltering ? availableLipsticks : curatedShades;

    const filtered = source.filter((item) => {
      if (budgetFilter !== "all") {
        const tier = estimateProductPriceVn(item.brand, "lipstick", item.name).tier;
        if (tier !== budgetFilter) return false;
      }
      if (q) {
        const haystack = `${item.brand} ${item.name} ${item.shade} ${item.texture}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return isFiltering ? filtered : filtered.slice(0, 12);
  }, [availableLipsticks, curatedShades, shadeQuery, budgetFilter, showAllCatalog]);

  const lipMixProduct = useMemo(() => {
    const found = availableLipsticks.find((s) => s.id === lipMixProductId);
    if (found && found.id !== productA?.id) return found;
    return curatedShades.find((s) => s.id !== productA?.id) ?? availableLipsticks[1] ?? productA;
  }, [availableLipsticks, curatedShades, lipMixProductId, productA]);

  const effectiveLipHexA = useMemo(() => {
    const baseHex = productA?.hex ?? report.blendedTargets.lip;
    if (!isCompareTwo && lipMixEnabled && lipMixProduct && lipMixProduct.id !== productA?.id) {
      return mixLipstickPigmentHex(baseHex, lipMixProduct.hex, lipMixRatio);
    }
    return baseHex;
  }, [isCompareTwo, lipMixEnabled, productA, lipMixProduct, lipMixRatio, report.blendedTargets.lip]);

  const simulateForProduct = (
    prod: MatchedProduct | null,
    textureOverride?: string,
    hexOverride?: string
  ) => {
    const productHex = hexOverride ?? prod?.hex ?? report.blendedTargets.lip;
    const tex = textureOverride ?? prod?.texture ?? effectiveTexture;
    const substrateRgb: [number, number, number] = hexToRgb(report.lipMetrics.lipBaseHex);
    const productRgb = hexToRgb(productHex);
    const renderedRgb = kubelkaMunkLipBlend(substrateRgb, productRgb, {
      textureType: tex,
      thickness: effectiveThickness,
    });
    const renderedHex = rgbToHex(renderedRgb);
    const renderedDeltaE = ciede2000(hexToLab(report.blendedTargets.lip), rgbToLab(renderedRgb));

    return {
      productHex,
      renderedHex,
      matchPercent: deltaEToMatchPercent(renderedDeltaE),
      renderedDeltaE,
    };
  };

  const simA = useMemo(
    () =>
      simulateForProduct(
        productA,
        !isCompareTwo || activeSlot === "A" ? effectiveTexture : productA?.texture,
        effectiveLipHexA
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      productA,
      effectiveLipHexA,
      report.blendedTargets.lip,
      report.lipMetrics.lipBaseHex,
      effectiveTexture,
      effectiveThickness,
      isCompareTwo,
      activeSlot,
    ]
  );

  const simB = useMemo(
    () =>
      simulateForProduct(
        productB,
        isCompareTwo && activeSlot === "B" ? effectiveTexture : productB?.texture
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      productB,
      report.blendedTargets.lip,
      report.lipMetrics.lipBaseHex,
      effectiveTexture,
      effectiveThickness,
      isCompareTwo,
      activeSlot,
    ]
  );

  const activeHairstyleOption: VirtualHairstyleOptions = useMemo(
    () => ({
      enabled: true,
      styleId: hairstyleId,
      colorHex: hairColorHex,
      colorStrength: hairColorStrength,
    }),
    [hairstyleId, hairColorHex, hairColorStrength]
  );

  const isHairActive = hasActiveVirtualHairstyle(activeHairstyleOption);
  const activeHairPreset =
    HAIRSTYLE_PRESETS.find((h) => h.id === hairstyleId) ?? HAIRSTYLE_PRESETS[0];
  const activeHairColorObj = seasonHairGuide.best.find(
    (s) => s.hex.toLowerCase() === (hairColorHex ?? "").toLowerCase()
  );

  const virtualMakeupBare: VirtualMakeupOptions = useMemo(
    () => ({
      lipEnabled: false,
      lipHex: report.lipMetrics.lipBaseHex,
      lipTexture: "Dewy Balm",
      lipThickness: 0,
      blushEnabled: false,
      blushHex: effectiveBlushHex,
      blushIntensity: 0,
      blushPlacement,
      eyeshadowEnabled: false,
      eyeshadowHex: effectiveEyeshadowHex,
      eyeshadowIntensity: 0,
      eyelinerStyle: "none",
      hairstyle: { enabled: false, styleId: "original", colorHex: null },
      faceShape: report.faceShape.primary,
    }),
    [
      report.lipMetrics.lipBaseHex,
      effectiveBlushHex,
      blushPlacement,
      effectiveEyeshadowHex,
      report.faceShape.primary,
    ]
  );

  const virtualMakeupA: VirtualMakeupOptions = useMemo(
    () => ({
      lipEnabled: !isBareSingleActive && lipEnabled,
      lipHex: simA.productHex,
      lipTexture:
        !isCompareTwo || activeSlot === "A"
          ? effectiveTexture
          : productA?.texture ?? effectiveTexture,
      lipThickness: effectiveThickness,
      blushEnabled: !isBareSingleActive && blushEnabled,
      blushHex: effectiveBlushHex,
      blushIntensity,
      blushPlacement,
      eyeshadowEnabled: !isBareSingleActive && eyeshadowEnabled,
      eyeshadowHex: effectiveEyeshadowHex,
      eyeshadowIntensity,
      eyelinerStyle: isBareSingleActive ? "none" : eyelinerStyle,
      eyelinerHex,
      eyelinerIntensity: 0.78,
      hairstyle: isBareSingleActive
        ? { enabled: false, styleId: "original", colorHex: null }
        : activeHairstyleOption,
      faceShape: report.faceShape.primary,
    }),
    [
      isBareSingleActive,
      lipEnabled,
      simA.productHex,
      isCompareTwo,
      activeSlot,
      effectiveTexture,
      productA?.texture,
      effectiveThickness,
      blushEnabled,
      effectiveBlushHex,
      blushIntensity,
      blushPlacement,
      eyeshadowEnabled,
      effectiveEyeshadowHex,
      eyeshadowIntensity,
      eyelinerStyle,
      eyelinerHex,
      activeHairstyleOption,
      report.faceShape.primary,
    ]
  );

  const virtualMakeupAWithFullFace: VirtualMakeupOptions = useMemo(
    () => ({
      ...virtualMakeupA,
      lipEnabled: isCompareTwo ? true : lipEnabled,
      blushEnabled,
      eyeshadowEnabled,
      eyelinerStyle,
      hairstyle: activeHairstyleOption,
    }),
    [
      virtualMakeupA,
      isCompareTwo,
      lipEnabled,
      blushEnabled,
      eyeshadowEnabled,
      eyelinerStyle,
      activeHairstyleOption,
    ]
  );

  const virtualMakeupB: VirtualMakeupOptions = useMemo(
    () => ({
      lipEnabled: true,
      lipHex: simB.productHex,
      lipTexture:
        isCompareTwo && activeSlot === "B"
          ? effectiveTexture
          : productB?.texture ?? effectiveTexture,
      lipThickness: effectiveThickness,
      blushEnabled,
      blushHex: effectiveBlushHex,
      blushIntensity,
      blushPlacement,
      eyeshadowEnabled,
      eyeshadowHex: effectiveEyeshadowHex,
      eyeshadowIntensity,
      eyelinerStyle,
      eyelinerHex,
      eyelinerIntensity: 0.78,
      hairstyle: activeHairstyleOption,
      faceShape: report.faceShape.primary,
    }),
    [
      simB.productHex,
      isCompareTwo,
      activeSlot,
      effectiveTexture,
      productB?.texture,
      effectiveThickness,
      blushEnabled,
      effectiveBlushHex,
      blushIntensity,
      blushPlacement,
      eyeshadowEnabled,
      effectiveEyeshadowHex,
      eyeshadowIntensity,
      eyelinerStyle,
      eyelinerHex,
      activeHairstyleOption,
      report.faceShape.primary,
    ]
  );

  const priceA = productA ? estimateProductPriceVn(productA.brand, "lipstick", productA.name) : null;
  const priceB = productB ? estimateProductPriceVn(productB.brand, "lipstick", productB.name) : null;
  const focusedPrice = focusedProduct
    ? estimateProductPriceVn(focusedProduct.brand, focusedProduct.productType, focusedProduct.name)
    : null;

  const traitsA = productA
    ? evaluateVnStudentTraits({
        productType: "lipstick",
        texture: productA.texture,
        hex: productA.hex,
        renderedHex: simA.renderedHex,
        deltaE: simA.renderedDeltaE,
      })
    : null;
  const traitsB = productB
    ? evaluateVnStudentTraits({
        productType: "lipstick",
        texture: productB.texture,
        hex: productB.hex,
        renderedHex: simB.renderedHex,
        deltaE: simB.renderedDeltaE,
      })
    : null;

  const focusedShopLinks = focusedProduct
    ? buildVnShopLinks(focusedProduct.brand, focusedProduct.name, focusedProduct.shade)
    : null;
  const isFocusedSaved = focusedProduct ? savedIds.has(focusedProduct.id) : false;

  const auditA = useMemo(
    () =>
      evaluateStableMakeupAudit({
        report,
        lipstick: productA,
        renderedLipHex: simA.renderedHex,
        lipThickness: effectiveThickness,
        blushEnabled,
        blushHex: effectiveBlushHex,
        blushIntensity,
        blushProduct: activeBlush,
      }),
    [
      report,
      productA,
      simA.renderedHex,
      effectiveThickness,
      blushEnabled,
      effectiveBlushHex,
      blushIntensity,
      activeBlush,
    ]
  );

  const auditB = useMemo(
    () =>
      evaluateStableMakeupAudit({
        report,
        lipstick: productB,
        renderedLipHex: simB.renderedHex,
        lipThickness: effectiveThickness,
        blushEnabled,
        blushHex: effectiveBlushHex,
        blushIntensity,
        blushProduct: activeBlush,
      }),
    [
      report,
      productB,
      simB.renderedHex,
      effectiveThickness,
      blushEnabled,
      effectiveBlushHex,
      blushIntensity,
      activeBlush,
    ]
  );

  const focusedAudit = isCompareTwo && activeSlot === "B" ? auditB : auditA;
  const aloneA = useMemo(() => lipstickAlone(productA, report), [productA, report]);
  const aloneB = useMemo(() => lipstickAlone(productB, report), [productB, report]);
  const focusedAlone = isCompareTwo && activeSlot === "B" ? aloneB : aloneA;

  const compareVerdict = useMemo(() => {
    if (!productA || !productB || !aloneA || !aloneB) return null;
    // Winner comes only from each lipstick's own answer, never from blush or thickness.
    if (aloneA.blocked || aloneB.blocked || aloneA.answer.kind !== "firm" || aloneB.answer.kind !== "firm") {
      const reasonVi = [aloneA, aloneB]
        .map((x) => (x.blocked ? x.blocked.reasonVi : x.answer.kind !== "firm" ? x.answer.reasonVi : null))
        .find((x): x is string => Boolean(x));
      return {
        headlineVi: "Chưa rõ màu nào hợp hơn",
        sublineVi: reasonVi ?? "",
        recommendedSlot: "tie" as const,
      };
    }
    return buildCompareBuyingVerdict({
      productA,
      productB,
      matchPercentA: aloneA.scored.score,
      matchPercentB: aloneB.scored.score,
      priceA,
      priceB,
      traitsA,
      traitsB,
    });
  }, [productA, productB, aloneA, aloneB, priceA, priceB, traitsA, traitsB]);

  const handleApplyFullFacePreset = (preset: FullFaceLookPreset) => {
    setActivePresetId(preset.id);
    onLipEnabledChange(preset.lipEnabled);
    onBlushEnabledChange(preset.blushEnabled);
    onEyeshadowEnabledChange(preset.eyeshadowEnabled);
    setBlushPlacement(preset.blushPlacement);
    setEyelinerStyle(preset.eyelinerStyle);
    setThicknessOverride(preset.lipThickness);
    setBlushIntensity(preset.blushIntensity);
    setEyeshadowIntensity(preset.eyeshadowIntensity);
    setCompareBare(false);
    if (preset.blushEnabled && !selectedBlushId && bestAiBlush) {
      onSelectBlushId(bestAiBlush.id);
    }
    if (preset.eyeshadowEnabled && !selectedEyeshadowId && bestAiEyeshadow) {
      onSelectEyeshadowId(bestAiEyeshadow.id);
    }
    onNotify?.(`Đã áp dụng layout ${preset.label}`);
  };

  const handleSwitchMode = (nextMode: TryOnMode) => {
    setTryOnMode(nextMode);
    setCompareBare(false);
    if (nextMode === "compare_two") {
      setActiveLayer("lip");
      setActiveSlot("B");
    } else {
      setActiveSlot("A");
    }
  };

  const handleSelectLipShade = (item: MatchedProduct) => {
    setActivePresetId(null);
    onLipEnabledChange(true);
    if (!isCompareTwo && lipMixEnabled && lipMixPickingSecond) {
      if (item.id !== productA?.id) {
        setLipMixProductId(item.id);
      }
      setLipMixPickingSecond(false);
      setCompareBare(false);
      return;
    }
    if (isCompareTwo) {
      const resolved = resolveCompareSlotSelection({
        slot: activeSlot,
        pickedId: item.id,
        currentAId: productA?.id ?? null,
        currentBId: productB?.id ?? null,
      });
      if (resolved.nextAId !== null && resolved.nextAId !== productA?.id) {
        const nextA = availableLipsticks.find((p) => p.id === resolved.nextAId);
        if (nextA) onSelectLipstick(nextA);
      }
      if (resolved.nextBId !== null) {
        setSecondShadeId(resolved.nextBId);
        setExplicitCompareB(null);
      }
      setCustomTexture(null);
      return;
    }
    onSelectLipstick(item);
    setCustomTexture(null);
    setCompareBare(false);
  };

  const handleSwapAB = () => {
    if (!productA || !productB) return;
    const prevA = productA;
    onSelectLipstick(productB);
    setSecondShadeId(prevA.id);
    setExplicitCompareB(prevA);
    onNotify?.("Đã đổi vị trí Màu A và Màu B");
  };

  const handleApplyBestAiPair = () => {
    if (bestAiLipstick) {
      onSelectLipstick(bestAiLipstick);
      setCustomTexture(null);
      setThicknessOverride(null);
    }
    if (bestAiBlush) onSelectBlushId(bestAiBlush.id);
    if (bestAiEyeshadow) onSelectEyeshadowId(bestAiEyeshadow.id);
    onLipEnabledChange(true);
    onBlushEnabledChange(true);
    onEyeshadowEnabledChange(true);
    setCompareBare(false);
    onNotify?.("Đã áp dụng bộ Son · Má · Mắt hợp da nhất");
  };

  const activeLayersLabel = [
    lipEnabled && productA
      ? lipMixEnabled && lipMixProduct && lipMixProduct.id !== productA.id
        ? `Son pha ${productA.shade} + ${lipMixProduct.shade}`
        : `Son ${productA.shade}`
      : null,
    blushEnabled && activeBlush ? `Má ${activeBlush.shade}` : null,
    eyeshadowEnabled && (eyeshadowLabelOverride || activeEyeshadow)
      ? `Mắt ${eyeshadowLabelOverride ?? activeEyeshadow?.shade ?? ""}`
      : null,
    eyelinerStyle !== "none"
      ? `Kẻ ${EYELINER_STYLE_OPTIONS.find((e) => e.id === eyelinerStyle)?.label ?? ""}`
      : null,
    isHairActive
      ? [
          hairstyleId !== "original" ? activeHairPreset.labelVi : null,
          activeHairColorObj ? activeHairColorObj.name : hairColorHex ? "Nhuộm tóc" : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const bareLeftSpec: SliderSideSpec | null = productA
    ? {
        prefix: "Mặt mộc",
        label: "",
        footerCaption: "Trước · Mặt mộc",
        swatchHex: report.lipMetrics.lipBaseHex,
        makeup: virtualMakeupBare,
      }
    : null;

  const bareRightSpec: SliderSideSpec | null = productA
    ? {
        prefix: "Đã trang điểm",
        label: productA.shade,
        footerCaption: activeLayersLabel || `Sau · ${productA.brand}`,
        swatchHex: simA.renderedHex,
        makeup: virtualMakeupAWithFullFace,
        isSelected: true,
      }
    : null;

  const compareLeftSpec: SliderSideSpec | null = productA
    ? {
        prefix: "A",
        label: productA.shade,
        footerCaption: `A · ${productA.brand}`,
        swatchHex: simA.renderedHex,
        makeup: virtualMakeupAWithFullFace,
        isSelected: activeSlot === "A",
        onSelect: () => setActiveSlot("A"),
      }
    : null;

  const compareRightSpec: SliderSideSpec | null = productB
    ? {
        prefix: "B",
        label: productB.shade,
        footerCaption: `B · ${productB.brand}`,
        swatchHex: simB.renderedHex,
        makeup: virtualMakeupB,
        isSelected: activeSlot === "B",
        onSelect: () => setActiveSlot("B"),
      }
    : null;

  return (
    <div data-testid="full-face-studio" className="space-y-3.5 pr-1.5 pb-1.5">
      {/* Visible 1-Tap Studio Mirror Toolbar (Mode Switcher + Presets + Zoom) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white border border-[#0D0D0D] text-xs">
        <div
          role="tablist"
          aria-label="Chế độ xem gương thử"
          className="inline-flex items-stretch border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-[#F5F4F0]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tryOnMode === "single"}
            data-testid="quick-mode-single"
            onClick={() => handleSwitchMode("single")}
            className={`min-h-[30px] px-2.5 text-[11px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
              tryOnMode === "single"
                ? "bg-[#0D0D0D] text-white font-semibold"
                : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
            }`}
          >
            <span>Trọn mặt</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isBareVsLip}
            data-testid="quick-mode-compare-bare"
            onClick={() => handleSwitchMode("bare_vs_lip")}
            className={`min-h-[30px] px-2.5 text-[11px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
              isBareVsLip
                ? "bg-[#0D0D0D] text-white font-bold"
                : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-semibold"
            }`}
          >
            <span>Trước / Sau</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isCompareTwo}
            data-testid="quick-mode-compare-two"
            onClick={() => handleSwitchMode("compare_two")}
            className={`min-h-[30px] px-2.5 text-[11px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
              isCompareTwo
                ? "bg-[#0D0D0D] text-white font-bold"
                : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-semibold"
            }`}
          >
            <Columns2 className="hidden sm:inline w-3 h-3" />
            <span>So 2 màu</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {!isCompareTwo ? (
            FULL_FACE_LOOK_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`quick-look-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => handleApplyFullFacePreset(preset)}
                  className={`min-h-[30px] px-2.5 border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? "bg-[#C81D2E] text-white border-[#C81D2E]"
                      : "bg-[#FAF9F6] text-[#0D0D0D] border-[#0D0D0D]/25 hover:border-[#0D0D0D]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })
          ) : (
            <button
              type="button"
              onClick={handleSwapAB}
              className="min-h-[30px] px-2.5 bg-[#F5F4F0] border border-[#0D0D0D] text-[#0D0D0D] text-[11px] font-bold inline-flex items-center gap-1 hover:bg-[#0D0D0D] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>Đổi A⇄B</span>
            </button>
          )}

          {!isCompareTwo && (
            <button
              type="button"
              aria-pressed={zoomToLips}
              data-testid="quick-zoom-lips-btn"
              onClick={() => setZoomToLips((v) => !v)}
              className={`min-h-[30px] px-2.5 border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                zoomToLips
                  ? "bg-[#0D0D0D] text-white border-[#0D0D0D]"
                  : "bg-white text-[#0D0D0D] border-[#0D0D0D]/30 hover:border-[#0D0D0D]"
              }`}
            >
              {zoomToLips ? <ZoomOut className="w-3 h-3" /> : <ZoomIn className="w-3 h-3" />}
              <span className="hidden sm:inline">{zoomToLips ? "Toàn mặt" : "Zoom môi"}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 lg:gap-5 items-stretch">
        {/* Left: Viewport-Fitted Editorial Mirror Canvas (hold to peek bare face) */}
        <div className="md:col-span-5">
          {isCompareTwo && compareLeftSpec && compareRightSpec ? (
            <LipCompareSliderPortrait
              report={report}
              box={faceBox}
              leftSide={compareLeftSpec}
              rightSide={compareRightSpec}
              zoomToLips={zoomToLips}
              onToggleZoom={() => setZoomToLips((v) => !v)}
              splitPct={splitPct}
              onSplitPctChange={setSplitPct}
              ariaLabel="Kéo thanh trượt so sánh Màu A và Màu B"
              hintText="Kéo để so Màu A và Màu B"
              testId="lip-compare-slider"
            />
          ) : isBareVsLip && bareLeftSpec && bareRightSpec ? (
            <LipCompareSliderPortrait
              report={report}
              box={faceBox}
              leftSide={bareLeftSpec}
              rightSide={bareRightSpec}
              zoomToLips={zoomToLips}
              onToggleZoom={() => setZoomToLips((v) => !v)}
              splitPct={splitPct}
              onSplitPctChange={setSplitPct}
              ariaLabel="Kéo thanh trượt so sánh mặt mộc và khi trang điểm"
              hintText="Kéo để so mặt mộc và trang điểm"
              testId="makeup-compare-slider"
            />
          ) : (
            <div
              className="relative bg-[#0D0D0D] overflow-hidden h-[34dvh] min-h-[205px] max-h-[270px] md:h-[calc(100dvh-160px)] md:max-h-[500px] md:min-h-[360px] w-full border border-[#0D0D0D] select-none"
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                setHoldingBare(true);
              }}
              onPointerUp={() => setHoldingBare(false)}
              onPointerLeave={() => setHoldingBare(false)}
              onPointerCancel={() => setHoldingBare(false)}
            >
              <PortraitCanvas
                report={report}
                mode="corrected"
                showOverlay={false}
                box={faceBox}
                virtualMakeup={virtualMakeupA}
                zoomToLips={zoomToLips}
                fit="cover"
                containerClassName="h-full w-full bg-[#0D0D0D]"
              />

              <div className="absolute inset-x-0 bottom-0 pt-8 pb-2.5 px-3.5 bg-gradient-to-t from-[#0D0D0D]/88 via-[#0D0D0D]/40 to-transparent pointer-events-none">
                <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F5F4F0]/80 truncate">
                  {isBareSingleActive ? "Mặt mộc" : "Giữ lên ảnh để xem mặt mộc"}
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {activeLayersLabel || "Chọn một màu bên cạnh"}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Single Zero-Scroll Shade & Hairstyle Picker + Core Actions */}
        <div className="md:col-span-7 flex flex-col">
          <div className="flex-1 bg-white border border-[#0D0D0D] p-4 sm:p-5 flex flex-col justify-between gap-3.5">
            <div className="space-y-3.5">
              {/* Layer Switcher (Son · Má · Mắt · Tóc) OR Compare Slot Switcher (A / B) */}
              {isCompareTwo && productA && productB ? (
                <div className="grid grid-cols-2 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                  {(
                    [
                      { slot: "A" as const, prod: productA, hex: simA.renderedHex },
                      { slot: "B" as const, prod: productB, hex: simB.renderedHex },
                    ] as const
                  ).map(({ slot, prod, hex }) => {
                    const active = activeSlot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        data-testid={`compare-slot-${slot}`}
                        onClick={() => setActiveSlot(slot)}
                        className={`min-h-[38px] px-2.5 py-1 text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer min-w-0 ${
                          active
                            ? "bg-[#0D0D0D] text-white font-bold"
                            : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-semibold"
                        }`}
                      >
                        <span
                          className="w-3 h-3 border border-white/50 shrink-0"
                          style={{ backgroundColor: hex }}
                        />
                        <span className="truncate">
                          {slot}: {prod.brand} · {prod.shade}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div
                  role="tablist"
                  aria-label="Chọn lớp trang điểm hoặc kiểu tóc để thử"
                  className="grid grid-cols-4 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white"
                >
                  {(
                    [
                      { id: "lip" as const, label: "Son", on: lipEnabled, hex: simA.renderedHex },
                      {
                        id: "blush" as const,
                        label: "Má",
                        on: blushEnabled,
                        hex: effectiveBlushHex,
                      },
                      {
                        id: "eyeshadow" as const,
                        label: "Mắt",
                        on: eyeshadowEnabled,
                        hex: effectiveEyeshadowHex,
                      },
                      {
                        id: "hair" as const,
                        label: "Kiểu tóc",
                        on: isHairActive,
                        hex: hairColorHex ?? "#26201D",
                      },
                    ] as const
                  ).map((layer) => {
                    const active = activeLayer === layer.id;
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        role="tab"
                        data-testid={`studio-layer-${layer.id}`}
                        aria-selected={active}
                        onClick={() => {
                          setActiveLayer(layer.id);
                          if (layer.id === "hair") setZoomToLips(false);
                        }}
                        className={`min-h-[36px] px-1.5 sm:px-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "bg-[#0D0D0D] text-white font-bold"
                            : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-semibold"
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 shrink-0 transition-opacity ${
                            layer.on
                              ? "opacity-100 border border-[#0D0D0D]"
                              : "opacity-30 bg-[#8A8882]"
                          }`}
                          style={layer.on ? { backgroundColor: layer.hex } : undefined}
                        />
                        <span>{layer.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Compact Focused Product Header (or Hairstyle Header when on Kiểu tóc tab) */}
              {!isCompareTwo && activeLayer === "hair" ? (
                <div className="flex items-center justify-between gap-2.5 pb-3 border-b border-[#0D0D0D]/20">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#52524E] truncate">
                      <span className="font-bold text-[#0D0D0D] uppercase">TÓC &amp; MÀU NHUỘM</span>
                      <span aria-hidden="true">/</span>
                      <span className="text-[#C81D2E] font-semibold truncate">
                        {activeHairColorObj ? activeHairColorObj.name : "Màu tóc gốc"}
                      </span>
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-[#0D0D0D] leading-snug truncate">
                      {activeHairPreset.labelVi} — {activeHairPreset.shortNoteVi}
                    </h2>
                  </div>
                  {isHairActive && (
                    <button
                      type="button"
                      data-testid="hair-reset-btn"
                      onClick={() => {
                        setHairstyleId("original");
                        setHairColorHex(null);
                      }}
                      className="shrink-0 min-h-[32px] px-2.5 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white font-mono text-[11px] font-semibold text-[#0D0D0D] cursor-pointer"
                    >
                      Về gốc
                    </button>
                  )}
                </div>
              ) : (
                focusedProduct && (
                  <div className="flex items-center justify-between gap-2.5 pb-3 border-b border-[#0D0D0D]/20">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#52524E] truncate">
                        <span className="font-bold text-[#0D0D0D] uppercase">{focusedProduct.brand}</span>
                        <span aria-hidden="true">/</span>
                        <span className="tabular-nums">{focusedPrice?.priceRangeLabel}</span>
                        {(activeLayer === "lip" || isCompareTwo) && (
                          <>
                            <span aria-hidden="true">/</span>
                            <span className="font-bold text-[#C81D2E] truncate">
                              {focusedAlone?.badgeVi ?? "Chưa rõ"}
                            </span>
                          </>
                        )}
                      </div>
                      <h2 className="font-display text-base sm:text-lg font-bold text-[#0D0D0D] leading-snug truncate">
                        {focusedProduct.name} — {focusedProduct.shade}
                      </h2>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleSave(focusedProduct.id)}
                        aria-label={isFocusedSaved ? "Bỏ lưu sản phẩm" : "Lưu sản phẩm"}
                        className={`w-9 h-9 border flex items-center justify-center transition-colors cursor-pointer ${
                          isFocusedSaved
                            ? "bg-[#FFF1F2] border-[#E11D2E] text-[#E11D2E]"
                            : "bg-white border-[#0D0D0D]/30 text-[#0D0D0D] hover:border-[#0D0D0D]"
                        }`}
                      >
                        <Heart
                          className={`w-4 h-4 ${
                            isFocusedSaved ? "fill-[#E11D2E] text-[#E11D2E]" : ""
                          }`}
                        />
                      </button>

                      {focusedShopLinks && (
                        <a
                          href={focusedShopLinks.shopeeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                        >
                          <span>Shopee</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                )
              )}

              {/* Compact 1-Row Horizontal Swatch Rail (zero vertical page growth) */}
              {activeLayer === "lip" || isCompareTwo ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                      {isCompareTwo
                        ? `Chọn màu cho ${activeSlot}`
                        : lipMixEnabled && lipMixPickingSecond
                          ? "Chạm màu thứ 2 để pha"
                          : "Đổi màu son"}
                    </span>
                    <div className="flex items-center gap-2.5">
                      {!isCompareTwo && (
                        <button
                          type="button"
                          data-testid="toggle-lip-mix-btn"
                          aria-pressed={lipMixEnabled}
                          onClick={() => {
                            setLipMixEnabled((v) => !v);
                            setLipMixPickingSecond(false);
                          }}
                          className={`px-2 py-0.5 border text-[11px] font-bold transition-colors cursor-pointer ${
                            lipMixEnabled
                              ? "bg-[#0D0D0D] text-white border-[#0D0D0D]"
                              : "bg-[#FAF9F6] text-[#0D0D0D] border-[#0D0D0D]/30 hover:border-[#0D0D0D]"
                          }`}
                        >
                          {lipMixEnabled ? "Đang pha 2 màu" : "+ Pha 2 màu"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowAllCatalog((v) => !v)}
                        className="text-xs font-bold text-[#E11D2E] hover:underline cursor-pointer"
                      >
                        {showAllCatalog ? "Thu gọn" : `Tìm trong ${availableLipsticks.length} màu`}
                      </button>
                    </div>
                  </div>

                  {/* Custom Lip Shade Mixing Strip */}
                  {!isCompareTwo && lipMixEnabled && productA && lipMixProduct && (
                    <div
                      data-testid="lip-mix-panel"
                      className="p-2.5 bg-[#FAF9F6] border border-[#0D0D0D]/30 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 text-[11px] min-w-0">
                          <span
                            className="w-5 h-5 border border-[#0D0D0D] shrink-0"
                            style={{ backgroundColor: productA.hex }}
                            title={productA.shade}
                          />
                          <span className="font-mono text-[#52524E]">+</span>
                          <button
                            type="button"
                            data-testid="pick-mix-shade-btn"
                            onClick={() => setLipMixPickingSecond((v) => !v)}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[11px] font-semibold cursor-pointer transition-colors ${
                              lipMixPickingSecond
                                ? "bg-[#E11D2E] text-white border-[#E11D2E]"
                                : "bg-white text-[#0D0D0D] border-[#0D0D0D]/40 hover:border-[#0D0D0D]"
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 border border-[#0D0D0D]/60 shrink-0"
                              style={{ backgroundColor: lipMixProduct.hex }}
                            />
                            <span className="truncate max-w-[110px]">
                              {lipMixPickingSecond ? "Chọn từ bảng ↓" : lipMixProduct.shade}
                            </span>
                          </button>
                          <span className="font-mono text-[#52524E]">=</span>
                          <span
                            data-testid="lip-mix-result-swatch"
                            className="w-5 h-5 border-2 border-[#E11D2E] shrink-0"
                            style={{ backgroundColor: effectiveLipHexA }}
                            title="Màu sau khi pha"
                          />
                        </div>

                        <div
                          className="inline-flex items-center border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white"
                          role="group"
                          aria-label="Tỉ lệ pha màu son thứ 2"
                        >
                          {LIP_MIX_RATIO_PRESETS.map((p) => {
                            const active = Math.abs(lipMixRatio - p.value) < 0.08;
                            return (
                              <button
                                key={p.label}
                                type="button"
                                data-testid={`lip-mix-ratio-${Math.round(p.value * 100)}`}
                                onClick={() => setLipMixRatio(p.value)}
                                className={`min-h-[26px] px-2 font-mono text-[10px] font-bold cursor-pointer ${
                                  active
                                    ? "bg-[#0D0D0D] text-white"
                                    : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
                                }`}
                              >
                                {p.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {(showAllCatalog || shadeQuery || budgetFilter !== "all") && (
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-[#52524E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={shadeQuery}
                          onChange={(e) => setShadeQuery(e.target.value)}
                          placeholder="Tìm Romand, Dior, 3CE..."
                          aria-label="Tìm màu son để thử"
                          className="w-full min-h-[34px] pl-8 pr-7 py-1 border border-[#0D0D0D]/35 bg-[#F5F4F0] text-xs text-[#0D0D0D] placeholder:text-[#8A8882] focus:outline-none focus:bg-white focus:border-[#0D0D0D]"
                        />
                        {shadeQuery && (
                          <button
                            type="button"
                            onClick={() => setShadeQuery("")}
                            aria-label="Xóa từ khóa tìm son"
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-[#52524E] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="hidden sm:flex items-center border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                        {BUDGET_FILTERS.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setBudgetFilter(b.id)}
                            className={`min-h-[34px] px-2.5 text-[11px] whitespace-nowrap cursor-pointer transition-colors ${
                              budgetFilter === b.id
                                ? "bg-[#0D0D0D] text-white font-semibold"
                                : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-medium"
                            }`}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div
                    role="listbox"
                    aria-label="Danh sách màu son để chọn thử"
                    className={
                      showAllCatalog || shadeQuery || budgetFilter !== "all"
                        ? "grid grid-cols-5 sm:grid-cols-6 gap-x-2 gap-y-2.5 max-h-[148px] overflow-y-auto py-1"
                        : "flex items-start gap-2.5 overflow-x-auto no-scrollbar py-1 -mx-1 px-1"
                    }
                  >
                    {displayedLipShades.map((item) => {
                      const isSlotA = productA?.id === item.id;
                      const isSlotB = isCompareTwo && productB?.id === item.id;
                      const isMixB = !isCompareTwo && lipMixEnabled && lipMixProduct?.id === item.id;
                      const isSelected = isCompareTwo
                        ? activeSlot === "A"
                          ? isSlotA
                          : isSlotB
                        : isSlotA;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected || isMixB}
                          onClick={() => handleSelectLipShade(item)}
                          className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group focus:outline-none"
                        >
                          <span
                            className={`relative w-10 h-10 flex items-center justify-center transition-transform border ${
                              isSelected
                                ? "border-[#C81D2E] ring-1 ring-[#C81D2E] -translate-y-0.5"
                                : isSlotA || isSlotB || isMixB
                                  ? "border-[#0D0D0D] ring-1 ring-[#0D0D0D]"
                                  : "border-[#0D0D0D]/40 group-hover:-translate-y-0.5"
                            }`}
                            style={{ backgroundColor: item.renderedHex ?? item.hex }}
                          >
                            {isCompareTwo && (isSlotA || isSlotB) && (
                              <span className="font-mono text-[10px] font-bold text-white bg-[#0D0D0D] px-1 py-0.5">
                                {isSlotA ? "A" : "B"}
                              </span>
                            )}
                            {isMixB && !isSlotA && (
                              <span className="font-mono text-[9px] font-bold text-white bg-[#C81D2E] px-1 py-0.5">
                                PHA
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[9px] uppercase text-[#52524E] truncate w-full text-center leading-none">
                            {item.brand}
                          </span>
                          <span
                            className={`text-[10px] leading-tight text-center line-clamp-1 w-full ${
                              isSelected ? "font-bold text-[#0D0D0D]" : "text-[#52524E]"
                            }`}
                          >
                            {item.shade}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Inline Lip Finish & Intensity Controls (Saunderson optical finish response) */}
                  {!isCompareTwo && (
                    <div
                      data-testid="inline-lip-finish-controls"
                      className="pt-2 border-t border-[#0D0D0D]/15 grid grid-cols-1 sm:grid-cols-2 gap-2"
                    >
                      <div className="space-y-1">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#52524E]">
                          Chất son
                        </span>
                        <div className="grid grid-cols-4 border border-[#0D0D0D]/25 divide-x divide-[#0D0D0D]/20 bg-white">
                          {FINISH_OPTIONS.map((tex) => {
                            const active = effectiveTexture === tex.id;
                            return (
                              <button
                                key={tex.id}
                                type="button"
                                data-testid={`inline-lip-finish-${tex.id.toLowerCase().replace(/\s+/g, "-")}`}
                                aria-pressed={active}
                                onClick={() => {
                                  setCustomTexture(tex.id);
                                  setThicknessOverride(null);
                                  onLipEnabledChange(true);
                                  setCompareBare(false);
                                }}
                                className={`min-h-[30px] px-1 text-[10.5px] whitespace-nowrap transition-colors cursor-pointer ${
                                  active
                                    ? "bg-[#0D0D0D] text-white font-semibold"
                                    : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                                }`}
                              >
                                {tex.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#52524E]">
                          Độ đậm
                        </span>
                        <div className="grid grid-cols-3 border border-[#0D0D0D]/25 divide-x divide-[#0D0D0D]/20 bg-white">
                          {LIP_INTENSITY_PRESETS.map((preset) => {
                            const active =
                              !isBareSingleActive &&
                              Math.abs(effectiveThickness - preset.value) < 0.12;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                data-testid={`inline-lip-intensity-${preset.id}`}
                                aria-pressed={active}
                                onClick={() => {
                                  setActivePresetId(null);
                                  setThicknessOverride(preset.value);
                                  onLipEnabledChange(true);
                                  setCompareBare(false);
                                }}
                                className={`min-h-[30px] px-1.5 text-[10.5px] whitespace-nowrap transition-colors cursor-pointer ${
                                  active
                                    ? "bg-[#0D0D0D] text-white font-semibold"
                                    : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                                }`}
                              >
                                {preset.label.split("·")[0].trim()}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : activeLayer === "blush" ? (
                <div className="space-y-2.5">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                    Đổi má hồng ({availableBlushes.length})
                  </div>
                  <div className="flex items-start gap-2.5 overflow-x-auto no-scrollbar py-1 -mx-1 px-1">
                    {availableBlushes.slice(0, 18).map((item) => {
                      const isSelected = activeBlush?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActivePresetId(null);
                            onSelectBlushId(item.id);
                            onBlushEnabledChange(true);
                            setCompareBare(false);
                          }}
                          className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group"
                        >
                          <span
                            className={`w-10 h-10 border transition-transform ${
                              isSelected
                                ? "border-[#C81D2E] ring-1 ring-[#C81D2E] -translate-y-0.5"
                                : "border-[#0D0D0D]/40 group-hover:-translate-y-0.5"
                            }`}
                            style={{ backgroundColor: item.hex }}
                          />
                          <span className="font-mono text-[9px] uppercase text-[#52524E] truncate w-full text-center leading-none">
                            {item.brand}
                          </span>
                          <span
                            className={`text-[10px] leading-tight text-center line-clamp-1 w-full ${
                              isSelected ? "font-bold text-[#0D0D0D]" : "text-[#52524E]"
                            }`}
                          >
                            {item.shade}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Blush Placement Presets */}
                  <div className="space-y-1">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#52524E]">
                      Vị trí tán má
                    </span>
                    <div className="grid grid-cols-4 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                      {BLUSH_PLACEMENT_OPTIONS.map((opt) => {
                        const active = blushPlacement === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`blush-placement-${opt.id}`}
                            aria-pressed={active}
                            onClick={() => {
                              setActivePresetId(null);
                              setBlushPlacement(opt.id);
                              onBlushEnabledChange(true);
                              setCompareBare(false);
                            }}
                            className={`min-h-[32px] px-1.5 text-[11px] whitespace-nowrap cursor-pointer transition-colors ${
                              active
                                ? "bg-[#0D0D0D] text-white font-bold"
                                : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-semibold"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : activeLayer === "eyeshadow" ? (
                <div className="space-y-2.5">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                    Đổi phấn mắt ({availableEyeshadows.length})
                  </div>
                  <div className="flex items-start gap-2.5 overflow-x-auto no-scrollbar py-1 -mx-1 px-1">
                    {availableEyeshadows.slice(0, 18).map((item) => {
                      const isSelected = activeEyeshadow?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActivePresetId(null);
                            setEyeshadowHexOverride(null);
                            setEyeshadowLabelOverride(null);
                            onSelectEyeshadowId(item.id);
                            onEyeshadowEnabledChange(true);
                            setCompareBare(false);
                          }}
                          className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group"
                        >
                          <span
                            className={`w-10 h-10 border transition-transform ${
                              isSelected
                                ? "border-[#E11D2E] ring-1 ring-[#E11D2E] -translate-y-0.5"
                                : "border-[#0D0D0D]/40 group-hover:-translate-y-0.5"
                            }`}
                            style={{ backgroundColor: item.hex }}
                          />
                          <span className="font-mono text-[9px] uppercase text-[#52524E] truncate w-full text-center leading-none">
                            {item.brand}
                          </span>
                          <span
                            className={`text-[10px] leading-tight text-center line-clamp-1 w-full ${
                              isSelected ? "font-bold text-[#0D0D0D]" : "text-[#52524E]"
                            }`}
                          >
                            {item.shade}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Eyeliner Style & Shade Controls */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#52524E]">
                        Kẻ viền mắt (Eyeliner)
                      </span>
                      {eyelinerStyle !== "none" && (
                        <div className="inline-flex items-center gap-1">
                          {EYELINER_SHADE_OPTIONS.map((sh) => {
                            const active = eyelinerHex.toLowerCase() === sh.hex.toLowerCase();
                            return (
                              <button
                                key={sh.hex}
                                type="button"
                                onClick={() => setEyelinerHex(sh.hex)}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[10px] font-semibold cursor-pointer ${
                                  active
                                    ? "bg-[#0D0D0D] text-white border-[#0D0D0D]"
                                    : "bg-white text-[#52524E] border-[#0D0D0D]/30"
                                }`}
                              >
                                <span
                                  className="w-2.5 h-2.5 border border-white/40"
                                  style={{ backgroundColor: sh.hex }}
                                />
                                <span>{sh.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-4 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                      {EYELINER_STYLE_OPTIONS.map((opt) => {
                        const active = eyelinerStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`eyeliner-style-${opt.id}`}
                            aria-pressed={active}
                            onClick={() => {
                              setActivePresetId(null);
                              setEyelinerStyle(opt.id);
                              setCompareBare(false);
                            }}
                            className={`min-h-[32px] px-1.5 text-[11px] whitespace-nowrap cursor-pointer transition-colors ${
                              active
                                ? "bg-[#0D0D0D] text-white font-bold"
                                : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-semibold"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div data-testid="studio-hair-panel" className="space-y-3">
                  {/* Hairstyle Cut Switcher */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                        Kiểu tóc thử trên mặt
                      </span>
                      <span className="font-mono text-[10px] text-[#52524E]">
                        Gợi ý theo dáng mặt
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {HAIRSTYLE_PRESETS.map((preset) => {
                        const selected = hairstyleId === preset.id;
                        const isRec = preset.id === recommendedHairstyle;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            data-testid={`hairstyle-option-${preset.id}`}
                            aria-pressed={selected}
                            onClick={() => {
                              setHairstyleId(preset.id);
                              setCompareBare(false);
                            }}
                            className={`min-h-[40px] px-2.5 py-1.5 border text-left transition-colors cursor-pointer ${
                              selected
                                ? "bg-[#0D0D0D] text-white border-[#0D0D0D]"
                                : "bg-[#FAF9F6] text-[#0D0D0D] border-[#0D0D0D]/25 hover:border-[#0D0D0D] hover:bg-white"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-semibold truncate">
                                {preset.labelVi}
                              </span>
                              {isRec && (
                                <span
                                  className={`font-mono text-[9px] font-bold shrink-0 ${
                                    selected ? "text-[#E11D2E]" : "text-[#C81D2E]"
                                  }`}
                                >
                                  HỢP
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Season-Matched Hair Dye Color Rail */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                        Đổi màu tóc hợp tông da
                      </span>
                      {hairColorHex && (
                        <div className="inline-flex items-center border border-[#0D0D0D]/25 divide-x divide-[#0D0D0D]/20">
                          {HAIR_STRENGTH_PRESETS.map((p) => {
                            const active = Math.abs(hairColorStrength - p.value) < 0.05;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setHairColorStrength(p.value)}
                                className={`px-2 py-0.5 font-mono text-[10px] font-semibold cursor-pointer ${
                                  active
                                    ? "bg-[#0D0D0D] text-white"
                                    : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
                                }`}
                              >
                                {p.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex items-start gap-2.5 overflow-x-auto no-scrollbar py-1 -mx-1 px-1">
                      <button
                        type="button"
                        data-testid="hair-color-original"
                        onClick={() => {
                          setHairColorHex(null);
                          setCompareBare(false);
                        }}
                        className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group"
                      >
                        <span
                          className={`w-9 h-9 border flex items-center justify-center font-mono text-[9px] font-bold transition-transform ${
                            hairColorHex === null
                              ? "border-[#E11D2E] ring-1 ring-[#E11D2E] bg-[#0D0D0D] text-white -translate-y-0.5"
                              : "border-[#0D0D0D]/40 bg-[#F5F4F0] text-[#0D0D0D]"
                          }`}
                        >
                          GỐC
                        </span>
                        <span className="text-[10px] leading-tight text-center line-clamp-1 w-full font-semibold text-[#0D0D0D]">
                          Màu gốc
                        </span>
                      </button>

                      {seasonHairGuide.best.map((shade) => {
                        const isSelected =
                          (hairColorHex ?? "").toLowerCase() === shade.hex.toLowerCase();
                        return (
                          <button
                            key={shade.name}
                            type="button"
                            data-testid={`hair-color-swatch-${shade.hex.replace("#", "")}`}
                            onClick={() => {
                              setHairColorHex(shade.hex);
                              setCompareBare(false);
                            }}
                            className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group"
                          >
                            <span
                              className={`w-9 h-9 border transition-transform ${
                                isSelected
                                  ? "border-[#E11D2E] ring-1 ring-[#E11D2E] -translate-y-0.5"
                                  : "border-[#0D0D0D]/40 group-hover:-translate-y-0.5"
                              }`}
                              style={{ backgroundColor: shade.hex }}
                            />
                            <span
                              className={`text-[10px] leading-tight text-center line-clamp-1 w-full ${
                                isSelected ? "font-bold text-[#0D0D0D]" : "text-[#52524E]"
                              }`}
                            >
                              {shade.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Compact Compare Verdict Line Only When Comparing 2 Shades */}
              {isCompareTwo && productA && productB && compareVerdict && (
                <div
                  data-testid="compare-decision-table"
                  className="px-3 py-2 bg-[#F5F4F0] border border-[#0D0D0D]/30 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-[#0D0D0D] truncate">
                    {compareVerdict.headlineVi}
                  </span>
                  <span className="font-mono text-[11px] text-[#C81D2E] font-semibold whitespace-nowrap shrink-0">
                    A: {aloneA?.badgeVi ?? "Chưa rõ"} · B:{" "}
                    {aloneB?.badgeVi ?? "Chưa rõ"}
                  </span>
                </div>
              )}
            </div>

            {/* Clean Bottom Row: Tìm dupe · Chia sẻ · Tinh chỉnh */}
            <div className="pt-3 border-t border-[#0D0D0D]/20 flex items-center gap-2">
              {onOpenDupes && (
                <button
                  type="button"
                  data-testid="studio-find-dupe-btn"
                  onClick={() => onOpenDupes(focusedProduct)}
                  className="flex-1 min-h-[40px] px-3.5 py-2 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                  <span>Tìm dupe</span>
                </button>
              )}

              {onOpenShareCard && (
                <button
                  type="button"
                  data-testid="studio-share-look-btn"
                  onClick={() =>
                    onOpenShareCard(
                      virtualMakeupAWithFullFace,
                      activeLayersLabel || (productA ? `${productA.brand} · ${productA.shade}` : "")
                    )
                  }
                  className="flex-1 min-h-[40px] px-3.5 py-2 border border-[#0D0D0D]/35 hover:border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-[#0D0D0D] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#C81D2E] shrink-0" />
                  <span>Chia sẻ</span>
                </button>
              )}

              <button
                type="button"
                data-testid="tryon-more-options-toggle"
                onClick={() => setShowMoreOptions(true)}
                aria-label="Cài đặt chuyên gia cho gương thử"
                title="Cài đặt chuyên gia cho gương thử"
                className="min-h-[40px] min-w-[40px] px-3 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-[#FAF9F6] hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] inline-flex items-center justify-center gap-1.5 text-xs font-semibold shrink-0 transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span className="hidden lg:inline">Tinh chỉnh</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Focused Studio Fine-Tuning & Honest Audit Sheet (zero duplicate toolbar controls) */}
      {showMoreOptions && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tinh chỉnh lớp trang điểm và đánh giá màu"
          className="fixed inset-0 z-50 bg-[#0D0D0D]/55 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMoreOptions(false);
          }}
        >
          <div className="w-full sm:max-w-md max-h-[82dvh] bg-[#F5F4F0] border border-[#0D0D0D] flex flex-col overflow-hidden animate-view-enter">
            <div className="px-5 py-3.5 bg-white border-b border-[#0D0D0D]/20 flex items-center justify-between gap-2 shrink-0">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#0D0D0D]">
                <SlidersHorizontal className="w-4 h-4 text-[#C81D2E]" />
                <span>Tinh chỉnh &amp; Đánh giá màu</span>
              </div>
              <button
                type="button"
                onClick={() => setShowMoreOptions(false)}
                aria-label="Đóng tinh chỉnh"
                className="w-8 h-8 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white flex items-center justify-center text-[#0D0D0D] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4 space-y-4">
              {/* Layer On/Off & Bare Face Peek */}
              <div className="flex flex-wrap items-center gap-2">
                {tryOnMode === "single" && (
                  <button
                    type="button"
                    aria-pressed={compareBare}
                    onClick={() => setCompareBare((v) => !v)}
                    className={`min-h-[34px] px-3 border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isBareSingleActive
                        ? "bg-[#0D0D0D] text-white border-[#0D0D0D]"
                        : "bg-white text-[#0D0D0D] border-[#0D0D0D]/35 hover:border-[#0D0D0D]"
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isBareSingleActive ? "Đang xem mặt mộc" : "So mặt mộc"}</span>
                  </button>
                )}

                {!isCompareTwo && activeLayer !== "hair" && (
                  <button
                    type="button"
                    data-testid={`toggle-layer-enabled-${activeLayer}`}
                    onClick={() => {
                      setActivePresetId(null);
                      if (activeLayer === "lip") onLipEnabledChange(!lipEnabled);
                      else if (activeLayer === "blush") onBlushEnabledChange(!blushEnabled);
                      else onEyeshadowEnabledChange(!eyeshadowEnabled);
                    }}
                    className={`min-h-[34px] px-3 border text-xs font-semibold cursor-pointer transition-colors ${
                      (activeLayer === "lip" && lipEnabled) ||
                      (activeLayer === "blush" && blushEnabled) ||
                      (activeLayer === "eyeshadow" && eyeshadowEnabled)
                        ? "bg-[#FFF1F2] border-[#C81D2E] text-[#C81D2E]"
                        : "bg-white border-[#0D0D0D]/35 text-[#52524E]"
                    }`}
                  >
                    {(activeLayer === "lip" && lipEnabled) ||
                    (activeLayer === "blush" && blushEnabled) ||
                    (activeLayer === "eyeshadow" && eyeshadowEnabled)
                      ? "Tắt lớp đang chọn"
                      : "Bật lớp đang chọn"}
                  </button>
                )}
              </div>

              {/* Blush / Eyeshadow Intensity (lip finish & intensity are already inline) */}
              {(activeLayer === "blush" || activeLayer === "eyeshadow") && !isCompareTwo && (
                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#52524E]">
                    {activeLayer === "blush" ? "Độ đậm má hồng" : "Độ đậm phấn mắt"}
                  </div>
                  <div className="grid grid-cols-3 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                    {(activeLayer === "blush"
                      ? BLUSH_INTENSITY_PRESETS
                      : EYE_INTENSITY_PRESETS
                    ).map((preset) => {
                      const currentVal =
                        activeLayer === "blush" ? blushIntensity : eyeshadowIntensity;
                      const active =
                        !isBareSingleActive && Math.abs(currentVal - preset.value) < 0.08;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setActivePresetId(null);
                            setCompareBare(false);
                            if (activeLayer === "blush") {
                              setBlushIntensity(preset.value);
                              onBlushEnabledChange(true);
                            } else {
                              setEyeshadowIntensity(preset.value);
                              onEyeshadowEnabledChange(true);
                            }
                          }}
                          className={`min-h-[34px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                            active
                              ? "bg-[#0D0D0D] text-white font-semibold"
                              : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!isCompareTwo && activeLayer === "lip" && (
                <HonestMakeupVerdictCard
                  audit={focusedAudit.audit}
                  unclearReasonVi={focusedAudit.reasonVi}
                  answerKind={focusedAudit.answer.kind}
                  wholeLook={blushEnabled}
                  onApplyBestAiPair={handleApplyBestAiPair}
                  showAiPairCta={Boolean(bestAiLipstick && productA?.id !== bestAiLipstick.id)}
                />
              )}

              {onOpenExpertSettings && (
                <div className="pt-2 border-t border-[#0D0D0D]/20 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreOptions(false);
                      onOpenExpertSettings();
                    }}
                    className="text-xs font-semibold text-[#C81D2E] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Mở Cài đặt chuyên gia →</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
