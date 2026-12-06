import React, { useId } from "react";
import type { FaceSpotlightMap, FaceViewportTransform } from "../lib/beauty/faceSpotlight";
import type { DiagnosisIssueCard } from "../lib/beauty/honestDiagnosis";

interface FaceSpotlightOverlayProps {
  spotlightMap: FaceSpotlightMap;
  issues: readonly DiagnosisIssueCard[];
  activeIndex: number;
  viewportTransform?: FaceViewportTransform | null;
  onSelectSpot: (index: number) => void;
}

/**
 * Unobstructed neural-landmark face highlighter:
 * - Zero opaque pins, zero floating numbers, zero red stickers covering facial features.
 * - Softly dims outside regions while framing the exact active landmark zone with a crisp,
 *   thin crimson contour so the user sees their real skin/features clearly.
 * - Clicking directly on any zone on the face smoothly switches focus to that spot.
 */
export const FaceSpotlightOverlay: React.FC<FaceSpotlightOverlayProps> = ({
  spotlightMap,
  issues,
  activeIndex,
  viewportTransform = null,
  onSelectSpot,
}) => {
  const uid = useId().replace(/:/g, "");

  const activeIssue = issues[activeIndex] ?? issues[0] ?? null;
  const activeRegion = activeIssue ? spotlightMap.regions[activeIssue.spotlightZone] : null;

  if (!activeIssue || !activeRegion) return null;

  // Keep stroke thickness visually consistent (~2px on screen) regardless of image resolution or zoom
  const scaleFactor = viewportTransform ? viewportTransform.scale : 1;
  const strokeW = viewportTransform
    ? Math.max(1.2, 2.2 / scaleFactor)
    : Math.max(1.8, spotlightMap.width * 0.0055);
  const haloStrokeW = strokeW * 1.9;
  const maskBlurStd = viewportTransform
    ? Math.max(3, 10 / scaleFactor)
    : Math.max(4, spotlightMap.width * 0.015);
  const dashLen = strokeW * 3.2;

  const maskId = `spot-mask-${uid}`;
  const featherId = `spot-feather-${uid}`;

  return (
    <div
      data-testid="face-spotlight-overlay"
      data-active-zone={activeIssue.spotlightZone}
      className="absolute inset-0 z-10 pointer-events-none select-none overflow-hidden"
    >
      <svg
        viewBox={
          viewportTransform
            ? viewportTransform.viewBox
            : `0 0 ${spotlightMap.width} ${spotlightMap.height}`
        }
        preserveAspectRatio={viewportTransform ? "none" : "xMidYMid slice"}
        className="w-full h-full block"
      >
        <defs>
          <filter id={featherId} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation={maskBlurStd} />
          </filter>
          <mask id={maskId}>
            <rect
              x={-spotlightMap.width}
              y={-spotlightMap.height}
              width={spotlightMap.width * 3}
              height={spotlightMap.height * 3}
              fill="white"
            />
            {activeRegion.ellipses.map((el, i) => (
              <ellipse
                key={`cutout-${i}`}
                cx={el.cx}
                cy={el.cy}
                rx={el.rx * 1.18}
                ry={el.ry * 1.18}
                fill="black"
                transform={el.rotateDeg ? `rotate(${el.rotateDeg} ${el.cx} ${el.cy})` : undefined}
                filter={`url(#${featherId})`}
              />
            ))}
          </mask>
        </defs>

        {/* Soft ambient vignette outside the highlighted zone — leaves the active feature crystal clear */}
        <rect
          x={-spotlightMap.width}
          y={-spotlightMap.height}
          width={spotlightMap.width * 3}
          height={spotlightMap.height * 3}
          fill="#14100E"
          fillOpacity={0.26}
          mask={`url(#${maskId})`}
        />

        {/* Quiet invisible tap targets for inactive zones so users can still tap directly on their face */}
        {issues.map((issue, idx) => {
          if (idx === activeIndex) return null;
          const region = spotlightMap.regions[issue.spotlightZone];
          return region.ellipses.map((el, j) => (
            <ellipse
              key={`hit-${issue.id}-${j}`}
              cx={el.cx}
              cy={el.cy}
              rx={el.rx}
              ry={el.ry}
              fill="transparent"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth={strokeW * 0.65}
              strokeDasharray={`${(dashLen * 0.7).toFixed(1)} ${(dashLen * 0.9).toFixed(1)}`}
              transform={el.rotateDeg ? `rotate(${el.rotateDeg} ${el.cx} ${el.cy})` : undefined}
              className="pointer-events-auto cursor-pointer"
              onClick={() => onSelectSpot(idx)}
            />
          ));
        })}

        {/* Crisp, unobstructed crimson contour highlighting ONLY the active landmark region */}
        {activeRegion.ellipses.map((el, i) => {
          const transform = el.rotateDeg
            ? `rotate(${el.rotateDeg} ${el.cx} ${el.cy})`
            : undefined;
          return (
            <g key={`ring-${i}`}>
              <ellipse
                cx={el.cx}
                cy={el.cy}
                rx={el.rx}
                ry={el.ry}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={haloStrokeW}
                strokeOpacity={0.55}
                transform={transform}
              />
              <ellipse
                cx={el.cx}
                cy={el.cy}
                rx={el.rx}
                ry={el.ry}
                fill="none"
                stroke="#DC2626"
                strokeWidth={strokeW}
                strokeLinecap="round"
                transform={transform}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};
