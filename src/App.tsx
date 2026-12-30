import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, Camera, Heart, Pipette, ScanFace, ShoppingBag, SlidersHorizontal } from "lucide-react";
import selfieCafeWarmUrl from "./assets/images/selfie_cafe_warm_1795755930772.jpg";
import selfieOfficeCoolUrl from "./assets/images/selfie_office_cool_1795755934169.jpg";
import selfieTanOutdoorUrl from "./assets/images/selfie_tan_outdoor_1795755933086.jpg";
import productCatalogCsv from "../data/product_database.csv?raw";
import sampleFaceUrl from "../data/sample_face.jpg";
import { parseProductCatalogCsv } from "./lib/beauty/productCatalog";
import { resolvePlainSeasonGuide, type VnBeautyStyleId } from "./lib/beauty/vnBeautyGuide";
import {
  CameraCaptureModal,
  type CapturedCameraFrame,
} from "./components/CameraCaptureModal";
import { CatalogMatcher } from "./components/CatalogMatcher";
import { DevConsoleOverlay } from "./components/DevConsoleOverlay";
import { DupeFinderView } from "./components/DupeFinderView";
import { ExpertSettingsDrawer } from "./components/ExpertSettingsDrawer";
import type { FaceScanPhase } from "./components/FaceScanStage";
import { GettingStartedEmptyState } from "./components/GettingStartedEmptyState";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { PhotoPickerSheet, type DemoPortraitPreset } from "./components/PhotoPickerSheet";
import { ProductDetailSheet } from "./components/ProductDetailSheet";
import { QuickTryOnDrawer } from "./components/QuickTryOnDrawer";
import { SavedDrawer } from "./components/SavedDrawer";
import { ShareResultCardModal } from "./components/ShareResultCardModal";
import { ToastNotification, type ToastMessage, type ToastTone } from "./components/ToastNotification";
import { ToneHomeView, type ToneViewportMode } from "./components/ToneHomeView";
import { TopProgressBar } from "./components/TopProgressBar";
import { computeAnalysisConfidence } from "./lib/beauty/analysisConfidence";
import { labToRgb, rgbToHex } from "./lib/beauty/bradfordCat";
import {
  NATIVE_PHOTO_ACCEPT,
  getRuntimeCameraPlatformEnv,
  resolveCameraCaptureStrategy,
  triggerNativePhotoInput,
} from "./lib/beauty/cameraPlatform";
import { catalogProductToBrowseItem } from "./lib/beauty/recommendationIntegrity";
import {
  buildSeasonColorHarmonies,
  findClosestByHex,
  simulateIndoorLightingRgba,
  type ColorHarmonyPalette,
  type SeasonalEyeshadowPairing,
} from "./lib/beauty/colorHarmony";
import { resolveFlowMilestoneHaptic, triggerHaptic } from "./lib/beauty/haptics";
import type { EnhancementStats } from "./lib/beauty/imageEnhancement";
import {
  DEFAULT_USER_PREFERENCES,
  PROFILE_DB_VERSION,
  defaultLocalProfileStore,
  type LocalProfileSnapshot,
  type UserBeautyPreferences,
} from "./lib/beauty/localProfileStore";
import { detectNeuralFaceLandmarks } from "./lib/beauty/neuralLandmarks";
import { detectInitialFaceBox, runPortraitAnalysisPipeline } from "./lib/beauty/portraitPipeline";
import { assessAnalysisValidity, type FaceDetectionOutcome } from "./lib/beauty/analysisValidity";
import {
  isDevConsoleShortcut,
  summarizeSeededSuiteRun,
  type SeededSuitePresetOutcome,
  type SeededSuiteSummary,
} from "./lib/beauty/devConsoleState";
import { buildHonestDiagnosis } from "./lib/beauty/honestDiagnosis";
import { applySkinShadePick } from "./lib/beauty/skinShadePick";
import { mergePhotoPool } from "./lib/beauty/photoPool";
import {
  diagnoseLightingComplement,
  evaluateSecondPhotoOutdoorLighting,
  type LightingComplementAdvice,
} from "./lib/beauty/multiLightFusion";
import { matchProducts } from "./lib/beauty/productMatcher";
import type { ShareCardSwatch } from "./lib/beauty/shareCard";
import { analyzeVnFacialFeaturesFromReport } from "./lib/beauty/vnFeatureAnalysis";
import { SEASON_VI_LABELS } from "./lib/beauty/viLabels";
import type { VirtualMakeupOptions } from "./lib/beauty/virtualMakeup";
import type { HairstyleId } from "./lib/beauty/virtualHairstyle";
import type {
  CatalogProduct,
  ConsultationReport,
  FaceLandmarksBox,
  IlluminantName,
  MatchedProduct,
  OccasionType,
  SeasonName,
  SecondPhotoOutdoorCheckResult,
  SkinTextureType,
  WhiteBalanceMethod,
} from "./lib/beauty/types";

const LipTryOnView = lazy(() =>
  import("./components/LipTryOnView").then((m) => ({ default: m.LipTryOnView }))
);
const ProInsightsView = lazy(() =>
  import("./components/ProInsightsView").then((m) => ({ default: m.ProInsightsView }))
);
const ShadeCheckerView = lazy(() =>
  import("./components/ShadeCheckerView").then((m) => ({ default: m.ShadeCheckerView }))
);

type GuidedStep = "photo" | "verdict" | "studio" | "insights";
type StudioSubMode = "mirror" | "checker" | "dupes" | "catalog";

const INITIAL_PROFILE_SNAPSHOT: LocalProfileSnapshot = {
  schemaVersion: PROFILE_DB_VERSION,
  analyses: [],
  palettes: [],
  savedProductIds: [],
  preferences: { ...DEFAULT_USER_PREFERENCES },
  onboardingCompleted: true,
  storageBackend: "indexeddb",
};

interface LoadedImageBuffer {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  originalSrc?: string;
  sourceLabel: string;
}

const DEMO_PORTRAIT_PRESETS: DemoPortraitPreset[] = [
  {
    id: "cafe_warm",
    label: "Đèn ấm",
    subtitle: "Da sáng ấm · Tự nhiên",
    url: selfieCafeWarmUrl,
  },
  {
    id: "office_cool",
    label: "Văn phòng",
    subtitle: "Da sáng lạnh · Thanh lịch",
    url: selfieOfficeCoolUrl,
  },
  {
    id: "daylight_tan",
    label: "Ban công",
    subtitle: "Da mật ong · Khỏe khoắn",
    url: selfieTanOutdoorUrl,
  },
];

const DEFAULT_FACE_BOX: FaceLandmarksBox = {
  centerX: 0.5,
  centerY: 0.44,
  faceWidth: 0.42,
  faceHeight: 0.54,
  jawRatio: 0.8,
  foreheadRatio: 1.0,
  lipCenterY: 0.59,
  lipWidth: 0.16,
};

const SAVED_STORAGE_KEY = "beauty_ai_saved_products_v1";

function loadSavedProductIds(): Set<number> {
  try {
    const raw = window.localStorage.getItem(SAVED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is number => typeof id === "number"));
  } catch {
    return new Set();
  }
}

function imageElementToBuffer(
  img: HTMLImageElement,
  sourceLabel: string,
  maxWidth = 512,
  originalSrc?: string
): LoadedImageBuffer {
  const naturalWidth = img.naturalWidth || img.width || 64;
  const naturalHeight = img.naturalHeight || img.height || 64;
  const scale = naturalWidth > maxWidth ? maxWidth / naturalWidth : 1;
  const width = Math.max(64, Math.round(naturalWidth * scale));
  const height = Math.max(64, Math.round(naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Không thể khởi tạo khung vẽ 2D.");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  return {
    rgba: new Uint8ClampedArray(imgData.data),
    width,
    height,
    naturalWidth,
    naturalHeight,
    originalSrc,
    sourceLabel,
  };
}

export default function App() {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const processTokenRef = useRef(0);
  const lastRecordedTokenRef = useRef(0);
  const visitedVerdictTokenRef = useRef<number>(0);
  const completedJourneyTokenRef = useRef<number>(0);
  const progressTimersRef = useRef<number[]>([]);
  const scanTimersRef = useRef<number[]>([]);
  const skipScanRequestedRef = useRef(false);
  const uploadedObjectUrlRef = useRef<string | null>(null);
  const secondCheckTokenRef = useRef(0);
  const pendingSecondPhotoRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [imageBuffer, setImageBuffer] = useState<LoadedImageBuffer | null>(null);
  const [pendingPreviewSrc, setPendingPreviewSrc] = useState<string | null>(null);
  const [isDecodingImage, setIsDecodingImage] = useState(false);
  const [scanPhase, setScanPhase] = useState<FaceScanPhase | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [faceDetection, setFaceDetection] = useState<FaceDetectionOutcome>("pending");
  const [activeDemoId, setActiveDemoId] = useState<string | null>(null);
  const [neuralLandmarks, setNeuralLandmarks] = useState<Array<[number, number, number]> | null>(
    null
  );
  const [landmarkStatus, setLandmarkStatus] = useState<"loading" | "neural" | "fallback">(
    "fallback"
  );
  const [enhancementStats, setEnhancementStats] = useState<EnhancementStats | null>(null);

  const [profile, setProfile] = useState<LocalProfileSnapshot>(INITIAL_PROFILE_SNAPSHOT);

  const [progressValue, setProgressValue] = useState(0);
  const [progressVisible, setProgressVisible] = useState(false);
  const [processingLabel, setProcessingLabel] = useState("Đang nạp ảnh…");

  const [faceBox, setFaceBox] = useState<FaceLandmarksBox>(DEFAULT_FACE_BOX);
  const [showOverlay, setShowOverlay] = useState(false);
  const [viewportMode, setViewportMode] = useState<ToneViewportMode>("corrected");

  // Guided 3-Step Flow: 01 Photo -> 02 Verdict -> 03 Try-On & Shop (+ hidden opt-in Insights)
  const [activeStep, setActiveStep] = useState<GuidedStep>("photo");
  const [studioMode, setStudioMode] = useState<StudioSubMode>("mirror");

  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const [photoPickerMode, setPhotoPickerMode] = useState<"primary" | "second_check">("primary");
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraWhitePaperMode, setCameraWhitePaperMode] = useState(false);
  const [cameraCapturePurpose, setCameraCapturePurpose] = useState<"primary" | "second_check">("primary");
  // Extra photos of the pool (photo 1 is the primary). Memory only, never stored.
  const [skinShadeId, setSkinShadeId] = useState<string | null>(null);
  const [extraPhotos, setExtraPhotos] = useState<
    Array<{
      buffer: LoadedImageBuffer;
      report: ConsultationReport;
      landmarks: Array<[number, number, number]> | null;
      faceBox: FaceLandmarksBox;
    }>
  >([]);
  const [poolPromptDismissed, setPoolPromptDismissed] = useState(false);
  const [isCheckingSecondPhoto, setIsCheckingSecondPhoto] = useState(false);
  const [pendingSecondCheck, setPendingSecondCheck] = useState<{
    buffer: LoadedImageBuffer;
    report: ConsultationReport;
    landmarks: Array<[number, number, number]> | null;
    faceBox: FaceLandmarksBox;
    check: SecondPhotoOutdoorCheckResult;
  } | null>(null);
  const [lastOutdoorCheckPass, setLastOutdoorCheckPass] =
    useState<SecondPhotoOutdoorCheckResult | null>(null);
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [expertSettingsOpen, setExpertSettingsOpen] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [shareCardMakeupOverride, setShareCardMakeupOverride] =
    useState<VirtualMakeupOptions | null>(null);
  const [shareCardLookNote, setShareCardLookNote] = useState<string | null>(null);
  const [detailProduct, setDetailProduct] = useState<MatchedProduct | null>(null);

  const [wbMethod, setWbMethod] = useState<WhiteBalanceMethod>(DEFAULT_USER_PREFERENCES.wbMethod);
  const [occasion, setOccasion] = useState<OccasionType>(DEFAULT_USER_PREFERENCES.occasion);
  const [texture, setTexture] = useState<SkinTextureType>("combination");
  const [catalogIlluminant, setCatalogIlluminant] = useState<IlluminantName>("D65");

  // Full-Face Virtual Makeup State (Lip + Blush + Eyeshadow + Original-vs-Dupe A↔B handoff)
  const [inspectedLipstick, setInspectedLipstick] = useState<MatchedProduct | null>(null);
  const [tryOnLipEnabled, setTryOnLipEnabled] = useState(true);
  const [tryOnBlushEnabled, setTryOnBlushEnabled] = useState(true);
  const [tryOnBlushId, setTryOnBlushId] = useState<number | null>(null);
  const [tryOnEyeshadowEnabled, setTryOnEyeshadowEnabled] = useState(false);
  const [tryOnEyeshadowId, setTryOnEyeshadowId] = useState<number | null>(null);
  const [dupeSourceId, setDupeSourceId] = useState<number | null>(null);
  const [compareBProduct, setCompareBProduct] = useState<MatchedProduct | null>(null);
  const [compareRequestKey, setCompareRequestKey] = useState(0);
  const [hairTryColorHex, setHairTryColorHex] = useState<string | null>(null);
  const [hairTryStyleId, setHairTryStyleId] = useState<HairstyleId | null>(null);
  const [hairRequestKey, setHairRequestKey] = useState(0);
  const [initialBeautyStyleId, setInitialBeautyStyleId] = useState<VnBeautyStyleId | null>(null);
  const [beautyStyleRequestKey, setBeautyStyleRequestKey] = useState(0);
  const [eyeshadowOverrideHex, setEyeshadowOverrideHex] = useState<string | null>(null);
  const [eyeshadowOverrideLabel, setEyeshadowOverrideLabel] = useState<string | null>(null);
  const [eyeshadowRequestKey, setEyeshadowRequestKey] = useState(0);
  const [scanStartedAtMs, setScanStartedAtMs] = useState<number | null>(null);

  const [quickTryOnProduct, setQuickTryOnProduct] = useState<MatchedProduct | null>(null);
  const [savedIds, setSavedIds] = useState<Set<number>>(() => loadSavedProductIds());
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [devConsoleOpen, setDevConsoleOpen] = useState(false);
  const [debugSeedOverride, setDebugSeedOverride] = useState<string | null>(null);
  const [pulsingMobileStep, setPulsingMobileStep] = useState<GuidedStep | null>(null);
  const mobilePulseTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: ToastTone = "info") => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = ++toastSeqRef.current;
    setToast({ id, text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const clearProgressTimers = useCallback(() => {
    progressTimersRef.current.forEach((id) => window.clearTimeout(id));
    progressTimersRef.current = [];
  }, []);

  const clearScanTimers = useCallback(() => {
    scanTimersRef.current.forEach((id) => window.clearTimeout(id));
    scanTimersRef.current = [];
  }, []);

  const handleSkipScan = useCallback(() => {
    skipScanRequestedRef.current = true;
    clearScanTimers();
    setScanPhase(null);
    triggerHaptic("soft");
  }, [clearScanTimers]);

  const beginProgress = useCallback(
    (initialStageLabel: string) => {
      clearProgressTimers();
      setProgressVisible(true);
      setProgressValue(0.18);
      setProcessingLabel(initialStageLabel);

      const t1 = window.setTimeout(() => {
        setProgressValue((p) => (p < 0.58 ? 0.58 : p));
      }, 220);
      const t2 = window.setTimeout(() => {
        setProgressValue((p) => (p < 0.82 ? 0.82 : p));
      }, 900);
      progressTimersRef.current.push(t1, t2);
    },
    [clearProgressTimers]
  );

  const finishProgress = useCallback(() => {
    clearProgressTimers();
    setProgressValue(1);
    const hideTimer = window.setTimeout(() => {
      setProgressVisible(false);
      const resetTimer = window.setTimeout(() => setProgressValue(0), 260);
      progressTimersRef.current.push(resetTimer);
    }, 280);
    progressTimersRef.current.push(hideTimer);
  }, [clearProgressTimers]);

  useEffect(() => {
    return () => {
      clearProgressTimers();
      clearScanTimers();
      if (uploadedObjectUrlRef.current) {
        URL.revokeObjectURL(uploadedObjectUrlRef.current);
        uploadedObjectUrlRef.current = null;
      }
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (mobilePulseTimerRef.current !== null) window.clearTimeout(mobilePulseTimerRef.current);
    };
  }, [clearProgressTimers, clearScanTimers]);

  const handleToggleSave = useCallback(
    (id: number) => {
      const removing = savedIds.has(id);
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        const arr = Array.from(next);
        try {
          window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(arr));
        } catch {
          // Ignore storage quota errors
        }
        void defaultLocalProfileStore.setSavedProductIds(arr).then(setProfile);
        return next;
      });
      showToast(
        removing ? "Đã bỏ lưu sản phẩm" : "Đã lưu vào tủ đồ yêu thích",
        removing ? "info" : "heart"
      );
    },
    [savedIds, showToast]
  );

  const handleUpdatePreferences = useCallback((partial: Partial<UserBeautyPreferences>) => {
    if (partial.occasion) setOccasion(partial.occasion);
    if (partial.texture) setTexture(partial.texture);
    if (partial.wbMethod) setWbMethod(partial.wbMethod);
    if (partial.catalogIlluminant) setCatalogIlluminant(partial.catalogIlluminant);
    void defaultLocalProfileStore.setPreferences(partial).then(setProfile);
  }, []);

  const handleOccasionChange = useCallback(
    (next: OccasionType) => {
      handleUpdatePreferences({ occasion: next });
      const labels: Record<OccasionType, string> = {
        daily: "Đi học",
        office: "Đi chơi",
        glam: "Đi tiệc",
      };
      showToast(`Đã chuyển bảng màu: ${labels[next]}`, "setting");
    },
    [handleUpdatePreferences, showToast]
  );

  const handleTextureChange = useCallback(
    (next: SkinTextureType) => {
      handleUpdatePreferences({ texture: next });
      const labels: Record<SkinTextureType, string> = {
        combination: "Da hỗn hợp",
        oily: "Da dầu",
        dry: "Da khô",
      };
      showToast(`Đã cập nhật loại da: ${labels[next]}`, "setting");
    },
    [handleUpdatePreferences, showToast]
  );

  const handleWbMethodChange = useCallback(
    (next: WhiteBalanceMethod) => {
      handleUpdatePreferences({ wbMethod: next });
      const labels: Record<WhiteBalanceMethod, string> = {
        adaptive: "Thích ứng (Mặc định)",
        planckian_grey_edge: "Planckian Grey-Edge",
        planckian_sog: "Shades-of-Gray",
        none: "Giữ ánh sáng gốc",
      };
      showToast(`Cân bằng sáng: ${labels[next]}`, "setting");
    },
    [handleUpdatePreferences, showToast]
  );

  const handleCatalogIlluminantChange = useCallback(
    (next: IlluminantName) => {
      handleUpdatePreferences({ catalogIlluminant: next });
      showToast(`Chuẩn ánh sáng bảng màu: ${next}`, "setting");
    },
    [handleUpdatePreferences, showToast]
  );

  const handleToggleMeshPreview = useCallback(() => {
    setShowOverlay((prev) => !prev);
  }, []);

  const switchStep = useCallback(
    (step: GuidedStep) => {
      const token = processTokenRef.current;
      const hasActiveReport = Boolean(imageBuffer);
      if (step === "verdict" && hasActiveReport && token > 0) {
        visitedVerdictTokenRef.current = token;
      }
      const milestone = resolveFlowMilestoneHaptic({
        fromStep: activeStep,
        toStep: step,
        hasReport: hasActiveReport,
        visitedVerdict: token > 0 && visitedVerdictTokenRef.current === token,
        journeyCompletedForPortrait: token > 0 && completedJourneyTokenRef.current === token,
      });
      triggerHaptic(milestone.style);
      if (milestone.completesThreeStepFlow && token > 0) {
        completedJourneyTokenRef.current = token;
        showToast("Sẵn sàng thử màu trên khuôn mặt", "success");
      }
      setActiveStep(step);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [activeStep, imageBuffer, showToast]
  );

  const handleMobileStepPress = useCallback(
    (step: GuidedStep) => {
      if (mobilePulseTimerRef.current !== null) {
        window.clearTimeout(mobilePulseTimerRef.current);
      }
      setPulsingMobileStep(step);
      mobilePulseTimerRef.current = window.setTimeout(() => {
        setPulsingMobileStep((current) => (current === step ? null : current));
        mobilePulseTimerRef.current = null;
      }, 170);
      switchStep(step);
    },
    [switchStep]
  );

  const processLoadedBuffer = useCallback(
    async (buf: LoadedImageBuffer) => {
      const token = ++processTokenRef.current;
      secondCheckTokenRef.current += 1;
      setSkinShadeId(null);
      setExtraPhotos([]);
      setPendingSecondCheck(null);
      setLastOutdoorCheckPass(null);
      setIsCheckingSecondPhoto(false);
      clearScanTimers();
      skipScanRequestedRef.current = false;
      setScanStartedAtMs((prev) => prev ?? performance.now());
      const autoBox = detectInitialFaceBox(buf.rgba, buf.width, buf.height);
      setImageBuffer(buf);
      setPendingPreviewSrc(null);
      setDetailProduct(null);
      setIsDecodingImage(false);
      setScanPhase("landmarks");
      setFaceBox(autoBox);
      setNeuralLandmarks(null);
      setEnhancementStats(null);
      setLandmarkStatus("loading");
      setFaceDetection("pending");
      setProgressValue((p) => Math.max(p, 0.45));
      setProcessingLabel("Đang định vị đường nét khuôn mặt…");

      let outcome: FaceDetectionOutcome = "unavailable";
      try {
        const { landmarks, enhancement, faceCount } = await detectNeuralFaceLandmarks(
          buf.rgba,
          buf.width,
          buf.height
        );
        if (token !== processTokenRef.current) return;
        setEnhancementStats(enhancement);
        setScanPhase("analyzing");
        setProcessingLabel("Đang phân tích ánh sáng, sắc da và màu tóc…");
        setProgressValue(0.92);
        if (faceCount > 1) {
          outcome = "multiple_faces";
          setNeuralLandmarks(null);
          setLandmarkStatus("fallback");
        } else if (landmarks && landmarks.length >= 468) {
          outcome = "found";
          setNeuralLandmarks(landmarks);
          setLandmarkStatus("neural");
        } else {
          outcome = "not_found";
          setNeuralLandmarks(null);
          setLandmarkStatus("fallback");
        }
      } catch {
        if (token !== processTokenRef.current) return;
        outcome = "unavailable";
        setNeuralLandmarks(null);
        setLandmarkStatus("fallback");
      } finally {
        if (token === processTokenRef.current) {
          setFaceDetection(outcome);
          finishProgress();
          clearScanTimers();
          // Reveal result immediately once real MediaPipe + CIELAB pipeline finishes (zero fake delay movie)
          const tReveal = window.setTimeout(() => {
            if (token !== processTokenRef.current) return;
            setScanPhase(null);
            setScanStartedAtMs(null);
            if (outcome === "found") {
              visitedVerdictTokenRef.current = token;
              triggerHaptic("step_complete");
              showToast("Phân tích xong — xem kết quả", "success");
            } else if (outcome === "multiple_faces") {
              showToast("Có nhiều hơn 1 khuôn mặt trong ảnh", "info");
            } else if (outcome === "not_found") {
              showToast("Không thấy rõ khuôn mặt trong ảnh", "info");
            }
          }, 40);
          scanTimersRef.current.push(tReveal);
        }
      }
    },
    [clearScanTimers, finishProgress, showToast]
  );

  const handleClearPortrait = useCallback(() => {
    processTokenRef.current += 1;
    clearScanTimers();
    skipScanRequestedRef.current = false;
    if (uploadedObjectUrlRef.current) {
      URL.revokeObjectURL(uploadedObjectUrlRef.current);
      uploadedObjectUrlRef.current = null;
    }
    setImageBuffer(null);
    setPendingPreviewSrc(null);
    setIsDecodingImage(false);
    setScanPhase(null);
    setImageError(null);
    setFaceDetection("pending");
    setActiveDemoId(null);
    setNeuralLandmarks(null);
    setEnhancementStats(null);
    setLandmarkStatus("fallback");
    setDetailProduct(null);
    setInspectedLipstick(null);
    setTryOnBlushId(null);
    setTryOnEyeshadowId(null);
    secondCheckTokenRef.current += 1;
    setSkinShadeId(null);
    setExtraPhotos([]);
    setPendingSecondCheck(null);
    setLastOutdoorCheckPass(null);
    setIsCheckingSecondPhoto(false);
    setActiveStep("photo");
    finishProgress();
    showToast("Sẵn sàng chọn ảnh khác", "info");
  }, [clearScanTimers, finishProgress, showToast]);

  const analyzeSecondPhotoBuffer = useCallback(
    async (buf: LoadedImageBuffer) => {
      const checkToken = ++secondCheckTokenRef.current;
      setIsCheckingSecondPhoto(true);
      try {
        const autoBox = detectInitialFaceBox(buf.rgba, buf.width, buf.height);
        let secondLandmarks: Array<[number, number, number]> | null = null;
        let faceCount = 1;
        try {
          const detected = await detectNeuralFaceLandmarks(buf.rgba, buf.width, buf.height);
          faceCount = detected.faceCount;
          if (detected.faceCount === 1 && detected.landmarks && detected.landmarks.length >= 468) {
            secondLandmarks = detected.landmarks;
          }
        } catch {
          secondLandmarks = null;
        }
        if (checkToken !== secondCheckTokenRef.current) return;
        if (faceCount > 1) {
          showToast("Ảnh thứ 2 có nhiều hơn 1 khuôn mặt — hãy chọn ảnh 1 người.", "info");
          return;
        }
        const secondReport = runPortraitAnalysisPipeline(
          buf.rgba,
          buf.width,
          buf.height,
          autoBox,
          {
            wbMethod,
            occasion,
            texture,
            neuralLandmarks: secondLandmarks,
            seed: debugSeedOverride !== null ? debugSeedOverride : undefined,
          }
        );
        const outdoorCheck = evaluateSecondPhotoOutdoorLighting(secondReport);
        if (!outdoorCheck.passesOutdoorCct) {
          // Hold Photo 2 BEFORE weighted fusion so the user sees exact CCT 5000K-6500K diagnostics.
          setLastOutdoorCheckPass(null);
          setPendingSecondCheck({
            buffer: buf,
            report: secondReport,
            landmarks: secondLandmarks,
            faceBox: autoBox,
            check: outdoorCheck,
          });
          showToast(outdoorCheck.headlineVi, "info");
          return;
        }
        // Photo 2 passed outdoor daylight verification (CCT 5000K-6500K) -> proceed with merge/fusion.
        setPendingSecondCheck(null);
        setLastOutdoorCheckPass(outdoorCheck);
        setExtraPhotos((prev) => [
          ...prev,
          { buffer: buf, report: secondReport, landmarks: secondLandmarks, faceBox: autoBox },
        ]);
        showToast(outdoorCheck.headlineVi, "success");
      } catch {
        if (checkToken === secondCheckTokenRef.current) {
          showToast("Không đọc được ảnh thứ 2 để đối chiếu.", "info");
        }
      } finally {
        if (checkToken === secondCheckTokenRef.current) {
          setIsCheckingSecondPhoto(false);
        }
      }
    },
    [wbMethod, occasion, texture, debugSeedOverride, showToast]
  );

  const handleApprovePendingSecondPhoto = useCallback(() => {
    if (!pendingSecondCheck) return;
    const { buffer, report: secondReport, landmarks, faceBox: secondBox } = pendingSecondCheck;
    setPendingSecondCheck(null);
    setLastOutdoorCheckPass(null);
    setExtraPhotos((prev) => [
      ...prev,
      { buffer, report: secondReport, landmarks, faceBox: secondBox },
    ]);
    showToast("Đã thêm ảnh 2 vào nhóm ảnh để đối chiếu thận trọng.", "info");
  }, [pendingSecondCheck, showToast]);

  const handleDismissPendingSecondPhoto = useCallback(() => {
    setPendingSecondCheck(null);
  }, []);

  const handleDismissOutdoorCheckPass = useCallback(() => {
    setLastOutdoorCheckPass(null);
  }, []);

  const handleRemovePoolPhoto = useCallback(
    (index: number) => {
      secondCheckTokenRef.current += 1;
      setIsCheckingSecondPhoto(false);
      if (index > 0) {
        setExtraPhotos((prev) => prev.filter((_, i) => i !== index - 1));
        return;
      }
      if (extraPhotos.length === 0) {
        handleClearPortrait();
        return;
      }
      // Removing photo 1: the next photo becomes the primary one.
      const [next, ...rest] = extraPhotos;
      processTokenRef.current += 1;
      setImageBuffer(next.buffer);
      setActiveDemoId(null);
      setFaceBox(next.faceBox);
      setNeuralLandmarks(next.landmarks);
      setLandmarkStatus(next.landmarks ? "neural" : "fallback");
      setFaceDetection("found");
      setScanPhase(null);
      setIsDecodingImage(false);
      setExtraPhotos(rest);
      setViewportMode("corrected");
    },
    [extraPhotos, handleClearPortrait]
  );

  const handleResetFaceBox = useCallback(() => {
    if (!imageBuffer) {
      setFaceBox(DEFAULT_FACE_BOX);
    } else {
      setFaceBox(detectInitialFaceBox(imageBuffer.rgba, imageBuffer.width, imageBuffer.height));
    }
    showToast("Đã đặt lại khung khuôn mặt mặc định", "setting");
  }, [imageBuffer, showToast]);

  const loadDemoPreset = useCallback(
    (preset: DemoPortraitPreset) => {
      setImageError(null);
      setActiveDemoId(preset.id);
      setPendingPreviewSrc(preset.url);
      setIsDecodingImage(true);
      setScanStartedAtMs(performance.now());
      setScanPhase("decoding");
      setLandmarkStatus("loading");
      beginProgress("Đang mở ảnh mẫu…");
      if (!quickTryOnProduct && activeStep === "photo") {
        setActiveStep("verdict");
      }

      const loadFromUrl = (url: string, label: string, fallbackUrl?: string) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            if (uploadedObjectUrlRef.current) {
              URL.revokeObjectURL(uploadedObjectUrlRef.current);
              uploadedObjectUrlRef.current = null;
            }
            const rawBuf = imageElementToBuffer(
              img,
              label,
              512,
              preset.simulatedCctK === undefined ? url : undefined
            );
            const buf: LoadedImageBuffer =
              preset.simulatedCctK !== undefined
                ? {
                    ...rawBuf,
                    rgba: simulateIndoorLightingRgba(rawBuf.rgba, preset.simulatedCctK),
                  }
                : rawBuf;
            setInspectedLipstick(null);
            setTryOnBlushId(null);
            setTryOnEyeshadowId(null);
            setViewportMode("corrected");
            void processLoadedBuffer(buf);
            if (!quickTryOnProduct && activeStep === "photo") {
              setActiveStep("verdict");
            }
          } catch (err) {
            setImageError(err instanceof Error ? err.message : "Không đọc được ảnh mẫu.");
            setIsDecodingImage(false);
            setScanPhase(null);
            setLandmarkStatus("fallback");
            finishProgress();
          }
        };
        img.onerror = () => {
          if (fallbackUrl) {
            loadFromUrl(fallbackUrl, "Ảnh mẫu dự phòng");
          } else {
            setImageError("Không tải được ảnh mẫu.");
            setIsDecodingImage(false);
            setScanPhase(null);
            setLandmarkStatus("fallback");
            finishProgress();
          }
        };
        img.src = url;
      };

      loadFromUrl(preset.url, preset.label, sampleFaceUrl);
    },
    [beginProgress, finishProgress, processLoadedBuffer, quickTryOnProduct, activeStep]
  );

  const loadSecondDemoPreset = useCallback(
    (preset: DemoPortraitPreset) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const rawBuf = imageElementToBuffer(
            img,
            preset.label,
            512,
            preset.simulatedCctK === undefined ? preset.url : undefined
          );
          const buf: LoadedImageBuffer =
            preset.simulatedCctK !== undefined
              ? {
                  ...rawBuf,
                  rgba: simulateIndoorLightingRgba(rawBuf.rgba, preset.simulatedCctK),
                }
              : rawBuf;
          void analyzeSecondPhotoBuffer(buf);
        } catch {
          showToast("Không tải được ảnh mẫu thứ 2.", "info");
        }
      };
      img.onerror = () => {
        showToast("Không tải được ảnh mẫu thứ 2.", "info");
      };
      img.src = preset.url;
    },
    [analyzeSecondPhotoBuffer, showToast]
  );

  const handleCycleDemoPortrait = useCallback(() => {
    const currentIdx = DEMO_PORTRAIT_PRESETS.findIndex((p) => p.id === activeDemoId);
    const nextPreset = DEMO_PORTRAIT_PRESETS[(currentIdx + 1) % DEMO_PORTRAIT_PRESETS.length];
    loadDemoPreset(nextPreset);
  }, [activeDemoId, loadDemoPreset]);

  const handleRunSeededSuite = useCallback(
    async (suiteSeed: string): Promise<SeededSuiteSummary> => {
      const loadImageUrl = (url: string): Promise<HTMLImageElement> =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`Could not load preset image: ${url}`));
          img.src = url;
        });

      const rows: SeededSuitePresetOutcome[] = [];
      for (const preset of DEMO_PORTRAIT_PRESETS) {
        const startedAt = performance.now();
        try {
          const img = await loadImageUrl(preset.url);
          const rawBuf = imageElementToBuffer(img, preset.label);
          const buf: LoadedImageBuffer =
            preset.simulatedCctK !== undefined
              ? {
                  ...rawBuf,
                  rgba: simulateIndoorLightingRgba(rawBuf.rgba, preset.simulatedCctK),
                }
              : rawBuf;
          const autoBox = detectInitialFaceBox(buf.rgba, buf.width, buf.height);
          let landmarks: Array<[number, number, number]> | null = null;
          try {
            const lmResult = await detectNeuralFaceLandmarks(buf.rgba, buf.width, buf.height);
            if (lmResult.faceCount === 1 && lmResult.landmarks && lmResult.landmarks.length >= 468) {
              landmarks = lmResult.landmarks;
            }
          } catch {
            landmarks = null;
          }

          const suiteReport = runPortraitAnalysisPipeline(
            buf.rgba,
            buf.width,
            buf.height,
            autoBox,
            {
              wbMethod,
              occasion,
              texture,
              neuralLandmarks: landmarks,
              seed: suiteSeed,
            }
          );

          rows.push({
            presetId: preset.id,
            label: preset.label,
            subtitle: preset.subtitle,
            status: "ok",
            seed: suiteReport.determinism?.seed ?? 0,
            inputHash: suiteReport.determinism?.inputHash ?? "00000000",
            outputHash: suiteReport.determinism?.outputHash ?? "00000000",
            estimatedCctK: suiteReport.whiteBalance.estimatedCctK,
            offLocusDeg: suiteReport.whiteBalance.offLocusDeg,
            signedDuv: suiteReport.whiteBalance.signedDuv ?? null,
            duvTint: suiteReport.whiteBalance.duvTint ?? "neutral",
            duvCorrectionApplied: Boolean(suiteReport.whiteBalance.duvCorrectionApplied),
            sideShadowAsymmetry: suiteReport.whiteBalance.sideShadowAsymmetry ?? 0,
            shadowSideFiltered: Boolean(suiteReport.whiteBalance.shadowSideFiltered),
            lightingCondition: suiteReport.whiteBalance.lightingCondition ?? "daylight",
            skinLab: [
              suiteReport.skinMetrics.L_star,
              suiteReport.skinMetrics.a_star,
              suiteReport.skinMetrics.b_star,
            ],
            itaDeg: suiteReport.skinMetrics.ITA_deg,
            season: suiteReport.season.season,
            resolutionLevel: suiteReport.season.resolution.level,
            undertone: suiteReport.season.undertone,
            faceShape: suiteReport.faceShape.primary,
            landmarkSource: suiteReport.landmarkSource,
            landmarkCount: suiteReport.landmarkCount,
            verifiedSkinPixels: suiteReport.skinEvidence.verifiedSkinPixels,
            targetLipHex: suiteReport.blendedTargets.lip,
            durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
          });
        } catch (err) {
          rows.push({
            presetId: preset.id,
            label: preset.label,
            subtitle: preset.subtitle,
            status: "error",
            error: err instanceof Error ? err.message : "Preset analysis failed",
            seed: 0,
            inputHash: "00000000",
            outputHash: "00000000",
            estimatedCctK: null,
            offLocusDeg: null,
            signedDuv: null,
            duvTint: "neutral",
            duvCorrectionApplied: false,
            sideShadowAsymmetry: 0,
            shadowSideFiltered: false,
            lightingCondition: "daylight",
            skinLab: [0, 0, 0],
            itaDeg: 0,
            season: "—",
            resolutionLevel: "—",
            undertone: "—",
            faceShape: "—",
            landmarkSource: "fallback_box",
            landmarkCount: 0,
            verifiedSkinPixels: 0,
            targetLipHex: "#888888",
            durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
          });
        }
      }
      return summarizeSeededSuiteRun(rows, suiteSeed, wbMethod);
    },
    [wbMethod, occasion, texture]
  );

  useEffect(() => {
    try {
      setProducts(parseProductCatalogCsv(productCatalogCsv));
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : "Không tải được danh sách mỹ phẩm.");
    }

    let cancelled = false;
    void defaultLocalProfileStore.loadSnapshot().then((snapshot) => {
      if (cancelled) return;
      setProfile(snapshot);
      setSavedIds(new Set(snapshot.savedProductIds));
      setOccasion(snapshot.preferences.occasion);
      setTexture(snapshot.preferences.texture);
      setWbMethod(snapshot.preferences.wbMethod);
      setCatalogIlluminant(snapshot.preferences.catalogIlluminant);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && devConsoleOpen) {
        setDevConsoleOpen(false);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        isDevConsoleShortcut({
          key: event.key,
          code: event.code,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
          targetTagName: target?.tagName ?? null,
          isContentEditable: target?.isContentEditable ?? false,
        })
      ) {
        event.preventDefault();
        setDevConsoleOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [devConsoleOpen]);

  const handleDeleteAnalysis = useCallback(
    (id: string) => {
      void defaultLocalProfileStore.deleteAnalysis(id).then((snap) => {
        setProfile(snap);
        showToast("Đã xóa mục lịch sử phân tích", "info");
      });
    },
    [showToast]
  );

  const handleDeletePalette = useCallback(
    (id: string) => {
      void defaultLocalProfileStore.deletePalette(id).then((snap) => {
        setProfile(snap);
        showToast("Đã xóa bảng màu đã lưu", "info");
      });
    },
    [showToast]
  );

  const handleClearAllLocalData = useCallback(() => {
    void defaultLocalProfileStore.clearAll().then((snap) => {
      setProfile(snap);
      setSavedIds(new Set());
      setOccasion(DEFAULT_USER_PREFERENCES.occasion);
      setTexture(DEFAULT_USER_PREFERENCES.texture);
      setWbMethod(DEFAULT_USER_PREFERENCES.wbMethod);
      setCatalogIlluminant(DEFAULT_USER_PREFERENCES.catalogIlluminant);
      try {
        window.localStorage.removeItem(SAVED_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      showToast("Đã xóa toàn bộ dữ liệu cá nhân trên thiết bị", "info");
    });
  }, [showToast]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const isSecondCheck = pendingSecondPhotoRef.current;
    pendingSecondPhotoRef.current = false;

    if (isSecondCheck) {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const buf = imageElementToBuffer(img, file.name, 512);
          void analyzeSecondPhotoBuffer(buf);
        } catch {
          showToast("Không xử lý được ảnh thứ 2.", "info");
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        showToast("Tệp ảnh thứ 2 không hợp lệ.", "info");
      };
      img.src = objectUrl;
      event.target.value = "";
      return;
    }

    setImageError(null);
    setActiveDemoId(null);
    setIsDecodingImage(true);
    setScanStartedAtMs(performance.now());
    setScanPhase("decoding");
    setLandmarkStatus("loading");
    beginProgress("Đang mở ảnh gốc…");
    if (!quickTryOnProduct) {
      setActiveStep("verdict");
    }

    if (uploadedObjectUrlRef.current) {
      URL.revokeObjectURL(uploadedObjectUrlRef.current);
      uploadedObjectUrlRef.current = null;
    }
    const objectUrl = URL.createObjectURL(file);
    uploadedObjectUrlRef.current = objectUrl;
    setPendingPreviewSrc(objectUrl);
    const img = new Image();
    img.onload = () => {
      try {
        const buf = imageElementToBuffer(img, file.name, 512, objectUrl);
        setInspectedLipstick(null);
        setTryOnBlushId(null);
        setTryOnEyeshadowId(null);
        setViewportMode("corrected");
        void processLoadedBuffer(buf);
        if (!quickTryOnProduct) {
          setActiveStep("verdict");
        }
      } catch (err) {
        if (uploadedObjectUrlRef.current === objectUrl) {
          URL.revokeObjectURL(objectUrl);
          uploadedObjectUrlRef.current = null;
        }
        setPendingPreviewSrc(null);
        setImageError(err instanceof Error ? err.message : "Không xử lý được ảnh tải lên.");
        setIsDecodingImage(false);
        setScanPhase(null);
        setLandmarkStatus("fallback");
        finishProgress();
      }
    };
    img.onerror = () => {
      if (uploadedObjectUrlRef.current === objectUrl) {
        URL.revokeObjectURL(objectUrl);
        uploadedObjectUrlRef.current = null;
      }
      setPendingPreviewSrc(null);
      setImageError("Tệp ảnh không hợp lệ (hãy chọn JPG, PNG hoặc WebP).");
      setIsDecodingImage(false);
      setScanPhase(null);
      setLandmarkStatus("fallback");
      finishProgress();
    };
    img.src = objectUrl;
    event.target.value = "";
  };

  const handleCapturedCameraFrame = useCallback(
    (frame: CapturedCameraFrame) => {
      if (pendingSecondPhotoRef.current) {
        pendingSecondPhotoRef.current = false;
        void analyzeSecondPhotoBuffer({
          ...frame,
          naturalWidth: frame.width,
          naturalHeight: frame.height,
        });
        return;
      }

      if (uploadedObjectUrlRef.current) {
        URL.revokeObjectURL(uploadedObjectUrlRef.current);
        uploadedObjectUrlRef.current = null;
      }
      setImageError(null);
      setActiveDemoId(null);
      setIsDecodingImage(false);
      setScanStartedAtMs(performance.now());
      setLandmarkStatus("loading");
      beginProgress("Đang định vị đường nét khuôn mặt…");
      setInspectedLipstick(null);
      setTryOnBlushId(null);
      setTryOnEyeshadowId(null);
      setViewportMode("corrected");
      if (!quickTryOnProduct) {
        setActiveStep("verdict");
      }
      void processLoadedBuffer({
        ...frame,
        naturalWidth: frame.width,
        naturalHeight: frame.height,
      });
    },
    [analyzeSecondPhotoBuffer, beginProgress, processLoadedBuffer, quickTryOnProduct]
  );

  const openGalleryPicker = useCallback(() => {
    pendingSecondPhotoRef.current = false;
    triggerNativePhotoInput(galleryInputRef.current);
  }, []);

  const openLiveCamera = useCallback(() => {
    pendingSecondPhotoRef.current = false;
    setCameraCapturePurpose("primary");
    setCameraWhitePaperMode(false);
    const strategy = resolveCameraCaptureStrategy(getRuntimeCameraPlatformEnv());
    if (strategy === "native_photo_input") {
      // iPhone/iOS: synchronously trigger native photo-only camera capture so iOS NEVER opens a fullscreen video player
      triggerNativePhotoInput(cameraInputRef.current);
      return;
    }
    setCameraModalOpen(true);
  }, []);

  const openLiveCameraWithWhitePaper = useCallback(() => {
    pendingSecondPhotoRef.current = false;
    setCameraCapturePurpose("primary");
    setCameraWhitePaperMode(true);
    const strategy = resolveCameraCaptureStrategy(getRuntimeCameraPlatformEnv());
    if (strategy === "native_photo_input") {
      triggerNativePhotoInput(cameraInputRef.current);
      return;
    }
    setCameraModalOpen(true);
  }, []);

  const openPrimaryPhotoSheet = useCallback(() => {
    setPhotoPickerMode("primary");
    setPhotoSheetOpen(true);
  }, []);

  const handleStartSecondPhotoCheck = useCallback(() => {
    setPhotoPickerMode("second_check");
    setPhotoSheetOpen(true);
  }, []);

  const rawReport: ConsultationReport | null = useMemo(() => {
    if (!imageBuffer) return null;
    return runPortraitAnalysisPipeline(
      imageBuffer.rgba,
      imageBuffer.width,
      imageBuffer.height,
      faceBox,
      {
        wbMethod,
        occasion,
        texture,
        neuralLandmarks,
        seed: debugSeedOverride !== null ? debugSeedOverride : undefined,
      }
    );
  }, [imageBuffer, faceBox, wbMethod, occasion, texture, neuralLandmarks, debugSeedOverride]);

  const analysisValidity = useMemo(
    () =>
      rawReport
        ? assessAnalysisValidity({ faceDetection, skinEvidence: rawReport.skinEvidence })
        : null,
    [rawReport, faceDetection]
  );
  const primaryReport = analysisValidity?.status === "reject" ? null : rawReport;
  const photoPool = useMemo(
    () =>
      primaryReport
        ? mergePhotoPool([primaryReport, ...extraPhotos.map((p) => p.report)], {
            occasion,
            texture,
          })
        : null,
    [primaryReport, extraPhotos, occasion, texture]
  );
  const pooledReport = photoPool?.merged ?? primaryReport;
  // The picked skin shade replaces the photo's brightness guess on every screen (memory only).
  const report = useMemo(
    () => (pooledReport && skinShadeId ? applySkinShadePick(pooledReport, skinShadeId) : pooledReport),
    [pooledReport, skinShadeId]
  );
  // The merged report is built on one photo: draw that photo's picture and face box together.
  const baseIndex = photoPool?.baseIndex ?? 0;
  const baseExtra = baseIndex > 0 ? (extraPhotos[baseIndex - 1] ?? null) : null;
  const activeFaceBox = baseExtra ? baseExtra.faceBox : faceBox;
  const activeImageBuffer = baseExtra ? baseExtra.buffer : imageBuffer;
  const lightingComplement: LightingComplementAdvice | null = useMemo(
    () => (report ? diagnoseLightingComplement(report) : null),
    [report]
  );
  const analysisConfidence = useMemo(
    () => (report ? computeAnalysisConfidence(report) : null),
    [report]
  );

  const isProcessingPortrait = isDecodingImage && !report;

  const activeHarmonyBundle = useMemo(() => {
    if (!report) return null;
    return buildSeasonColorHarmonies(report.season.season, report.blendedTargets);
  }, [report]);

  const activeHarmony = useMemo(() => {
    if (!activeHarmonyBundle) return null;
    return (
      activeHarmonyBundle.palettes.find((item) => item.id === occasion) ??
      activeHarmonyBundle.palettes[0] ??
      null
    );
  }, [activeHarmonyBundle, occasion]);

  const occasionTargets = useMemo(() => {
    if (!report) return null;
    if (!activeHarmony) return report.blendedTargets;
    return {
      lip: activeHarmony.lipstick.hex,
      blush: activeHarmony.blush.hex,
      eyeshadow: activeHarmony.eyeshadow.hex,
    };
  }, [report, activeHarmony]);

  const topMatches = useMemo(() => {
    if (!report || !occasionTargets || products.length === 0) {
      return { lipsticks: [], blushes: [], eyeshadows: [] };
    }
    return {
      lipsticks: matchProducts(occasionTargets.lip, products, {
        productType: "lipstick",
        lipBaseLab: report.lipMetrics.lipBaseLab,
        topK: 300,
        catalogIlluminant,
      }),
      blushes: matchProducts(occasionTargets.blush, products, {
        productType: "blush",
        topK: 40,
        catalogIlluminant,
      }),
      eyeshadows: matchProducts(occasionTargets.eyeshadow, products, {
        productType: "eyeshadow",
        topK: 40,
        catalogIlluminant,
      }),
    };
  }, [report, occasionTargets, products, catalogIlluminant]);

  const quickTryOnPool: MatchedProduct[] = useMemo(() => {
    if (
      report &&
      (topMatches.lipsticks.length > 0 ||
        topMatches.blushes.length > 0 ||
        topMatches.eyeshadows.length > 0)
    ) {
      return [...topMatches.lipsticks, ...topMatches.blushes, ...topMatches.eyeshadows];
    }
    return products
      .filter(
        (p) =>
          p.product_type === "lipstick" ||
          p.product_type === "blush" ||
          p.product_type === "eyeshadow"
      )
      .map((p) => catalogProductToBrowseItem(p));
  }, [report, topMatches, products]);

  const sortedSeasons = useMemo(() => {
    if (!report) return [];
    return (Object.keys(report.season.probabilities) as SeasonName[])
      .map((name) => ({ name, prob: report.season.probabilities[name] }))
      .sort((a, b) => b.prob - a.prob);
  }, [report]);

  const skinSwatchHex = useMemo(() => {
    if (!report) return "#E6C7B5";
    return rgbToHex(
      labToRgb([report.skinMetrics.L_star, report.skinMetrics.a_star, report.skinMetrics.b_star])
    );
  }, [report]);

  const shareCardSwatches: ShareCardSwatch[] = useMemo(() => {
    const activeLipHex =
      shareCardMakeupOverride?.lipEnabled && shareCardMakeupOverride.lipHex
        ? shareCardMakeupOverride.lipHex
        : inspectedLipstick
          ? inspectedLipstick.renderedHex ?? inspectedLipstick.hex
          : activeHarmony?.lipstick.hex ?? report?.blendedTargets.lip ?? "#B8665E";
    const activeLipLabel = inspectedLipstick
      ? `${inspectedLipstick.brand} · ${inspectedLipstick.shade}`
      : activeHarmony?.lipstick.shadeLabel ?? "Sắc son hợp da";

    const activeBlushItem = topMatches.blushes.find((b) => b.id === tryOnBlushId) ?? null;
    const activeBlushHex =
      shareCardMakeupOverride?.blushEnabled && shareCardMakeupOverride.blushHex
        ? shareCardMakeupOverride.blushHex
        : activeBlushItem?.hex ?? activeHarmony?.blush.hex ?? report?.blendedTargets.blush ?? "#D99A8E";
    const activeBlushLabel = activeBlushItem
      ? activeBlushItem.shade
      : activeHarmony?.blush.shadeLabel ?? "Sắc má tự nhiên";

    const activeEyeItem = topMatches.eyeshadows.find((e) => e.id === tryOnEyeshadowId) ?? null;
    const activeEyeHex =
      shareCardMakeupOverride?.eyeshadowEnabled && shareCardMakeupOverride.eyeshadowHex
        ? shareCardMakeupOverride.eyeshadowHex
        : eyeshadowOverrideHex ??
          activeEyeItem?.hex ??
          activeHarmony?.eyeshadow.hex ??
          report?.blendedTargets.eyeshadow ??
          "#9D8173";
    const activeEyeLabel =
      eyeshadowOverrideLabel ??
      activeEyeItem?.shade ??
      activeHarmony?.eyeshadow.shadeLabel ??
      "Sắc mắt hài hòa";

    if (!report) return [];
    return [
      {
        roleLabel: activeHarmony?.lipstick.roleLabel ?? "Son môi",
        shadeLabel: activeLipLabel,
        hex: activeLipHex,
      },
      {
        roleLabel: activeHarmony?.blush.roleLabel ?? "Má hồng",
        shadeLabel: activeBlushLabel,
        hex: activeBlushHex,
      },
      {
        roleLabel: activeHarmony?.eyeshadow.roleLabel ?? "Phấn mắt",
        shadeLabel: activeEyeLabel,
        hex: activeEyeHex,
      },
    ];
  }, [
    activeHarmony,
    report,
    shareCardMakeupOverride,
    inspectedLipstick,
    topMatches.blushes,
    topMatches.eyeshadows,
    tryOnBlushId,
    tryOnEyeshadowId,
    eyeshadowOverrideHex,
    eyeshadowOverrideLabel,
  ]);

  useEffect(() => {
    if (!report || !imageBuffer) return;
    if (faceDetection === "pending") return;
    const token = processTokenRef.current;
    if (token === 0 || lastRecordedTokenRef.current === token) return;
    lastRecordedTokenRef.current = token;

    const conf = computeAnalysisConfidence(report);
    const entry = {
      id: `an-${Date.now()}-${token}`,
      createdAt: new Date().toISOString(),
      sourceLabel: imageBuffer.sourceLabel,
      isDemo: activeDemoId !== null,
      season: report.season.season,
      undertone: report.season.undertone,
      skinHex: skinSwatchHex,
      lipHex: report.lipMetrics.lipBaseHex,
      itaDeg: report.skinMetrics.ITA_deg,
      itaCategory: report.skinMetrics.ITA_category,
      faceShape: report.faceShape.primary,
      reliabilityScore: conf.score,
      L_star: report.skinMetrics.L_star,
      a_star: report.skinMetrics.a_star,
      b_star: report.skinMetrics.b_star,
      targetLipHex: report.blendedTargets.lip,
      targetBlushHex: report.blendedTargets.blush,
      targetEyeshadowHex: report.blendedTargets.eyeshadow,
    };
    void defaultLocalProfileStore.addAnalysis(entry).then(setProfile);
  }, [report, imageBuffer, faceDetection, activeDemoId, skinSwatchHex]);

  const handleSaveCurrentPalette = useCallback(() => {
    if (!report) return;
    const seasonTitle = SEASON_VI_LABELS[report.season.season].title;
    const occasionLabel =
      occasion === "daily" ? "Đi học" : occasion === "office" ? "Đi chơi" : "Đi tiệc";

    void defaultLocalProfileStore
      .savePalette({
        id: `pal-${Date.now()}`,
        createdAt: new Date().toISOString(),
        name: `${seasonTitle} · ${occasionLabel}`,
        season: report.season.season,
        occasion,
        skinHex: skinSwatchHex,
        lipHex: activeHarmony?.lipstick.hex ?? report.blendedTargets.lip,
        blushHex: activeHarmony?.blush.hex ?? report.blendedTargets.blush,
        eyeshadowHex: activeHarmony?.eyeshadow.hex ?? report.blendedTargets.eyeshadow,
        note: activeHarmony?.title,
      })
      .then((snap) => {
        setProfile(snap);
        showToast("Đã lưu bảng màu vào Tủ đồ đã lưu", "success");
      });
  }, [report, occasion, skinSwatchHex, activeHarmony, showToast]);

  const handleOpenProductInStudio = useCallback(
    (product: MatchedProduct | null) => {
      if (product) {
        if (product.productType === "blush") {
          setTryOnBlushId(product.id);
          setTryOnBlushEnabled(true);
        } else if (product.productType === "eyeshadow") {
          setTryOnEyeshadowId(product.id);
          setTryOnEyeshadowEnabled(true);
        } else {
          setInspectedLipstick(product);
          setTryOnLipEnabled(true);
        }
      }
      setStudioMode("mirror");
      switchStep("studio");
    },
    [switchStep]
  );

  const handleApplyHarmonyPalette = useCallback(
    (palette: ColorHarmonyPalette, eyeshadowOverride?: SeasonalEyeshadowPairing) => {
      const closestLip = findClosestByHex(topMatches.lipsticks, palette.lipstick.hex);
      const closestBlush = findClosestByHex(topMatches.blushes, palette.blush.hex);
      const targetEyeHex = eyeshadowOverride?.hex ?? palette.eyeshadow.hex;
      const closestEye = findClosestByHex(topMatches.eyeshadows, targetEyeHex);
      if (closestLip) setInspectedLipstick(closestLip);
      if (closestBlush) setTryOnBlushId(closestBlush.id);
      if (closestEye) setTryOnEyeshadowId(closestEye.id);
      if (eyeshadowOverride) {
        setEyeshadowOverrideHex(eyeshadowOverride.hex);
        setEyeshadowOverrideLabel(eyeshadowOverride.nameVi);
        setEyeshadowRequestKey((k) => k + 1);
      } else {
        setEyeshadowOverrideHex(null);
        setEyeshadowOverrideLabel(null);
      }
      setTryOnLipEnabled(true);
      setTryOnBlushEnabled(true);
      setTryOnEyeshadowEnabled(true);
      setStudioMode("mirror");
      showToast(
        eyeshadowOverride
          ? `Đã phối Son · Má · Mắt (${eyeshadowOverride.nameVi})`
          : `Đã phối trọn bộ Son · Má · Mắt (${palette.title})`,
        "success"
      );
      switchStep("studio");
    },
    [topMatches, showToast, switchStep]
  );

  const handleOpenShadeChecker = useCallback(() => {
    setStudioMode("checker");
    switchStep("studio");
  }, [switchStep]);

  const handleFindDupeForProduct = useCallback(
    (product?: MatchedProduct | null) => {
      if (product) {
        setDupeSourceId(product.id);
      }
      setStudioMode("dupes");
      switchStep("studio");
    },
    [switchStep]
  );

  const handleCompareOriginalVsDupe = useCallback(
    (original: MatchedProduct, dupe: MatchedProduct) => {
      setInspectedLipstick(original);
      setTryOnLipEnabled(true);
      setCompareBProduct(dupe);
      setCompareRequestKey((k) => k + 1);
      setStudioMode("mirror");
      showToast(`Đang so ${original.brand} (A) ↔ ${dupe.brand} (B)`, "success");
      switchStep("studio");
    },
    [showToast, switchStep]
  );

  const handleOpenShareCardFromVerdict = useCallback(() => {
    setShareCardMakeupOverride(null);
    setShareCardLookNote(null);
    setShareCardOpen(true);
  }, []);

  const handleOpenShareCardFromStudio = useCallback(
    (makeup: VirtualMakeupOptions, lookNote: string) => {
      setShareCardMakeupOverride(makeup);
      setShareCardLookNote(lookNote);
      setShareCardOpen(true);
    },
    []
  );

  const handleExportJson = () => {
    if (!report) return;
    const payload = {
      source: imageBuffer?.sourceLabel ?? "portrait",
      landmark_source: report.landmarkSource,
      landmark_count: report.landmarkCount,
      white_balance: {
        method: report.whiteBalance.method,
        estimated_cct_k: report.whiteBalance.estimatedCctK,
        off_locus_deg: report.whiteBalance.offLocusDeg,
      },
      face_shape: report.faceShape,
      skin_metrics: report.skinMetrics,
      season: report.season,
      blended_target_colors: report.blendedTargets,
      lip_metrics: report.lipMetrics,
      catalog_illuminant: catalogIlluminant,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sac-tong-tu-van-trang-diem.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const guidedNavSteps: Array<{
    id: Exclude<GuidedStep, "insights">;
    num: string;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    { id: "photo", num: "01", label: "Ảnh", mobileLabel: "Ảnh", icon: Camera },
    { id: "verdict", num: "02", label: "Kết quả", mobileLabel: "Kết quả", icon: ScanFace },
    { id: "studio", num: "03", label: "Thử & Mua", mobileLabel: "Thử & Mua", icon: ShoppingBag },
  ];

  const savedTotalCount = savedIds.size + profile.palettes.length;

  const shareDiagnosisTeasers = useMemo(() => {
    if (!report) return null;
    const features = analyzeVnFacialFeaturesFromReport(report);
    const diag = buildHonestDiagnosis(report, features);
    return {
      roastTeaser: diag.shareTeaserVi,
      fixTeaser: diag.shareFixTeaserVi,
    };
  }, [report]);

  const lazyTabFallback = (
    <div className="py-16 text-center text-xs font-mono text-[#52524E]" role="status">
      Đang mở studio…
    </div>
  );

  const isLockedSingleScreen =
    activeStep === "verdict" && (Boolean(report) || isProcessingPortrait || scanPhase !== null);

  return (
    <div
      className={`${
        isLockedSingleScreen ? "h-[100dvh] overflow-hidden" : "min-h-[100dvh] overflow-x-clip"
      } flex flex-col bg-[#F5F4F0] text-[#0D0D0D]`}
    >
      <TopProgressBar
        progress={progressValue}
        visible={progressVisible}
        label={processingLabel}
      />

      <OfflineIndicator />

      {/* Hidden native photo-only file/camera inputs (never video on iPhone) */}
      <input
        ref={galleryInputRef}
        data-testid="native-gallery-input"
        type="file"
        accept={NATIVE_PHOTO_ACCEPT}
        onChange={handleFileUpload}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        data-testid="native-camera-input"
        type="file"
        accept={NATIVE_PHOTO_ACCEPT}
        capture="user"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* 3-Zone Editorial Print Top Bar (48px mobile / 56px desktop) */}
      <header className="sticky top-0 z-30 bg-[#F5F4F0] border-b border-[#0D0D0D]">
        <div className="max-w-[1220px] mx-auto px-3.5 sm:px-6 h-[48px] md:h-[56px] flex items-center justify-between gap-4">
          {/* Zone 1: Clean Single-Element Editorial Wordmark */}
          <button
            type="button"
            onClick={() => switchStep(report ? "verdict" : "photo")}
            className="font-display text-[20px] sm:text-[22px] font-bold tracking-[-0.03em] text-[#0D0D0D] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sắc Tông
          </button>

          {/* Zone 2: Sharp Ink-Ruled 3-Step Editorial Rail */}
          <nav
            aria-label="Hành trình 3 bước"
            className="hidden md:flex items-center gap-7 text-[12px] h-full"
          >
            {guidedNavSteps.map((step) => {
              const isActive =
                activeStep === step.id ||
                (step.id === "verdict" && activeStep === "insights");
              return (
                <button
                  key={step.id}
                  type="button"
                  data-testid={`desktop-step-${step.id}`}
                  onClick={() => switchStep(step.id)}
                  className={`h-full inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? "border-[#E11D2E] text-[#0D0D0D] font-semibold"
                      : "border-transparent text-[#52524E] hover:text-[#0D0D0D] font-medium"
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isActive ? "text-[#E11D2E] font-semibold" : "text-[#8A8882]"
                    }`}
                  >
                    {step.num}
                  </span>
                  <span className="uppercase tracking-[0.06em]">{step.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Flat Saved Drawer Button */}
          <button
            type="button"
            data-testid="open-saved-drawer-btn"
            onClick={() => setSavedDrawerOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[32px] px-3 py-1 border border-[#0D0D0D]/35 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-xs font-semibold text-[#0D0D0D] transition-colors whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <Heart
              className={`w-3.5 h-3.5 ${
                savedTotalCount > 0
                  ? "fill-[#E11D2E] text-[#E11D2E]"
                  : "text-[#0D0D0D] group-hover:text-white"
              }`}
            />
            <span>Đã lưu{savedTotalCount > 0 ? ` (${savedTotalCount})` : ""}</span>
          </button>
        </div>
      </header>

      {/* Main Guided Content */}
      <main
        key={activeStep}
        className={`flex-1 min-h-0 max-w-[1220px] w-full mx-auto px-3 sm:px-6 ${
          isLockedSingleScreen
            ? "pt-2 pb-[64px] md:py-3.5 flex flex-col overflow-hidden"
            : "pt-3.5 pb-[76px] md:py-5 flex flex-col justify-start md:justify-center"
        } animate-view-enter`}
      >
        {(imageError || catalogError) && (
          <div className="mb-3 bg-[#FFF1F2] border border-[#E11D2E] text-[#0D0D0D] px-3.5 py-2.5 text-xs font-medium">
            {imageError || catalogError}
          </div>
        )}

        {analysisValidity?.message && activeStep === "verdict" && (
          <div
            role={analysisValidity.status === "reject" ? "alert" : "status"}
            className={
              analysisValidity.status === "reject"
                ? "mb-3 bg-[#FFF1F2] border border-[#E11D2E] text-[#0D0D0D] px-3.5 py-2.5 text-xs font-medium"
                : "mb-3 bg-[#FEFCE8] border border-[#0D0D0D]/30 text-[#0D0D0D] px-3.5 py-2.5 text-xs font-medium"
            }
          >
            {analysisValidity.message}
          </div>
        )}

        {/* STEP 1 · PHOTO */}
        {activeStep === "photo" && (
          <GettingStartedEmptyState
            tab="photo"
            demoPresets={DEMO_PORTRAIT_PRESETS}
            hasActivePortrait={Boolean(report)}
            onReturnToVerdict={() => switchStep("verdict")}
            onPickGallery={openGalleryPicker}
            onPickCamera={openLiveCamera}
            onSelectDemo={loadDemoPreset}
            onOpenShadeChecker={handleOpenShadeChecker}
            onBrowseDupes={() => {
              setStudioMode("dupes");
              switchStep("studio");
            }}
            onBrowseCatalog={() => {
              setStudioMode("catalog");
              switchStep("studio");
            }}
          />
        )}

        {/* STEP 2 · VERDICT & LIVE OPTICAL SCAN */}
        {activeStep === "verdict" &&
          (!report && !isProcessingPortrait && scanPhase === null ? (
            <GettingStartedEmptyState
              tab="verdict"
              demoPresets={DEMO_PORTRAIT_PRESETS}
              onPickGallery={openGalleryPicker}
              onPickCamera={openLiveCamera}
              onSelectDemo={loadDemoPreset}
              onOpenShadeChecker={handleOpenShadeChecker}
              onBrowseDupes={() => {
                setStudioMode("dupes");
                switchStep("studio");
              }}
              onBrowseCatalog={() => {
                setStudioMode("catalog");
                switchStep("studio");
              }}
            />
          ) : (
            <ToneHomeView
              skinShadeId={skinShadeId}
              onPickSkinShade={setSkinShadeId}
              report={report}
              previewImage={activeImageBuffer}
              pendingPreviewSrc={pendingPreviewSrc}
              scanPhase={scanPhase}
              scanStartedAtMs={scanStartedAtMs}
              onSkipScan={handleSkipScan}
              isProcessing={isProcessingPortrait}
              processingLabel={processingLabel}
              skinSwatchHex={skinSwatchHex}
              faceBox={activeFaceBox}
              viewportMode={viewportMode}
              onViewportModeChange={setViewportMode}
              showMeshOverlay={showOverlay}
              occasion={occasion}
              onOccasionChange={handleOccasionChange}
              texture={texture}
              topLipstick={topMatches.lipsticks[0] ?? null}
              topBlush={topMatches.blushes[0] ?? null}
              topEyeshadow={topMatches.eyeshadows[0] ?? null}
              savedIds={savedIds}
              onToggleSave={handleToggleSave}
              onInspectProduct={setDetailProduct}
              onOpenPhotoPicker={openPrimaryPhotoSheet}
              onRetakePhoto={openLiveCamera}
              onRetakeWithWhitePaper={openLiveCameraWithWhitePaper}
              analysisConfidence={analysisConfidence}
              lightingComplement={lightingComplement}
              isCheckingSecondPhoto={isCheckingSecondPhoto}
              onStartSecondPhotoCheck={handleStartSecondPhotoCheck}
              photoPool={photoPool}
              poolPromptDismissed={poolPromptDismissed}
              onDismissPoolPrompt={() => setPoolPromptDismissed(true)}
              onRemovePoolPhoto={handleRemovePoolPhoto}
              pendingSecondOutdoorCheck={pendingSecondCheck?.check ?? null}
              lastOutdoorCheckPass={lastOutdoorCheckPass}
              onApprovePendingSecondPhoto={handleApprovePendingSecondPhoto}
              onDismissPendingSecondPhoto={handleDismissPendingSecondPhoto}
              onDismissOutdoorCheckPass={handleDismissOutdoorCheckPass}
              catalog={products}
              onTryLipstick={handleOpenProductInStudio}
              onTryBeautyStyle={(styleId) => {
                setInitialBeautyStyleId(styleId);
                setBeautyStyleRequestKey((k) => k + 1);
                setStudioMode("mirror");
                switchStep("studio");
              }}
              onTryHairstyle={(colorHex, hairstyleId) => {
                setHairTryColorHex(colorHex ?? null);
                setHairTryStyleId(hairstyleId ?? null);
                setHairRequestKey((k) => k + 1);
                setStudioMode("mirror");
                switchStep("studio");
              }}
              onQuickTryOn={setQuickTryOnProduct}
              onApplyHarmonyPalette={handleApplyHarmonyPalette}
              onOpenShadeChecker={handleOpenShadeChecker}
              onOpenDupes={handleFindDupeForProduct}
              onOpenShareCard={handleOpenShareCardFromVerdict}
              onOpenExpertSettings={() => setExpertSettingsOpen(true)}
            />
          ))}

        {/* STEP 3 · FULL-FACE TRY-ON, PRE-PURCHASE CHECKER, DUPE FINDER & EDITORIAL CATALOG */}
        {activeStep === "studio" && (
          <div className="space-y-3 w-full">
            {/* Clean 4-Mode Sub-Switcher inside Step 3 */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#0D0D0D]/20">
              <div
                role="tablist"
                aria-label="Không gian thử và chọn mỹ phẩm"
                className="grid grid-cols-4 sm:inline-flex items-stretch border border-[#0D0D0D]/30 bg-white w-full sm:w-auto divide-x divide-[#0D0D0D]/20"
              >
                {(
                  [
                    { id: "mirror" as const, label: "Thử đồ", icon: ScanFace },
                    { id: "checker" as const, label: "Kiểm màu", icon: Pipette },
                    { id: "dupes" as const, label: "Tìm dupe", icon: ArrowLeftRight },
                    { id: "catalog" as const, label: "Kho màu", icon: ShoppingBag },
                  ] as const
                ).map((mode) => {
                  const Icon = mode.icon;
                  const active = studioMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="tab"
                      data-testid={`studio-subtab-${mode.id}`}
                      aria-selected={active}
                      onClick={() => setStudioMode(mode.id)}
                      className={`min-h-[38px] sm:min-h-[36px] px-2 sm:px-4 py-1 text-[11px] sm:text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] text-white font-bold"
                          : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-semibold"
                      }`}
                    >
                      <Icon
                        className={`hidden sm:inline-block w-3.5 h-3.5 ${
                          active ? "text-[#E11D2E]" : "text-[#52524E]"
                        }`}
                      />
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>

              {!report && (
                <button
                  type="button"
                  onClick={openPrimaryPhotoSheet}
                  className="hidden sm:inline-flex min-h-[36px] px-3.5 py-1 border border-[#0D0D0D]/40 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-xs font-semibold text-[#0D0D0D] items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-[#E11D2E]" />
                  <span>Thêm ảnh</span>
                </button>
              )}
            </div>

            {studioMode === "mirror" &&
              (!report ? (
                <GettingStartedEmptyState
                  tab="studio"
                  demoPresets={DEMO_PORTRAIT_PRESETS}
                  onPickGallery={openGalleryPicker}
                  onPickCamera={openLiveCamera}
                  onSelectDemo={loadDemoPreset}
                  onOpenShadeChecker={() => setStudioMode("checker")}
                  onBrowseDupes={() => setStudioMode("dupes")}
                  onBrowseCatalog={() => setStudioMode("catalog")}
                />
              ) : (
                <Suspense fallback={lazyTabFallback}>
                  <LipTryOnView
                    report={report}
                    faceBox={activeFaceBox}
                    selectedLipstick={inspectedLipstick}
                    availableLipsticks={topMatches.lipsticks}
                    availableBlushes={topMatches.blushes}
                    availableEyeshadows={topMatches.eyeshadows}
                    onSelectLipstick={setInspectedLipstick}
                    lipEnabled={tryOnLipEnabled}
                    onLipEnabledChange={setTryOnLipEnabled}
                    blushEnabled={tryOnBlushEnabled}
                    onBlushEnabledChange={setTryOnBlushEnabled}
                    selectedBlushId={tryOnBlushId}
                    onSelectBlushId={setTryOnBlushId}
                    eyeshadowEnabled={tryOnEyeshadowEnabled}
                    onEyeshadowEnabledChange={setTryOnEyeshadowEnabled}
                    selectedEyeshadowId={tryOnEyeshadowId}
                    onSelectEyeshadowId={setTryOnEyeshadowId}
                    initialCompareBProduct={compareBProduct}
                    compareRequestKey={compareRequestKey}
                    initialHairColorHex={hairTryColorHex}
                    initialHairstyleId={hairTryStyleId}
                    hairRequestKey={hairRequestKey}
                    initialBeautyStyleId={initialBeautyStyleId}
                    beautyStyleRequestKey={beautyStyleRequestKey}
                    initialEyeshadowHexOverride={eyeshadowOverrideHex}
                    initialEyeshadowLabelOverride={eyeshadowOverrideLabel}
                    eyeshadowRequestKey={eyeshadowRequestKey}
                    savedIds={savedIds}
                    onToggleSave={handleToggleSave}
                    onOpenDupes={handleFindDupeForProduct}
                    onOpenShareCard={handleOpenShareCardFromStudio}
                    onOpenExpertSettings={() => setExpertSettingsOpen(true)}
                    onNotify={(msg) => showToast(msg, "success")}
                  />
                </Suspense>
              ))}

            {studioMode === "checker" && (
              <Suspense fallback={lazyTabFallback}>
                <ShadeCheckerView
                  products={products}
                  report={report}
                  savedIds={savedIds}
                  onToggleSave={handleToggleSave}
                  onTryProduct={handleOpenProductInStudio}
                  onCompareProducts={handleCompareOriginalVsDupe}
                  onRequestAnalysis={openPrimaryPhotoSheet}
                  analysisValidity={analysisValidity}
                />
              </Suspense>
            )}

            {studioMode === "dupes" && (
              <DupeFinderView
                products={products}
                initialSourceProductId={dupeSourceId}
                lipBaseLab={report?.lipMetrics.lipBaseLab ?? null}
                hasPortrait={Boolean(report)}
                savedIds={savedIds}
                onToggleSave={handleToggleSave}
                onCompareOriginalVsDupe={handleCompareOriginalVsDupe}
                onQuickTryOn={setQuickTryOnProduct}
                onInspectProduct={setDetailProduct}
              />
            )}

            {studioMode === "catalog" && (
              <CatalogMatcher
                products={products}
                blendedTargets={occasionTargets}
                lipBaseLab={report?.lipMetrics.lipBaseLab ?? null}
                skinMetrics={report?.skinMetrics ?? null}
                userSeason={report?.season.season ?? null}
                analysisValidity={analysisValidity}
                analysisConfidence={analysisConfidence}
                catalogIlluminant={catalogIlluminant}
                initialCategory="vn_popular"
                savedIds={savedIds}
                onToggleSave={handleToggleSave}
                onInspectProduct={setDetailProduct}
                onTryLipstick={handleOpenProductInStudio}
                onQuickTryOn={setQuickTryOnProduct}
                onFindDupe={handleFindDupeForProduct}
                onCompareProducts={handleCompareOriginalVsDupe}
                onRequestAnalysis={() => setPhotoSheetOpen(true)}
              />
            )}
          </div>
        )}

        {/* OPT-IN PRO LAB DIAGNOSTICS (Hidden from Main 3-Step Client Flow) */}
        {activeStep === "insights" && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => switchStep("verdict")}
              className="min-h-[36px] px-3.5 py-1.5 border border-[#0D0D0D]/40 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-xs font-semibold text-[#0D0D0D] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Quay lại Kết quả</span>
            </button>
            {!report ? (
              <GettingStartedEmptyState
                tab="insights"
                demoPresets={DEMO_PORTRAIT_PRESETS}
                onPickGallery={openGalleryPicker}
                onPickCamera={openLiveCamera}
                onSelectDemo={loadDemoPreset}
              />
            ) : (
              <Suspense fallback={lazyTabFallback}>
                <ProInsightsView
                  report={report}
                  faceBox={faceBox}
                  skinSwatchHex={skinSwatchHex}
                  onFaceBoxChange={setFaceBox}
                  onResetFaceBox={handleResetFaceBox}
                  landmarkStatus={landmarkStatus}
                  showMeshPreview={showOverlay}
                  onToggleMeshPreview={handleToggleMeshPreview}
                  enhancementStats={enhancementStats}
                  sortedSeasons={sortedSeasons}
                  wbMethod={wbMethod}
                  onWbMethodChange={handleWbMethodChange}
                  catalogIlluminant={catalogIlluminant}
                  onCatalogIlluminantChange={handleCatalogIlluminantChange}
                  onExportJson={handleExportJson}
                  topLipstick={topMatches.lipsticks[0] ?? null}
                  topBlush={topMatches.blushes[0] ?? null}
                  topEyeshadow={topMatches.eyeshadows[0] ?? null}
                  recommendedLipsticks={topMatches.lipsticks.slice(0, 6)}
                  recommendedBlushes={topMatches.blushes.slice(0, 4)}
                  recommendedEyeshadows={topMatches.eyeshadows.slice(0, 4)}
                  demoPresets={DEMO_PORTRAIT_PRESETS}
                  activeDemoId={activeDemoId}
                  onSelectDemo={loadDemoPreset}
                  onOpenPhotoPicker={openPrimaryPhotoSheet}
                  onRetakePhoto={openLiveCamera}
                  onRetakeWithWhitePaper={openLiveCameraWithWhitePaper}
                  onNotify={(msg) => showToast(msg, "success")}
                  isDemoPortrait={activeDemoId !== null}
                />
              </Suspense>
            )}
          </div>
        )}
      </main>

      {/* Slim Ink-Ruled Desktop Footer */}
      <footer className="hidden md:block border-t border-[#0D0D0D]/20 bg-[#F5F4F0]">
        <div className="max-w-[1220px] mx-auto px-6 py-2 flex items-center justify-between text-[11px] font-mono text-[#52524E]">
          <span>Sắc Tông · Huynh Nhat Huy · Xử lý trên thiết bị</span>
          <button
            type="button"
            data-testid="open-expert-settings-from-footer"
            onClick={() => setExpertSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 text-[#0D0D0D] hover:text-[#C81D2E] font-medium cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Cài đặt chuyên gia</span>
          </button>
        </div>
      </footer>

      {/* Mobile Fixed 3-Step Thumb Bar (56px, <=15% sticky budget with 48px header) */}
      <nav
        data-testid="mobile-bottom-nav"
        aria-label="Điều hướng 3 bước trên di động"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-[#F5F4F0] border-t border-[#0D0D0D] grid grid-cols-3 items-center divide-x divide-[#0D0D0D]/15"
      >
        {guidedNavSteps.map(({ id, mobileLabel, icon: Icon }) => {
          const isActive =
            activeStep === id || (id === "verdict" && activeStep === "insights");
          const isPulsing = pulsingMobileStep === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`mobile-step-${id}`}
              onClick={() => handleMobileStepPress(id)}
              aria-current={isActive ? "page" : undefined}
              className={`relative min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap select-none touch-manipulation transition-colors cursor-pointer ${
                isActive
                  ? "bg-white text-[#0D0D0D] font-semibold"
                  : "text-[#52524E] hover:text-[#0D0D0D] font-medium"
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 left-0 right-0 h-[2px] bg-[#E11D2E] transition-opacity duration-150 ${
                  isActive ? "opacity-100" : "opacity-0"
                }`}
              />
              <Icon
                className={`w-[18px] h-[18px] transition-transform duration-150 ease-out ${
                  isPulsing ? "scale-110" : "scale-100"
                } ${isActive ? "text-[#E11D2E]" : ""}`}
                strokeWidth={isActive ? 2 : 1.65}
              />
              <span>{mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Slide-Over Drawers */}
      <PhotoPickerSheet
        open={photoSheetOpen}
        mode={photoPickerMode}
        customTitle={photoPickerMode === "second_check" ? lightingComplement?.sheetTitleVi : undefined}
        customSubtitle={
          photoPickerMode === "second_check" ? lightingComplement?.sheetSubtitleVi : undefined
        }
        targetLightHint={
          photoPickerMode === "second_check" ? lightingComplement?.targetLightShortVi : undefined
        }
        demoPresets={DEMO_PORTRAIT_PRESETS}
        activeDemoId={photoPickerMode === "primary" ? activeDemoId : null}
        hasPortrait={Boolean(report)}
        onClose={() => setPhotoSheetOpen(false)}
        onPickCamera={() => {
          if (photoPickerMode === "second_check") {
            pendingSecondPhotoRef.current = true;
            setCameraCapturePurpose("second_check");
            setCameraWhitePaperMode(false);
            const strategy = resolveCameraCaptureStrategy(getRuntimeCameraPlatformEnv());
            if (strategy === "native_photo_input") {
              triggerNativePhotoInput(cameraInputRef.current);
              return;
            }
            setCameraModalOpen(true);
            return;
          }
          openLiveCamera();
        }}
        onPickGallery={() => {
          if (photoPickerMode === "second_check") {
            pendingSecondPhotoRef.current = true;
            triggerNativePhotoInput(galleryInputRef.current);
            return;
          }
          openGalleryPicker();
        }}
        onSelectDemo={(preset) => {
          if (photoPickerMode === "second_check") {
            loadSecondDemoPreset(preset);
            return;
          }
          loadDemoPreset(preset);
        }}
        onClearPortrait={handleClearPortrait}
      />

      <QuickTryOnDrawer
        product={quickTryOnProduct}
        allProducts={quickTryOnPool}
        report={report}
        faceBox={activeFaceBox}
        demoPresets={DEMO_PORTRAIT_PRESETS}
        savedIds={savedIds}
        onClose={() => setQuickTryOnProduct(null)}
        onSelectProduct={setQuickTryOnProduct}
        onToggleSave={handleToggleSave}
        onOpenFullStudio={handleOpenProductInStudio}
        onPickCamera={openLiveCamera}
        onSelectDemo={loadDemoPreset}
      />

      <SavedDrawer
        open={savedDrawerOpen}
        onClose={() => setSavedDrawerOpen(false)}
        profile={profile}
        products={products}
        savedIds={savedIds}
        report={report}
        bestLipstick={topMatches.lipsticks[0] ?? null}
        onToggleSave={handleToggleSave}
        onQuickTryOn={setQuickTryOnProduct}
        onCompareOwnedVsBest={handleCompareOriginalVsDupe}
        onRequestAnalysis={() => {
          setSavedDrawerOpen(false);
          setPhotoSheetOpen(true);
        }}
        onDeletePalette={handleDeletePalette}
        onDeleteAnalysis={handleDeleteAnalysis}
        onClearAllData={handleClearAllLocalData}
        onOpenExpertSettings={() => setExpertSettingsOpen(true)}
      />

      <ExpertSettingsDrawer
        open={expertSettingsOpen}
        onClose={() => setExpertSettingsOpen(false)}
        hasReport={Boolean(report)}
        isDemoPortrait={activeDemoId !== null}
        viewportMode={viewportMode}
        onViewportModeChange={setViewportMode}
        wbMethod={wbMethod}
        onWbMethodChange={handleWbMethodChange}
        catalogIlluminant={catalogIlluminant}
        onCatalogIlluminantChange={handleCatalogIlluminantChange}
        texture={texture}
        onTextureChange={handleTextureChange}
        occasion={occasion}
        onOccasionChange={handleOccasionChange}
        showMeshPreview={showOverlay}
        onToggleMeshPreview={handleToggleMeshPreview}
        onResetFaceBox={handleResetFaceBox}
        onPickCamera={openLiveCamera}
        onPickGallery={openGalleryPicker}
        onCycleDemoPortrait={handleCycleDemoPortrait}
        onClearPortrait={handleClearPortrait}
        onSavePalette={handleSaveCurrentPalette}
        onExportJson={handleExportJson}
        onOpenProInsights={() => switchStep("insights")}
        onOpenDevConsole={() => setDevConsoleOpen(true)}
      />

      <ShareResultCardModal
        open={shareCardOpen}
        onClose={() => setShareCardOpen(false)}
        report={report}
        faceBox={activeFaceBox}
        occasion={occasion}
        swatches={shareCardSwatches}
        activeVirtualMakeup={shareCardMakeupOverride}
        activeLookNote={shareCardLookNote}
        roastTeaser={shareDiagnosisTeasers?.roastTeaser ?? null}
        fixTeaser={shareDiagnosisTeasers?.fixTeaser ?? null}
        onNotify={(msg) => showToast(msg, "success")}
      />

      <CameraCaptureModal
        open={cameraModalOpen}
        initialWhitePaperMode={cameraWhitePaperMode}
        headerTitle={
          cameraCapturePurpose === "second_check"
            ? lightingComplement?.sheetTitleVi ?? "Chụp ảnh nguồn sáng khác để ghép"
            : undefined
        }
        headerSubtitle={
          cameraCapturePurpose === "second_check" ? lightingComplement?.cameraHintVi : undefined
        }
        onClose={() => {
          setCameraModalOpen(false);
        }}
        onCaptureFrame={handleCapturedCameraFrame}
        onFallbackNativeCamera={() => {
          pendingSecondPhotoRef.current = cameraCapturePurpose === "second_check";
          triggerNativePhotoInput(cameraInputRef.current);
        }}
        onFallbackGallery={() => {
          pendingSecondPhotoRef.current = cameraCapturePurpose === "second_check";
          triggerNativePhotoInput(galleryInputRef.current);
        }}
      />

      <ProductDetailSheet
        product={detailProduct}
        skinHex={report ? skinSwatchHex : null}
        lipBaseHex={report?.lipMetrics.lipBaseHex ?? null}
        userSeason={report?.season.season ?? null}
        userUndertone={report?.season.undertone ?? null}
        verdictLabel={report ? resolvePlainSeasonGuide(report.season).shortTag : undefined}
        hasPortraitProfile={Boolean(report)}
        isSaved={detailProduct ? savedIds.has(detailProduct.id) : false}
        onClose={() => setDetailProduct(null)}
        onToggleSave={handleToggleSave}
        onTryLipstick={handleOpenProductInStudio}
        onQuickTryOn={setQuickTryOnProduct}
        onFindDupe={handleFindDupeForProduct}
        onRequestAnalysis={() => setPhotoSheetOpen(true)}
      />

      <DevConsoleOverlay
        open={devConsoleOpen}
        onClose={() => setDevConsoleOpen(false)}
        overrideSeed={debugSeedOverride}
        onOverrideSeedChange={setDebugSeedOverride}
        pipelineParams={{
          wbMethod,
          catalogIlluminant,
          occasion,
          texture,
          landmarkStatus,
          faceDetection,
          imageWidth: imageBuffer?.width ?? null,
          imageHeight: imageBuffer?.height ?? null,
          sourceLabel: imageBuffer?.sourceLabel ?? null,
          faceBox,
        }}
        report={rawReport}
        presetCount={DEMO_PORTRAIT_PRESETS.length}
        onRunSeededSuite={handleRunSeededSuite}
      />

      <ToastNotification toast={toast} />
    </div>
  );
}
