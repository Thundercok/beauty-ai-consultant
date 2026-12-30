import React from "react";
import { AlertTriangle, CheckCircle2, Layers, RefreshCw, X } from "lucide-react";
import { KelvinSpectrumBar } from "./KelvinSpectrumBar";
import type { SecondPhotoOutdoorCheckResult } from "../lib/beauty/types";

interface SecondPhotoOutdoorCheckBannerProps {
  check: SecondPhotoOutdoorCheckResult;
  mode: "blocked" | "passed";
  onRetakeSecond: () => void;
  onForceInclude?: () => void;
  onDismiss: () => void;
}

/**
 * Automatic pre-fusion verification banner for Photo 2's outdoor daylight condition
 * (strictly CCT 5000K–6500K plus tint, exposure, side-shadow, and skin checks).
 */
export const SecondPhotoOutdoorCheckBanner: React.FC<SecondPhotoOutdoorCheckBannerProps> = ({
  check,
  mode,
  onRetakeSecond,
  onForceInclude,
  onDismiss,
}) => {
  if (mode === "passed" && check.passesOutdoorCct) {
    return (
      <div
        data-testid="second-photo-outdoor-pass"
        className="shrink-0 border border-[#047857]/45 bg-[#ECFDF5] px-3 py-2 text-[#065F46] space-y-1.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-bold leading-snug">{check.headlineVi}</div>
              <p className="text-[11px] text-[#065F46]/90 leading-snug mt-0.5">
                {check.detailVi}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng thông báo kiểm tra ảnh 2"
            onClick={onDismiss}
            className="min-h-[30px] min-w-[30px] flex items-center justify-center text-[#065F46]/70 hover:text-[#065F46] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <KelvinSpectrumBar cctK={check.cctK} compact labelVi="Ánh sáng ảnh 2" />
      </div>
    );
  }

  return (
    <section
      data-testid="second-photo-outdoor-fail"
      aria-label="Ảnh 2 chưa đạt điều kiện ánh sáng ngoài trời 5000K-6500K"
      className="shrink-0 border border-[#C81D2E]/45 bg-[#FFF1F2] px-3 py-2.5 space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#9F1239]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Kiểm tra trước khi ghép · Chưa đạt chuẩn 5000K–6500K</span>
          </div>
          <h3 className="text-sm font-bold text-[#0D0D0D] leading-snug">{check.headlineVi}</h3>
          <p className="text-[11.5px] text-[#3F3E3B] leading-snug">{check.detailVi}</p>
        </div>
        <button
          type="button"
          data-testid="second-photo-outdoor-dismiss-btn"
          aria-label="Bỏ qua ảnh 2 này"
          onClick={onDismiss}
          className="min-h-[32px] min-w-[32px] flex items-center justify-center text-[#52524E] hover:text-[#0D0D0D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Measured CCT vs 5000K-6500K Outdoor Target Band */}
      <div className="border border-[#0D0D0D]/12 bg-white px-2.5 py-2">
        <KelvinSpectrumBar cctK={check.cctK} compact labelVi="Nhiệt độ màu ảnh 2" />
      </div>

      {/* Explicit Pass/Fail Criteria Checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        {check.criteria.map((c) => (
          <div
            key={c.id}
            data-testid={`outdoor-criterion-${c.id}`}
            data-passed={c.passed ? "true" : "false"}
            className="flex items-center justify-between gap-2 border-b border-[#0D0D0D]/10 pb-1"
          >
            <span className="text-[#3F3E3B] truncate">
              <span
                className={`font-mono font-bold mr-1 ${
                  c.passed ? "text-[#047857]" : "text-[#C81D2E]"
                }`}
              >
                {c.passed ? "✓" : "✕"}
              </span>
              {c.labelVi}
            </span>
            <span
              className={`font-mono text-[10.5px] font-semibold tabular-nums whitespace-nowrap ${
                c.passed ? "text-[#065F46]" : "text-[#9F1239]"
              }`}
            >
              {c.measuredVi}
            </span>
          </div>
        ))}
      </div>

      <p className="text-[11px] text-[#52524E] leading-snug">
        <span className="font-semibold text-[#0D0D0D]">Cách khắc phục: </span>
        {check.recommendedActionVi}
      </p>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-0.5">
        <button
          type="button"
          data-testid="second-photo-retake-outdoor-btn"
          onClick={onRetakeSecond}
          className="flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5 shrink-0" />
          <span>Chọn lại ảnh 2 ngoài trời</span>
        </button>

        {onForceInclude && (
          <button
            type="button"
            data-testid="second-photo-force-include-btn"
            onClick={onForceInclude}
            className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white text-[#3F3E3B] hover:text-[#0D0D0D] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Vẫn đưa vào nhóm ảnh</span>
          </button>
        )}
      </div>
    </section>
  );
};
