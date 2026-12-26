import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, FileText, FlipHorizontal2, ImagePlus, RefreshCw, X } from "lucide-react";
import {
  WHITE_PAPER_GUIDE_BOX_RIGHT,
  analyzeCameraFrame,
  computeCoverCrop,
  detectLiveWhitePaperInGuide,
  type FaceAlignmentReading,
  type LightingReading,
  type WhitePaperGuideReading,
} from "../lib/beauty/cameraAssistant";
import { applyInlineCameraVideoGuards } from "../lib/beauty/cameraPlatform";
import { FaceAlignmentGuideOverlay } from "./FaceAlignmentGuideOverlay";
import { LightingAssistantOverlay } from "./LightingAssistantOverlay";

export interface CapturedCameraFrame {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  sourceLabel: string;
}

interface CameraCaptureModalProps {
  open: boolean;
  initialWhitePaperMode?: boolean;
  headerTitle?: string;
  headerSubtitle?: string;
  onClose: () => void;
  onCaptureFrame: (frame: CapturedCameraFrame) => void;
  onFallbackNativeCamera: () => void;
  onFallbackGallery: () => void;
}

const INITIAL_LIGHTING: LightingReading = {
  level: "slightly_dim",
  badgeEn: "Checking",
  labelVi: "Đang kiểm tra ánh sáng",
  guidanceVi: "Hướng mặt về phía ánh sáng đều để hệ thống đo chuẩn nhất.",
  score: 50,
  brightnessPct: 50,
  source: "standby",
  lux: null,
  luma: null,
  asymmetry: 0,
};

const INITIAL_ALIGNMENT: FaceAlignmentReading = {
  status: "standby",
  labelVi: "Đặt khuôn mặt vào khung",
  hintVi: "Nhìn thẳng và giữ gương mặt gọn trong đường viền.",
  isReady: false,
  skinCoverage: 0,
  verticalOffset: 0,
  horizontalOffset: 0,
};

const INITIAL_WHITE_PAPER: WhitePaperGuideReading = {
  detected: false,
  status: "searching",
  side: null,
  labelVi: "Cầm tờ giấy trắng cạnh má",
  hintVi: "Đặt tờ giấy trắng gọn vào khung nét đứt cạnh má để chuẩn ánh sáng.",
  meanLuma: 0,
  clipped: false,
};

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  initialWhitePaperMode = false,
  headerTitle,
  headerSubtitle,
  onClose,
  onCaptureFrame,
  onFallbackNativeCamera,
  onFallbackGallery,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [cameraState, setCameraState] = useState<"starting" | "live" | "unavailable">("starting");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [mirrored, setMirrored] = useState(true);
  const [whitePaperMode, setWhitePaperMode] = useState(initialWhitePaperMode);
  const [lighting, setLighting] = useState<LightingReading>(INITIAL_LIGHTING);
  const [alignment, setAlignment] = useState<FaceAlignmentReading>(INITIAL_ALIGNMENT);
  const [paperGuide, setPaperGuide] = useState<WhitePaperGuideReading>(INITIAL_WHITE_PAPER);
  const [retryCounter, setRetryCounter] = useState(0);
  const [capturedFrame, setCapturedFrame] = useState<CapturedCameraFrame | null>(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    let cancelled = false;
    setWhitePaperMode(initialWhitePaperMode);
    setCameraState("starting");
    setCameraError(null);
    setLighting(INITIAL_LIGHTING);
    setAlignment(INITIAL_ALIGNMENT);
    setPaperGuide(INITIAL_WHITE_PAPER);
    setCapturedFrame(null);
    setCapturedPreviewUrl(null);

    async function startStream() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setCameraState("unavailable");
          setCameraError(
            "Trình duyệt không hỗ trợ mở camera trực tiếp. Bạn có thể chụp bằng camera hệ thống hoặc tải ảnh lên."
          );
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "user" },
            width: { ideal: 720 },
            height: { ideal: 960 },
          },
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          applyInlineCameraVideoGuards(video);
          video.srcObject = stream;
          if (video.readyState < 1) {
            await new Promise<void>((resolve) => {
              const onReady = () => {
                video.removeEventListener("loadedmetadata", onReady);
                resolve();
              };
              video.addEventListener("loadedmetadata", onReady, { once: true });
              window.setTimeout(onReady, 800);
            });
          }
          if (!cancelled) {
            await video.play().catch(() => undefined);
          }
        }
        if (!cancelled) {
          setCameraState("live");
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof DOMException && err.name === "NotAllowedError"
            ? "Chưa được cấp quyền camera. Hãy cho phép quyền camera hoặc chọn ảnh từ thiết bị."
            : "Không tìm thấy camera trước khả dụng trên thiết bị này. Bạn vẫn có thể chọn ảnh có sẵn.";
        setCameraError(msg);
        setCameraState("unavailable");
      }
    }

    void startStream();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, initialWhitePaperMode, retryCounter, stopCamera]);

  useEffect(() => {
    if (!open || cameraState !== "live") return;

    const sampleW = 72;
    const sampleH = 96;
    if (!sampleCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = sampleW;
      c.height = sampleH;
      sampleCanvasRef.current = c;
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = sampleCanvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) return;

      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      const crop = computeCoverCrop(video.videoWidth, video.videoHeight, sampleW, sampleH);

      ctx.save();
      if (mirrored) {
        ctx.translate(sampleW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, sampleW, sampleH);
      ctx.restore();

      const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
      const { lighting: frameLighting, alignment: frameAlignment } = analyzeCameraFrame(
        imgData.data,
        sampleW,
        sampleH
      );

      setLighting(frameLighting);
      setAlignment(frameAlignment);
      if (whitePaperMode) {
        setPaperGuide(detectLiveWhitePaperInGuide(imgData.data, sampleW, sampleH));
      }
    }, 260);

    return () => window.clearInterval(timer);
  }, [open, cameraState, mirrored, whitePaperMode]);

  const handleCapturePhoto = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const targetAspect = video.videoWidth > video.videoHeight ? 3 / 4 : video.videoWidth / video.videoHeight;
    const crop = computeCoverCrop(
      video.videoWidth,
      video.videoHeight,
      Math.round(targetAspect * 1000),
      1000
    );

    const maxWidth = 512;
    const scale = crop.sw > maxWidth ? maxWidth / crop.sw : 1;
    const width = Math.max(64, Math.round(crop.sw * scale));
    const height = Math.max(64, Math.round(crop.sh * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (mirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, width, height);
    ctx.restore();

    const imgData = ctx.getImageData(0, 0, width, height);
    const frame: CapturedCameraFrame = {
      rgba: new Uint8ClampedArray(imgData.data),
      width,
      height,
      sourceLabel: "Ảnh chụp selfie trực tiếp",
    };
    setCapturedFrame(frame);
    setCapturedPreviewUrl(canvas.toDataURL("image/jpeg", 0.94));
    stopCamera();
  }, [mirrored, stopCamera]);

  const handleRetakePhoto = useCallback(() => {
    setCapturedFrame(null);
    setCapturedPreviewUrl(null);
    setLighting(INITIAL_LIGHTING);
    setAlignment(INITIAL_ALIGNMENT);
    setRetryCounter((count) => count + 1);
  }, []);

  const handleConfirmPhoto = useCallback(() => {
    if (!capturedFrame) return;
    onCaptureFrame(capturedFrame);
    setCapturedFrame(null);
    setCapturedPreviewUrl(null);
    onClose();
  }, [capturedFrame, onCaptureFrame, onClose]);

  if (!open) return null;

  const isOptimalShutter =
    alignment.isReady && lighting.level !== "too_dark" && lighting.level !== "too_bright";

  return (
    <div
      data-testid="camera-capture-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0D0D]/80 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-studio-title"
    >
      <div className="relative w-full h-full sm:h-auto sm:max-w-[430px] sm:max-h-[92vh] bg-[#0D0D0D] text-white overflow-hidden flex flex-col border border-white/15">
        {/* Clean Minimal Studio Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 bg-[#0D0D0D] border-b border-white/15 z-20">
          <div className="min-w-0">
            <h2
              id="camera-studio-title"
              className="font-display text-base font-bold tracking-tight text-white leading-tight truncate"
            >
              {headerTitle ?? (whitePaperMode ? "Chuẩn sáng bằng giấy trắng" : "Chụp ảnh chân dung")}
            </h2>
            <p className="text-[11px] text-white/65 mt-0.5 truncate">
              {headerSubtitle ??
                (whitePaperMode
                  ? "Cầm giấy trắng cạnh má để chuẩn sáng"
                  : "Nhìn thẳng, giữ khuôn mặt ở ánh sáng đều")}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="camera-white-paper-toggle"
              aria-pressed={whitePaperMode}
              onClick={() => {
                setWhitePaperMode((prev) => !prev);
                setPaperGuide(INITIAL_WHITE_PAPER);
              }}
              title="Bật/tắt khung cầm giấy trắng cạnh má"
              className={`min-h-[38px] px-2.5 border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                whitePaperMode
                  ? "bg-white text-[#0D0D0D] border-white"
                  : "bg-transparent text-white/80 border-white/25 hover:text-white hover:border-white/60"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Giấy trắng</span>
            </button>
            <button
              type="button"
              onClick={() => setMirrored((m) => !m)}
              aria-label={mirrored ? "Tắt lật gương camera" : "Bật lật gương camera"}
              className={`min-h-[38px] min-w-[38px] border flex items-center justify-center transition-colors cursor-pointer ${
                mirrored
                  ? "bg-white text-[#0D0D0D] border-white"
                  : "bg-transparent text-white/75 border-white/25 hover:text-white hover:border-white/60"
              }`}
            >
              <FlipHorizontal2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng camera selfie"
              className="min-h-[38px] min-w-[38px] border border-white/25 bg-transparent hover:bg-white hover:text-[#0D0D0D] text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Viewfinder + Lighting Assistant Overlay + Face Alignment Guide Overlay */}
        <div className="relative flex-1 min-h-[420px] sm:min-h-[480px] bg-[#141413] overflow-hidden">
          {capturedPreviewUrl ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0D0D0D] p-3">
              <img
                src={capturedPreviewUrl}
                alt="Ảnh selfie vừa chụp để xem trước"
                className="max-h-full max-w-full border border-white/25 object-contain"
                data-testid="camera-photo-preview"
              />
              <div className="absolute bottom-4 left-4 right-4 bg-[#0D0D0D]/80 backdrop-blur-md border border-white/20 px-3.5 py-2 text-center text-xs text-white/90">
                Kiểm tra ảnh đủ sáng và rõ nét trước khi phân tích
              </div>
            </div>
          ) : (
            <video
              ref={videoRef}
              playsInline
              webkit-playsinline="true"
              muted
              autoPlay
              controls={false}
              disablePictureInPicture
              disableRemotePlayback
              tabIndex={-1}
              aria-hidden="true"
              className={`pointer-events-none select-none absolute inset-0 w-full h-full object-cover ${
                mirrored ? "-scale-x-100" : ""
              } ${cameraState === "live" ? "opacity-100" : "opacity-0"}`}
            />
          )}

          {!capturedFrame && cameraState === "live" && (
            <FaceAlignmentGuideOverlay alignment={alignment} />
          )}

          {/* Optional Cheek-Side White-Paper Calibration Guide Box */}
          {!capturedFrame && cameraState === "live" && whitePaperMode && (
            <>
              <div
                data-testid="white-paper-guide-box"
                aria-hidden="true"
                style={{
                  left: `${WHITE_PAPER_GUIDE_BOX_RIGHT.x * 100}%`,
                  top: `${WHITE_PAPER_GUIDE_BOX_RIGHT.y * 100}%`,
                  width: `${WHITE_PAPER_GUIDE_BOX_RIGHT.w * 100}%`,
                  height: `${WHITE_PAPER_GUIDE_BOX_RIGHT.h * 100}%`,
                }}
                className={`pointer-events-none absolute z-20 border-2 border-dashed flex flex-col items-center justify-center px-1 text-center transition-colors ${
                  paperGuide.detected
                    ? "border-[#10B981] bg-[#10B981]/18 text-white"
                    : paperGuide.status === "clipped" || paperGuide.status === "too_dark"
                      ? "border-[#F59E0B] bg-[#F59E0B]/15 text-white"
                      : "border-white/85 bg-white/10 text-white"
                }`}
              >
                {paperGuide.detected ? (
                  <Check className="w-4 h-4 text-[#34D399] mb-1" />
                ) : (
                  <FileText className="w-4 h-4 text-white/85 mb-1" />
                )}
                <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wide leading-tight">
                  Giấy trắng
                </span>
              </div>

              <div
                data-testid="white-paper-live-status"
                className={`pointer-events-none absolute bottom-3 inset-x-3 z-20 px-3 py-2 border backdrop-blur-md text-xs flex items-center justify-between gap-2 ${
                  paperGuide.detected
                    ? "bg-[#064E3B]/88 border-[#34D399] text-white"
                    : "bg-[#0D0D0D]/82 border-white/25 text-white"
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[11px] leading-tight truncate">
                    {paperGuide.labelVi}
                  </div>
                  <div className="text-[10.5px] text-white/80 leading-snug truncate mt-0.5">
                    {paperGuide.hintVi}
                  </div>
                </div>
              </div>
            </>
          )}

          {!capturedFrame && cameraState === "live" && (
            <div className="absolute top-3 inset-x-3 z-20">
              <LightingAssistantOverlay reading={lighting} />
            </div>
          )}

          {/* Starting / Camera Unavailable Panel */}
          {!capturedFrame && cameraState !== "live" && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center pointer-events-auto">
              <div className="max-w-[300px] bg-white text-[#0D0D0D] border border-[#0D0D0D] p-5 space-y-3">
                {cameraState === "starting" ? (
                  <>
                    <div className="w-6 h-6 rounded-full border-[1.5px] border-[#0D0D0D]/20 border-t-[#0D0D0D] animate-spin mx-auto" />
                    <div className="text-sm font-semibold text-[#0D0D0D]">
                      Đang mở camera trước…
                    </div>
                    <p className="text-xs text-[#52524E] leading-relaxed">
                      Cho phép quyền camera để căn khung mặt và đo ánh sáng tự động.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-semibold text-[#0D0D0D]">
                      Camera không khả dụng
                    </div>
                    <p className="text-xs text-[#52524E] leading-relaxed">{cameraError}</p>
                    <div className="flex flex-col gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onFallbackNativeCamera();
                        }}
                        className="w-full min-h-[40px] px-3 py-2 bg-[#0D0D0D] text-white hover:bg-[#262624] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Mở camera hệ thống</span>
                      </button>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setRetryCounter((c) => c + 1)}
                          className="min-h-[38px] px-2.5 py-1.5 border border-[#0D0D0D]/25 bg-white hover:bg-[#F5F4F0] text-[#0D0D0D] text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Thử lại</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onFallbackGallery();
                          }}
                          className="min-h-[38px] px-2.5 py-1.5 border border-[#0D0D0D]/25 bg-white hover:bg-[#F5F4F0] text-[#0D0D0D] text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>Chọn ảnh</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Camera Controls Bar */}
        <div className="px-4 py-4 bg-[#0D0D0D] border-t border-white/15 flex items-center justify-between gap-3 z-20">
          {capturedFrame ? (
            <>
              <button
                type="button"
                onClick={handleRetakePhoto}
                className="min-h-[44px] px-3.5 border border-white/30 bg-transparent hover:bg-white hover:text-[#0D0D0D] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Chụp lại</span>
              </button>
              <button
                type="button"
                onClick={handleConfirmPhoto}
                className="min-h-[44px] px-5 bg-[#E11D2E] hover:bg-[#BE1224] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                data-testid="camera-confirm-photo"
              >
                <Camera className="w-4 h-4" />
                <span>Dùng ảnh này</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-3 text-white/70 hover:text-white text-xs font-medium cursor-pointer transition-colors"
              >
                Hủy
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFallbackGallery();
                }}
                className="min-h-[44px] px-3 border border-white/25 hover:border-white/60 bg-transparent text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Thư viện</span>
              </button>

              {/* Classic Tactile Circular Camera Shutter */}
              <button
                type="button"
                disabled={cameraState !== "live"}
                onClick={handleCapturePhoto}
                aria-label="Chụp ảnh phân tích"
                className={`w-16 h-16 rounded-full p-1.5 border-2 transition-all flex items-center justify-center ${
                  cameraState === "live"
                    ? isOptimalShutter
                      ? "border-[#E11D2E] bg-transparent cursor-pointer active:scale-95"
                      : "border-white bg-transparent cursor-pointer active:scale-95"
                    : "border-white/25 opacity-40 cursor-not-allowed"
                }`}
              >
                <span
                  className={`w-full h-full rounded-full transition-colors ${
                    isOptimalShutter ? "bg-[#E11D2E]" : "bg-white"
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-3 text-white/70 hover:text-white text-xs font-medium cursor-pointer transition-colors"
              >
                Đóng
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
