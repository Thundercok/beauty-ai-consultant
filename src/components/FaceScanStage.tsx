import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { FACE_MESH_CONTOURS } from "../lib/beauty/faceMeshOverlay";
import { computeSmartFaceViewport } from "../lib/beauty/faceSpotlight";
import type {
  ConsultationReport,
  FaceLandmarksBox,
  LightingConditionLabel,
} from "../lib/beauty/types";

export type FaceScanPhase = "decoding" | "landmarks" | "analyzing";

export interface PreviewPortraitBuffer {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Original full-resolution dimensions before internal inference scaling. */
  naturalWidth?: number;
  naturalHeight?: number;
  /** Original full-resolution image source URL so live scan renders at native resolution & original lighting. */
  originalSrc?: string;
}

interface FaceScanStageProps {
  previewImage: PreviewPortraitBuffer | null;
  /** Immediate photo URL shown at 0ms while decoding so the viewport never flashes an empty black box. */
  pendingPreviewSrc?: string | null;
  faceBox: FaceLandmarksBox;
  report: ConsultationReport | null;
  phase: FaceScanPhase;
  statusLabel: string;
  startedAtMs?: number | null;
  onSkip?: () => void;
}

const LIGHTING_LABELS_VI: Record<LightingConditionLabel, string> = {
  daylight: "Ánh sáng tự nhiên",
  warm_indoor: "Đèn phòng ấm",
  cool_fluorescent: "Đèn trắng lạnh",
  mixed_cast: "Ánh sáng pha tạp",
  side_lit: "Ánh sáng lệch bên",
  dim: "Thiếu sáng nhẹ",
};

function buildPolylinePath(points: Array<[number, number]>): string {
  if (points.length < 2) return "";
  return points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
}

/**
 * Sharp Editorial Portrait Scan Stage:
 * - Instant 0ms original photo display at authentic lighting & native resolution.
 * - Single razor-sharp hard-edge 1.5px scan hairline (zero blur, zero neon glow, zero ping-pong bounce)
 *   sweeping top-to-bottom while locating landmarks, then snapping cleanly to crisp anatomical contours.
 * - Hard-edged stepped progression & square status grammar (zero corny spinners, zero mobile clipping).
 */
export const FaceScanStage: React.FC<FaceScanStageProps> = ({
  previewImage,
  pendingPreviewSrc = null,
  faceBox,
  report,
  phase,
  statusLabel,
  startedAtMs = null,
}) => {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [elapsedMs, setElapsedMs] = useState<number>(0);

  const activeSource = useMemo<PreviewPortraitBuffer | null>(() => {
    if (previewImage) return previewImage;
    if (report) {
      return {
        rgba: report.originalRgba,
        width: report.width,
        height: report.height,
        naturalWidth: report.width,
        naturalHeight: report.height,
      };
    }
    return null;
  }, [report, previewImage]);

  const showImmediatePendingImg = Boolean(
    pendingPreviewSrc && (phase === "decoding" || !activeSource)
  );
  const useNativeImg = showImmediatePendingImg || Boolean(activeSource?.originalSrc);
  const nativeImgSrc = showImmediatePendingImg
    ? pendingPreviewSrc
    : activeSource?.originalSrc ?? null;
  const hasVisibleImage = Boolean(nativeImgSrc || activeSource);

  useEffect(() => {
    const origin = startedAtMs ?? performance.now();
    const update = () => setElapsedMs(Math.max(0, performance.now() - origin));
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [startedAtMs]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setFrameSize((prev) =>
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
  }, []);

  useEffect(() => {
    if (useNativeImg) return;
    const canvas = canvasRef.current;
    if (!canvas || !activeSource) return;
    canvas.width = activeSource.width;
    canvas.height = activeSource.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const imgData = new ImageData(
      new Uint8ClampedArray(activeSource.rgba),
      activeSource.width,
      activeSource.height
    );
    ctx.putImageData(imgData, 0, 0);
  }, [activeSource, useNativeImg]);

  const smartViewport = useMemo(() => {
    if (showImmediatePendingImg || !activeSource || frameSize.w <= 0 || frameSize.h <= 0) {
      return null;
    }
    return computeSmartFaceViewport({
      imgW: activeSource.width,
      imgH: activeSource.height,
      frameW: frameSize.w,
      frameH: frameSize.h,
      neuralLandmarks: report?.neuralLandmarks ?? null,
      box: faceBox,
    });
  }, [showImmediatePendingImg, activeSource, frameSize, report?.neuralLandmarks, faceBox]);

  const phaseIndex = phase === "decoding" ? 0 : phase === "landmarks" ? 1 : 2;
  const hasNeural =
    !showImmediatePendingImg &&
    Boolean(report?.neuralLandmarks && report.neuralLandmarks.length >= 468);

  const scaleFactor = smartViewport ? smartViewport.scale : 1;
  const sw = smartViewport ? Math.max(0.8, 1.05 / scaleFactor) : 1.05;

  const hairlinePath = useMemo(() => {
    const curve = report?.foreheadHairline?.hairlineCurve;
    if (!curve || curve.length < 2) return "";
    return buildPolylinePath(curve);
  }, [report?.foreheadHairline?.hairlineCurve]);

  const elapsedSec = (elapsedMs / 1000).toFixed(1);
  const nativeW = !showImmediatePendingImg
    ? (activeSource?.naturalWidth ?? activeSource?.width ?? 0)
    : 0;
  const nativeH = !showImmediatePendingImg
    ? (activeSource?.naturalHeight ?? activeSource?.height ?? 0)
    : 0;
  const resolutionLabel =
    nativeW > 0 && nativeH > 0 ? `${nativeW} × ${nativeH}` : "Đang đọc…";

  const lightCond = report?.whiteBalance.lightingCondition;
  const lightingLabel = lightCond ? LIGHTING_LABELS_VI[lightCond] : "Đang đo…";
  const detectedHairLabel = report?.hairMetrics?.detected ? report.hairMetrics.labelVi : null;

  const headlineVi =
    phase === "decoding"
      ? "Đang mở ảnh gốc"
      : phase === "landmarks"
        ? "Đang định vị đường nét khuôn mặt"
        : "Đang đo sắc da và màu tóc thật";

  const pipelineRows = [
    {
      num: "01",
      label: "Đọc ảnh gốc",
      meta: resolutionLabel,
      done: !showImmediatePendingImg && Boolean(activeSource) && phaseIndex >= 1,
      active: phaseIndex === 0,
    },
    {
      num: "02",
      label: "Định vị khuôn mặt",
      meta: hasNeural
        ? `${report?.landmarkCount ?? 468} điểm mốc`
        : phaseIndex === 1
          ? "Đang quét…"
          : phaseIndex > 1
            ? "Đã căn khung"
            : "Chờ",
      done: phaseIndex >= 2,
      active: phaseIndex === 1,
    },
    {
      num: "03",
      label: "Đo sắc da & màu tóc",
      meta:
        report && phaseIndex >= 2
          ? detectedHairLabel
            ? `${detectedHairLabel} · ${lightingLabel}`
            : lightingLabel
          : phaseIndex === 2
            ? "Đang đo…"
            : "Chờ",
      done: Boolean(report) && phaseIndex >= 2,
      active: phaseIndex === 2,
    },
  ];

  const transformedStyle: React.CSSProperties | undefined =
    !showImmediatePendingImg && activeSource && smartViewport
      ? {
          position: "absolute",
          top: 0,
          left: 0,
          width: `${(activeSource.width * smartViewport.scale).toFixed(2)}px`,
          height: `${(activeSource.height * smartViewport.scale).toFixed(2)}px`,
          maxWidth: "none",
          transform: `translate3d(${smartViewport.offsetX.toFixed(2)}px, ${smartViewport.offsetY.toFixed(2)}px, 0)`,
        }
      : undefined;

  return (
    <div
      data-testid="face-scan-stage"
      data-scan-phase={phase}
      role="status"
      aria-live="polite"
      aria-label={statusLabel}
      className="max-w-5xl mx-auto w-full h-full min-h-0 flex flex-col"
    >
      <div className="flex-1 min-h-0 bg-white border border-[#0D0D0D] overflow-hidden flex flex-col lg:grid lg:grid-cols-12">
        {/* Left: Sharp Editorial Portrait Scan Viewport (Original Lighting & Native Resolution) */}
        <div className="flex-1 min-h-[190px] lg:col-span-5 lg:h-full relative bg-[#ECEAE4] overflow-hidden border-b lg:border-b-0 lg:border-r border-[#0D0D0D]">
          <div ref={frameRef} className="relative w-full h-full">
            {useNativeImg && nativeImgSrc ? (
              <img
                src={nativeImgSrc}
                alt="Ảnh gốc đang được phân tích"
                referrerPolicy="no-referrer"
                data-testid="face-scan-original-img"
                style={transformedStyle}
                className={
                  transformedStyle
                    ? "block will-change-transform select-none"
                    : "block w-full h-full object-cover object-center select-none"
                }
              />
            ) : activeSource ? (
              <canvas
                ref={canvasRef}
                data-testid="face-scan-canvas"
                style={transformedStyle}
                className={
                  transformedStyle
                    ? "block will-change-transform"
                    : "block w-full h-full object-cover object-center"
                }
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-[#52524E]">
                Đang chuẩn bị ảnh…
              </div>
            )}

            {/* Minimal optical crop ticks at outer frame corners (medium-format ground glass) */}
            {hasVisibleImage && (
              <div aria-hidden="true" className="absolute inset-2.5 pointer-events-none z-20">
                <span className="absolute top-0 left-0 w-2.5 h-2.5 border-t border-l border-white/80" />
                <span className="absolute top-0 right-0 w-2.5 h-2.5 border-t border-r border-white/80" />
                <span className="absolute bottom-0 left-0 w-2.5 h-2.5 border-b border-l border-white/80" />
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b border-r border-white/80" />
              </div>
            )}

            {/* Hard-edge 1.5px single-direction editorial scan line (zero glow, zero fog, stops on lock) */}
            {hasVisibleImage && !hasNeural && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none z-20 overflow-hidden"
              >
                <div className="w-full h-full animate-editorial-scan">
                  <div className="relative w-full h-[1.5px] bg-white shadow-[0_1px_0_#0D0D0D]">
                    <span className="absolute left-0 -top-[2px] w-[5px] h-[5px] bg-[#E11D2E]" />
                    <span className="absolute right-0 -top-[2px] w-[5px] h-[5px] bg-[#E11D2E]" />
                  </div>
                </div>
              </div>
            )}

            {/* Crisp static anatomical contours + hairline boundary once real landmarks lock in */}
            {hasNeural && activeSource && report?.neuralLandmarks && (
              <svg
                viewBox={
                  smartViewport
                    ? smartViewport.viewBox
                    : `0 0 ${activeSource.width} ${activeSource.height}`
                }
                preserveAspectRatio={smartViewport ? "none" : "xMidYMid slice"}
                shapeRendering="geometricPrecision"
                className="absolute inset-0 w-full h-full pointer-events-none z-10 animate-view-enter"
              >
                <g>
                  {FACE_MESH_CONTOURS.map((contour, idx) => {
                    const lms = report.neuralLandmarks!;
                    if (contour.zone === "iris") return null;
                    if (!contour.indices.every((i) => i < lms.length)) return null;
                    const d =
                      contour.indices
                        .map((i, step) => {
                          const [x, y] = lms[i];
                          return `${step === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
                        })
                        .join(" ") + (contour.closed ? " Z" : "");
                    const isPrimary = contour.zone === "lip" || contour.zone === "eye";
                    return (
                      <path
                        key={`scan-contour-${idx}`}
                        d={d}
                        fill="none"
                        stroke={
                          isPrimary ? "rgba(255, 255, 255, 0.94)" : "rgba(255, 255, 255, 0.56)"
                        }
                        strokeWidth={isPrimary ? sw * 0.95 : sw * 0.7}
                      />
                    );
                  })}

                  {hairlinePath && (
                    <path
                      d={hairlinePath}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={sw * 0.95}
                      strokeDasharray={`${(sw * 2.6).toFixed(1)} ${(sw * 1.9).toFixed(1)}`}
                    />
                  )}
                </g>
              </svg>
            )}

            {/* Clean unboxed bottom caption ONLY when photo is visible */}
            {hasVisibleImage && (
              <>
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/65 via-black/25 to-transparent pointer-events-none z-10"
                />
                <div className="absolute bottom-2.5 left-3.5 right-3.5 z-20 flex items-center justify-between gap-2 text-[11px] text-white/95 pointer-events-none">
                  <span className="font-medium tabular-nums truncate">
                    {nativeW > 0 && nativeH > 0 ? `Ảnh gốc · ${nativeW} × ${nativeH}` : "Ảnh gốc"}
                  </span>
                  <span className="text-white/85 whitespace-nowrap shrink-0">
                    {hasNeural ? `${report?.landmarkCount ?? 468} điểm mốc` : "Ánh sáng gốc"}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right: Crisp Stepped Editorial Readout */}
        <div className="shrink-0 lg:col-span-7 lg:h-full bg-white px-4 py-4 sm:p-7 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs text-[#6B6A65]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-[#0D0D0D]">Phân tích chân dung</span>
                <span aria-hidden="true" className="text-[#D4D1C7]">·</span>
                <span className="font-mono text-[11px] text-[#0D0D0D] tabular-nums">
                  0{phaseIndex + 1} / 03
                </span>
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[#52524E] shrink-0">
                {elapsedSec}s
              </span>
            </div>

            <h2
              key={phase}
              className="mt-2 font-display text-[21px] sm:text-[28px] font-bold text-[#0D0D0D] leading-[1.18] tracking-[-0.02em] animate-view-enter"
            >
              {headlineVi}
            </h2>

            {/* Hard-edged 3-stage stepped ink bar (crisp editorial cadence) */}
            <div className="mt-3.5 grid grid-cols-3 gap-1.5" aria-hidden="true">
              {[0, 1, 2].map((idx) => {
                const isDone = idx < phaseIndex || (idx === 2 && Boolean(report) && phaseIndex === 2);
                const isActive = idx === phaseIndex && !isDone;
                return (
                  <div key={`seg-${idx}`} className="h-[3px] bg-[#ECEAE4] overflow-hidden">
                    <div
                      className={`w-full h-full origin-left transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        isDone
                          ? "bg-[#0D0D0D] scale-x-100"
                          : isActive
                            ? "bg-[#E11D2E] scale-x-100"
                            : "bg-transparent scale-x-0"
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3-Step Hard-Edged Checklist (Square Editorial Markers — Zero Spinners) */}
          <ol className="border-t border-[#0D0D0D] divide-y divide-[#ECEAE4]">
            {pipelineRows.map((step) => (
              <li
                key={step.num}
                className="py-2.5 sm:py-3 flex items-center justify-between gap-3 text-xs sm:text-sm transition-colors duration-150"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`w-3.5 h-3.5 flex items-center justify-center shrink-0 transition-colors duration-150 ${
                      step.done
                        ? "bg-[#0D0D0D] text-white"
                        : step.active
                          ? "bg-[#E11D2E] animate-editorial-cadence"
                          : "border border-[#C9C6BC] bg-white"
                    }`}
                  >
                    {step.done && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums shrink-0 ${
                      step.active
                        ? "text-[#E11D2E] font-semibold"
                        : step.done
                          ? "text-[#0D0D0D]"
                          : "text-[#A3A19B]"
                    }`}
                  >
                    {step.num}
                  </span>
                  <span
                    className={
                      step.active
                        ? "text-[#0D0D0D] font-semibold"
                        : step.done
                          ? "text-[#0D0D0D]"
                          : "text-[#8A8882]"
                    }
                  >
                    {step.label}
                  </span>
                </div>
                <span
                  className={`text-xs tabular-nums whitespace-nowrap shrink-0 ${
                    step.done || step.active ? "text-[#52524E]" : "text-[#A3A19B]"
                  }`}
                >
                  {step.meta}
                </span>
              </li>
            ))}
          </ol>

          <p className="text-[11px] text-[#7A7973] border-t border-[#ECEAE4] pt-2.5">
            Ảnh được xử lý trực tiếp trên thiết bị của bạn.
          </p>
        </div>
      </div>
    </div>
  );
};
