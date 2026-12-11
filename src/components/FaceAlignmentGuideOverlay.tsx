import React from "react";
import type { FaceAlignmentReading } from "../lib/beauty/cameraAssistant";

interface FaceAlignmentGuideOverlayProps {
  alignment: FaceAlignmentReading;
}

export const FaceAlignmentGuideOverlay: React.FC<FaceAlignmentGuideOverlayProps> = ({
  alignment,
}) => {
  const isAligned = alignment.status === "aligned";
  const ovalStroke = isAligned ? "rgba(255, 255, 255, 0.96)" : "rgba(255, 255, 255, 0.58)";

  return (
    <div
      data-testid="face-alignment-guide"
      data-alignment-status={alignment.status}
      className="pointer-events-none absolute inset-0 flex flex-col justify-end"
      aria-hidden="true"
    >
      {/* Clean optical viewfinder mask & delicate oval framing guide (zero robot reticles) */}
      <svg
        viewBox="0 0 360 480"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full"
      >
        <defs>
          <mask id="face-guide-cutout-mask">
            <rect width="360" height="480" fill="white" />
            <ellipse cx="180" cy="222" rx="96" ry="142" fill="black" />
          </mask>
        </defs>

        {/* Subtle darkened vignette outside the portrait oval */}
        <rect
          width="360"
          height="480"
          fill="rgba(13, 13, 13, 0.36)"
          mask="url(#face-guide-cutout-mask)"
        />

        {/* Delicate viewfinder oval */}
        <ellipse
          cx="180"
          cy="222"
          rx="96"
          ry="142"
          fill="none"
          stroke={ovalStroke}
          strokeWidth={isAligned ? "2" : "1.4"}
          strokeDasharray={isAligned ? undefined : "6 6"}
        />

        {/* Subtle eye-level horizon tick marks at left/right edges of oval (unobtrusive) */}
        <g stroke="rgba(255, 255, 255, 0.45)" strokeWidth="1.1" strokeLinecap="round">
          <line x1="76" y1="196" x2="90" y2="196" />
          <line x1="270" y1="196" x2="284" y2="196" />
          <line x1="180" y1="358" x2="180" y2="370" />
        </g>
      </svg>

      {/* Calm, unboxed-feeling frosted alignment prompt at bottom */}
      <div className="relative z-10 px-4 pb-3.5 flex justify-center">
        <div
          className={`max-w-[300px] px-3.5 py-2 backdrop-blur-md border text-center transition-colors duration-200 ${
            isAligned
              ? "bg-[#0D0D0D]/80 border-white/60 text-white"
              : "bg-[#0D0D0D]/70 border-white/20 text-white/95"
          }`}
        >
          <div className="text-xs font-semibold leading-tight">{alignment.labelVi}</div>
          <div className="text-[11px] text-white/75 leading-snug mt-0.5">{alignment.hintVi}</div>
        </div>
      </div>
    </div>
  );
};
