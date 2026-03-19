import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  Columns2,
  Download,
  ExternalLink,
  Eye,
  Heart,
  Search,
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
  applyVirtualMakeupToRgba,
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

interface LipTryOnViewProps {
  report: ConsultationReport;
  faceBox: FaceLandmarksBox;
  selectedLipstick: MatchedProduct | null;
  availableLipsticks: MatchedProduct[];
  availableBlushes: MatchedProduct[];
  onSelectLipstick: (product: MatchedProduct) => void;
  blushEnabled: boolean;
  onBlushEnabledChange: (enabled: boolean) => void;
  selectedBlushId: number | null;
  onSelectBlushId: (id: number) => void;
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onNotify?: (message: string) => void;
}

const FINISH_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "Juicy Tint", label: "Tint bóng" },
  { id: "Velvet Tint", label: "Kem nhung" },
  { id: "Matte Lipstick", label: "Son lì" },
  { id: "Dewy Balm", label: "Son dưỡng" },
];

const INTENSITY_PRESETS: Array<{ id: string; label: string; thickness: number }> = [
  { id: "gradient", label: "Lòng môi nhẹ", thickness: 0.45 },
  { id: "natural", label: "Tự nhiên", thickness: 0.95 },
  { id: "full", label: "Full môi", thickness: 1.75 },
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
  onSelectLipstick,
  blushEnabled,
  onBlushEnabledChange,
  selectedBlushId,
  onSelectBlushId,
  savedIds,
  onToggleSave,
  onNotify,
}) => {
  // Curate 12 visually diverse top shades for calm, instant 1-tap swatching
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

  const [tryOnMode, setTryOnMode] = useState<TryOnMode>("single");
  const [splitPct, setSplitPct] = useState(50);
  const [activeSlot, setActiveSlot] = useState<CompareSlot>("A");
  const [secondShadeId, setSecondShadeId] = useState<number | null>(null);

  const [shadeQuery, setShadeQuery] = useState("");
  const [budgetFilter, setBudgetFilter] = useState<PriceTierId>("all");
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const [customTexture, setCustomTexture] = useState<string | null>(null);
  const [thicknessOverride, setThicknessOverride] = useState<number | null>(null);
  const [compareBare, setCompareBare] = useState(false);
  const [holdingBare, setHoldingBare] = useState(false);
  const [zoomToLips, setZoomToLips] = useState(false);

  const productB = useMemo(() => {
    const found = availableLipsticks.find((s) => s.id === secondShadeId);
    if (found && found.id !== productA?.id) return found;
    return curatedShades.find((s) => s.id !== productA?.id) ?? availableLipsticks[1] ?? productA;
  }, [curatedShades, availableLipsticks, secondShadeId, productA]);

  const isCompareTwo = tryOnMode === "compare_two";
  const isBareVsLip = tryOnMode === "bare_vs_lip";
  const focusedProduct = isCompareTwo && activeSlot === "B" ? productB : productA;

  const effectiveTexture = customTexture ?? focusedProduct?.texture ?? "Juicy Tint";
  const ksDefaults = TEXTURE_KS_MAP[effectiveTexture] ?? DEFAULT_KS;
  const effectiveThickness = thicknessOverride ?? ksDefaults.thickness;

  const isBareSingleActive = tryOnMode === "single" && (compareBare || holdingBare);
  const activeBlush =
    availableBlushes.find((b) => b.id === selectedBlushId) ?? availableBlushes[0] ?? null;
  const effectiveBlushHex = activeBlush?.hex ?? report.blendedTargets.blush;
  const bestAiLipstick = availableLipsticks[0] ?? null;
  const bestAiBlush = availableBlushes[0] ?? null;

  const displayedShades = useMemo(() => {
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
    [productA, report.blendedTargets.lip, report.lipMetrics.lipBaseHex, effectiveTexture, effectiveThickness, isCompareTwo, activeSlot]
  );

  const simB = useMemo(
    () =>
      simulateForProduct(
        productB,
        isCompareTwo && activeSlot === "B" ? effectiveTexture : productB?.texture
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [productB, report.blendedTargets.lip, report.lipMetrics.lipBaseHex, effectiveTexture, effectiveThickness, isCompareTwo, activeSlot]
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
      faceShape: report.faceShape.primary,
    }),
    [report.lipMetrics.lipBaseHex, effectiveBlushHex, report.faceShape.primary]
  );

  const virtualMakeupA: VirtualMakeupOptions = useMemo(
    () => ({
      lipEnabled: !isBareSingleActive,
      lipHex: simA.productHex,
      lipTexture:
        !isCompareTwo || activeSlot === "A"
          ? effectiveTexture
          : productA?.texture ?? effectiveTexture,
      lipThickness: effectiveThickness,
      blushEnabled: !isBareSingleActive && blushEnabled,
      blushHex: effectiveBlushHex,
      blushIntensity: 0.26,
      faceShape: report.faceShape.primary,
    }),
    [
      isBareSingleActive,
      simA.productHex,
      isCompareTwo,
      activeSlot,
      effectiveTexture,
      productA?.texture,
      effectiveThickness,
      blushEnabled,
      effectiveBlushHex,
      report.faceShape.primary,
    ]
  );

  const virtualMakeupAWithLip: VirtualMakeupOptions = useMemo(
    () => ({ ...virtualMakeupA, lipEnabled: true, blushEnabled }),
    [virtualMakeupA, blushEnabled]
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
      blushIntensity: 0.26,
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
      report.faceShape.primary,
    ]
  );

  const priceA = productA ? estimateProductPriceVn(productA.brand, "lipstick", productA.name) : null;
  const priceB = productB ? estimateProductPriceVn(productB.brand, "lipstick", productB.name) : null;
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

  const focusedPrice = isCompareTwo && activeSlot === "B" ? priceB : priceA;
  const focusedTraits = isCompareTwo && activeSlot === "B" ? traitsB : traitsA;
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
        blushIntensity: 0.26,
        blushProduct: activeBlush,
      }),
    [report, productA, simA.renderedHex, effectiveThickness, blushEnabled, effectiveBlushHex, activeBlush]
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
        blushIntensity: 0.26,
        blushProduct: activeBlush,
      }),
    [report, productB, simB.renderedHex, effectiveThickness, blushEnabled, effectiveBlushHex, activeBlush]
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

  const scoreToneClass = (score: number) =>
    score >= 82 ? "text-emerald-700" : score >= 65 ? "text-amber-700" : "text-rose-700";

  const handleSwitchMode = (nextMode: TryOnMode) => {
    setTryOnMode(nextMode);
    setCompareBare(false);
    if (nextMode === "compare_two") {
      setActiveSlot("B");
    } else {
      setActiveSlot("A");
    }
    if (nextMode === "bare_vs_lip" && !blushEnabled && bestAiBlush) {
      onSelectBlushId(bestAiBlush.id);
      onBlushEnabledChange(true);
    }
  };

  const handleSelectShade = (item: MatchedProduct) => {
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
      if (resolved.nextBId !== null) setSecondShadeId(resolved.nextBId);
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
    onNotify?.("Đã đổi vị trí Màu A và Màu B");
  };

  const handleApplyBestAiPair = () => {
    if (bestAiLipstick) {
      onSelectLipstick(bestAiLipstick);
      setCustomTexture(null);
      setThicknessOverride(null);
    }
    if (bestAiBlush) onSelectBlushId(bestAiBlush.id);
    onBlushEnabledChange(true);
    setCompareBare(false);
    onNotify?.("Đã áp dụng cặp Son + Má hợp da nhất");
  };

  const handleSaveLookPng = () => {
    if (!productA) return;
    try {
      const out = document.createElement("canvas");
      const footerH = 60;
      out.width = report.width;
      out.height = report.height + footerH;
      const ctx = out.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, out.width, out.height);

      const rgba = applyVirtualMakeupToRgba(
        report.correctedRgba,
        report.width,
        report.height,
        report.neuralLandmarks,
        report.skinMask,
        faceBox,
        virtualMakeupAWithLip
      );
      const tmp = document.createElement("canvas");
      tmp.width = report.width;
      tmp.height = report.height;
      tmp.getContext("2d")?.putImageData(
        new ImageData(new Uint8ClampedArray(rgba), report.width, report.height),
        0,
        0
      );
      ctx.drawImage(tmp, 0, 0);

      ctx.fillStyle = "#111111";
      ctx.font = "bold 14px system-ui, sans-serif";
      ctx.fillText(`${productA.brand} · ${productA.shade}`, 12, report.height + 26);
      ctx.fillStyle = "#666666";
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillText(`${priceA?.priceRangeLabel ?? ""} · ${auditA.overallScore}/100`, 12, report.height + 46);

      const a = document.createElement("a");
      a.href = out.toDataURL("image/png");
      a.download = "thu-mau-son.png";
      a.click();
      onNotify?.("Đã lưu ảnh thử son");
    } catch {
      onNotify?.("Không thể xuất ảnh trên trình duyệt này");
    }
  };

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
        prefix: blushEnabled ? "Son + Má" : "Có son",
        label: productA.shade,
        footerCaption: `Sau · ${productA.brand}`,
        swatchHex: simA.renderedHex,
        makeup: virtualMakeupAWithLip,
        isSelected: true,
      }
    : null;

  const compareLeftSpec: SliderSideSpec | null = productA
    ? {
        prefix: "A",
        label: productA.shade,
        footerCaption: `A · ${productA.brand}`,
        swatchHex: simA.renderedHex,
        makeup: virtualMakeupAWithLip,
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
    <div className="space-y-4 pb-8 md:pb-2">
      {/* Compact Top Bar: 3 Crisp Modes + Download */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Chế độ thử son"
          className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-[#F2F2F2] rounded-xl w-full sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tryOnMode === "single"}
            data-testid="tryon-mode-single"
            onClick={() => handleSwitchMode("single")}
            className={`min-h-[38px] px-2.5 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              tryOnMode === "single"
                ? "bg-white text-[#111111] shadow-2xs font-semibold"
                : "text-[#666666] hover:text-[#111111]"
            }`}
          >
            <Sparkles className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" />
            <span>Thử nhanh</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={isBareVsLip}
            data-testid="makeup-compare-tab"
            onClick={() => handleSwitchMode("bare_vs_lip")}
            className={`min-h-[38px] px-2 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              isBareVsLip
                ? "bg-white text-[#111111] shadow-2xs font-semibold"
                : "text-[#666666] hover:text-[#111111]"
            }`}
          >
            <SlidersHorizontal className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" />
            <span>Trước / Sau</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={isCompareTwo}
            data-testid="compare-two-shades-tab"
            onClick={() => handleSwitchMode("compare_two")}
            className={`min-h-[38px] px-2 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              isCompareTwo
                ? "bg-white text-[#111111] shadow-2xs font-semibold"
                : "text-[#666666] hover:text-[#111111]"
            }`}
          >
            <Columns2 className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" />
            <span>So 2 màu</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleSaveLookPng}
          className="hidden sm:inline-flex min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#D4D4D4] bg-white hover:border-[#111111] text-xs font-semibold text-[#111111] items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Lưu ảnh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-7 items-start">
        {/* Left: Calm, Focused Mirror Canvas */}
        <div className="md:col-span-5 md:sticky md:top-20 space-y-2.5">
          {isCompareTwo && compareLeftSpec && compareRightSpec ? (
            <>
              <LipCompareSliderPortrait
                report={report}
                box={faceBox}
                leftSide={compareLeftSpec}
                rightSide={compareRightSpec}
                zoomToLips={zoomToLips}
                splitPct={splitPct}
                onSplitPctChange={setSplitPct}
                ariaLabel="Kéo thanh trượt so sánh Màu A và Màu B"
                hintText="Kéo thanh trượt để so Màu A và Màu B"
                testId="lip-compare-slider"
              />
              <div className="flex items-center justify-between gap-2 px-1 text-xs">
                <button
                  type="button"
                  onClick={handleSwapAB}
                  className="min-h-[36px] px-3 rounded-xl border border-[#E5E5E5] bg-white hover:border-[#111111] font-medium text-[#111111] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Đổi A ⇄ B</span>
                </button>
                <button
                  type="button"
                  onClick={() => setZoomToLips((v) => !v)}
                  className="min-h-[36px] px-3 rounded-xl border border-[#E5E5E5] bg-white hover:border-[#111111] font-semibold text-[#DC2626] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {zoomToLips ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                  <span>{zoomToLips ? "Toàn mặt" : "Phóng môi"}</span>
                </button>
              </div>
            </>
          ) : isBareVsLip && bareLeftSpec && bareRightSpec ? (
            <>
              <LipCompareSliderPortrait
                report={report}
                box={faceBox}
                leftSide={bareLeftSpec}
                rightSide={bareRightSpec}
                zoomToLips={zoomToLips}
                splitPct={splitPct}
                onSplitPctChange={setSplitPct}
                ariaLabel="Kéo thanh trượt so sánh mặt mộc và khi trang điểm"
                hintText="Kéo để so mặt mộc và khi thoa son"
                testId="makeup-compare-slider"
              />
              <div className="flex items-center justify-between gap-2 px-1 text-xs">
                <button
                  type="button"
                  aria-pressed={blushEnabled}
                  onClick={() => onBlushEnabledChange(!blushEnabled)}
                  className={`min-h-[36px] px-3 rounded-xl border font-medium transition-colors cursor-pointer ${
                    blushEnabled
                      ? "bg-[#111111] text-white border-[#111111]"
                      : "bg-white text-[#525252] border-[#E5E5E5]"
                  }`}
                >
                  {blushEnabled ? "Má hồng: Bật" : "+ Má hồng"}
                </button>
                <button
                  type="button"
                  onClick={() => setZoomToLips((v) => !v)}
                  className="min-h-[36px] px-3 rounded-xl border border-[#E5E5E5] bg-white hover:border-[#111111] font-semibold text-[#DC2626] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {zoomToLips ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                  <span>{zoomToLips ? "Toàn mặt" : "Phóng môi"}</span>
                </button>
              </div>
            </>
          ) : (
            <div
              className="relative bg-[#111111] rounded-2xl overflow-hidden aspect-[4/5] w-full max-w-[440px] mx-auto md:max-w-none border border-[#E5E5E5] select-none"
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                setHoldingBare(true);
              }}
              onPointerUp={() => setHoldingBare(false)}
              onPointerLeave={() => setHoldingBare(false)}
              onPointerCancel={() => setHoldingBare(false)}
            >
              <div className="absolute top-3 inset-x-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
                <button
                  type="button"
                  aria-pressed={compareBare}
                  onClick={() => setCompareBare((v) => !v)}
                  className={`pointer-events-auto min-h-[34px] px-3 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isBareSingleActive
                      ? "bg-white text-[#111111]"
                      : "bg-black/65 text-white hover:bg-black/80"
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isBareSingleActive ? "Mặt mộc" : "So mặt mộc"}</span>
                </button>

                <div className="pointer-events-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={zoomToLips}
                    aria-label={zoomToLips ? "Thu nhỏ toàn mặt" : "Phóng to vùng môi"}
                    onClick={() => setZoomToLips((v) => !v)}
                    className="min-h-[34px] min-w-[34px] rounded-full bg-black/65 hover:bg-black/80 text-white backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {zoomToLips ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    aria-pressed={blushEnabled}
                    onClick={() => onBlushEnabledChange(!blushEnabled)}
                    className={`min-h-[34px] px-3 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md transition-colors cursor-pointer ${
                      blushEnabled
                        ? "bg-[#DC2626] text-white"
                        : "bg-black/65 text-white hover:bg-black/80"
                    }`}
                  >
                    {blushEnabled ? "Má: Bật" : "+ Má hồng"}
                  </button>
                </div>
              </div>

              <PortraitCanvas
                report={report}
                mode="corrected"
                showOverlay={false}
                box={faceBox}
                virtualMakeup={virtualMakeupA}
                zoomToLips={zoomToLips}
                fit="cover"
                containerClassName="h-full w-full bg-[#111111]"
              />

              {productA && (
                <div className="absolute inset-x-0 bottom-0 pt-10 pb-3 px-4 bg-gradient-to-t from-black/80 via-black/40 to-transparent pointer-events-none">
                  <div className="text-[11px] text-white/80 truncate">
                    {productA.brand} · {priceA?.priceRangeLabel} · Giữ ảnh để xem mặt mộc
                  </div>
                  <div className="text-sm font-bold text-white truncate">
                    {productA.name} — {productA.shade}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Compact Blush Shade Dots only when Blush is toggled on */}
          {blushEnabled && availableBlushes.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E5E5E5] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#111111] truncate">
                  Má hồng: {activeBlush?.brand}
                </div>
                <div className="text-[11px] text-[#666666] truncate">{activeBlush?.shade}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {availableBlushes.slice(0, 4).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectBlushId(b.id)}
                    aria-label={`Chọn má hồng ${b.brand} ${b.shade}`}
                    className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                      activeBlush?.id === b.id
                        ? "ring-2 ring-[#111111] ring-offset-2 scale-105"
                        : "ring-1 ring-black/15"
                    }`}
                    style={{ backgroundColor: b.hex }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Featherlight Shade Picker + 3-Step Intensity + Optional Details */}
        <div className="md:col-span-7 space-y-4">
          <div className="bg-white rounded-2xl border border-[#E5E5E5] p-4 sm:p-5 space-y-4">
            {/* Slot A / B selector when comparing 2 shades */}
            {isCompareTwo && productA && productB && (
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F2F2F2] rounded-xl">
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
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs inline-flex items-center gap-2 transition-colors cursor-pointer min-w-0 ${
                        active
                          ? "bg-white text-[#111111] font-semibold shadow-2xs"
                          : "text-[#666666] hover:text-[#111111]"
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full ring-1 ring-black/15 shrink-0"
                        style={{ backgroundColor: hex }}
                      />
                      <span className="truncate">
                        Màu {slot}: {prod.shade}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Focused Product Header + Save & Shopee */}
            {focusedProduct && (
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-[#F0F0F0]">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#666666]">
                    <span className="font-semibold text-[#111111]">{focusedProduct.brand}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{focusedPrice?.priceRangeLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold tabular-nums ${scoreToneClass(focusedAudit.overallScore)}`}>
                      {focusedAudit.overallScore}/100 ({focusedAudit.verdictTagVi})
                    </span>
                  </div>
                  <h1 className="text-base font-bold text-[#111111] leading-snug">
                    {focusedProduct.name} — {focusedProduct.shade}
                  </h1>
                  {focusedTraits && focusedTraits.badges.length > 0 && (
                    <div className="text-xs font-medium text-[#DC2626]">
                      {focusedTraits.badges.join(" · ")}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleSave(focusedProduct.id)}
                    aria-label={isFocusedSaved ? "Bỏ lưu màu son" : "Lưu màu son"}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      isFocusedSaved
                        ? "bg-rose-50 border-rose-200 text-rose-700"
                        : "bg-white border-[#D4D4D4] text-[#111111] hover:border-[#111111]"
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${isFocusedSaved ? "fill-rose-600 text-rose-600" : ""}`} />
                    <span>{isFocusedSaved ? "Đã lưu" : "Lưu"}</span>
                  </button>

                  {focusedShopLinks && (
                    <a
                      href={focusedShopLinks.shopeeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#111111] hover:bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span>Shopee</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Instant Tactile Swatch Picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111111]">
                  {isCompareTwo ? `Chạm màu cho Màu ${activeSlot}` : "Chạm màu để thử ngay"}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllCatalog((v) => !v)}
                  className="text-xs font-semibold text-[#DC2626] hover:text-[#B91C1C] cursor-pointer"
                >
                  {showAllCatalog ? "Thu gọn" : `Xem hết (${availableLipsticks.length} màu)`}
                </button>
              </div>

              {(showAllCatalog || shadeQuery || budgetFilter !== "all") && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={shadeQuery}
                      onChange={(e) => setShadeQuery(e.target.value)}
                      placeholder="Tìm Romand, Black Rouge, Fwee..."
                      aria-label="Tìm màu son để thử"
                      className="w-full min-h-[38px] pl-8 pr-8 py-1.5 rounded-xl border border-[#D4D4D4] text-xs text-[#111111] focus:outline-none focus:border-[#111111]"
                    />
                    {shadeQuery && (
                      <button
                        type="button"
                        onClick={() => setShadeQuery("")}
                        aria-label="Xóa từ khóa tìm son"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#737373] hover:text-[#111111] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {BUDGET_FILTERS.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBudgetFilter(b.id)}
                        className={`min-h-[38px] px-2.5 rounded-xl text-[11px] font-medium whitespace-nowrap border cursor-pointer ${
                          budgetFilter === b.id
                            ? "bg-[#111111] text-white border-[#111111]"
                            : "bg-white text-[#525252] border-[#E5E5E5]"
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
                    ? "grid grid-cols-4 sm:grid-cols-6 gap-x-2 gap-y-3 max-h-[240px] overflow-y-auto py-1"
                    : "flex sm:grid sm:grid-cols-6 gap-3 sm:gap-2 overflow-x-auto no-scrollbar py-1.5 -mx-1 px-1"
                }
              >
                {displayedShades.map((item) => {
                  const isSlotA = productA?.id === item.id;
                  const isSlotB = isCompareTwo && productB?.id === item.id;
                  const isSelected = isCompareTwo ? (activeSlot === "A" ? isSlotA : isSlotB) : isSlotA;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelectShade(item)}
                      className="flex flex-col items-center gap-1 w-[62px] sm:w-full shrink-0 cursor-pointer group focus:outline-none"
                    >
                      <span
                        className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-transform ${
                          isSelected
                            ? "ring-2 ring-[#111111] ring-offset-2 scale-105"
                            : isSlotA || isSlotB
                              ? "ring-2 ring-[#DC2626] ring-offset-2"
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
                      <span className="text-[10px] text-[#737373] truncate w-full text-center leading-none">
                        {item.brand}
                      </span>
                      <span
                        className={`text-[11px] leading-tight text-center line-clamp-1 w-full ${
                          isSelected ? "font-semibold text-[#111111]" : "text-[#525252]"
                        }`}
                      >
                        {item.shade}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3 Simple Intensity Controls */}
            <div className="pt-3 border-t border-[#F0F0F0] space-y-2">
              <div className="text-xs font-semibold text-[#111111]">Độ đậm khi đánh</div>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F2F2F2] rounded-xl">
                {INTENSITY_PRESETS.map((preset) => {
                  const active =
                    !isBareSingleActive && Math.abs(effectiveThickness - preset.thickness) < 0.25;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setThicknessOverride(preset.thickness);
                        setCompareBare(false);
                      }}
                      className={`min-h-[38px] px-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-white text-[#111111] shadow-2xs font-semibold"
                          : "text-[#666666] hover:text-[#111111]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Compare 2 Shades Buying Summary (shown automatically in Compare 2 mode) */}
          {isCompareTwo && productA && productB && compareVerdict && (
            <div
              data-testid="compare-decision-table"
              className="bg-white rounded-2xl border border-[#E5E5E5] p-4 sm:p-5 space-y-3"
            >
              <div>
                <h2 className="text-sm font-bold text-[#111111]">{compareVerdict.headlineVi}</h2>
                <p className="text-xs text-[#666666] mt-0.5">{compareVerdict.sublineVi}</p>
              </div>
              <div className="divide-y divide-[#F0F0F0] text-xs">
                <div className="py-2 grid grid-cols-3 gap-2">
                  <span className="text-[#737373]">Điểm hợp</span>
                  <span className={`font-semibold tabular-nums ${scoreToneClass(auditA.overallScore)}`}>
                    A: {auditA.overallScore}/100
                  </span>
                  <span className={`font-semibold tabular-nums ${scoreToneClass(auditB.overallScore)}`}>
                    B: {auditB.overallScore}/100
                  </span>
                </div>
                <div className="py-2 grid grid-cols-3 gap-2">
                  <span className="text-[#737373]">Tầm giá</span>
                  <span className="font-medium text-[#111111] tabular-nums">{priceA?.priceRangeLabel}</span>
                  <span className="font-medium text-[#111111] tabular-nums">{priceB?.priceRangeLabel}</span>
                </div>
              </div>
            </div>
          )}

          {/* Collapsible Advanced Options & Honest Audit (Keeps Studio Calm & Featherlight) */}
          {!isCompareTwo && (
            <div className="bg-white rounded-2xl border border-[#E5E5E5] overflow-hidden">
              <button
                type="button"
                data-testid="tryon-more-options-toggle"
                aria-expanded={showMoreOptions}
                onClick={() => setShowMoreOptions((v) => !v)}
                className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-[#FAFAFA] transition-colors cursor-pointer"
              >
                <span className="text-xs font-semibold text-[#111111]">
                  Tùy chỉnh chất son &amp; xem nhận xét chi tiết
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[#525252] transition-transform ${
                    showMoreOptions ? "rotate-180" : ""
                  }`}
                />
              </button>

              {showMoreOptions && (
                <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-[#F0F0F0] space-y-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[#111111]">Thử đổi chất son</div>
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
                          className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                            effectiveTexture === tex.id
                              ? "bg-[#111111] text-white border-[#111111]"
                              : "bg-white text-[#525252] border-[#E5E5E5] hover:border-[#111111]"
                          }`}
                        >
                          {tex.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <HonestMakeupVerdictCard
                    audit={focusedAudit}
                    onApplyBestAiPair={handleApplyBestAiPair}
                    showAiPairCta={Boolean(bestAiLipstick && productA?.id !== bestAiLipstick.id)}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
