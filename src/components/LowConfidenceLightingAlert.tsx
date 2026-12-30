import React from "react";
import { AlertTriangle, Camera, Layers, RotateCcw } from "lucide-react";
import type { AnalysisConfidenceResult } from "../lib/beauty/analysisConfidence";
import type { LightingComplementAdvice } from "../lib/beauty/multiLightFusion";
import type { ConsultationReport } from "../lib/beauty/types";
import { KelvinSpectrumBar } from "./KelvinSpectrumBar";

interface LowConfidenceLightingAlertProps {
  confidence: AnalysisConfidenceResult;
  complement: LightingComplementAdvice;
  report?: ConsultationReport | null;
  hasFusion: boolean;
  isCheckingSecondPhoto?: boolean;
  onAddComplementPhoto?: () => void;
  onRetakePrimaryPhoto: () => void;
  onClearFusion?: () => void;
}

/**
 * Editorial top-down SVG lighting simulation driven by real detected facial lighting geometry.
 * Uses strictly compositor-only CSS transforms/opacity with prefers-reduced-motion compliance.
 */
const LightingDirectionDiagram: React.FC<{
  mode: "shadow_left" | "shadow_right" | "shadow_even" | "dim" | "indoor_outdoor";
  captionVi: string;
}> = ({ mode, captionVi }) => {
  const simHintVi =
    mode === "shadow_left"
      ? "Xoay đầu sang trái ~50° để giảm bóng đổ má phải"
      : mode === "shadow_right"
        ? "Xoay đầu sang phải ~50° để giảm bóng đổ má trái"
        : mode === "shadow_even"
          ? "Cân thẳng mặt trước cửa sổ để hai má sáng đều"
          : mode === "dim"
            ? "Di chuyển từ góc tối ra gần cửa sổ ban ngày"
            : "Ghép trong nhà + ngoài trời (5000K–6500K) → ≥75%";

  return (
    <div
      data-testid="lighting-direction-diagram"
      data-diagram-mode={mode}
      data-animated="true"
      className="border border-[#0D0D0D]/15 bg-white px-3 py-2.5 flex flex-col sm:flex-row items-center gap-3"
    >
      <svg
        viewBox="0 0 218 98"
        className="w-[200px] sm:w-[208px] h-[88px] shrink-0"
        role="img"
        aria-label={captionVi}
      >
        {/* Subtle technical reference hairline */}
        <line x1="8" y1="86" x2="210" y2="86" stroke="#0D0D0D" strokeOpacity="0.12" strokeWidth="1" />

        {mode === "shadow_left" && (
          <>
            {/* Bright light source on the LEFT with pulsing rays */}
            <g>
              <circle cx="28" cy="43" r="10" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.5" />
              <g className="light-sim-ray-pulse">
                <line x1="42" y1="29" x2="60" y2="35" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="43" y1="43" x2="63" y2="43" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="42" y1="57" x2="60" y2="51" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
              </g>
              <text x="28" y="75" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#92400E">
                Nguồn sáng
              </text>
            </g>

            {/* Target angle guide */}
            <line x1="120" y1="44" x2="82" y2="28" stroke="#047857" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="3 2" />

            {/* Animated head turning LEFT toward the light source */}
            <g transform="translate(120, 46)">
              <circle cx="0" cy="0" r="22" fill="#FAF9F6" stroke="#0D0D0D" strokeWidth="1.5" />
              {/* Shaded right cheek fades as face turns toward light */}
              <path
                d="M 0 -22 A 22 22 0 0 1 0 22 Z"
                fill="#0D0D0D"
                className="light-sim-shadow-fade"
              />
              {/* Rotating gaze cone + nose marker */}
              <g className="light-sim-turn-left">
                <path d="M -8 20 L 0 36 L 8 20 Z" fill="#C81D2E" fillOpacity="0.16" />
                <path d="M -3.5 21 L 0 28 L 3.5 21 Z" fill="#C81D2E" />
              </g>
              <text x="0" y="3" textAnchor="middle" fontSize="8" fontWeight="700" fill="#0D0D0D">
                Mặt
              </text>
            </g>

            {/* Crimson rotation arc + traveling pulse dot */}
            <path
              d="M 118 13 C 99 5, 78 13, 72 30"
              fill="none"
              stroke="#C81D2E"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeDasharray="4 3"
            />
            <path
              d="M 68 24 L 71.5 32.5 L 79 27.5"
              fill="none"
              stroke="#C81D2E"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="106" cy="11" r="3" fill="#C81D2E" className="light-sim-dot-left" />

            <text x="174" y="39" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#52524E">
              Má tối
            </text>
            <text x="174" y="51" textAnchor="middle" fontSize="7.8" fill="#7A7872">
              (đang xoay ra)
            </text>
          </>
        )}

        {mode === "shadow_right" && (
          <>
            {/* Bright light source on the RIGHT with pulsing rays */}
            <g>
              <circle cx="190" cy="43" r="10" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.5" />
              <g className="light-sim-ray-pulse">
                <line x1="176" y1="29" x2="158" y2="35" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="175" y1="43" x2="155" y2="43" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="176" y1="57" x2="158" y2="51" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
              </g>
              <text x="190" y="75" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#92400E">
                Nguồn sáng
              </text>
            </g>

            {/* Target angle guide */}
            <line x1="98" y1="44" x2="136" y2="28" stroke="#047857" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="3 2" />

            {/* Animated head turning RIGHT toward the light source */}
            <g transform="translate(98, 46)">
              <circle cx="0" cy="0" r="22" fill="#FAF9F6" stroke="#0D0D0D" strokeWidth="1.5" />
              {/* Shaded left cheek fades as face turns toward light */}
              <path
                d="M 0 -22 A 22 22 0 0 0 0 22 Z"
                fill="#0D0D0D"
                className="light-sim-shadow-fade"
              />
              {/* Rotating gaze cone + nose marker */}
              <g className="light-sim-turn-right">
                <path d="M -8 20 L 0 36 L 8 20 Z" fill="#C81D2E" fillOpacity="0.16" />
                <path d="M -3.5 21 L 0 28 L 3.5 21 Z" fill="#C81D2E" />
              </g>
              <text x="0" y="3" textAnchor="middle" fontSize="8" fontWeight="700" fill="#0D0D0D">
                Mặt
              </text>
            </g>

            {/* Crimson rotation arc + traveling pulse dot */}
            <path
              d="M 100 13 C 119 5, 140 13, 146 30"
              fill="none"
              stroke="#C81D2E"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeDasharray="4 3"
            />
            <path
              d="M 139 27.5 L 146.5 32.5 L 150 24"
              fill="none"
              stroke="#C81D2E"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="112" cy="11" r="3" fill="#C81D2E" className="light-sim-dot-right" />

            <text x="44" y="39" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#52524E">
              Má tối
            </text>
            <text x="44" y="51" textAnchor="middle" fontSize="7.8" fill="#7A7872">
              (đang xoay ra)
            </text>
          </>
        )}

        {mode === "shadow_even" && (
          <>
            {/* Frontal window / daylight source at top */}
            <rect x="64" y="8" width="90" height="11" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.3" />
            <text x="109" y="16" textAnchor="middle" fontSize="6.8" fontWeight="700" fill="#92400E">
              5000K–6500K
            </text>
            <g className="light-sim-ray-pulse">
              <line x1="82" y1="22" x2="90" y2="36" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="109" y1="22" x2="109" y2="36" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
              <line x1="136" y1="22" x2="128" y2="36" stroke="#B45309" strokeWidth="1.3" strokeLinecap="round" />
            </g>
            <g transform="translate(109, 58)">
              <circle cx="0" cy="0" r="19" fill="#FAF9F6" stroke="#0D0D0D" strokeWidth="1.5" />
              <g className="light-sim-even-sway">
                <path d="M -7 -18 L 0 -30 L 7 -18 Z" fill="#047857" fillOpacity="0.18" />
                <path d="M -3.5 -18 L 0 -24 L 3.5 -18 Z" fill="#047857" />
              </g>
              <text x="0" y="3" textAnchor="middle" fontSize="7.8" fontWeight="600" fill="#0D0D0D">
                Chính diện
              </text>
            </g>
          </>
        )}

        {mode === "dim" && (
          <>
            {/* Dim zone on left */}
            <rect
              x="12"
              y="18"
              width="58"
              height="54"
              fill="#0D0D0D"
              fillOpacity="0.09"
              stroke="#0D0D0D"
              strokeOpacity="0.26"
              strokeDasharray="3 2"
            />
            <text x="41" y="79" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="#52524E">
              Góc tối
            </text>

            {/* Guiding arrow track */}
            <line x1="76" y1="45" x2="132" y2="45" stroke="#C81D2E" strokeWidth="1.6" strokeDasharray="4 3" />
            <path d="M 126 39 L 134 45 L 126 51" fill="none" stroke="#C81D2E" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            <text x="104" y="31" textAnchor="middle" fontSize="7.8" fontWeight="600" fill="#C81D2E">
              Tiến ra sáng
            </text>

            {/* Bright window/daylight on right */}
            <rect
              x="144"
              y="16"
              width="62"
              height="58"
              fill="#ECFDF5"
              stroke="#047857"
              strokeWidth="1.4"
              className="light-sim-ray-pulse"
            />
            <text x="175" y="79" textAnchor="middle" fontSize="7.2" fontWeight="700" fill="#065F46">
              5000K–6500K
            </text>

            {/* Animated sliding head moving from dark room to bright window */}
            <g className="light-sim-dim-slide">
              <circle cx="41" cy="45" r="13.5" fill="#FFFFFF" stroke="#0D0D0D" strokeWidth="1.4" />
              <text x="41" y="48" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#0D0D0D">
                Mặt
              </text>
            </g>
          </>
        )}

        {mode === "indoor_outdoor" && (
          <>
            {/* Indoor warm lamp */}
            <g className="light-sim-dual-left">
              <circle cx="38" cy="43" r="17" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.3" />
              <text x="38" y="41" textAnchor="middle" fontSize="7" fontWeight="700" fill="#92400E">
                Trong nhà
              </text>
              <text x="38" y="50" textAnchor="middle" fontSize="6.5" fill="#92400E">
                ~3200K
              </text>
            </g>

            {/* Plus connector */}
            <text x="79" y="47" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0D0D0D">
              +
            </text>

            {/* Outdoor natural daylight */}
            <g className="light-sim-dual-right">
              <circle cx="120" cy="43" r="18" fill="#ECFDF5" stroke="#047857" strokeWidth="1.5" />
              <text x="120" y="40" textAnchor="middle" fontSize="6.9" fontWeight="700" fill="#065F46">
                Ngoài trời
              </text>
              <text x="120" y="49" textAnchor="middle" fontSize="6.2" fontWeight="600" fill="#047857">
                5K–6.5K
              </text>
            </g>

            {/* Arrow to locked certainty */}
            <line x1="143" y1="43" x2="162" y2="43" stroke="#C81D2E" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M 157 38 L 164 43 L 157 48" fill="none" stroke="#C81D2E" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <g className="light-sim-lock-pop">
              <rect x="169" y="27" width="38" height="32" fill="#0D0D0D" />
              <text x="188" y="42" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#FFFFFF">
                ≥75%
              </text>
              <text x="188" y="52" textAnchor="middle" fontSize="6.2" fill="#ECFDF5">
                Chốt màu
              </text>
            </g>
          </>
        )}
      </svg>

      <div className="min-w-0 flex-1 space-y-1 text-center sm:text-left">
        <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#92400E]">
          Mô phỏng hướng xoay ánh sáng
        </div>
        <p className="text-xs font-semibold text-[#0D0D0D] leading-snug">
          {captionVi}
        </p>
        <p className="text-[11px] text-[#52524E] leading-snug">
          {simHintVi}
        </p>
      </div>
    </div>
  );
};

export const LowConfidenceLightingAlert: React.FC<LowConfidenceLightingAlertProps> = ({
  confidence,
  complement,
  report = null,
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
  const cctK = report?.whiteBalance.estimatedCctK ?? null;
  const shadowPct = Math.round((report?.whiteBalance.sideShadowAsymmetry ?? 0) * 100);
  const uncertaintyL =
    report?.whiteBalance.brightness?.brightnessUncertaintyL ??
    report?.season.brightnessUncertaintyL ??
    complement.brightnessUncertaintyL;
  const offLocusDeg = report?.whiteBalance.offLocusDeg ?? 0;

  return (
    <section
      data-testid="low-confidence-certainty-gate"
      aria-label="Cảnh báo độ tự tin dưới 75% — tạm dừng chốt màu"
      className="shrink-0 flex flex-col gap-2.5 animate-view-enter"
    >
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
              className={`inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] ${
                isConflict || isNoSkin ? "text-[#9F1239]" : "text-[#92400E]"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Tạm dừng chốt màu · Độ tự tin dưới 75%</span>
            </div>
            <h1 className="font-display text-[19px] sm:text-[23px] font-bold tracking-[-0.02em] text-[#0D0D0D] leading-[1.18] text-balance">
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
              className={`h-full transition-opacity duration-200 ${
                isConflict || isNoSkin ? "bg-[#C81D2E]" : "bg-[#D97706]"
              }`}
              style={{ width: `${barPercent}%` }}
            />
            <div
              aria-hidden="true"
              className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-[#0D0D0D]"
              style={{ left: `${confidence.threshold}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#52524E] tabular-nums">
            <span className="truncate">{complement.currentLightLabelVi}</span>
            <span className="font-medium text-[#0D0D0D] shrink-0">Mốc chắc chắn: 75%</span>
          </div>
        </div>

        <p className="text-xs text-[#2E2D2A] leading-relaxed">
          {complement.guidanceVi}
        </p>
      </div>

      {/* Animated Lighting-Direction Simulation Diagram */}
      <LightingDirectionDiagram
        mode={diagramMode}
        captionVi={complement.targetLightShortVi}
      />

      {/* In-Depth Physical Lighting & 4-Factor Certainty Diagnostics */}
      <div
        data-testid="low-confidence-diagnostics"
        className="border border-[#0D0D0D]/15 bg-[#FAF9F6] px-3 py-2.5 space-y-2.5"
      >
        <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#52524E]">
          Chẩn đoán chi tiết lý do dưới 75%
        </div>

        <KelvinSpectrumBar cctK={cctK} compact labelVi="Nhiệt độ màu ảnh hiện tại" />

        <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#0D0D0D]/10 text-center">
          <div className="min-w-0">
            <div className="text-[10px] text-[#6B6A65] truncate">Lệch bóng 2 má</div>
            <div
              className={`font-mono text-xs font-bold tabular-nums ${
                shadowPct >= 25 ? "text-[#C81D2E]" : "text-[#0D0D0D]"
              }`}
            >
              {shadowPct}%
            </div>
            <div className="font-mono text-[9.5px] text-[#6B6A65]">
              {complement.brighterSide === "left"
                ? "Sáng trái"
                : complement.brighterSide === "right"
                  ? "Sáng phải"
                  : "Cân đều"}
            </div>
          </div>
          <div className="min-w-0 border-x border-[#0D0D0D]/10 px-1">
            <div className="text-[10px] text-[#6B6A65] truncate">Sai số độ sáng</div>
            <div
              className={`font-mono text-xs font-bold tabular-nums ${
                uncertaintyL >= 3.6 ? "text-[#C81D2E]" : "text-[#0D0D0D]"
              }`}
            >
              ±{uncertaintyL.toFixed(1)} L*
            </div>
            <div className="font-mono text-[9.5px] text-[#6B6A65]">Mục tiêu &lt;3.6</div>
          </div>
          <div className="min-w-0">
            <div className="text-[10px] text-[#6B6A65] truncate">Lệch sắc đèn</div>
            <div
              className={`font-mono text-xs font-bold tabular-nums ${
                offLocusDeg >= 5 ? "text-[#C81D2E]" : "text-[#0D0D0D]"
              }`}
            >
              {offLocusDeg.toFixed(1)}°
            </div>
            <div className="font-mono text-[9.5px] text-[#6B6A65]">Mục tiêu &lt;5.0°</div>
          </div>
        </div>

        {/* 4 Real Confidence Factor Bars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5 pt-1 border-t border-[#0D0D0D]/10">
          {confidence.factors.map((f) => (
            <div key={f.id} data-testid={`conf-factor-${f.id}`} className="space-y-0.5">
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-medium text-[#2E2D2A] truncate">{f.label}</span>
                <span
                  className={`font-mono font-semibold tabular-nums whitespace-nowrap ${
                    f.status === "good"
                      ? "text-[#065F46]"
                      : f.status === "fair"
                        ? "text-[#92400E]"
                        : "text-[#C81D2E]"
                  }`}
                >
                  {f.score}% · {f.valueLabel}
                </span>
              </div>
              <div className="h-1 bg-[#0D0D0D]/10">
                <div
                  className={`h-full ${
                    f.status === "good"
                      ? "bg-[#047857]"
                      : f.status === "fair"
                        ? "bg-[#D97706]"
                        : "bg-[#C81D2E]"
                  }`}
                  style={{ width: `${Math.max(4, Math.min(100, f.score))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Step-by-Step Compensation Checklist */}
      {complement.stepsVi.length > 0 && (
        <div className="border-t border-[#0D0D0D]/12 pt-2 space-y-1">
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#52524E]">
            Hướng dẫn chụp lại bù sáng
          </div>
          <ol className="space-y-1">
            {complement.stepsVi.map((step, idx) => (
              <li
                key={step}
                className="flex items-start gap-2 text-[11.5px] text-[#2E2D2A] leading-snug"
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

      {/* Ergonomic Action Footer (>= 44px touch targets) */}
      <div className="pt-2 border-t border-[#0D0D0D]/15 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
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
                ? "Đang kiểm tra CCT ảnh 2…"
                : hasFusion
                  ? "Đổi ảnh 2 (5000K–6500K)"
                  : "Thêm ảnh 2 ngoài trời"}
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
