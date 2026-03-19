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
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { hexToLab, hexToRgb, rgbToHex, rgbToLab } from "../lib/beauty/bradfordCat";
import { evaluateHonestMakeupAudit } from "../lib/beauty/honestMakeupAudit";
import { DEFAULT_KS, TEXTURE_KS_MAP, kubelkaMunkLipBlend } from "../lib/beauty/kubelkaMunk";
import {
  buildCompareBuyingVerdict,
  resolveCompareSlotSelection,
  type CompareSlot,
  type TryOnMode,
} from "../lib/beauty/lipCompareState";
import { ciede2000 } from "../lib/beauty/productMatcher";
import {
  FULL_FACE_LOOK_PRESETS,
  type FullFaceLookPreset,
  type FullFacePresetId,
} from "../lib/beauty/quickTryOn";
import {
  deltaEToMatchPercent,
  type VirtualMakeupOptions,
} from "../lib/beauty/virtualMakeup";
import {
  buildVnShopLinks,
  estimateProductPriceVn,
  evaluateVnStudentTraits,
  type PriceTierId,
} from "../lib/beauty/vnBeautyGuide";
import type { ConsultationReport, FaceLandmarksBox, MatchedProduct } from "../lib/beauty/types";
import { HonestMakeupVerdictCard } from "./HonestMakeupVerdictCard";
import { LipCompareSliderPortrait, type SliderSideSpec } from "./LipCompareSliderPortrait";
import { PortraitCanvas } from "./PortraitCanvas";

type MakeupLayerTab = "lip" | "blush" | "eyeshadow";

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
  const [eyeshadowIntensity, setEyeshadowIntensity] = useState<number>(0.32);
  const [compareBare, setCompareBare] = useState(false);
  const [holdingBare, setHoldingBare] = useState(false);
  const [zoomToLips, setZoomToLips] = useState(false);

  // Sync external Original-vs-Dupe compare requests from DupeFinderView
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
  const effectiveEyeshadowHex = activeEyeshadow?.hex ?? report.blendedTargets.eyeshadow;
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

  const simulateForProduct = (prod: MatchedProduct | null, textureOverride?: string) => {
    const productHex = prod?.hex ?? report.blendedTargets.lip;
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
        !isCompareTwo || activeSlot === "A" ? effectiveTexture : productA?.texture
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      productA,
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

  const virtualMakeupBare: VirtualMakeupOptions = useMemo(
    () => ({
      lipEnabled: false,
      lipHex: report.lipMetrics.lipBaseHex,
      lipTexture: "Dewy Balm",
      lipThickness: 0,
      blushEnabled: false,
      blushHex: effectiveBlushHex,
      blushIntensity: 0,
      eyeshadowEnabled: false,
      eyeshadowHex: effectiveEyeshadowHex,
      eyeshadowIntensity: 0,
      faceShape: report.faceShape.primary,
    }),
    [report.lipMetrics.lipBaseHex, effectiveBlushHex, effectiveEyeshadowHex, report.faceShape.primary]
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
      eyeshadowEnabled: !isBareSingleActive && eyeshadowEnabled,
      eyeshadowHex: effectiveEyeshadowHex,
      eyeshadowIntensity,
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
      eyeshadowEnabled,
      effectiveEyeshadowHex,
      eyeshadowIntensity,
      report.faceShape.primary,
    ]
  );

  const virtualMakeupAWithFullFace: VirtualMakeupOptions = useMemo(
    () => ({
      ...virtualMakeupA,
      lipEnabled: isCompareTwo ? true : lipEnabled,
      blushEnabled,
      eyeshadowEnabled,
    }),
    [virtualMakeupA, isCompareTwo, lipEnabled, blushEnabled, eyeshadowEnabled]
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
      eyeshadowEnabled,
      eyeshadowHex: effectiveEyeshadowHex,
      eyeshadowIntensity,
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
      eyeshadowEnabled,
      effectiveEyeshadowHex,
      eyeshadowIntensity,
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
      evaluateHonestMakeupAudit({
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
      evaluateHonestMakeupAudit({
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

  const compareVerdict = useMemo(() => {
    if (!productA || !productB) return null;
    return buildCompareBuyingVerdict({
      productA,
      productB,
      matchPercentA: auditA.overallScore,
      matchPercentB: auditB.overallScore,
      priceA,
      priceB,
      traitsA,
      traitsB,
    });
  }, [productA, productB, auditA.overallScore, auditB.overallScore, priceA, priceB, traitsA, traitsB]);

  const handleApplyFullFacePreset = (preset: FullFaceLookPreset) => {
    setActivePresetId(preset.id);
    onLipEnabledChange(preset.lipEnabled);
    onBlushEnabledChange(preset.blushEnabled);
    onEyeshadowEnabledChange(preset.eyeshadowEnabled);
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
    lipEnabled && productA ? `Son ${productA.shade}` : null,
    blushEnabled && activeBlush ? `Má ${activeBlush.shade}` : null,
    eyeshadowEnabled && activeEyeshadow ? `Mắt ${activeEyeshadow.shade}` : null,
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
    <div data-testid="full-face-studio" className="space-y-3">
      {/* Compact active compare banner only when comparing 2 shades or before/after */}
      {(isCompareTwo || isBareVsLip) && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-[#F3EEE6] border border-[#E6DFD3] text-xs">
          <span className="font-semibold text-[#1F1B18] truncate">
            {isCompareTwo ? "So 2 màu son (A ↔ B)" : "So Trước / Sau"}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {isCompareTwo && (
              <button
                type="button"
                onClick={handleSwapAB}
                className="px-2.5 py-1 rounded-full bg-white border border-[#D7CEC0] text-[#1F1B18] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>Đổi A⇄B</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSwitchMode("single")}
              className="px-3 py-1 rounded-full bg-[#1F1B18] text-white font-semibold cursor-pointer"
            >
              Thử trọn mặt
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 lg:gap-6 items-stretch">
        {/* Left: Viewport-Fitted Editorial Mirror Canvas (hold to peek bare face) */}
        <div className="md:col-span-5">
          {isCompareTwo && compareLeftSpec && compareRightSpec ? (
            <LipCompareSliderPortrait
              report={report}
              box={faceBox}
              leftSide={compareLeftSpec}
              rightSide={compareRightSpec}
              zoomToLips={zoomToLips}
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
              splitPct={splitPct}
              onSplitPctChange={setSplitPct}
              ariaLabel="Kéo thanh trượt so sánh mặt mộc và khi trang điểm"
              hintText="Kéo để so mặt mộc và trang điểm"
              testId="makeup-compare-slider"
            />
          ) : (
            <div
              className="relative bg-[#1F1B18] rounded-3xl overflow-hidden h-[34dvh] min-h-[205px] max-h-[270px] md:h-[calc(100dvh-160px)] md:max-h-[500px] md:min-h-[360px] w-full border border-[#E6DFD3] select-none"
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
                containerClassName="h-full w-full bg-[#1F1B18]"
              />

              <div className="absolute inset-x-0 bottom-0 pt-8 pb-2.5 px-3.5 bg-gradient-to-t from-[#1F1B18]/82 via-[#1F1B18]/35 to-transparent pointer-events-none">
                <div className="text-[10px] sm:text-[11px] text-[#F5DCCF] truncate">
                  {isBareSingleActive ? "Đang xem mặt mộc" : "Giữ lên ảnh để so mặt mộc"}
                </div>
                <div className="text-xs font-semibold text-white truncate">
                  {activeLayersLabel || "Chạm một màu bên cạnh để thử"}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Single Zero-Scroll Shade Picker + Core Actions (Tìm dupe · Chia sẻ) */}
        <div className="md:col-span-7 flex flex-col">
          <div className="flex-1 bg-white rounded-3xl border border-[#E6DFD3] p-4 sm:p-5 flex flex-col justify-between gap-3.5">
            <div className="space-y-3.5">
              {/* Layer Switcher (Son · Má · Mắt) OR Compare Slot Switcher (A / B) */}
              {isCompareTwo && productA && productB ? (
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F3EEE6] rounded-xl">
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
                        className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer min-w-0 ${
                          active
                            ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                            : "text-[#746A61] hover:text-[#1F1B18]"
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full ring-1 ring-black/15 shrink-0"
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
                  aria-label="Chọn lớp trang điểm để thử"
                  className="grid grid-cols-3 gap-1 p-1 bg-[#F3EEE6] rounded-xl"
                >
                  {(
                    [
                      { id: "lip" as const, label: "Son môi", on: lipEnabled, hex: simA.renderedHex },
                      {
                        id: "blush" as const,
                        label: "Má hồng",
                        on: blushEnabled,
                        hex: effectiveBlushHex,
                      },
                      {
                        id: "eyeshadow" as const,
                        label: "Phấn mắt",
                        on: eyeshadowEnabled,
                        hex: effectiveEyeshadowHex,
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
                        onClick={() => setActiveLayer(layer.id)}
                        className={`min-h-[34px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                            : "text-[#746A61] hover:text-[#1F1B18]"
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 transition-opacity ${
                            layer.on ? "opacity-100 ring-1 ring-black/15" : "opacity-30 bg-[#B6ABA0]"
                          }`}
                          style={layer.on ? { backgroundColor: layer.hex } : undefined}
                        />
                        <span>{layer.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Compact Focused Product Header */}
              {focusedProduct && (
                <div className="flex items-center justify-between gap-2.5 pb-3 border-b border-[#EFE9DF]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#746A61] truncate">
                      <span className="font-semibold text-[#1F1B18]">{focusedProduct.brand}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{focusedPrice?.priceRangeLabel}</span>
                      {(activeLayer === "lip" || isCompareTwo) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#A64B3E] truncate">
                            {focusedAudit.verdictTagVi}
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-semibold text-[#1F1B18] leading-snug truncate">
                      {focusedProduct.name} — {focusedProduct.shade}
                    </h2>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleSave(focusedProduct.id)}
                      aria-label={isFocusedSaved ? "Bỏ lưu sản phẩm" : "Lưu sản phẩm"}
                      className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                        isFocusedSaved
                          ? "bg-[#F6EAE7] border-[#E3C0B8] text-[#A64B3E]"
                          : "bg-white border-[#D7CEC0] text-[#746A61] hover:border-[#1F1B18]"
                      }`}
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          isFocusedSaved ? "fill-[#A64B3E] text-[#A64B3E]" : ""
                        }`}
                      />
                    </button>

                    {focusedShopLinks && (
                      <a
                        href={focusedShopLinks.shopeeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3.5 rounded-full bg-[#1F1B18] hover:bg-[#3A332E] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>Shopee</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Compact 1-Row Horizontal Swatch Rail (zero vertical page growth) */}
              {activeLayer === "lip" || isCompareTwo ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1F1B18]">
                      {isCompareTwo ? `Chạm màu cho ${activeSlot}` : "Vuốt ngang để đổi màu son"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllCatalog((v) => !v)}
                      className="text-xs font-semibold text-[#A64B3E] hover:text-[#8D3D32] cursor-pointer"
                    >
                      {showAllCatalog ? "Thu gọn" : `Tìm trong ${availableLipsticks.length} màu`}
                    </button>
                  </div>

                  {(showAllCatalog || shadeQuery || budgetFilter !== "all") && (
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-[#746A61] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={shadeQuery}
                          onChange={(e) => setShadeQuery(e.target.value)}
                          placeholder="Tìm Romand, Dior, 3CE..."
                          aria-label="Tìm màu son để thử"
                          className="w-full min-h-[34px] pl-8 pr-7 py-1 rounded-full border border-[#D7CEC0] text-xs text-[#1F1B18] focus:outline-none focus:border-[#A64B3E]"
                        />
                        {shadeQuery && (
                          <button
                            type="button"
                            onClick={() => setShadeQuery("")}
                            aria-label="Xóa từ khóa tìm son"
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-[#746A61] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="hidden sm:flex items-center gap-1">
                        {BUDGET_FILTERS.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setBudgetFilter(b.id)}
                            className={`min-h-[34px] px-2.5 rounded-full text-[11px] font-medium whitespace-nowrap border cursor-pointer ${
                              budgetFilter === b.id
                                ? "bg-[#1F1B18] text-white border-[#1F1B18]"
                                : "bg-white text-[#746A61] border-[#E6DFD3]"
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
                          aria-selected={isSelected}
                          onClick={() => handleSelectLipShade(item)}
                          className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group focus:outline-none"
                        >
                          <span
                            className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-transform ${
                              isSelected
                                ? "ring-2 ring-[#A64B3E] ring-offset-2 scale-105"
                                : isSlotA || isSlotB
                                  ? "ring-2 ring-[#1F1B18] ring-offset-2"
                                  : "ring-1 ring-black/15 group-hover:scale-105"
                            }`}
                            style={{ backgroundColor: item.renderedHex ?? item.hex }}
                          >
                            {isCompareTwo && (isSlotA || isSlotB) && (
                              <span className="text-[10px] font-bold text-white bg-black/70 px-1.5 py-0.5 rounded-full">
                                {isSlotA ? "A" : "B"}
                              </span>
                            )}
                          </span>
                          <span className="text-[10px] text-[#746A61] truncate w-full text-center leading-none">
                            {item.brand}
                          </span>
                          <span
                            className={`text-[10px] leading-tight text-center line-clamp-1 w-full ${
                              isSelected ? "font-semibold text-[#1F1B18]" : "text-[#4D453E]"
                            }`}
                          >
                            {item.shade}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : activeLayer === "blush" ? (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#1F1B18]">
                    Vuốt ngang để đổi má hồng ({availableBlushes.length})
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
                            className={`w-10 h-10 rounded-full transition-transform ${
                              isSelected
                                ? "ring-2 ring-[#A64B3E] ring-offset-2 scale-105"
                                : "ring-1 ring-black/15 group-hover:scale-105"
                            }`}
                            style={{ backgroundColor: item.hex }}
                          />
                          <span className="text-[10px] text-[#746A61] truncate w-full text-center leading-none">
                            {item.brand}
                          </span>
                          <span
                            className={`text-[10px] leading-tight text-center line-clamp-1 w-full ${
                              isSelected ? "font-semibold text-[#1F1B18]" : "text-[#4D453E]"
                            }`}
                          >
                            {item.shade}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#1F1B18]">
                    Vuốt ngang để đổi phấn mắt ({availableEyeshadows.length})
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
                            onSelectEyeshadowId(item.id);
                            onEyeshadowEnabledChange(true);
                            setCompareBare(false);
                          }}
                          className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group"
                        >
                          <span
                            className={`w-10 h-10 rounded-full transition-transform ${
                              isSelected
                                ? "ring-2 ring-[#A64B3E] ring-offset-2 scale-105"
                                : "ring-1 ring-black/15 group-hover:scale-105"
                            }`}
                            style={{ backgroundColor: item.hex }}
                          />
                          <span className="text-[10px] text-[#746A61] truncate w-full text-center leading-none">
                            {item.brand}
                          </span>
                          <span
                            className={`text-[10px] leading-tight text-center line-clamp-1 w-full ${
                              isSelected ? "font-semibold text-[#1F1B18]" : "text-[#4D453E]"
                            }`}
                          >
                            {item.shade}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compact Compare Verdict Line Only When Comparing 2 Shades */}
              {isCompareTwo && productA && productB && compareVerdict && (
                <div
                  data-testid="compare-decision-table"
                  className="px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3] flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-[#1F1B18] truncate">
                    {compareVerdict.headlineVi}
                  </span>
                  <span className="text-[11px] text-[#A64B3E] font-semibold whitespace-nowrap shrink-0">
                    A: {auditA.verdictTagVi} · B: {auditB.verdictTagVi}
                  </span>
                </div>
              )}
            </div>

            {/* Clean Bottom Row: Tìm dupe · Chia sẻ · Hidden Expert Studio Trigger */}
            <div className="pt-3 border-t border-[#EFE9DF] flex items-center gap-2">
              {onOpenDupes && (
                <button
                  type="button"
                  data-testid="studio-find-dupe-btn"
                  onClick={() => onOpenDupes(focusedProduct)}
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-full bg-[#A64B3E] hover:bg-[#8D3D32] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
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
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-full border border-[#D7CEC0] bg-white hover:border-[#1F1B18] text-[#1F1B18] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#A64B3E] shrink-0" />
                  <span>Chia sẻ</span>
                </button>
              )}

              <button
                type="button"
                data-testid="tryon-more-options-toggle"
                onClick={() => setShowMoreOptions(true)}
                aria-label="Cài đặt chuyên gia cho gương thử"
                title="Cài đặt chuyên gia cho gương thử"
                className="min-h-[42px] min-w-[42px] px-3 rounded-full border border-[#E6DFD3] bg-[#FAF7F2] hover:border-[#1F1B18] text-[#746A61] hover:text-[#1F1B18] inline-flex items-center justify-center gap-1.5 text-xs font-medium shrink-0 transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span className="hidden lg:inline">Chuyên gia</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Hidden Expert Studio Fine-Tuning Sheet (zero vertical page bloat) */}
      {showMoreOptions && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cài đặt chuyên gia cho gương thử"
          className="fixed inset-0 z-50 bg-[#1F1B18]/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMoreOptions(false);
          }}
        >
          <div className="w-full sm:max-w-md max-h-[82dvh] bg-[#FAF7F2] border border-[#E6DFD3] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-view-enter">
            <div className="px-5 py-3.5 bg-white border-b border-[#E6DFD3] flex items-center justify-between gap-2 shrink-0">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#1F1B18]">
                <SlidersHorizontal className="w-4 h-4 text-[#A64B3E]" />
                <span>Tinh chỉnh gương thử</span>
              </div>
              <button
                type="button"
                onClick={() => setShowMoreOptions(false)}
                aria-label="Đóng tinh chỉnh"
                className="w-9 h-9 rounded-full hover:bg-[#F3EEE6] flex items-center justify-center text-[#1F1B18] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4 space-y-4">
              {/* Mirror Modes */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-[#746A61]">Chế độ gương</div>
                <div
                  role="tablist"
                  aria-label="Chế độ gương thử trang điểm"
                  className="grid grid-cols-3 gap-1 p-1 bg-[#F3EEE6] rounded-xl"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tryOnMode === "single"}
                    data-testid="tryon-mode-single"
                    onClick={() => handleSwitchMode("single")}
                    className={`min-h-[36px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                      tryOnMode === "single"
                        ? "bg-white text-[#1F1B18] shadow-2xs font-semibold"
                        : "text-[#746A61] hover:text-[#1F1B18]"
                    }`}
                  >
                    <Sparkles className="hidden sm:inline w-3.5 h-3.5 text-[#A64B3E]" />
                    <span>Thử trọn mặt</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isBareVsLip}
                    data-testid="makeup-compare-tab"
                    onClick={() => handleSwitchMode("bare_vs_lip")}
                    className={`min-h-[36px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                      isBareVsLip
                        ? "bg-white text-[#1F1B18] shadow-2xs font-semibold"
                        : "text-[#746A61] hover:text-[#1F1B18]"
                    }`}
                  >
                    <span>Trước / Sau</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isCompareTwo}
                    data-testid="compare-two-shades-tab"
                    onClick={() => handleSwitchMode("compare_two")}
                    className={`min-h-[36px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                      isCompareTwo
                        ? "bg-white text-[#1F1B18] shadow-2xs font-semibold"
                        : "text-[#746A61] hover:text-[#1F1B18]"
                    }`}
                  >
                    <Columns2 className="hidden sm:inline w-3.5 h-3.5" />
                    <span>So 2 màu</span>
                  </button>
                </div>
              </div>

              {/* Quick Utility Toggles */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={zoomToLips}
                  onClick={() => setZoomToLips((v) => !v)}
                  className={`min-h-[36px] px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    zoomToLips
                      ? "bg-[#1F1B18] text-white border-[#1F1B18]"
                      : "bg-white text-[#1F1B18] border-[#E6DFD3]"
                  }`}
                >
                  {zoomToLips ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                  <span>{zoomToLips ? "Xem toàn mặt" : "Phóng to môi"}</span>
                </button>

                {tryOnMode === "single" && (
                  <button
                    type="button"
                    aria-pressed={compareBare}
                    onClick={() => setCompareBare((v) => !v)}
                    className={`min-h-[36px] px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      isBareSingleActive
                        ? "bg-[#1F1B18] text-white border-[#1F1B18]"
                        : "bg-white text-[#1F1B18] border-[#E6DFD3]"
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isBareSingleActive ? "Đang xem mặt mộc" : "So mặt mộc"}</span>
                  </button>
                )}

                {!isCompareTwo && (
                  <button
                    type="button"
                    data-testid={`toggle-layer-enabled-${activeLayer}`}
                    onClick={() => {
                      setActivePresetId(null);
                      if (activeLayer === "lip") onLipEnabledChange(!lipEnabled);
                      else if (activeLayer === "blush") onBlushEnabledChange(!blushEnabled);
                      else onEyeshadowEnabledChange(!eyeshadowEnabled);
                    }}
                    className={`min-h-[36px] px-3 rounded-full border text-xs font-medium cursor-pointer ${
                      (activeLayer === "lip" && lipEnabled) ||
                      (activeLayer === "blush" && blushEnabled) ||
                      (activeLayer === "eyeshadow" && eyeshadowEnabled)
                        ? "bg-[#F6EAE7] border-[#E3C0B8] text-[#A64B3E]"
                        : "bg-white border-[#E6DFD3] text-[#746A61]"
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

              {/* 1-Tap Coordinated Presets */}
              {!isCompareTwo && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-[#746A61]">Phối sẵn toàn mặt</div>
                  <div data-testid="full-face-presets-row" className="flex flex-wrap gap-1.5">
                    {FULL_FACE_LOOK_PRESETS.map((preset) => {
                      const active = activePresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`look-preset-${preset.id}`}
                          aria-pressed={active}
                          onClick={() => handleApplyFullFacePreset(preset)}
                          className={`min-h-[34px] px-3 py-1 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? "bg-[#A64B3E] text-white border-[#A64B3E]"
                              : "bg-white text-[#1F1B18] border-[#E6DFD3] hover:border-[#A64B3E]"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Intensity */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-[#746A61]">
                  {activeLayer === "blush" && !isCompareTwo
                    ? "Độ đậm má hồng"
                    : activeLayer === "eyeshadow" && !isCompareTwo
                      ? "Độ đậm phấn mắt"
                      : "Độ đậm khi đánh son"}
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#F3EEE6] rounded-xl">
                  {(activeLayer === "blush" && !isCompareTwo
                    ? BLUSH_INTENSITY_PRESETS
                    : activeLayer === "eyeshadow" && !isCompareTwo
                      ? EYE_INTENSITY_PRESETS
                      : LIP_INTENSITY_PRESETS
                  ).map((preset) => {
                    const currentVal =
                      activeLayer === "blush" && !isCompareTwo
                        ? blushIntensity
                        : activeLayer === "eyeshadow" && !isCompareTwo
                          ? eyeshadowIntensity
                          : effectiveThickness;
                    const active =
                      !isBareSingleActive && Math.abs(currentVal - preset.value) < 0.08;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setActivePresetId(null);
                          setCompareBare(false);
                          if (activeLayer === "blush" && !isCompareTwo) {
                            setBlushIntensity(preset.value);
                            onBlushEnabledChange(true);
                          } else if (activeLayer === "eyeshadow" && !isCompareTwo) {
                            setEyeshadowIntensity(preset.value);
                            onEyeshadowEnabledChange(true);
                          } else {
                            setThicknessOverride(preset.value);
                            onLipEnabledChange(true);
                          }
                        }}
                        className={`min-h-[36px] px-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "bg-white text-[#1F1B18] shadow-2xs font-semibold"
                            : "text-[#746A61] hover:text-[#1F1B18]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Lip Finish */}
              {!isCompareTwo && activeLayer === "lip" && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-[#746A61]">Chất son</div>
                  <div className="flex flex-wrap gap-1.5">
                    {FINISH_OPTIONS.map((tex) => (
                      <button
                        key={tex.id}
                        type="button"
                        onClick={() => {
                          setCustomTexture(tex.id);
                          setThicknessOverride(null);
                          setCompareBare(false);
                        }}
                        className={`min-h-[34px] px-3.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                          effectiveTexture === tex.id
                            ? "bg-[#1F1B18] text-white border-[#1F1B18]"
                            : "bg-white text-[#746A61] border-[#E6DFD3] hover:border-[#1F1B18]"
                        }`}
                      >
                        {tex.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!isCompareTwo && activeLayer === "lip" && (
                <HonestMakeupVerdictCard
                  audit={focusedAudit}
                  onApplyBestAiPair={handleApplyBestAiPair}
                  showAiPairCta={Boolean(bestAiLipstick && productA?.id !== bestAiLipstick.id)}
                />
              )}

              {onOpenExpertSettings && (
                <div className="pt-2 border-t border-[#EFE9DF] flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreOptions(false);
                      onOpenExpertSettings();
                    }}
                    className="text-xs font-semibold text-[#A64B3E] hover:text-[#8D3D32] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Mở toàn bộ Cài đặt chuyên gia →</span>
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
