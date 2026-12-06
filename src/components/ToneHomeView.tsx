import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Heart,
  Share2,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { PortraitSkeleton, ResultsSkeleton } from "./AnalysisSkeleton";
import { FaceSpotlightOverlay } from "./FaceSpotlightOverlay";
import { InteractiveFaceGuideOverlay } from "./InteractiveFaceGuideOverlay";
import { PersonalStyleGuideCard, type StyleTabId } from "./PersonalStyleGuideCard";
import { PortraitCanvas, type ViewportMode } from "./PortraitCanvas";
import {
  buildSeasonColorHarmonies,
  type ColorHarmonyPalette,
} from "../lib/beauty/colorHarmony";
import {
  FACE_GUIDE_ZONE_ORDER,
  buildFaceGuideGeometry,
  buildFaceGuideZones,
  toggleFaceGuideLayer,
  type FaceGuideZoneId,
} from "../lib/beauty/faceGuideMap";
import {
  buildFaceSpotlightMap,
  computeSmartFaceViewport,
} from "../lib/beauty/faceSpotlight";
import { triggerHaptic } from "../lib/beauty/haptics";
import {
  buildHonestDiagnosis,
  type DiagnosisIssueCard,
  type FixActionTarget,
} from "../lib/beauty/honestDiagnosis";
import { canQuickTryOnProduct } from "../lib/beauty/quickTryOn";
import {
  describeVnSkinToneLabel,
  estimateProductPriceVn,
  resolvePlainSeasonGuide,
} from "../lib/beauty/vnBeautyGuide";
import { analyzeVnFacialFeaturesFromReport } from "../lib/beauty/vnFeatureAnalysis";
import { PRODUCT_TYPE_VI_LABELS, SHAPE_VI_LABELS } from "../lib/beauty/viLabels";
import type {
  ConsultationReport,
  FaceLandmarksBox,
  MatchedProduct,
  OccasionType,
  SkinTextureType,
} from "../lib/beauty/types";

export type ToneViewportMode = ViewportMode;
export type VerdictAct = "roast" | "fix";
type FixWorkspaceTab = "fixes" | "products" | "style" | "facemap";

interface ToneHomeViewProps {
  report: ConsultationReport | null;
  isProcessing: boolean;
  processingLabel: string;
  skinSwatchHex: string;
  faceBox: FaceLandmarksBox;
  viewportMode: ToneViewportMode;
  showMeshOverlay?: boolean;
  occasion: OccasionType;
  texture: SkinTextureType;
  topLipstick: MatchedProduct | null;
  topBlush: MatchedProduct | null;
  topEyeshadow: MatchedProduct | null;
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onInspectProduct: (product: MatchedProduct) => void;
  onOpenPhotoPicker: () => void;
  onTryLipstick: (product: MatchedProduct | null) => void;
  onQuickTryOn?: (product: MatchedProduct) => void;
  onApplyHarmonyPalette: (palette: ColorHarmonyPalette) => void;
  onOpenDupes: (product?: MatchedProduct | null) => void;
  onOpenShareCard: () => void;
  onOpenExpertSettings: () => void;
}

const FIX_WORKSPACE_TABS: Array<{ id: FixWorkspaceTab; label: string }> = [
  { id: "fixes", label: "Khắc phục" },
  { id: "products", label: "Mỹ phẩm" },
  { id: "style", label: "Tóc & Đồ" },
  { id: "facemap", label: "Vẽ mặt" },
];

export const ToneHomeView: React.FC<ToneHomeViewProps> = ({
  report,
  isProcessing,
  processingLabel,
  skinSwatchHex,
  faceBox,
  viewportMode,
  showMeshOverlay = false,
  occasion,
  texture,
  topLipstick,
  topBlush,
  topEyeshadow,
  savedIds,
  onToggleSave,
  onInspectProduct,
  onOpenPhotoPicker,
  onTryLipstick,
  onQuickTryOn,
  onApplyHarmonyPalette,
  onOpenDupes,
  onOpenShareCard,
  onOpenExpertSettings,
}) => {
  const quickPicks = [topLipstick, topBlush, topEyeshadow].filter(
    (item): item is MatchedProduct => item !== null
  );

  const [verdictAct, setVerdictAct] = useState<VerdictAct>("roast");
  const [activeSpotIdx, setActiveSpotIdx] = useState<number>(0);
  const [workspaceTab, setWorkspaceTab] = useState<FixWorkspaceTab>("fixes");
  const [styleSubTab, setStyleSubTab] = useState<StyleTabId>("hair");
  const [activeGuideLayers, setActiveGuideLayers] = useState<FaceGuideZoneId[]>([]);
  const [focusedGuideZone, setFocusedGuideZone] = useState<FaceGuideZoneId | null>(null);

  // Measure the live portrait viewport so canvas + spotlight + makeup blueprint lock 1:1
  const portraitFrameRef = useRef<HTMLDivElement | null>(null);
  const [portraitFrameSize, setPortraitFrameSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });

  const reportOutputHash = report?.determinism?.outputHash ?? null;
  useEffect(() => {
    setVerdictAct("roast");
    setActiveSpotIdx(0);
    setWorkspaceTab("fixes");
    setActiveGuideLayers([]);
    setFocusedGuideZone(null);
  }, [reportOutputHash]);

  useEffect(() => {
    const el = portraitFrameRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setPortraitFrameSize((prev) =>
          Math.abs(prev.w - rect.width) < 0.5 && Math.abs(prev.h - rect.height) < 0.5
            ? prev
            : { w: rect.width, h: rect.height }
        );
      }
    };

    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [reportOutputHash, verdictAct, workspaceTab]);

  const harmonyBundle = useMemo(() => {
    if (!report) return null;
    return buildSeasonColorHarmonies(report.season.season, report.blendedTargets);
  }, [report]);

  const activeHarmony: ColorHarmonyPalette | null = useMemo(() => {
    if (!harmonyBundle) return null;
    return (
      harmonyBundle.palettes.find((p) => p.id === occasion) ?? harmonyBundle.palettes[0] ?? null
    );
  }, [harmonyBundle, occasion]);

  const plainGuide = report ? resolvePlainSeasonGuide(report.season) : null;

  const featureAnalysis = useMemo(() => {
    if (!report) return null;
    return analyzeVnFacialFeaturesFromReport(report);
  }, [report]);

  const diagnosis = useMemo(() => {
    if (!report || !featureAnalysis) return null;
    return buildHonestDiagnosis(report, featureAnalysis, texture);
  }, [report, featureAnalysis, texture]);

  const spotlightMap = useMemo(() => {
    if (!report) return null;
    return buildFaceSpotlightMap({
      width: report.width,
      height: report.height,
      neuralLandmarks: report.neuralLandmarks,
      box: faceBox,
      faceShape: report.faceShape.primary,
    });
  }, [report, faceBox]);

  const smartViewport = useMemo(() => {
    if (!report || portraitFrameSize.w <= 0 || portraitFrameSize.h <= 0) return null;
    return computeSmartFaceViewport({
      imgW: report.width,
      imgH: report.height,
      frameW: portraitFrameSize.w,
      frameH: portraitFrameSize.h,
      neuralLandmarks: report.neuralLandmarks,
      box: faceBox,
    });
  }, [report, portraitFrameSize, faceBox]);

  const faceGuideGeometry = useMemo(() => {
    if (!report) return null;
    return buildFaceGuideGeometry({
      width: report.width,
      height: report.height,
      neuralLandmarks: report.neuralLandmarks,
      box: faceBox,
      faceShape: report.faceShape.primary,
      undertone: report.season.undertone,
      blendedTargets: report.blendedTargets,
    });
  }, [report, faceBox]);

  const faceGuideZones = useMemo(() => {
    if (!report || !featureAnalysis) return null;
    return buildFaceGuideZones(report, featureAnalysis);
  }, [report, featureAnalysis]);

  const activeZoneContent = useMemo(() => {
    if (!faceGuideZones || activeGuideLayers.length === 0) return null;
    const focusId =
      focusedGuideZone && activeGuideLayers.includes(focusedGuideZone)
        ? focusedGuideZone
        : activeGuideLayers[activeGuideLayers.length - 1];
    return faceGuideZones[focusId] ?? null;
  }, [faceGuideZones, activeGuideLayers, focusedGuideZone]);

  const totalSpots = diagnosis?.topIssues.length ?? 0;
  const safeSpotIdx = totalSpots > 0 ? Math.min(activeSpotIdx, totalSpots - 1) : 0;
  const activeSpot: DiagnosisIssueCard | null = diagnosis?.topIssues[safeSpotIdx] ?? null;

  const handleSelectSpot = (idx: number) => {
    if (totalSpots === 0) return;
    const bounded = ((idx % totalSpots) + totalSpots) % totalSpots;
    triggerHaptic("selection");
    setActiveSpotIdx(bounded);
  };

  const switchAct = (next: VerdictAct) => {
    if (next === "fix" && verdictAct !== "fix") {
      triggerHaptic("reveal_fix");
    } else if (next !== verdictAct) {
      triggerHaptic("selection");
    } else {
      triggerHaptic("soft");
    }
    setVerdictAct(next);
    if (next === "roast") {
      setActiveGuideLayers([]);
      setFocusedGuideZone(null);
    }
  };

  const handleSelectWorkspaceTab = (next: FixWorkspaceTab) => {
    triggerHaptic("soft");
    setWorkspaceTab(next);
    if (next === "facemap" && activeGuideLayers.length === 0) {
      const initialZone = activeSpot?.guideZone ?? "eyes";
      setActiveGuideLayers([initialZone]);
      setFocusedGuideZone(initialZone);
    }
  };

  const handleToggleLayer = (zone: FaceGuideZoneId) => {
    triggerHaptic("selection");
    setActiveGuideLayers((prev) => {
      const next = toggleFaceGuideLayer(prev, zone);
      if (next.includes(zone)) {
        setFocusedGuideZone(zone);
      } else {
        setFocusedGuideZone(next[next.length - 1] ?? null);
      }
      return next;
    });
  };

  const handleTapIdlePin = (zone: FaceGuideZoneId) => {
    triggerHaptic("selection");
    setWorkspaceTab("facemap");
    setActiveGuideLayers([zone]);
    setFocusedGuideZone(zone);
  };

  const handleFixAction = (action: FixActionTarget) => {
    triggerHaptic("selection");
    if (action.type === "try_makeover") {
      if (activeHarmony) {
        onApplyHarmonyPalette(activeHarmony);
      } else {
        onTryLipstick(topLipstick);
      }
      return;
    }
    if (action.type === "open_face_map") {
      setWorkspaceTab("facemap");
      setActiveGuideLayers([action.faceZone]);
      setFocusedGuideZone(action.faceZone);
      return;
    }
    if (action.type === "open_style_tab") {
      setWorkspaceTab("style");
      setStyleSubTab(action.styleTab);
      return;
    }
    setWorkspaceTab("products");
  };

  if (isProcessing || !report || !plainGuide || !diagnosis || !activeSpot) {
    return (
      <div className="max-w-5xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5">
          <PortraitSkeleton statusMessage={processingLabel} />
        </div>
        <div className="lg:col-span-7">
          <ResultsSkeleton />
        </div>
      </div>
    );
  }

  const shapeVi = SHAPE_VI_LABELS[report.faceShape.primary];
  const vnSkinLabel = describeVnSkinToneLabel(
    report.skinMetrics.ITA_category,
    report.season.undertone
  );

  // On mobile, show the full face pane for Nhận xét & Vẽ mặt; compact header inside same card for lists
  const showFullMobilePortrait =
    verdictAct === "roast" || workspaceTab === "facemap";
  const showSpotlightOverlay = verdictAct === "roast" && Boolean(spotlightMap);
  const fixBlueprintLayers: FaceGuideZoneId[] =
    verdictAct === "fix"
      ? workspaceTab === "facemap"
        ? activeGuideLayers
        : workspaceTab === "fixes"
          ? [activeSpot.guideZone]
          : []
      : [];

  const renderPairedFixRow = (item: DiagnosisIssueCard, idx: number) => {
    const isFocused = idx === safeSpotIdx;
    return (
      <div
        key={`fix-${item.id}`}
        data-testid={`diagnosis-fix-${item.rank}`}
        onClick={() => handleSelectSpot(idx)}
        className={`rounded-xl px-2.5 py-2 transition-colors cursor-pointer border ${
          isFocused
            ? "bg-[#FAF7F2] border-[#D7CEC0]"
            : "bg-white border-transparent hover:bg-[#FAF7F2]/70"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <span
              className={`w-5 h-5 rounded-full text-[11px] font-bold tabular-nums flex items-center justify-center shrink-0 ${
                isFocused
                  ? "bg-[#1F1B18] text-white"
                  : "bg-[#EFE9DF] text-[#746A61]"
              }`}
            >
              {idx + 1}
            </span>
            <h3 className="text-xs sm:text-sm font-semibold text-[#1F1B18] leading-snug truncate">
              {item.fixTitleVi}
            </h3>
          </div>

          <button
            type="button"
            data-testid={`fix-action-btn-${item.rank}`}
            onClick={(e) => {
              e.stopPropagation();
              handleFixAction(item.fixAction);
            }}
            className="text-[11px] font-semibold text-[#A64B3E] hover:text-[#8D3D32] inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{item.fixAction.labelVi}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <p className="text-[11px] sm:text-xs text-[#5C534B] leading-snug line-clamp-1 mt-0.5 pl-7">
          {item.howToFixVi}
        </p>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto w-full h-full min-h-0 flex flex-col gap-2">
      {/* Slim Top Mode Bar (36px) */}
      <div className="shrink-0 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Chuyển giữa nhận xét và cách khắc phục"
          className="inline-grid grid-cols-2 gap-1 p-0.5 bg-[#F3EEE6] border border-[#E6DFD3] rounded-full flex-1 sm:flex-none sm:min-w-[230px]"
        >
          <button
            type="button"
            role="tab"
            data-testid="verdict-act-roast"
            aria-selected={verdictAct === "roast"}
            onClick={() => switchAct("roast")}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              verdictAct === "roast"
                ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                : "text-[#746A61] hover:text-[#1F1B18]"
            }`}
          >
            Nhận xét
          </button>
          <button
            type="button"
            role="tab"
            data-testid="verdict-act-fix"
            aria-selected={verdictAct === "fix"}
            onClick={() => switchAct("fix")}
            className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              verdictAct === "fix"
                ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                : "text-[#746A61] hover:text-[#1F1B18]"
            }`}
          >
            Khắc phục
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline text-xs font-semibold text-[#1F1B18]">
            Nhóm {plainGuide.shortTag}
          </span>
          <button
            type="button"
            data-testid="open-expert-settings-from-verdict"
            onClick={() => {
              triggerHaptic("soft");
              onOpenExpertSettings();
            }}
            aria-label="Cài đặt chuyên gia"
            title="Cài đặt chuyên gia"
            className="min-h-[32px] px-2.5 rounded-full border border-[#E6DFD3] bg-white hover:border-[#1F1B18] text-[#746A61] hover:text-[#1F1B18] inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Chuyên gia</span>
          </button>
        </div>
      </div>

      {/* ONE SEAMLESS ZERO-SCROLL FRAME (Portrait + Editorial Callout unified with zero double-card seams) */}
      <div className="flex-1 min-h-0 bg-white border border-[#E6DFD3] rounded-3xl overflow-hidden flex flex-col lg:grid lg:grid-cols-12">
        {/* Portrait Pane: flex-1 min-h-0 absorbs exact remaining viewport height so page NEVER scrolls */}
        <div
          className={`${
            showFullMobilePortrait ? "flex-1 min-h-[165px]" : "hidden lg:flex lg:flex-col"
          } lg:col-span-5 lg:h-full relative bg-[#F3EEE6] overflow-hidden`}
        >
          <div ref={portraitFrameRef} className="relative w-full h-full">
            <PortraitCanvas
              report={report}
              box={faceBox}
              mode={viewportMode}
              showOverlay={showMeshOverlay}
              fit="cover"
              viewportTransform={smartViewport}
              containerClassName="h-full w-full"
            />

            {/* Act 1: Unobstructed Crimson Contour Highlight on the Exact Neural-Landmark Region */}
            {showSpotlightOverlay && spotlightMap && (
              <FaceSpotlightOverlay
                spotlightMap={spotlightMap}
                issues={diagnosis.topIssues}
                activeIndex={safeSpotIdx}
                viewportTransform={smartViewport}
                onSelectSpot={handleSelectSpot}
              />
            )}

            {/* Act 2: Anatomical Makeup Blueprint aligned 1:1 to Smart Face Viewport */}
            {verdictAct === "fix" &&
              faceGuideGeometry &&
              faceGuideZones &&
              (fixBlueprintLayers.length > 0 || workspaceTab === "facemap") && (
                <InteractiveFaceGuideOverlay
                  geometry={faceGuideGeometry}
                  zones={faceGuideZones}
                  activeLayers={fixBlueprintLayers}
                  intensity="crisp"
                  showPins={false}
                  viewportTransform={smartViewport}
                  onTapPin={handleTapIdlePin}
                />
              )}

            {/* Seamless bottom melt into white panel on mobile (no harsh card divider) */}
            <div
              aria-hidden="true"
              className="lg:hidden pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-white via-white/35 to-transparent z-20"
            />

            {/* Unobtrusive Photo Controls tucked cleanly into corner away from face */}
            <button
              type="button"
              onClick={onOpenPhotoPicker}
              className="absolute top-2.5 right-2.5 z-20 min-h-[30px] px-2.5 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-sm text-white text-[11px] font-medium transition-colors cursor-pointer"
            >
              Đổi ảnh
            </button>

            <div className="hidden lg:flex absolute bottom-3 left-3 z-20 items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-sm text-white/95 text-[11px]">
              <span
                className="w-2.5 h-2.5 rounded-full ring-1 ring-white/50 shrink-0"
                style={{ backgroundColor: skinSwatchHex }}
                aria-hidden="true"
              />
              <span>
                {vnSkinLabel} · {shapeVi}
              </span>
            </div>
          </div>
        </div>

        {/* Mobile Slim Portrait Header ONLY when viewing product/style/fix lists in Act 2 */}
        {!showFullMobilePortrait && (
          <div className="lg:hidden shrink-0 px-3.5 py-2 border-b border-[#EFE9DF] bg-[#FAF7F2]/60 flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#F3EEE6] shrink-0">
              <PortraitCanvas
                report={report}
                box={faceBox}
                mode={viewportMode}
                showOverlay={showMeshOverlay}
                fit="cover"
                containerClassName="h-full w-full"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#1F1B18] truncate">
                Nhóm {plainGuide.shortTag}
              </div>
              <div className="text-[11px] text-[#746A61] truncate">
                {vnSkinLabel} · {shapeVi}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenPhotoPicker}
              className="min-h-[30px] px-2.5 rounded-full border border-[#E6DFD3] bg-white text-[11px] font-medium text-[#1F1B18] shrink-0 cursor-pointer"
            >
              Đổi ảnh
            </button>
          </div>
        )}

        {/* Editorial Content Panel (Right on desktop, seamlessly integrated below portrait on mobile) */}
        <div
          className={`${
            showFullMobilePortrait ? "shrink-0" : "flex-1 min-h-0"
          } lg:col-span-7 lg:h-full bg-white px-3.5 pt-2 pb-3 sm:p-6 flex flex-col justify-between gap-2.5 sm:gap-4`}
        >
          {/* ACT 1: SPOT-BY-SPOT EDITORIAL CALLOUT */}
          {verdictAct === "roast" && (
            <section
              data-testid="verdict-roast-view"
              aria-label="Nhận xét từng vùng trên khuôn mặt"
              className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 sm:gap-5 animate-view-enter"
            >
              {/* Clean 3-Column Spot Switcher (Zero Clipping, Zero Overlap) */}
              <div
                role="tablist"
                aria-label="Chọn vùng khuôn mặt để xem nhận xét"
                className="grid grid-cols-3 gap-1 p-1 bg-[#F3EEE6] rounded-xl shrink-0"
              >
                {diagnosis.topIssues.map((spot, idx) => {
                  const active = idx === safeSpotIdx;
                  return (
                    <button
                      key={spot.id}
                      type="button"
                      role="tab"
                      data-testid={`diagnosis-issue-${spot.rank}`}
                      aria-selected={active}
                      onClick={() => handleSelectSpot(idx)}
                      className={`min-h-[32px] px-2 py-1 rounded-lg text-xs font-medium truncate transition-colors cursor-pointer ${
                        active
                          ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                          : "text-[#746A61] hover:text-[#1F1B18]"
                      }`}
                    >
                      {spot.spotLabelVi}
                    </button>
                  );
                })}
              </div>

              {/* Bold Editorial Callout with Crisp Vietnamese Diacritic Spacing */}
              <div
                key={activeSpot.id}
                data-testid="active-spot-callout"
                className="my-auto space-y-2 sm:space-y-3 animate-view-enter"
              >
                <div className="text-[11px] sm:text-xs text-[#746A61] truncate">
                  {activeSpot.detectedCueVi}
                </div>

                <h1 className="font-display text-[21px] sm:text-[32px] tracking-tight text-[#1F1B18] text-balance">
                  <span className="block font-semibold leading-[1.18]">
                    {activeSpot.calloutLeadVi}
                  </span>
                  <span className="inline-block mt-1 px-2.5 sm:px-3 py-0.5 sm:py-1 bg-[#DC2626] text-white font-bold leading-[1.24]">
                    {activeSpot.calloutHighlightVi}
                  </span>
                </h1>

                <p className="text-xs sm:text-sm text-[#4A423C] leading-snug sm:leading-relaxed max-w-lg line-clamp-2">
                  {activeSpot.whyItHurtsVi}
                </p>

                {activeSpot.avoidSwatches.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                    <span className="text-[11px] font-medium text-[#746A61]">Tránh:</span>
                    {activeSpot.avoidSwatches.slice(0, 3).map((sw) => (
                      <span
                        key={sw.name}
                        className="inline-flex items-center gap-1 text-[11px] sm:text-xs text-[#4A423C]"
                      >
                        <span
                          className="relative w-3 h-3 rounded-full ring-1 ring-black/15 overflow-hidden shrink-0"
                          style={{ backgroundColor: sw.hex }}
                          aria-hidden="true"
                        >
                          {sw.crossedOut && (
                            <span className="absolute inset-0 flex items-center justify-center">
                              <span className="w-[140%] h-[1.5px] bg-white/95 rotate-45" />
                            </span>
                          )}
                        </span>
                        <span>{sw.name}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Seamless Bottom Controls */}
              <div className="pt-2 border-t border-[#EFE9DF] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="spot-prev-btn"
                    onClick={() => handleSelectSpot(safeSpotIdx - 1)}
                    aria-label="Vùng trước"
                    className="w-9 h-9 rounded-full border border-[#D7CEC0] bg-white hover:border-[#1F1B18] text-[#1F1B18] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="spot-next-btn"
                    onClick={() => handleSelectSpot(safeSpotIdx + 1)}
                    aria-label="Vùng tiếp theo"
                    className="w-9 h-9 rounded-full border border-[#D7CEC0] bg-white hover:border-[#1F1B18] text-[#1F1B18] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="unlock-fixes-cta"
                  onClick={() => switchAct("fix")}
                  className="flex-1 min-h-[40px] sm:min-h-[44px] px-4 sm:px-5 py-2 rounded-full bg-[#1F1B18] hover:bg-[#332C27] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Xem cách khắc phục</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </section>
          )}

          {/* ACT 2: SINGLE TABBED WORKSPACE + PINNED 3-ACTION BAR */}
          {verdictAct === "fix" && (
            <section
              data-testid="verdict-fix-view"
              aria-label="Cách khắc phục và hành động chính"
              className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 sm:gap-3.5 animate-view-enter"
            >
              <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
                {/* Unified 4-Tab Bar */}
                <div
                  role="tablist"
                  aria-label="Chọn mục xem cách khắc phục"
                  className="grid grid-cols-4 gap-1 p-1 bg-[#F3EEE6] rounded-xl shrink-0"
                >
                  {FIX_WORKSPACE_TABS.map((tab) => {
                    const active = workspaceTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        data-testid={`upgrade-tab-${tab.id}`}
                        aria-selected={active}
                        onClick={() => handleSelectWorkspaceTab(tab.id)}
                        className={`min-h-[32px] px-1 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                            : "text-[#746A61] hover:text-[#1F1B18]"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* TAB 1: Paired Fixes (Synced with Portrait Blueprint) + 3-Swatch Strip */}
                {workspaceTab === "fixes" && (
                  <div className="space-y-2 animate-view-enter">
                    {activeHarmony && (
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        {(
                          [
                            {
                              role: "Son",
                              label: activeHarmony.lipstick.shadeLabel,
                              hex: activeHarmony.lipstick.hex,
                            },
                            {
                              role: "Má",
                              label: activeHarmony.blush.shadeLabel,
                              hex: activeHarmony.blush.hex,
                            },
                            {
                              role: "Mắt",
                              label: activeHarmony.eyeshadow.shadeLabel,
                              hex: activeHarmony.eyeshadow.hex,
                            },
                          ] as const
                        ).map((sw) => (
                          <div
                            key={sw.role}
                            className="flex items-center gap-1.5 sm:gap-2 p-1.5 sm:p-2 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] min-w-0"
                          >
                            <span
                              className="w-6 h-6 sm:w-7 sm:h-7 rounded-full ring-1 ring-black/10 shrink-0"
                              style={{ backgroundColor: sw.hex }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="text-[10px] text-[#746A61] leading-none">
                                {sw.role}
                              </div>
                              <div className="text-[11px] font-semibold text-[#1F1B18] truncate mt-0.5">
                                {sw.label}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1">
                      {diagnosis.topIssues.map((item, idx) => renderPairedFixRow(item, idx))}
                    </div>
                  </div>
                )}

                {/* TAB 2: Compact Top 3 Products */}
                {workspaceTab === "products" && (
                  <div data-testid="upgrade-panel-products" className="space-y-1.5 sm:space-y-2 animate-view-enter">
                    {quickPicks.map((item) => {
                      const isSaved = savedIds.has(item.id);
                      const typeVi = PRODUCT_TYPE_VI_LABELS[item.productType] ?? item.productType;
                      const priceInfo = estimateProductPriceVn(item.brand, item.productType);
                      const canTry = canQuickTryOnProduct(item.productType);

                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl border border-[#E6DFD3] bg-[#FAF7F2] px-3 py-2 flex items-center gap-2.5"
                        >
                          <span
                            className="w-8 h-8 rounded-full ring-1 ring-black/10 shrink-0"
                            style={{ backgroundColor: item.renderedHex ?? item.hex }}
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            onClick={() => onInspectProduct(item)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="text-[10px] text-[#746A61] truncate">
                              {typeVi} · {item.brand} · {priceInfo.priceRangeLabel}
                            </div>
                            <div className="text-xs sm:text-[13px] font-semibold text-[#1F1B18] truncate">
                              {item.name} — {item.shade}
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {canTry && (
                              <button
                                type="button"
                                onClick={() =>
                                  onQuickTryOn ? onQuickTryOn(item) : onTryLipstick(item)
                                }
                                className="min-h-[30px] px-2.5 rounded-full bg-[#A64B3E] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Thử
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenDupes(item)}
                              className="min-h-[30px] px-2.5 rounded-full border border-[#D7CEC0] bg-white text-[11px] font-semibold text-[#1F1B18] cursor-pointer"
                            >
                              Dupe
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleSave(item.id)}
                              aria-label={isSaved ? "Bỏ lưu" : "Lưu"}
                              className="w-7 h-7 rounded-full hover:bg-white flex items-center justify-center cursor-pointer"
                            >
                              <Heart
                                className={`w-3.5 h-3.5 ${
                                  isSaved ? "fill-[#A64B3E] text-[#A64B3E]" : "text-[#746A61]"
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* TAB 3: Compact Hair / Outfit / Jewelry Swatch Deck */}
                {workspaceTab === "style" && (
                  <div data-testid="upgrade-panel-style" className="animate-view-enter">
                    <PersonalStyleGuideCard
                      season={report.season.season}
                      controlledTab={styleSubTab}
                      onControlledTabChange={setStyleSubTab}
                      embedded
                    />
                  </div>
                )}

                {/* TAB 4: Instant Interactive Face Map Overlay + Zone Tip */}
                {workspaceTab === "facemap" && faceGuideZones && faceGuideGeometry && (
                  <div data-testid="upgrade-panel-facemap" className="space-y-2 animate-view-enter">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {FACE_GUIDE_ZONE_ORDER.map((zoneId) => {
                        const zone = faceGuideZones[zoneId];
                        const isActive = activeGuideLayers.includes(zoneId);
                        return (
                          <button
                            key={zoneId}
                            type="button"
                            onClick={() => handleToggleLayer(zoneId)}
                            className={`min-h-[30px] px-2.5 rounded-full text-[11px] sm:text-xs font-medium transition-colors cursor-pointer ${
                              isActive
                                ? "bg-[#1F1B18] text-white"
                                : "bg-[#FAF7F2] text-[#1F1B18] border border-[#E6DFD3] hover:border-[#1F1B18]"
                            }`}
                          >
                            {zone.shortLabel}
                          </button>
                        );
                      })}
                      {activeGuideLayers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveGuideLayers([]);
                            setFocusedGuideZone(null);
                          }}
                          className="min-h-[30px] px-2 text-xs text-[#746A61] hover:text-[#1F1B18] inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Tắt</span>
                        </button>
                      )}
                    </div>

                    {activeZoneContent ? (
                      <div className="p-2.5 sm:p-3 rounded-2xl bg-[#FAF7F2] border border-[#E6DFD3] space-y-0.5">
                        <div className="text-xs sm:text-sm font-semibold text-[#1F1B18]">
                          {activeZoneContent.titleVi}
                        </div>
                        <p className="text-[11px] sm:text-xs text-[#5C534B] leading-snug line-clamp-2">
                          {activeZoneContent.howToVi}
                        </p>
                      </div>
                    ) : (
                      <div className="p-2.5 sm:p-3 rounded-2xl bg-[#FAF7F2] border border-[#E6DFD3] text-xs text-[#746A61]">
                        Chạm một vùng ở trên để xem hướng dẫn vẽ trực tiếp lên mặt.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Pinned 3-Action Primary Bar: Thử đồ · Tìm dupe · Chia sẻ */}
              <div
                data-testid="primary-actions-bar"
                className="pt-2 border-t border-[#EFE9DF] grid grid-cols-3 gap-2 shrink-0"
              >
                <button
                  type="button"
                  data-testid="try-full-palette-btn"
                  onClick={() => {
                    triggerHaptic("selection");
                    if (activeHarmony) {
                      onApplyHarmonyPalette(activeHarmony);
                    } else {
                      onTryLipstick(topLipstick);
                    }
                  }}
                  className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 py-2 rounded-full bg-[#A64B3E] hover:bg-[#8D3D32] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Thử đồ</span>
                </button>

                <button
                  type="button"
                  data-testid="primary-find-dupe-btn"
                  onClick={() => {
                    triggerHaptic("selection");
                    onOpenDupes(topLipstick);
                  }}
                  className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 py-2 rounded-full border border-[#D7CEC0] bg-white hover:border-[#1F1B18] text-[#1F1B18] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[#A64B3E] shrink-0" />
                  <span>Tìm dupe</span>
                </button>

                <button
                  type="button"
                  data-testid="fix-open-share-btn"
                  onClick={() => {
                    triggerHaptic("selection");
                    onOpenShareCard();
                  }}
                  className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 py-2 rounded-full border border-[#D7CEC0] bg-white hover:border-[#1F1B18] text-[#1F1B18] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#A64B3E] shrink-0" />
                  <span>Chia sẻ</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
