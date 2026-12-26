import React from "react";
import { AlertTriangle, Camera, Layers, RotateCcw } from "lucide-react";
import type { AnalysisConfidenceResult } from "../lib/beauty/analysisConfidence";
import type { LightingComplementAdvice } from "../lib/beauty/multiLightFusion";

interface LowConfidenceLightingAlertProps {
  confidence: AnalysisConfidenceResult;
  complement: LightingComplementAdvice;
  hasFusion: boolean;
  isCheckingSecondPhoto?: boolean;
  onAddComplementPhoto?: () => void;
  onRetakePrimaryPhoto: () => void;
  onClearFusion?: () => void;
}

/**
 * Editorial minimalist top-down SVG lighting diagram driven by real detected
 * facial lighting geometry (left/right side shadow, dim exposure, or indoor cast).
 */
const LightingDirectionDiagram: React.FC<{
  mode: "shadow_left" | "shadow_right" | "shadow_even" | "dim" | "indoor_outdoor";
  captionVi: string;
}> = ({ mode, captionVi }) => {
  return (
    <div
      data-testid="lighting-direction-diagram"
      data-diagram-mode={mode}
      className="border border-[#0D0D0D]/15 bg-white px-3 py-2.5 flex flex-col sm:flex-row items-center gap-3"
    >
      <svg
        viewBox="0 0 210 92"
        className="w-[188px] sm:w-[196px] h-[82px] shrink-0"
        role="img"
        aria-label={captionVi}
      >
        {/* Subtle technical reference hairline */}
        <line x1="10" y1="82" x2="200" y2="82" stroke="#0D0D0D" strokeOpacity="0.12" strokeWidth="1" />

        {mode === "shadow_left" && (
          <>
            {/* Bright light source on the LEFT */}
            <g>
              <circle cx="28" cy="42" r="10" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.5" />
              <line x1="42" y1="30" x2="58" y2="35" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="43" y1="42" x2="60" y2="42" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="42" y1="54" x2="58" y2="49" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <text x="28" y="72" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#92400E">
                Nguồn sáng
              </text>
            </g>

            {/* Top-down head: left cheek bright, right cheek shaded */}
            <g transform="translate(116, 44)">
              <circle cx="0" cy="0" r="22" fill="#FAF9F6" stroke="#0D0D0D" strokeWidth="1.5" />
              {/* Shaded right hemisphere */}
              <path d="M 0 -22 A 22 22 0 0 1 0 22 Z" fill="#0D0D0D" fillOpacity="0.18" />
              {/* Current gaze pointing down/camera */}
              <path d="M -3 21 L 0 27 L 3 21 Z" fill="#0D0D0D" />
              <text x="0" y="3" textAnchor="middle" fontSize="8" fontWeight="600" fill="#0D0D0D">
                Mặt
              </text>
            </g>

            {/* Crimson rotation arrow turning face LEFT toward the light */}
            <path
              d="M 116 14 C 98 6, 78 14, 72 30"
              fill="none"
              stroke="#C81D2E"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path d="M 68 24 L 71.5 32.5 L 79 27.5" fill="none" stroke="#C81D2E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <text x="166" y="38" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#52524E">
              Má tối
            </text>
            <text x="166" y="50" textAnchor="middle" fontSize="8" fill="#7A7872">
              (bóng đổ)
            </text>
          </>
        )}

        {mode === "shadow_right" && (
          <>
            {/* Bright light source on the RIGHT */}
            <g>
              <circle cx="182" cy="42" r="10" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.5" />
              <line x1="168" y1="30" x2="152" y2="35" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="167" y1="42" x2="150" y2="42" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="168" y1="54" x2="152" y2="49" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <text x="182" y="72" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#92400E">
                Nguồn sáng
              </text>
            </g>

            {/* Top-down head: right cheek bright, left cheek shaded */}
            <g transform="translate(94, 44)">
              <circle cx="0" cy="0" r="22" fill="#FAF9F6" stroke="#0D0D0D" strokeWidth="1.5" />
              {/* Shaded left hemisphere */}
              <path d="M 0 -22 A 22 22 0 0 0 0 22 Z" fill="#0D0D0D" fillOpacity="0.18" />
              <path d="M -3 21 L 0 27 L 3 21 Z" fill="#0D0D0D" />
              <text x="0" y="3" textAnchor="middle" fontSize="8" fontWeight="600" fill="#0D0D0D">
                Mặt
              </text>
            </g>

            {/* Crimson rotation arrow turning face RIGHT toward the light */}
            <path
              d="M 94 14 C 112 6, 132 14, 138 30"
              fill="none"
              stroke="#C81D2E"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path d="M 131 27.5 L 138.5 32.5 L 142 24" fill="none" stroke="#C81D2E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <text x="44" y="38" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#52524E">
              Má tối
            </text>
            <text x="44" y="50" textAnchor="middle" fontSize="8" fill="#7A7872">
              (bóng đổ)
            </text>
          </>
        )}

        {mode === "shadow_even" && (
          <>
            {/* Frontal window / daylight source at top */}
            <rect x="64" y="8" width="82" height="10" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.3" />
            <line x1="80" y1="22" x2="86" y2="34" stroke="#B45309" strokeWidth="1.2" strokeLinecap="round" />
            <line x1="105" y1="22" x2="105" y2="34" stroke="#B45309" strokeWidth="1.2" strokeLinecap="round" />
            <line x1="130" y1="22" x2="124" y2="34" stroke="#B45309" strokeWidth="1.2" strokeLinecap="round" />
            <g transform="translate(105, 57)">
              <circle cx="0" cy="0" r="18" fill="#FAF9F6" stroke="#0D0D0D" strokeWidth="1.5" />
              <path d="M -3 -17 L 0 -22 L 3 -17 Z" fill="#C81D2E" />
              <text x="0" y="3" textAnchor="middle" fontSize="8" fontWeight="600" fill="#0D0D0D">
                Nhìn thẳng
              </text>
            </g>
          </>
        )}

        {mode === "dim" && (
          <>
            {/* Dim zone on left */}
            <rect x="14" y="18" width="54" height="52" fill="#0D0D0D" fillOpacity="0.1" stroke="#0D0D0D" strokeOpacity="0.25" strokeDasharray="3 2" />
            <circle cx="41" cy="44" r="14" fill="#E7E5DF" stroke="#52524E" strokeWidth="1.3" />
            <text x="41" y="47" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="#52524E">
              Tối
            </text>

            {/* Crimson movement arrow to bright window on right */}
            <line x1="76" y1="44" x2="126" y2="44" stroke="#C81D2E" strokeWidth="2" strokeLinecap="round" />
            <path d="M 120 38 L 128 44 L 120 50" fill="none" stroke="#C81D2E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <text x="102" y="35" textAnchor="middle" fontSize="8" fontWeight="600" fill="#C81D2E">
              Bù sáng
            </text>

            {/* Bright window/daylight on right */}
            <rect x="138" y="16" width="58" height="56" fill="#FEF3C7" fillOpacity="0.55" stroke="#B45309" strokeWidth="1.4" />
            <circle cx="167" cy="44" r="14" fill="#FFFFFF" stroke="#0D0D0D" strokeWidth="1.4" />
            <text x="167" y="47" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="#0D0D0D">
              Đủ sáng
            </text>
          </>
        )}

        {mode === "indoor_outdoor" && (
          <>
            {/* Indoor lamp */}
            <circle cx="42" cy="42" r="16" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.3" />
            <text x="42" y="45" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="#92400E">
              Trong nhà
            </text>

            {/* Plus connector */}
            <text x="80" y="46" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0D0D0D">
              +
            </text>

            {/* Outdoor natural daylight */}
            <circle cx="118" cy="42" r="16" fill="#ECFDF5" stroke="#047857" strokeWidth="1.5" />
            <text x="118" y="45" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="#065F46">
              Ngoài trời
            </text>

            {/* Arrow to locked certainty */}
            <line x1="140" y1="42" x2="159" y2="42" stroke="#C81D2E" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M 154 37 L 161 42 L 154 47" fill="none" stroke="#C81D2E" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="166" y="27" width="32" height="30" fill="#0D0D0D" />
            <text x="182" y="45" textAnchor="middle" fontSize="8" fontWeight="700" fill="#FFFFFF">
              ≥75%
            </text>
          </>
        )}
      </svg>

      <div className="min-w-0 flex-1 space-y-1 text-center sm:text-left">
        <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#92400E]">
          Sơ đồ hướng sáng khuyến nghị
        </div>
        <p className="text-xs font-semibold text-[#0D0D0D] leading-snug">
          {captionVi}
        </p>
        <p className="text-[11px] text-[#52524E] leading-snug">
          Chỉ khi đạt tối thiểu 75% độ tin cậy, hệ thống mới chốt mùa màu và gợi ý son để tránh mua nhầm tông.
        </p>
      </div>
    </div>
  );
};

export const LowConfidenceLightingAlert: React.FC<LowConfidenceLightingAlertProps> = ({
  confidence,
  complement,
  hasFusion,
  isCheckingSecondPhoto = false,
  onAddComplementPhoto,
  onRetakePrimaryPhoto,
  onClearFusion,
}) => {
  const isConflict = confidence.blockingReason === "fusion_conflict";
  const isNoSkin = confidence.blockingReason === "no_skin";

  const diagramMode: "shadow_left" | "shadow_right" | "shadow_even" | "dim" | "indoor_outdoor" =
    confidence.blockingReason === "side_shadow" || complement.primaryIssue === "side_shadow"
      ? complement.brighterSide === "left"
        ? "shadow_left"
        : complement.brighterSide === "right"
          ? "shadow_right"
          : "shadow_even"
      : confidence.blockingReason === "dim_light" || complement.primaryIssue === "dim_exposure"
        ? "dim"
        : "indoor_outdoor";

  const barPercent = Math.max(8, Math.min(100, confidence.score));

  return (
    <section
      data-testid="low-confidence-certainty-gate"
      aria-label="Cảnh báo độ tự tin dưới 75% — tạm dừng chốt màu"
      className="flex-1 min-h-0 flex flex-col justify-between gap-3 sm:gap-4 animate-view-enter"
    >
      <div className="space-y-3 overflow-y-auto no-scrollbar">
        {/* Alert Banner + Explicit Threshold Progress */}
        <div
          className={`px-3.5 py-3 border space-y-2.5 ${
            isConflict || isNoSkin
              ? "border-[#C81D2E]/40 bg-[#FFF1F2]"
              : "border-[#B45309]/45 bg-[#FFFBEB]"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div
                className={`inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] ${
                  isConflict || isNoSkin ? "text-[#9F1239]" : "text-[#92400E]"
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Tạm dừng chốt màu · Độ tự tin dưới 75%</span>
              </div>
              <h1 className="font-display text-[20px] sm:text-[26px] font-bold tracking-[-0.02em] text-[#0D0D0D] leading-[1.18] text-balance">
                {complement.headlineVi}
              </h1>
            </div>
            <div className="shrink-0 text-right">
              <div
                data-testid="low-confidence-score-value"
                className={`font-mono text-xl sm:text-2xl font-bold tabular-nums leading-none ${
                  isConflict || isNoSkin ? "text-[#C81D2E]" : "text-[#B45309]"
                }`}
              >
                {confidence.score}%
              </div>
              <div className="font-mono text-[10px] text-[#52524E] tabular-nums mt-0.5">
                Cần ≥ {confidence.threshold}%
              </div>
            </div>
          </div>

          {/* Threshold Progress Bar with 75% Lock Marker */}
          <div className="space-y-1">
            <div className="relative h-2 bg-[#0D0D0D]/10 overflow-visible">
              <div
                className={`h-full transition-all duration-200 ${
                  isConflict || isNoSkin ? "bg-[#C81D2E]" : "bg-[#D97706]"
                }`}
                style={{ width: `${barPercent}%` }}
              />
              {/* 75% certainty threshold marker */}
              <div
                aria-hidden="true"
                className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-[#0D0D0D]"
                style={{ left: `${confidence.threshold}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#52524E] tabular-nums">
              <span>{complement.currentLightLabelVi}</span>
              <span className="font-medium text-[#0D0D0D]">Mốc chắc chắn: 75%</span>
            </div>
          </div>

          <p className="text-xs sm:text-[13px] text-[#2E2D2A] leading-relaxed">
            {complement.guidanceVi}
          </p>
        </div>

        {/* Visual Lighting-Direction Diagram */}
        <LightingDirectionDiagram
          mode={diagramMode}
          captionVi={complement.targetLightShortVi}
        />

        {/* Step-by-Step Compensation Checklist */}
        {complement.stepsVi.length > 0 && (
          <div className="border-t border-[#0D0D0D]/12 pt-2.5 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#52524E]">
              Hướng dẫn chụp lại bù sáng
            </div>
            <ol className="space-y-1.5">
              {complement.stepsVi.map((step, idx) => (
                <li
                  key={step}
                  className="flex items-start gap-2 text-xs text-[#2E2D2A] leading-snug"
                >
                  <span className="font-mono text-[10.5px] font-bold text-[#C81D2E] tabular-nums pt-[1px] shrink-0">
                    0{idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {/* Ergonomic Action Footer (>= 44px touch targets) */}
      <div className="pt-2.5 border-t border-[#0D0D0D]/15 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
        {!isNoSkin && onAddComplementPhoto && (
          <button
            type="button"
            data-testid="low-conf-add-complement-btn"
            disabled={isCheckingSecondPhoto}
            onClick={onAddComplementPhoto}
            className="flex-1 min-h-[44px] px-4 py-2 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>
              {isCheckingSecondPhoto
                ? "Đang ghép 2 nguồn sáng…"
                : hasFusion
                  ? "Đổi ảnh 2 (ngoài trời)"
                  : "Thêm ảnh bù sáng để ghép"}
            </span>
          </button>
        )}

        <button
          type="button"
          data-testid="low-conf-retake-btn"
          onClick={onRetakePrimaryPhoto}
          className={`${
            isNoSkin || !onAddComplementPhoto
              ? "flex-1 bg-[#0D0D0D] hover:bg-[#C81D2E] text-white border-[#0D0D0D]"
              : "bg-white hover:bg-[#FAF9F6] text-[#0D0D0D] border-[#0D0D0D]/40 hover:border-[#0D0D0D]"
          } min-h-[44px] px-4 py-2 border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap`}
        >
          <Camera className="w-4 h-4 shrink-0" />
          <span>Chụp lại nơi đủ sáng</span>
        </button>

        {hasFusion && onClearFusion && (
          <button
            type="button"
            data-testid="low-conf-clear-fusion-btn"
            onClick={onClearFusion}
            className="min-h-[44px] px-3 py-2 border border-[#0D0D0D]/20 hover:border-[#0D0D0D] bg-white text-[#52524E] hover:text-[#0D0D0D] text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Tách ảnh</span>
          </button>
        )}
      </div>
    </section>
  );
};
