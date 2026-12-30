import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Image as ImageIcon,
  Layers,
  Pipette,
  Scan,
  Share2,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import {
  FaceScanStage,
  type FaceScanPhase,
  type PreviewPortraitBuffer,
} from "./FaceScanStage";
import { FaceSpotlightOverlay } from "./FaceSpotlightOverlay";
import { InteractiveFaceGuideOverlay } from "./InteractiveFaceGuideOverlay";
import { LowConfidenceLightingAlert } from "./LowConfidenceLightingAlert";
import { SecondPhotoOutdoorCheckBanner } from "./SecondPhotoOutdoorCheckBanner";
import { PersonalStyleGuideCard, type StyleTabId } from "./PersonalStyleGuideCard";
import { PortraitCanvas, type ViewportMode } from "./PortraitCanvas";
import {
  computeAnalysisConfidence,
  type AnalysisConfidenceResult,
} from "../lib/beauty/analysisConfidence";
import {
  buildSeasonColorHarmonies,
  type ColorHarmonyPalette,
  type SeasonalEyeshadowPairing,
  type SeasonalEyeshadowPairingId,
} from "../lib/beauty/colorHarmony";
import {
  FACE_GUIDE_ZONE_ORDER,
  buildFaceGuideGeometry,
  buildFaceGuideZones,
  toggleFaceGuideLayer,
  type FaceGuideZoneId,
} from "../lib/beauty/faceGuideMap";
import {
  buildFaceAnatomyWireframe,
} from "../lib/beauty/anatomyWireframe";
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
import type { HairstyleId } from "../lib/beauty/virtualHairstyle";
import {
  describeVnSkinToneLabel,
  estimateProductPriceVn,
  resolvePlainSeasonGuide,
  type VnBeautyStyleId,
} from "../lib/beauty/vnBeautyGuide";
import { analyzeVnFacialFeaturesFromReport } from "../lib/beauty/vnFeatureAnalysis";
import { PRODUCT_TYPE_VI_LABELS, SHAPE_VI_LABELS } from "../lib/beauty/viLabels";
import type { PhotoPoolResult } from "../lib/beauty/photoPool";
import { PhotoPoolLine } from "./PhotoPoolLine";
import { HeldAnswersPanel } from "./HeldAnswersPanel";
import {
  diagnoseLightingComplement,
  type LightingComplementAdvice,
} from "../lib/beauty/multiLightFusion";
import type {
  CatalogProduct,
  ConsultationReport,
  FaceLandmarksBox,
  MatchedProduct,
  OccasionType,
  SecondPhotoOutdoorCheckResult,
  SkinTextureType,
} from "../lib/beauty/types";

export type ToneViewportMode = ViewportMode;
export type VerdictAct = "roast" | "fix";
type FixWorkspaceTab = "fixes" | "products" | "style" | "facemap";

interface ToneHomeViewProps {
  skinShadeId?: string | null;
  onPickSkinShade?: (id: string | null) => void;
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
  onViewportModeChange?: (mode: ToneViewportMode) => void;
  showMeshOverlay?: boolean;
  occasion: OccasionType;
  onOccasionChange?: (next: OccasionType) => void;
  texture: SkinTextureType;
  topLipstick: MatchedProduct | null;
  topBlush: MatchedProduct | null;
  topEyeshadow: MatchedProduct | null;
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onInspectProduct: (product: MatchedProduct) => void;
  onOpenPhotoPicker: () => void;
  onRetakePhoto?: () => void;
  onRetakeWithWhitePaper?: () => void;
  analysisConfidence?: AnalysisConfidenceResult | null;
  lightingComplement?: LightingComplementAdvice | null;
  isCheckingSecondPhoto?: boolean;
  onStartSecondPhotoCheck?: () => void;
  photoPool?: PhotoPoolResult | null;
  poolPromptDismissed?: boolean;
  onDismissPoolPrompt?: () => void;
  onRemovePoolPhoto?: (index: number) => void;
  pendingSecondOutdoorCheck?: SecondPhotoOutdoorCheckResult | null;
  lastOutdoorCheckPass?: SecondPhotoOutdoorCheckResult | null;
  onApprovePendingSecondPhoto?: () => void;
  onDismissPendingSecondPhoto?: () => void;
  onDismissOutdoorCheckPass?: () => void;
  /** Full catalogue, used for the held-answers panel on an uncertain photo. */
  catalog?: CatalogProduct[];
  onTryLipstick: (product: MatchedProduct | null) => void;
  onTryBeautyStyle?: (styleId: VnBeautyStyleId) => void;
  onTryHairstyle?: (colorHex?: string, hairstyleId?: HairstyleId) => void;
  onQuickTryOn?: (product: MatchedProduct) => void;
  onApplyHarmonyPalette: (palette: ColorHarmonyPalette, eyeshadowOverride?: SeasonalEyeshadowPairing) => void;
  onOpenShadeChecker?: () => void;
  onOpenDupes: (product?: MatchedProduct | null) => void;
  onOpenShareCard: () => void;
  onOpenExpertSettings: () => void;
}

const FIX_WORKSPACE_TABS: Array<{ id: FixWorkspaceTab; label: string }> = [
  { id: "fixes", label: "Cách sửa" },
  { id: "style", label: "Phong cách" },
  { id: "products", label: "Mỹ phẩm" },
  { id: "facemap", label: "Vẽ mặt" },
];

const OCCASION_QUICK_OPTIONS: Array<{ id: OccasionType; label: string }> = [
  { id: "daily", label: "Đi học" },
  { id: "office", label: "Đi chơi" },
  { id: "glam", label: "Đi tiệc" },
];

export const ToneHomeView: React.FC<ToneHomeViewProps> = ({
  skinShadeId = null,
  onPickSkinShade,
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
  onViewportModeChange,
  showMeshOverlay = false,
  occasion,
  onOccasionChange,
  texture,
  topLipstick,
  topBlush,
  topEyeshadow,
  savedIds,
  onToggleSave,
  onInspectProduct,
  onOpenPhotoPicker,
  onRetakePhoto,
  onRetakeWithWhitePaper,
  analysisConfidence = null,
  lightingComplement = null,
  isCheckingSecondPhoto = false,
  onStartSecondPhotoCheck,
  photoPool = null,
  poolPromptDismissed = false,
  onDismissPoolPrompt,
  onRemovePoolPhoto,
  pendingSecondOutdoorCheck = null,
  lastOutdoorCheckPass = null,
  onApprovePendingSecondPhoto,
  onDismissPendingSecondPhoto,
  onDismissOutdoorCheckPass,
  catalog = [],
  onTryLipstick,
  onTryBeautyStyle,
  onTryHairstyle,
  onQuickTryOn,
  onApplyHarmonyPalette,
  onOpenShadeChecker,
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
  const [styleSubTab, setStyleSubTab] = useState<StyleTabId>("makeup");
  const [selectedEyePairingId, setSelectedEyePairingId] = useState<SeasonalEyeshadowPairingId>("soft_day");
  const [activeGuideLayers, setActiveGuideLayers] = useState<FaceGuideZoneId[]>([]);
  const [focusedGuideZone, setFocusedGuideZone] = useState<FaceGuideZoneId | null>(null);
  const [showAnatomyMesh, setShowAnatomyMesh] = useState<boolean>(true);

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
    const defaultPairing: SeasonalEyeshadowPairingId =
      occasion === "glam" ? "shimmer_evening" : occasion === "office" ? "signature" : "soft_day";
    setSelectedEyePairingId(defaultPairing);
  }, [reportOutputHash, occasion]);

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

  const activeEyePairing: SeasonalEyeshadowPairing | null = useMemo(() => {
    if (!harmonyBundle || harmonyBundle.eyeshadowPairings.length === 0) return null;
    return (
      harmonyBundle.eyeshadowPairings.find((p) => p.id === selectedEyePairingId) ??
      harmonyBundle.eyeshadowPairings[0] ??
      null
    );
  }, [harmonyBundle, selectedEyePairingId]);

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

  const anatomyWireframe = useMemo(() => {
    if (!report) return null;
    return buildFaceAnatomyWireframe({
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

  const resolvedConfidence = useMemo<AnalysisConfidenceResult | null>(() => {
    if (analysisConfidence) return analysisConfidence;
    return report ? computeAnalysisConfidence(report) : null;
  }, [analysisConfidence, report]);

  const resolvedComplement = useMemo<LightingComplementAdvice | null>(() => {
    if (lightingComplement) return lightingComplement;
    return report ? diagnoseLightingComplement(report) : null;
  }, [lightingComplement, report]);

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
        onApplyHarmonyPalette(activeHarmony, activeEyePairing ?? undefined);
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

  const isCertainVerdict = resolvedConfidence ? resolvedConfidence.isCertain : true;

  // On mobile, show the full face pane for Nhận xét, Vẽ mặt, or Low-Confidence Alert
  const showFullMobilePortrait =
    !isCertainVerdict || verdictAct === "roast" || workspaceTab === "facemap";
  const showSpotlightOverlay =
    isCertainVerdict && verdictAct === "roast" && Boolean(spotlightMap);
  const fixBlueprintLayers: FaceGuideZoneId[] =
    isCertainVerdict && verdictAct === "fix"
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
        className={`px-3.5 py-2.5 transition-colors cursor-pointer border-b ${
          isFocused
            ? "bg-[#FAF9F5] border-[#0D0D0D]"
            : "bg-white border-[#0D0D0D]/12 hover:bg-[#FAF9F5]/60 hover:border-[#0D0D0D]/35"
        }`}
      >
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex items-center gap-2.5">
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                isFocused ? "text-[#C81D2E]" : "text-[#8A8882]"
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
    <div className="max-w-5xl mx-auto w-full h-full min-h-0 flex flex-col gap-2.5 sm:gap-3">
      {/* Slim Top Mode Strip — Quiet Editorial Ink Rules */}
      <div className="shrink-0 flex items-center justify-between gap-2">
        {isCertainVerdict ? (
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
        ) : (
          <div
            data-testid="verdict-certainty-paused-status"
            className="inline-flex items-center gap-1.5 min-h-[34px] text-xs font-semibold text-[#92400E] tabular-nums"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Ảnh chưa thật rõ
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isCertainVerdict && (
            <span className="hidden lg:inline font-mono text-[11px] font-medium text-[#52524E] tracking-wide">
              {plainGuide.shortTag} · {shapeVi}
            </span>
          )}
          {onStartSecondPhotoCheck && (
            <button
              type="button"
              data-testid="start-second-photo-check-btn"
              disabled={isCheckingSecondPhoto}
              onClick={() => {
                triggerHaptic("soft");
                onStartSecondPhotoCheck();
              }}
              aria-label="Ghép thêm ảnh ở nguồn sáng khác để chuẩn màu hơn"
              title="Chụp hoặc chọn thêm ảnh ở nguồn sáng khác để ghép chuẩn màu da và son"
              className={`min-h-[34px] px-2 sm:px-2.5 border text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                report.fusion && isCertainVerdict
                  ? "border-[#047857] bg-[#ECFDF5] text-[#065F46] hover:bg-[#047857] hover:text-white"
                  : resolvedComplement?.shouldPrompt || !isCertainVerdict
                    ? "border-[#B45309] bg-[#FFFBEB] text-[#92400E] hover:bg-[#0D0D0D] hover:border-[#0D0D0D] hover:text-white"
                    : "border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] text-[#0D0D0D] hover:text-white"
              } ${isCheckingSecondPhoto ? "opacity-60 cursor-wait" : ""}`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">
                {isCheckingSecondPhoto
                  ? "Đang ghép…"
                  : report.fusion && isCertainVerdict
                    ? "2 sáng"
                    : "Ghép sáng"}
              </span>
              <span className="hidden sm:inline">
                {isCheckingSecondPhoto
                  ? "Đang ghép 2 ảnh…"
                  : report.fusion && isCertainVerdict
                    ? "Đã ghép 2 sáng"
                    : "Ghép thêm sáng"}
              </span>
            </button>
          )}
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
        {/* Portrait Pane: compact on mobile during low-confidence alert so diagnostics scroll smoothly */}
        <div
          className={`${
            !isCertainVerdict
              ? "h-[126px] sm:h-[164px] shrink-0 lg:h-full lg:max-h-none border-b lg:border-b-0"
              : showFullMobilePortrait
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

            {/* Act 1: Editorial Anatomical Facial Wireframe & Hairline Callouts */}
            {spotlightMap && anatomyWireframe && (
              <FaceSpotlightOverlay
                spotlightMap={spotlightMap}
                wireframe={anatomyWireframe}
                issues={diagnosis.topIssues}
                activeIndex={safeSpotIdx}
                visible={showSpotlightOverlay}
                showMesh={showAnatomyMesh}
                viewportTransform={smartViewport}
                onSelectSpot={handleSelectSpot}
              />
            )}

            {/* Act 2: Anatomical Makeup Blueprint synchronized with the same wireframe cage */}
            {faceGuideGeometry && faceGuideZones && (
              <div
                className={`absolute inset-0 transition-opacity duration-200 ${
                  verdictAct === "fix" &&
                  (fixBlueprintLayers.length > 0 || workspaceTab === "facemap" || showAnatomyMesh)
                    ? "opacity-100"
                    : "opacity-0 pointer-events-none"
                }`}
                aria-hidden={
                  !(
                    verdictAct === "fix" &&
                    (fixBlueprintLayers.length > 0 || workspaceTab === "facemap" || showAnatomyMesh)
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
                  wireframe={verdictAct === "fix" ? anatomyWireframe : null}
                  showAnatomyMesh={verdictAct === "fix" && showAnatomyMesh}
                  onTapPin={handleTapIdlePin}
                />
              </div>
            )}

            {/* Quiet Top-Right Translucent Control Strip: Anatomy Mesh · Lighting Balance · Switch Photo */}
            <div className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 z-20 inline-flex items-center bg-[#0D0D0D]/68 backdrop-blur-md shadow-[0_1px_6px_rgba(0,0,0,0.22)] divide-x divide-white/20 text-white">
              {isCertainVerdict && (
                <button
                  type="button"
                  data-testid="verdict-mesh-toggle"
                  aria-pressed={showAnatomyMesh}
                  onClick={() => {
                    triggerHaptic("soft");
                    setShowAnatomyMesh((prev) => !prev);
                  }}
                  title={showAnatomyMesh ? "Ẩn lưới xương khuôn mặt" : "Hiện lưới xương khuôn mặt"}
                  className={`min-h-[30px] sm:min-h-[32px] px-2.5 inline-flex items-center gap-1.5 font-mono text-[10px] font-medium tracking-[0.03em] transition-colors cursor-pointer ${
                    showAnatomyMesh
                      ? "text-white hover:bg-white/12"
                      : "text-white/55 hover:text-white hover:bg-white/12"
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center shrink-0">
                    <Scan className="w-3.5 h-3.5" />
                    {showAnatomyMesh && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#FF3B4E] ring-1 ring-[#0D0D0D]"
                      />
                    )}
                  </span>
                  <span className="hidden sm:inline">Lưới</span>
                </button>
              )}
              {onViewportModeChange && (
                <button
                  type="button"
                  data-testid="verdict-lighting-toggle"
                  aria-pressed={viewportMode === "original"}
                  onClick={() => {
                    triggerHaptic("soft");
                    onViewportModeChange(viewportMode === "corrected" ? "original" : "corrected");
                  }}
                  title={
                    viewportMode === "corrected"
                      ? "Đang xem ảnh đã cân sáng D65 — bấm để đối chiếu ảnh gốc"
                      : "Đang xem ảnh gốc — bấm để xem ảnh đã cân sáng D65"
                  }
                  className={`min-h-[30px] sm:min-h-[32px] px-2.5 inline-flex items-center gap-1.5 font-mono text-[10px] font-medium tracking-[0.03em] transition-colors cursor-pointer ${
                    viewportMode === "original"
                      ? "bg-white text-[#0D0D0D]"
                      : "text-white/95 hover:bg-white/12"
                  }`}
                >
                  <Sun className="w-3 h-3 shrink-0" />
                  <span>{viewportMode === "corrected" ? "Cân sáng" : "Ảnh gốc"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenPhotoPicker}
                title="Đổi ảnh khác"
                className="min-h-[30px] sm:min-h-[32px] px-2.5 inline-flex items-center gap-1.5 font-mono text-[10px] font-medium tracking-[0.03em] text-white/95 hover:bg-white/12 transition-colors cursor-pointer"
              >
                <ImageIcon className="w-3 h-3 shrink-0" />
                <span>Đổi ảnh</span>
              </button>
            </div>

            {isCertainVerdict && (
              <div className="hidden lg:block absolute inset-x-0 bottom-0 z-10 pointer-events-none bg-gradient-to-t from-[#0D0D0D]/72 via-[#0D0D0D]/22 to-transparent pt-12 pb-3.5 px-4">
                <div className="flex items-center gap-2 text-white/95 font-mono text-[10.5px] font-medium tracking-[0.04em]">
                  <span
                    className="w-2.5 h-2.5 rounded-full ring-1 ring-white/75 shrink-0"
                    style={{ backgroundColor: skinSwatchHex }}
                    aria-hidden="true"
                  />
                  <span>
                    {vnSkinLabel} · {shapeVi}
                  </span>
                </div>
              </div>
            )}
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

        {/* Editorial Content Panel (Right on desktop, smoothly scrollable on mobile when paused <75%) */}
        <div
          className={`${
            !isCertainVerdict
              ? "flex-1 min-h-0 overflow-y-auto no-scrollbar"
              : showFullMobilePortrait
                ? "shrink-0"
                : "flex-1 min-h-0"
          } lg:col-span-7 lg:h-full lg:overflow-y-auto lg:no-scrollbar bg-white px-4 py-3.5 sm:p-7 lg:p-8 flex flex-col justify-between gap-3 sm:gap-5`}
        >
          {/* Automatic Pre-Fusion Outdoor Daylight Verification Banner (CCT 5000K-6500K) */}
          {pendingSecondOutdoorCheck && (
            <SecondPhotoOutdoorCheckBanner
              check={pendingSecondOutdoorCheck}
              mode="blocked"
              onRetakeSecond={() => {
                triggerHaptic("selection");
                onStartSecondPhotoCheck?.();
              }}
              onForceInclude={onApprovePendingSecondPhoto}
              onDismiss={() => onDismissPendingSecondPhoto?.()}
            />
          )}
          {!pendingSecondOutdoorCheck && lastOutdoorCheckPass && (
            <SecondPhotoOutdoorCheckBanner
              check={lastOutdoorCheckPass}
              mode="passed"
              onRetakeSecond={() => {
                triggerHaptic("selection");
                onStartSecondPhotoCheck?.();
              }}
              onDismiss={() => onDismissOutdoorCheckPass?.()}
            />
          )}

          {/* CERTAINTY GATE (< 75%): Always show animated light-rotation guide & in-depth diagnostics */}
          {!isCertainVerdict && resolvedConfidence && resolvedComplement && (
            <LowConfidenceLightingAlert
              confidence={resolvedConfidence}
              complement={resolvedComplement}
              report={report}
              hasFusion={Boolean(report.fusion)}
              isCheckingSecondPhoto={isCheckingSecondPhoto}
              onAddComplementPhoto={
                onStartSecondPhotoCheck
                  ? () => {
                      triggerHaptic("selection");
                      onStartSecondPhotoCheck();
                    }
                  : undefined
              }
              onRetakePrimaryPhoto={() => {
                triggerHaptic("selection");
                (onRetakePhoto ?? onOpenPhotoPicker)();
              }}
            />
          )}

          {photoPool &&
            (isCertainVerdict || photoPool.photos.length >= 2) &&
            onStartSecondPhotoCheck &&
            onDismissPoolPrompt &&
            onRemovePoolPhoto && (
              <PhotoPoolLine
                pool={photoPool}
                dismissed={poolPromptDismissed}
                isChecking={isCheckingSecondPhoto}
                onAdd={() => {
                  triggerHaptic("selection");
                  onStartSecondPhotoCheck();
                }}
                onDismiss={onDismissPoolPrompt}
                onRemove={onRemovePoolPhoto}
              />
            )}

          {!isCertainVerdict && (
            <HeldAnswersPanel
              report={report}
              catalog={catalog}
              onTryLipstick={onTryLipstick}
              skinShadeId={skinShadeId}
              onPickSkinShade={onPickSkinShade}
            />
          )}

          {/* ACT 1: SPOT-BY-SPOT EDITORIAL VERDICT (only shown when certainty >= 75%) */}
          {isCertainVerdict && verdictAct === "roast" && (
            <section
              data-testid="verdict-roast-view"
              aria-label="Nhận xét từng vùng trên khuôn mặt"
              className="flex-1 min-h-0 flex flex-col justify-between gap-3 sm:gap-6 animate-view-enter"
            >
              {/* Refined Editorial Hairline 3-Column Spot Switcher */}
              <div
                role="tablist"
                aria-label="Chọn vùng khuôn mặt để xem nhận xét"
                className="grid grid-cols-3 border-b border-[#0D0D0D]/15 bg-white shrink-0"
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
                      className={`relative min-h-[38px] sm:min-h-[42px] px-2 py-2 text-[11.5px] sm:text-xs font-semibold truncate transition-colors cursor-pointer ${
                        active
                          ? "text-[#0D0D0D]"
                          : "text-[#7A7872] hover:text-[#0D0D0D]"
                      }`}
                    >
                      <span
                        className={`font-mono text-[10px] mr-1.5 tabular-nums ${
                          active ? "text-[#E11D2E] font-bold" : "text-[#A09D95]"
                        }`}
                      >
                        0{idx + 1}
                      </span>
                      {spot.spotLabelVi}
                      <span
                        aria-hidden="true"
                        className={`absolute inset-x-0 bottom-[-1px] h-[2px] transition-opacity duration-150 ${
                          active ? "bg-[#E11D2E] opacity-100" : "bg-transparent opacity-0"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              {/* Clean Editorial Serif Verdict — Generous Breathing Room */}
              <div
                key={activeSpot.id}
                data-testid="active-spot-callout"
                className="my-auto space-y-2 sm:space-y-4 animate-view-enter py-1 sm:py-3"
              >
                <div className="font-mono text-[10.5px] sm:text-[11px] font-medium uppercase tracking-[0.06em] text-[#7A7872] truncate">
                  {activeSpot.detectedCueVi}
                </div>

                <h1 className="font-display text-[22px] sm:text-[36px] lg:text-[40px] tracking-[-0.025em] text-[#0D0D0D] leading-[1.12] text-balance">
                  <span className="block font-bold">
                    {activeSpot.calloutLeadVi}
                  </span>
                  <span className="inline-block mt-1 italic font-semibold text-[#C81D2E] border-b border-[#E11D2E]/30 pb-0.5">
                    {activeSpot.calloutHighlightVi}
                  </span>
                </h1>

                <p className="text-[12.5px] sm:text-[15px] text-[#3F3E3B] leading-relaxed max-w-lg line-clamp-3">
                  {activeSpot.whyItHurtsVi}
                </p>

                {activeSpot.avoidSwatches.length > 0 && (
                  <div className="flex flex-nowrap sm:flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-2.5 border-t border-[#0D0D0D]/10 overflow-x-auto no-scrollbar">
                    <span className="font-mono text-[10px] font-semibold tracking-[0.08em] text-[#C81D2E] shrink-0">
                      NÉ
                    </span>
                    {activeSpot.avoidSwatches.slice(0, 3).map((sw) => (
                      <span
                        key={sw.name}
                        className="group inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-[#2A2926] whitespace-nowrap shrink-0"
                      >
                        <span
                          data-testid="tone-swatch"
                          className="relative w-3.5 h-3.5 rounded-full border border-[#0D0D0D]/30 overflow-hidden shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-120 hover:scale-120 motion-reduce:transition-none"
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

                {report.whiteBalance.brightness?.whitePaper?.detected &&
                  !report.whiteBalance.brightness.whitePaper.clipped &&
                  !report.fusion && (
                    <div
                      data-testid="verdict-white-paper-calibrated"
                      className="mt-2 px-3 py-1.5 border border-[#047857]/40 bg-[#ECFDF5] text-[#065F46] text-[11px] font-medium flex items-center justify-between gap-2"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                        <span className="truncate">Đã chuẩn sáng bằng giấy trắng cạnh mặt</span>
                      </span>
                    </div>
                  )}

                {/* PROACTIVE COMPLEMENTARY LIGHTING PROMPT (when confidence is low, cast/shadow strong, or season borderline) */}
                {!report.fusion && lightingComplement?.shouldPrompt && (
                  <div
                    data-testid="verdict-lighting-complement-card"
                    className={`mt-2 px-3.5 py-2.5 border text-[11px] space-y-2 ${
                      lightingComplement.priority === "high"
                        ? "border-[#B45309]/40 bg-[#FFFBEB] text-[#3F3E3B]"
                        : "border-[#0D0D0D]/20 bg-[#FAF9F6] text-[#3F3E3B]"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-1 text-[11px] text-[#52524E]">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-1.5">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#92400E]">
                          <Sun className="w-3.5 h-3.5 shrink-0" />
                          <span>{lightingComplement.currentLightLabelVi}</span>
                        </span>
                        <span aria-hidden="true" className="hidden sm:inline text-[#92400E]/50">
                          ·
                        </span>
                        <span className="font-semibold text-[#0D0D0D] pl-5 sm:pl-0">
                          Gợi ý: {lightingComplement.targetLightShortVi}
                        </span>
                      </div>
                      {report.whiteBalance.brightness?.showWhitePaperRetakeTip &&
                        report.season.skinDepthRange && (
                          <span
                            data-testid="verdict-brightness-uncertainty-tip"
                            className="font-mono text-[10.5px] font-semibold text-[#0D0D0D] tabular-nums pl-5 sm:pl-0"
                          >
                            Độ sáng da: {report.season.skinDepthRange.labelVi}
                          </span>
                        )}
                    </div>

                    <p className="text-xs leading-snug text-[#2E2D2A]">
                      {lightingComplement.guidanceVi}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {onStartSecondPhotoCheck && (
                        <button
                          type="button"
                          data-testid="verdict-add-complement-photo-btn"
                          disabled={isCheckingSecondPhoto}
                          onClick={() => {
                            triggerHaptic("selection");
                            onStartSecondPhotoCheck();
                          }}
                          className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Layers className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {isCheckingSecondPhoto
                              ? "Đang ghép 2 nguồn sáng…"
                              : "Thêm ảnh sáng khác để ghép"}
                          </span>
                        </button>
                      )}
                      {report.whiteBalance.brightness?.showWhitePaperRetakeTip && (
                        <button
                          type="button"
                          data-testid="verdict-retake-btn"
                          onClick={() => (onRetakeWithWhitePaper ?? onRetakePhoto ?? onOpenPhotoPicker)()}
                          className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white text-[#0D0D0D] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Camera className="w-3 h-3 shrink-0" />
                          <span>Chụp lại</span>
                        </button>
                      )}
                    </div>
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

                {onOpenShadeChecker && (
                  <button
                    type="button"
                    data-testid="verdict-open-shade-checker-btn"
                    onClick={() => {
                      triggerHaptic("selection");
                      onOpenShadeChecker();
                    }}
                    className="min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3.5 py-2 border border-[#0D0D0D]/35 hover:border-[#0D0D0D] bg-white hover:bg-[#FAF9F6] text-[#0D0D0D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Pipette className="w-3.5 h-3.5 text-[#C81D2E] shrink-0" />
                    <span>Kiểm màu</span>
                  </button>
                )}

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

          {/* ACT 2: SINGLE TABBED WORKSPACE + PINNED 3-ACTION BAR (only shown when certainty >= 75%) */}
          {isCertainVerdict && verdictAct === "fix" && (
            <section
              data-testid="verdict-fix-view"
              aria-label="Cách sửa và hành động chính"
              className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 sm:gap-3.5 animate-view-enter"
            >
              <div className="flex-1 min-h-0 flex flex-col gap-3.5 overflow-y-auto no-scrollbar">
                {/* Refined Editorial Hairline 4-Tab Bar */}
                <div
                  role="tablist"
                  aria-label="Chọn mục xem cách sửa"
                  className="grid grid-cols-4 border-b border-[#0D0D0D]/15 shrink-0"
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
                        className={`relative min-h-[38px] px-1.5 sm:px-3 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "text-[#0D0D0D]"
                            : "text-[#7A7872] hover:text-[#0D0D0D]"
                        }`}
                      >
                        {tab.label}
                        <span
                          aria-hidden="true"
                          className={`absolute inset-x-0 bottom-[-1px] h-[2px] transition-opacity duration-150 ${
                            active ? "bg-[#E11D2E] opacity-100" : "bg-transparent opacity-0"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* TAB 1: Paired Fixes (Synced with Portrait Blueprint) + 3-Swatch Proof Strip + Seasonal Eyeshadow Pairings */}
                {workspaceTab === "fixes" && (
                  <div className="space-y-2 animate-view-enter">
                    {onOccasionChange && (
                      <div
                        data-testid="verdict-occasion-bar"
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#52524E] shrink-0">
                          Hoàn cảnh
                        </span>
                        <div className="inline-grid grid-cols-3 border border-[#0D0D0D]/25 divide-x divide-[#0D0D0D]/20 bg-white">
                          {OCCASION_QUICK_OPTIONS.map((opt) => {
                            const active = occasion === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                data-testid={`verdict-occasion-${opt.id}`}
                                aria-pressed={active}
                                onClick={() => {
                                  triggerHaptic("soft");
                                  onOccasionChange(opt.id);
                                }}
                                className={`min-h-[26px] px-2.5 text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                                  active
                                    ? "bg-[#0D0D0D] text-white font-semibold"
                                    : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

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
                              label: activeEyePairing?.nameVi ?? activeHarmony.eyeshadow.shadeLabel,
                              hex: activeEyePairing?.hex ?? activeHarmony.eyeshadow.hex,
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

                    {/* Seasonal Eyeshadow Pairing Selector */}
                    {harmonyBundle && harmonyBundle.eyeshadowPairings.length > 0 && activeEyePairing && (
                      <div
                        data-testid="seasonal-eyeshadow-pairings"
                        className="p-2 border border-[#0D0D0D]/20 bg-[#FAF9F6] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                            Phối phấn mắt theo mùa · Nhóm {activeEyePairing.seasonFamilyVi}
                          </span>
                          {activeHarmony && (
                            <button
                              type="button"
                              data-testid="try-seasonal-eyeshadow-btn"
                              onClick={() => {
                                triggerHaptic("selection");
                                onApplyHarmonyPalette(activeHarmony, activeEyePairing);
                              }}
                              className="font-mono text-[10px] font-bold text-[#C81D2E] hover:text-[#0D0D0D] inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                            >
                              <span>Thử mắt này</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {harmonyBundle.eyeshadowPairings.map((pairing) => {
                            const selected = pairing.id === activeEyePairing.id;
                            return (
                              <button
                                key={pairing.id}
                                type="button"
                                data-testid={`eyeshadow-pairing-${pairing.id}`}
                                aria-pressed={selected}
                                onClick={() => {
                                  triggerHaptic("soft");
                                  setSelectedEyePairingId(pairing.id);
                                }}
                                className={`p-1.5 border text-left transition-colors cursor-pointer min-w-0 ${
                                  selected
                                    ? "bg-[#0D0D0D] text-white border-[#0D0D0D]"
                                    : "bg-white text-[#0D0D0D] border-[#0D0D0D]/20 hover:border-[#0D0D0D]"
                                }`}
                              >
                                <div className="grid grid-cols-3 h-2.5 border border-[#0D0D0D]/30 overflow-hidden mb-1">
                                  <span style={{ backgroundColor: pairing.baseHex }} />
                                  <span style={{ backgroundColor: pairing.lidHex }} />
                                  <span style={{ backgroundColor: pairing.accentHex }} />
                                </div>
                                <div className="text-[10.5px] font-semibold leading-tight truncate">
                                  {pairing.nameVi}
                                </div>
                                <div
                                  className={`font-mono text-[9px] truncate mt-0.5 ${
                                    selected ? "text-[#F5F4F0]/75" : "text-[#6B6A65]"
                                  }`}
                                >
                                  {pairing.finishVi}
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <p className="text-[11px] text-[#3F3E3B] leading-snug line-clamp-1">
                          <span className="font-semibold text-[#0D0D0D]">{activeEyePairing.occasionTagVi}:</span>{" "}
                          {activeEyePairing.pairingTipVi}
                        </p>
                      </div>
                    )}

                    <div className="divide-y divide-[#0D0D0D]/10 border-t border-[#0D0D0D]/12">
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

                {/* TAB 3: Makeup Styles + Hair / Outfit / Jewelry Deck */}
                {workspaceTab === "style" && (
                  <div data-testid="upgrade-panel-style" className="animate-view-enter">
                    <PersonalStyleGuideCard
                      season={report.season.season}
                      undertone={report.season.undertone}
                      texture={texture}
                      faceShape={report.faceShape.primary}
                      controlledTab={styleSubTab}
                      onControlledTabChange={setStyleSubTab}
                      onTryBeautyStyle={onTryBeautyStyle}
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

              {/* Pinned Action Primary Bar: Thử đồ · Kiểm màu · Tìm dupe · Chia sẻ */}
              <div
                data-testid="primary-actions-bar"
                className={`pt-2.5 border-t border-[#0D0D0D]/15 grid ${
                  onOpenShadeChecker ? "grid-cols-4" : "grid-cols-3"
                } gap-1.5 sm:gap-2 shrink-0`}
              >
                <button
                  type="button"
                  data-testid="try-full-palette-btn"
                  onClick={() => {
                    triggerHaptic("selection");
                    if (activeHarmony) {
                      onApplyHarmonyPalette(activeHarmony, activeEyePairing ?? undefined);
                    } else {
                      onTryLipstick(topLipstick);
                    }
                  }}
                  className="min-h-[38px] sm:min-h-[42px] px-2 sm:px-3 py-2 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Thử đồ</span>
                  <ArrowRight className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" />
                </button>

                {onOpenShadeChecker && (
                  <button
                    type="button"
                    data-testid="fix-open-shade-checker-btn"
                    onClick={() => {
                      triggerHaptic("selection");
                      onOpenShadeChecker();
                    }}
                    className="min-h-[38px] sm:min-h-[42px] px-2 sm:px-3 py-2 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Pipette className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" />
                    <span>Kiểm màu</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="primary-find-dupe-btn"
                  onClick={() => {
                    triggerHaptic("selection");
                    onOpenDupes(topLipstick);
                  }}
                  className="min-h-[38px] sm:min-h-[42px] px-2 sm:px-3 py-2 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeftRight className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" />
                  <span>Tìm dupe</span>
                </button>

                <button
                  type="button"
                  data-testid="fix-open-share-btn"
                  onClick={() => {
                    triggerHaptic("selection");
                    onOpenShareCard();
                  }}
                  className="min-h-[38px] sm:min-h-[42px] px-2 sm:px-3 py-2 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="hidden sm:inline-block w-3.5 h-3.5 shrink-0" />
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
