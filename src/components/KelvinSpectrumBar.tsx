import React from "react";
import { OUTDOOR_CCT_MAX_K, OUTDOOR_CCT_MIN_K } from "../lib/beauty/multiLightFusion";

const SCALE_MIN_K = 2500;
const SCALE_MAX_K = 8500;

function cctToPercent(cctK: number): number {
  const clamped = Math.max(SCALE_MIN_K, Math.min(SCALE_MAX_K, cctK));
  return ((clamped - SCALE_MIN_K) / (SCALE_MAX_K - SCALE_MIN_K)) * 100;
}

interface KelvinSpectrumBarProps {
  cctK: number | null;
  compact?: boolean;
  labelVi?: string;
}

/**
 * Editorial hairline Kelvin spectrum (2500K–8500K) showing where the measured illuminant
 * sits relative to the neutral outdoor daylight target band (5000K–6500K).
 */
export const KelvinSpectrumBar: React.FC<KelvinSpectrumBarProps> = ({
  cctK,
  compact = false,
  labelVi = "Phổ nhiệt độ màu (CCT)",
}) => {
  const targetStartPct = cctToPercent(OUTDOOR_CCT_MIN_K);
  const targetWidthPct = cctToPercent(OUTDOOR_CCT_MAX_K) - targetStartPct;
  const roundedCct = cctK !== null && Number.isFinite(cctK) ? Math.round(cctK) : null;
  const inRange =
    roundedCct !== null &&
    roundedCct >= OUTDOOR_CCT_MIN_K &&
    roundedCct <= OUTDOOR_CCT_MAX_K;
  const markerPct = roundedCct !== null ? cctToPercent(roundedCct) : null;

  return (
    <div data-testid="kelvin-spectrum-bar" className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[10.5px] leading-tight">
        <span className="font-mono font-semibold text-[#52524E]">{labelVi}</span>
        <span
          className={`font-mono font-bold tabular-nums ${
            roundedCct === null
              ? "text-[#52524E]"
              : inRange
                ? "text-[#065F46]"
                : "text-[#C81D2E]"
          }`}
        >
          {roundedCct !== null
            ? `~${roundedCct}K · ${inRange ? "Đạt chuẩn" : roundedCct < OUTDOOR_CCT_MIN_K ? "Quá ấm" : "Quá lạnh"}`
            : "Chưa đo được"}
        </span>
      </div>

      <div className={`relative w-full ${compact ? "h-2.5" : "h-3"} border border-[#0D0D0D]/25 bg-white overflow-visible`}>
        {/* Continuous physical warm-neutral-cool gradient */}
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-75"
          style={{
            background:
              "linear-gradient(90deg, #F59E0B 0%, #FCD34D 28%, #FAF9F6 46%, #ECFDF5 62%, #BAE6FD 82%, #60A5FA 100%)",
          }}
        />

        {/* Highlighted 5000K-6500K Outdoor Daylight Target Band */}
        <div
          aria-hidden="true"
          data-testid="kelvin-target-band"
          className="absolute top-[-2px] bottom-[-2px] border-x-2 border-[#047857] bg-[#047857]/12"
          style={{
            left: `${targetStartPct}%`,
            width: `${targetWidthPct}%`,
          }}
        />

        {/* Measured CCT Marker Pin */}
        {markerPct !== null && (
          <div
            aria-hidden="true"
            data-testid="kelvin-measured-marker"
            className={`absolute top-[-4px] bottom-[-4px] w-[3px] -translate-x-1/2 ${
              inRange ? "bg-[#047857]" : "bg-[#C81D2E]"
            } ring-1 ring-white`}
            style={{ left: `${markerPct}%` }}
          />
        )}
      </div>

      <div className="flex items-center justify-between font-mono text-[9.5px] text-[#6B6A65] tabular-nums leading-none">
        <span>2500K (Ấm)</span>
        <span className="font-semibold text-[#065F46]">5000K–6500K (Chuẩn)</span>
        <span>8500K (Lạnh)</span>
      </div>
    </div>
  );
};
