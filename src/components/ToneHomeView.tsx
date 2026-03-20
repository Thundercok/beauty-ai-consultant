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
import {
  FaceScanStage,
  type FaceScanPhase,
  type PreviewPortraitBuffer,
} from "./FaceScanStage";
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
  previewImage?: PreviewPortraitBuffer | null;
  pendingPreviewSrc?: string | null;
  isProcessing: boolean;
  scanPhase?: FaceScanPhase | null;
  scanStartedAtMs?: number | null;
  onSkipScan?: () => void;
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
  onTryHairstyle?: (colorHex?: string) => void;
  onQuickTryOn?: (product: MatchedProduct) => void;
  onApplyHarmonyPalette: (palette: ColorHarmonyPalette) => void;
  onOpenDupes: (product?: MatchedProduct | null) => void;
  onOpenShareCard: () => void;
  onOpenExpertSettings: () => void;
}

const FIX_WORKSPACE_TABS: Array<{ id: FixWorkspaceTab; label: string }> = [
  { id: "fixes", label: "Cách sửa" },
  { id: "products", label: "Mỹ phẩm" },
  { id: "style", label: "Tóc & Đồ" },
  { id: "facemap", label: "Vẽ mặt" },
];

export const ToneHomeView: React.FC<ToneHomeViewProps> = ({
  report,
  previewImage = null,
  pendingPreviewSrc = null,
  isProcessing,
  scanPhase = null,
  scanStartedAtMs = null,
  onSkipScan,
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
  onTryHairstyle,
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
  }, [reportOutputHash, verdictAct, workspaceTab, scanPhase]);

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
      foreheadHairline: report.foreheadHairline ?? null,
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
      foreheadHairline: report.foreheadHairline ?? null,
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

  // Real-time Portrait Pipeline Monitor (zero fake timers)
  if (isProcessing || scanPhase !== null || !report || !plainGuide || !diagnosis || !activeSpot) {
    return (
      <FaceScanStage
        previewImage={previewImage}
        pendingPreviewSrc={pendingPreviewSrc}
        faceBox={faceBox}
        report={report}
        phase={scanPhase ?? (report ? "analyzing" : "landmarks")}
        statusLabel={processingLabel}
        startedAtMs={scanStartedAtMs}
        onSkip={() => onSkipScan?.()}
      />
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
        className={`px-3 py-2 transition-colors cursor-pointer border ${
          isFocused
            ? "bg-[#F7F6F2] border-[#0D0D0D]"
            : "bg-white border-[#0D0D0D]/15 hover:border-[#0D0D0D]/60"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                isFocused ? "text-[#C81D2E]" : "text-[#7A7872]"
              }`}
            >
              0{idx + 1}
            </span>
            <h3 className="text-xs sm:text-sm font-semibold text-[#0D0D0D] leading-snug truncate">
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
            className="text-[11px] font-semibold text-[#C81D2E] hover:text-[#0D0D0D] inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{item.fixAction.labelVi}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <p className="text-[11px] sm:text-xs text-[#52524E] leading-snug line-clamp-1 mt-1 pl-6">
          {item.howToFixVi}
        </p>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto w-full h-full min-h-0 flex flex-col gap-2">
      {/* Slim Top Mode Strip — Flat Editorial Ink Rules */}
      <div className="shrink-0 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Chuyển giữa nhận xét và cách sửa"
          className="inline-grid grid-cols-2 border border-[#0D0D0D] bg-white flex-1 sm:flex-none sm:min-w-[224px]"
        >
          <button
            type="button"
            role="tab"
            data-testid="verdict-act-roast"
            aria-selected={verdictAct === "roast"}
            onClick={() => switchAct("roast")}
            className={`min-h-[34px] px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              verdictAct === "roast"
                ? "bg-[#0D0D0D] text-white"
                : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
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
            className={`min-h-[34px] px-3 py-1 border-l border-[#0D0D0D] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              verdictAct === "fix"
                ? "bg-[#0D0D0D] text-white"
                : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
            }`}
          >
            Cách sửa
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden sm:inline font-mono text-[11px] font-medium text-[#52524E] tracking-wide">
            {plainGuide.shortTag} · {shapeVi}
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
            className="min-h-[34px] px-2.5 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] text-[#0D0D0D] hover:text-white inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Chuyên gia</span>
          </button>
        </div>
      </div>

      {/* ONE SEAMLESS EDITORIAL FRAME — Clean 1px Ink Rule, Zero Clipping */}
      <div className="flex-1 min-h-0 bg-white border border-[#0D0D0D] overflow-hidden flex flex-col lg:grid lg:grid-cols-12">
        {/* Portrait Pane: flexible height on mobile so bottom CTA bar never clips */}
        <div
          className={`${
            showFullMobilePortrait
              ? "flex-1 min-h-[126px] max-h-[38dvh] lg:max-h-none border-b lg:border-b-0"
              : "hidden lg:flex lg:flex-col"
          } lg:col-span-5 lg:h-full lg:border-r border-[#0D0D0D] relative bg-[#141413] overflow-hidden`}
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

            {/* Act 1: Restrained Hairline Contour & Quiet Index Pins */}
            {spotlightMap && (
              <FaceSpotlightOverlay
                spotlightMap={spotlightMap}
                issues={diagnosis.topIssues}
                activeIndex={safeSpotIdx}
                visible={showSpotlightOverlay}
                viewportTransform={smartViewport}
                onSelectSpot={handleSelectSpot}
              />
            )}

            {/* Act 2: Anatomical Makeup Blueprint aligned 1:1 to Smart Face Viewport */}
            {faceGuideGeometry && faceGuideZones && (
              <div
                className={`absolute inset-0 transition-opacity duration-200 ${
                  verdictAct === "fix" &&
                  (fixBlueprintLayers.length > 0 || workspaceTab === "facemap")
                    ? "opacity-100"
                    : "opacity-0 pointer-events-none"
                }`}
                aria-hidden={
                  !(
                    verdictAct === "fix" &&
                    (fixBlueprintLayers.length > 0 || workspaceTab === "facemap")
                  )
                }
              >
                <InteractiveFaceGuideOverlay
                  geometry={faceGuideGeometry}
                  zones={faceGuideZones}
                  activeLayers={
                    verdictAct === "fix" &&
                    (fixBlueprintLayers.length > 0 || workspaceTab === "facemap")
                      ? fixBlueprintLayers
                      : []
                  }
                  intensity="crisp"
                  showPins={false}
                  viewportTransform={smartViewport}
                  onTapPin={handleTapIdlePin}
                />
              </div>
            )}

            {/* Quiet Photo Switcher tucked cleanly into top-right corner */}
            <button
              type="button"
              onClick={onOpenPhotoPicker}
              className="absolute top-2.5 right-2.5 z-20 min-h-[28px] px-2.5 bg-[#0D0D0D]/80 hover:bg-[#0D0D0D] border border-white/60 text-white font-mono text-[10px] font-medium tracking-wide transition-colors cursor-pointer"
            >
              Đổi ảnh
            </button>

            <div className="hidden lg:flex group absolute bottom-2.5 left-2.5 z-20 items-center gap-1.5 px-2 py-1 bg-[#0D0D0D]/82 border border-white/30 text-white font-mono text-[10px] font-medium tracking-wide">
              <span
                className="w-2.5 h-2.5 border border-white/70 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-125 hover:scale-125 motion-reduce:transition-none"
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
          <div className="lg:hidden shrink-0 px-3.5 py-2 border-b border-[#0D0D0D]/15 bg-[#FAF9F6] flex items-center gap-2.5">
            <div className="w-10 h-10 border border-[#0D0D0D]/30 overflow-hidden bg-[#ECEAE4] shrink-0">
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
              <div className="text-xs font-semibold text-[#0D0D0D] truncate">
                {plainGuide.shortTag}
              </div>
              <div className="text-[11px] text-[#52524E] truncate">
                {vnSkinLabel} · {shapeVi}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenPhotoPicker}
              className="min-h-[30px] px-2.5 border border-[#0D0D0D]/35 hover:border-[#0D0D0D] bg-white font-mono text-[10px] font-semibold text-[#0D0D0D] shrink-0 cursor-pointer"
            >
              Đổi ảnh
            </button>
          </div>
        )}

        {/* Editorial Content Panel (Right on desktop, unclipped shrink-0 on mobile) */}
        <div
          className={`${
            showFullMobilePortrait ? "shrink-0" : "flex-1 min-h-0"
          } lg:col-span-7 lg:h-full bg-white px-3.5 py-2.5 sm:p-6 flex flex-col justify-between gap-2 sm:gap-4`}
        >
          {/* ACT 1: SPOT-BY-SPOT EDITORIAL VERDICT */}
          {verdictAct === "roast" && (
            <section
              data-testid="verdict-roast-view"
              aria-label="Nhận xét từng vùng trên khuôn mặt"
              className="flex-1 min-h-0 flex flex-col justify-between gap-2 sm:gap-5 animate-view-enter"
            >
              {/* Clean 3-Column Spot Switcher */}
              <div
                role="tablist"
                aria-label="Chọn vùng khuôn mặt để xem nhận xét"
                className="grid grid-cols-3 border border-[#0D0D0D]/25 bg-white divide-x divide-[#0D0D0D]/20 shrink-0"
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
                      className={`min-h-[32px] sm:min-h-[34px] px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs font-semibold truncate transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] text-white"
                          : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
                      }`}
                    >
                      <span
                        className={`font-mono text-[10px] mr-1 tabular-nums ${
                          active ? "text-[#E11D2E]" : "text-[#8A8882]"
                        }`}
                      >
                        0{idx + 1}
                      </span>
                      {spot.spotLabelVi}
                    </button>
                  );
                })}
              </div>

              {/* Clean Editorial Serif Verdict — Italic Crimson Accent, Unclipped Mobile Fit */}
              <div
                key={activeSpot.id}
                data-testid="active-spot-callout"
                className="my-auto space-y-1 sm:space-y-3 animate-view-enter"
              >
                <div className="text-[11px] sm:text-xs font-medium text-[#6B6A65] truncate">
                  {activeSpot.detectedCueVi}
                </div>

                <h1 className="font-display text-[20px] sm:text-[34px] tracking-[-0.02em] text-[#0D0D0D] leading-[1.15] text-balance">
                  <span className="block font-bold">
                    {activeSpot.calloutLeadVi}
                  </span>
                  <span className="inline-block mt-0.5 italic font-semibold text-[#C81D2E] border-b border-[#E11D2E]/35 pb-0.5">
                    {activeSpot.calloutHighlightVi}
                  </span>
                </h1>

                <p className="text-xs sm:text-sm text-[#3F3E3B] leading-snug sm:leading-relaxed max-w-lg line-clamp-2">
                  {activeSpot.whyItHurtsVi}
                </p>

                {activeSpot.avoidSwatches.length > 0 && (
                  <div className="flex flex-nowrap sm:flex-wrap items-center gap-x-2.5 gap-y-1 py-1 overflow-x-auto no-scrollbar">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-[#C81D2E] shrink-0">
                      NÉ:
                    </span>
                    {activeSpot.avoidSwatches.slice(0, 3).map((sw) => (
                      <span
                        key={sw.name}
                        className="group inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-[#0D0D0D] whitespace-nowrap shrink-0"
                      >
                        <span
                          data-testid="tone-swatch"
                          className="relative w-3.5 h-3.5 border border-[#0D0D0D]/55 overflow-hidden shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-125 hover:scale-125 motion-reduce:transition-none"
                          style={{ backgroundColor: sw.hex }}
                          aria-hidden="true"
                        >
                          {sw.crossedOut && (
                            <span className="absolute inset-0 flex items-center justify-center">
                              <span className="w-[150%] h-[1.2px] bg-white rotate-45" />
                            </span>
                          )}
                        </span>
                        <span>{sw.name}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Clean Flat Editorial Action Bar */}
              <div className="pt-2 border-t border-[#0D0D0D]/15 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="spot-prev-btn"
                    onClick={() => handleSelectSpot(safeSpotIdx - 1)}
                    aria-label="Vùng trước"
                    className="w-9 h-9 sm:w-10 sm:h-10 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="spot-next-btn"
                    onClick={() => handleSelectSpot(safeSpotIdx + 1)}
                    aria-label="Vùng tiếp theo"
                    className="w-9 h-9 sm:w-10 sm:h-10 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="unlock-fixes-cta"
                  onClick={() => switchAct("fix")}
                  className="flex-1 min-h-[38px] sm:min-h-[42px] px-4 sm:px-5 py-2 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Xem cách sửa</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </section>
          )}

          {/* ACT 2: SINGLE TABBED WORKSPACE + PINNED 3-ACTION BAR */}
          {verdictAct === "fix" && (
            <section
              data-testid="verdict-fix-view"
              aria-label="Cách sửa và hành động chính"
              className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 sm:gap-3.5 animate-view-enter"
            >
              <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-y-auto no-scrollbar">
                {/* Flat 4-Tab Bar */}
                <div
                  role="tablist"
                  aria-label="Chọn mục xem cách sửa"
                  className="grid grid-cols-4 border border-[#0D0D0D]/25 divide-x divide-[#0D0D0D]/20 shrink-0"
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
                        className={`min-h-[34px] px-1 sm:px-2.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "bg-[#0D0D0D] text-white"
                            : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* TAB 1: Paired Fixes (Synced with Portrait Blueprint) + 3-Swatch Proof Strip */}
                {workspaceTab === "fixes" && (
                  <div className="space-y-2 animate-view-enter">
                    {activeHarmony && (
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        {(
                          [
                            {
                              role: "SON",
                              label: activeHarmony.lipstick.shadeLabel,
                              hex: activeHarmony.lipstick.hex,
                            },
                            {
                              role: "MÁ",
                              label: activeHarmony.blush.shadeLabel,
                              hex: activeHarmony.blush.hex,
                            },
                            {
                              role: "MẮT",
                              label: activeHarmony.eyeshadow.shadeLabel,
                              hex: activeHarmony.eyeshadow.hex,
                            },
                          ] as const
                        ).map((sw) => (
                          <div
                            key={sw.role}
                            className="group flex items-center gap-1.5 sm:gap-2 p-1.5 sm:p-2 border border-[#0D0D0D]/15 hover:border-[#0D0D0D]/45 bg-[#FAF9F6] transition-colors min-w-0"
                          >
                            <span
                              data-testid={`harmony-swatch-${sw.role}`}
                              className="w-6 h-6 sm:w-7 sm:h-7 border border-[#0D0D0D]/25 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-115 hover:scale-115 motion-reduce:transition-none"
                              style={{ backgroundColor: sw.hex }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="font-mono text-[9px] font-semibold text-[#6B6A65] leading-none">
                                {sw.role}
                              </div>
                              <div className="text-[11px] font-semibold text-[#0D0D0D] truncate mt-0.5">
                                {sw.label}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {diagnosis.topIssues.map((item, idx) => renderPairedFixRow(item, idx))}
                    </div>
                  </div>
                )}

                {/* TAB 2: Compact Top 3 Products */}
                {workspaceTab === "products" && (
                  <div data-testid="upgrade-panel-products" className="space-y-2 animate-view-enter">
                    {quickPicks.map((item) => {
                      const isSaved = savedIds.has(item.id);
                      const typeVi = PRODUCT_TYPE_VI_LABELS[item.productType] ?? item.productType;
                      const priceInfo = estimateProductPriceVn(item.brand, item.productType);
                      const canTry = canQuickTryOnProduct(item.productType);

                      return (
                        <div
                          key={item.id}
                          className="border border-[#0D0D0D]/20 hover:border-[#0D0D0D]/45 bg-[#FAF9F6] px-3 py-2 flex items-center gap-2.5 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onInspectProduct(item)}
                            className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer group focus:outline-none"
                          >
                            <span
                              data-testid={`product-pick-swatch-${item.id}`}
                              className="w-8 h-8 border border-[#0D0D0D]/25 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-110 group-focus-visible:scale-110 hover:scale-110 motion-reduce:transition-none"
                              style={{ backgroundColor: item.renderedHex ?? item.hex }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-mono text-[10px] text-[#52524E] truncate">
                                {typeVi} · {item.brand} · {priceInfo.priceRangeLabel}
                              </div>
                              <div className="text-xs sm:text-[13px] font-semibold text-[#0D0D0D] truncate">
                                {item.name} — {item.shade}
                              </div>
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {canTry && (
                              <button
                                type="button"
                                onClick={() =>
                                  onQuickTryOn ? onQuickTryOn(item) : onTryLipstick(item)
                                }
                                className="min-h-[30px] px-2.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-[11px] font-semibold transition-colors cursor-pointer"
                              >
                                Thử
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenDupes(item)}
                              className="min-h-[30px] px-2.5 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[11px] font-semibold text-[#0D0D0D] transition-colors cursor-pointer"
                            >
                              Dupe
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleSave(item.id)}
                              aria-label={isSaved ? "Bỏ lưu" : "Lưu"}
                              className="w-7 h-7 border border-transparent hover:border-[#0D0D0D]/30 hover:bg-white flex items-center justify-center cursor-pointer"
                            >
                              <Heart
                                className={`w-3.5 h-3.5 ${
                                  isSaved ? "fill-[#E11D2E] text-[#E11D2E]" : "text-[#52524E]"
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
                      onTryHairstyle={onTryHairstyle}
                      embedded
                    />
                  </div>
                )}

                {/* TAB 4: Instant Interactive Face Map Overlay + Zone Tip */}
                {workspaceTab === "facemap" && faceGuideZones && faceGuideGeometry && (
                  <div data-testid="upgrade-panel-facemap" className="space-y-2.5 animate-view-enter">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {FACE_GUIDE_ZONE_ORDER.map((zoneId) => {
                        const zone = faceGuideZones[zoneId];
                        const isActive = activeGuideLayers.includes(zoneId);
                        return (
                          <button
                            key={zoneId}
                            type="button"
                            onClick={() => handleToggleLayer(zoneId)}
                            className={`min-h-[32px] px-2.5 border text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                              isActive
                                ? "border-[#0D0D0D] bg-[#0D0D0D] text-white"
                                : "border-[#0D0D0D]/25 bg-white text-[#0D0D0D] hover:border-[#0D0D0D]"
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
                          className="min-h-[30px] px-2 font-mono text-[11px] font-semibold text-[#52524E] hover:text-[#C81D2E] inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Tắt</span>
                        </button>
                      )}
                    </div>

                    {activeZoneContent ? (
                      <div className="p-2.5 sm:p-3 bg-[#FAF9F6] border border-[#0D0D0D]/20 space-y-0.5">
                        <div className="text-xs sm:text-sm font-semibold text-[#0D0D0D]">
                          {activeZoneContent.titleVi}
                        </div>
                        <p className="text-[11px] sm:text-xs text-[#3F3E3B] leading-snug line-clamp-2">
                          {activeZoneContent.howToVi}
                        </p>
                      </div>
                    ) : (
                      <div className="p-2.5 sm:p-3 bg-[#FAF9F6] border border-[#0D0D0D]/20 text-xs text-[#52524E]">
                        Chạm một vùng ở trên để hiện đường vẽ ngay trên mặt.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Pinned 3-Action Primary Bar: Thử đồ · Tìm dupe · Chia sẻ */}
              <div
                data-testid="primary-actions-bar"
                className="pt-2.5 border-t border-[#0D0D0D]/15 grid grid-cols-3 gap-2 shrink-0"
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
                  className="min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3 py-2 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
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
                  className="min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3 py-2 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                  <span>Tìm dupe</span>
                </button>

                <button
                  type="button"
                  data-testid="fix-open-share-btn"
                  onClick={() => {
                    triggerHaptic("selection");
                    onOpenShareCard();
                  }}
                  className="min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3 py-2 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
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
