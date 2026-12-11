import React from "react";
import { AlertTriangle, Check, Moon, Sun, SunMedium } from "lucide-react";
import type { LightingReading } from "../lib/beauty/cameraAssistant";

interface LightingAssistantOverlayProps {
  reading: LightingReading;
}

export const LightingAssistantOverlay: React.FC<LightingAssistantOverlayProps> = ({ reading }) => {
  const visual =
    reading.level === "perfect"
      ? {
          bar: "bg-white",
          icon: <Check className="w-3.5 h-3.5 text-white shrink-0" strokeWidth={2.4} />,
        }
      : reading.level === "too_dark"
        ? {
            bar: "bg-[#E11D2E]",
            icon: <Moon className="w-3.5 h-3.5 text-rose-300 shrink-0" />,
          }
        : reading.level === "too_bright"
          ? {
              bar: "bg-amber-300",
              icon: <Sun className="w-3.5 h-3.5 text-amber-200 shrink-0" />,
            }
          : reading.level === "uneven"
            ? {
                bar: "bg-amber-300",
                icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-200 shrink-0" />,
              }
            : {
                bar: "bg-white/70",
                icon: <SunMedium className="w-3.5 h-3.5 text-white/80 shrink-0" />,
              };

  const exposureLabel =
    reading.source === "ambient_sensor" && reading.lux !== null
      ? `${reading.lux} lux`
      : reading.source === "camera_frame" && reading.luma !== null
        ? `${reading.brightnessPct}%`
        : "";

  return (
    <div
      data-testid="lighting-assistant-overlay"
      data-lighting-level={reading.level}
      role="status"
      aria-live="polite"
      className="pointer-events-none bg-[#0D0D0D]/72 backdrop-blur-md border border-white/20 px-3 py-2 text-white transition-colors duration-200"
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {visual.icon}
          <span className="text-xs font-medium tracking-tight truncate">{reading.labelVi}</span>
        </div>
        {exposureLabel && (
          <span className="text-[11px] tabular-nums text-white/70 whitespace-nowrap shrink-0">
            Độ sáng {exposureLabel}
          </span>
        )}
      </div>

      {/* Subtle precision exposure scale */}
      <div className="mt-2 flex items-center gap-2.5">
        <div className="relative h-[3px] flex-1 bg-white/15 overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-[37%] right-[12%] bg-white/25"
          />
          <div
            className={`h-full transition-all duration-200 ${visual.bar}`}
            style={{ width: `${Math.max(8, Math.min(100, reading.brightnessPct))}%` }}
          />
        </div>
        <span className="text-[11px] text-white/75 truncate max-w-[66%]">{reading.guidanceVi}</span>
      </div>
    </div>
  );
};
