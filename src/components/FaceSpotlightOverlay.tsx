import React from "react";
import type { FaceSpotlightMap, FaceViewportTransform } from "../lib/beauty/faceSpotlight";
import type { DiagnosisIssueCard } from "../lib/beauty/honestDiagnosis";

interface FaceSpotlightOverlayProps {
  spotlightMap: FaceSpotlightMap;
  issues: readonly DiagnosisIssueCard[];
  activeIndex: number;
  visible?: boolean;
  viewportTransform?: FaceViewportTransform | null;
  onSelectSpot: (index: number) => void;
}

function parseViewBox(
  viewBoxStr: string | undefined,
  fallbackW: number,
  fallbackH: number
): { x: number; y: number; w: number; h: number } {
  if (!viewBoxStr) return { x: 0, y: 0, w: fallbackW, h: fallbackH };
  const parts = viewBoxStr.trim().split(/\s+/).map(Number);
  if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
    return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
  }
  return { x: 0, y: 0, w: fallbackW, h: fallbackH };
}

function clamp(v: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2;
  return Math.max(min, Math.min(max, v));
}

function smoothCurvePath(points: Array<[number, number]>): string {
  if (points.length < 2) return "";
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i][0] + points[i + 1][0]) / 2;
    const my = (points[i][1] + points[i + 1][1]) / 2;
    d += ` Q ${points[i][0].toFixed(1)} ${points[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

/**
 * Stark Print Zine portrait annotation overlay:
 * - ZERO feGaussianBlur, ZERO misty vignettes, ZERO soft halos.
 * - Razor-sharp geometricPrecision ink lines and flat high-contrast typographic stamps.
 * - For `hair_frame`, clearly separates the bare forehead (`VÙNG TRÁN`) from the detected
 *   hairline boundary (`CHÂN TÓC`) and side-hair frame so forehead skin is never misread as hair.
 */
export const FaceSpotlightOverlay: React.FC<FaceSpotlightOverlayProps> = ({
  spotlightMap,
  issues,
  activeIndex,
  visible = true,
  viewportTransform = null,
  onSelectSpot,
}) => {
  const activeIssue = issues[activeIndex] ?? issues[0] ?? null;
  const activeRegion = activeIssue ? spotlightMap.regions[activeIssue.spotlightZone] : null;

  if (!activeIssue || !activeRegion) return null;

  const vb = parseViewBox(
    viewportTransform?.viewBox,
    spotlightMap.width,
    spotlightMap.height
  );

  const scaleFactor = viewportTransform ? viewportTransform.scale : 1;
  const strokeW = viewportTransform
    ? Math.max(0.85, 1.3 / scaleFactor)
    : Math.max(1.2, spotlightMap.width * 0.0036);

  // Quiet, sharp editorial index squares (~19px on screen regardless of zoom)
  const pinSize = viewportTransform
    ? Math.max(11.5, 19 / scaleFactor)
    : Math.max(16, spotlightMap.width * 0.052);
  const pinHalf = pinSize / 2;
  const edgePad = pinHalf + strokeW * 4;

  const clampEllipse = (el: {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    rotateDeg?: number;
  }) => {
    const safeMargin = strokeW * 4;
    const maxRy = Math.max(8, (vb.h - safeMargin * 2) * 0.36);
    const maxRx = Math.max(10, (vb.w - safeMargin * 2) * 0.42);
    const rx = Math.min(el.rx, maxRx);
    const ry = Math.min(el.ry, maxRy);
    const cx = clamp(el.cx, vb.x + rx + safeMargin, vb.x + vb.w - rx - safeMargin);
    const cy = clamp(el.cy, vb.y + ry + safeMargin, vb.y + vb.h - ry - safeMargin);
    return { cx, cy, rx, ry, rotateDeg: el.rotateDeg };
  };

  const activeEllipses = activeRegion.ellipses.map(clampEllipse);

  // Compute clamped, non-overlapping index pin anchors for all issues
  const pinPositions = issues.map((issue) => {
    const region = spotlightMap.regions[issue.spotlightZone];
    const clampedEllipses = region.ellipses.map(clampEllipse);
    const primary = clampedEllipses[0];

    let targetX = region.pin.x;
    let targetY = region.pin.y;
    if (primary) {
      if (issue.spotlightZone === "hair_frame") {
        targetX = primary.cx - primary.rx * 0.2;
        targetY = primary.cy - primary.ry * 0.55;
      } else if (issue.spotlightZone === "lips") {
        targetX = primary.cx + primary.rx + pinHalf * 1.1;
        targetY = primary.cy;
      } else if (issue.spotlightZone === "undereye" || issue.spotlightZone === "eyes") {
        const rightMost = clampedEllipses.reduce(
          (best, cur) => (cur.cx > best.cx ? cur : best),
          primary
        );
        targetX = rightMost.cx + rightMost.rx + pinHalf * 0.9;
        targetY = rightMost.cy;
      } else if (issue.spotlightZone === "nose") {
        targetX = primary.cx + primary.rx + pinHalf * 0.9;
        targetY = primary.cy;
      } else {
        targetX = primary.cx - primary.rx - pinHalf * 0.7;
        targetY = primary.cy;
      }
    }

    // Reserve top-right corner for the "Đổi ảnh" button
    const topRightAvoidY = vb.y + pinSize * 2.5;
    const topRightAvoidX = vb.x + vb.w - pinSize * 4.4;

    let x = clamp(targetX, vb.x + edgePad, vb.x + vb.w - edgePad);
    let y = clamp(targetY, vb.y + edgePad, vb.y + vb.h - edgePad);
    if (y < topRightAvoidY && x > topRightAvoidX) {
      x = Math.min(x, topRightAvoidX);
    }
    return { x, y };
  });

  // De-overlap pins cleanly
  for (let i = 0; i < pinPositions.length; i++) {
    for (let j = i + 1; j < pinPositions.length; j++) {
      const dx = pinPositions[j].x - pinPositions[i].x;
      const dy = pinPositions[j].y - pinPositions[i].y;
      const d = Math.hypot(dx, dy);
      const minSep = pinSize * 1.35;
      if (d < minSep) {
        const pushY = d < 0.01 ? minSep : (dy >= 0 ? 1 : -1) * (minSep - d);
        pinPositions[j].y = clamp(
          pinPositions[j].y + pushY,
          vb.y + edgePad,
          vb.y + vb.h - edgePad
        );
      }
    }
  }

  // Filter hairlineCurve points strictly inside visible viewBox for hair_frame arch
  const visibleHairlinePoints =
    activeIssue.spotlightZone === "hair_frame" && spotlightMap.hairlineCurve
      ? spotlightMap.hairlineCurve
          .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
          .map<[number, number]>(([x, y]) => [
            clamp(x, vb.x + strokeW * 4, vb.x + vb.w - strokeW * 4),
            clamp(y, vb.y + strokeW * 4, vb.y + vb.h - strokeW * 4),
          ])
      : [];

  const isHairFrame = activeIssue.spotlightZone === "hair_frame";

  // Crisp editorial label anchor for forehead vs hairline clarity
  const foreheadLabelAnchor = (() => {
    if (!isHairFrame || visibleHairlinePoints.length < 3) return null;
    const midIdx = Math.floor(visibleHairlinePoints.length / 2);
    const [apexX, apexY] = visibleHairlinePoints[midIdx];
    const tagH = pinSize * 0.86;
    const tagW = pinSize * 4.35;
    const fontSz = pinSize * 0.37;

    // Place "TRÁN · KHÔNG PHẢI TÓC" / "VÙNG TRÁN" cleanly inside the upper bare forehead just below the hairline curve
    const topRightAvoidX = vb.x + vb.w - pinSize * 4.6;
    const desiredCenterX = clamp(
      apexX,
      vb.x + tagW / 2 + strokeW * 4,
      Math.min(vb.x + vb.w - tagW / 2 - strokeW * 4, topRightAvoidX)
    );
    const labelY = clamp(
      apexY + tagH * 0.95,
      vb.y + tagH + strokeW * 4,
      vb.y + vb.h * 0.36
    );
    const tickTopY = clamp(apexY, vb.y + strokeW * 3, labelY - tagH * 0.55);

    return {
      apexX: clamp(apexX, vb.x + strokeW * 4, vb.x + vb.w - strokeW * 4),
      tickTopY,
      centerX: desiredCenterX,
      centerY: labelY,
      tagW,
      tagH,
      fontSz,
    };
  })();

  return (
    <div
      data-testid="face-spotlight-overlay"
      data-active-zone={activeIssue.spotlightZone}
      data-visible={visible ? "true" : "false"}
      aria-hidden={!visible}
      className={`absolute inset-0 z-10 pointer-events-none select-none overflow-hidden transition-opacity duration-150 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      <svg
        viewBox={
          viewportTransform
            ? viewportTransform.viewBox
            : `0 0 ${spotlightMap.width} ${spotlightMap.height}`
        }
        preserveAspectRatio={viewportTransform ? "none" : "xMidYMid slice"}
        shapeRendering="geometricPrecision"
        className="w-full h-full block"
      >
        {/* Active Editorial Zone: Razor-sharp solid ink & crimson lines — ZERO blur */}
        <g key={`active-group-${activeIssue.id}`}>
          {isHairFrame ? (
            <>
              {/* Hairline separation boundary (1px solid ink backing + crisp white dashed trace) */}
              {visibleHairlinePoints.length >= 2 && (
                <g>
                  <path
                    d={smoothCurvePath(visibleHairlinePoints)}
                    fill="none"
                    stroke="#0D0D0D"
                    strokeWidth={strokeW * 1.9}
                    strokeDasharray={`${(strokeW * 3.4).toFixed(1)} ${(strokeW * 2.2).toFixed(1)}`}
                  />
                  <path
                    d={smoothCurvePath(visibleHairlinePoints)}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={strokeW * 1.1}
                    strokeDasharray={`${(strokeW * 3.4).toFixed(1)} ${(strokeW * 2.2).toFixed(1)}`}
                  />
                </g>
              )}

              {/* Crisp Stark Print Zine Forehead-vs-Hairline Editorial Callout Stamp */}
              {foreheadLabelAnchor && (
                <g data-testid="forehead-hairline-label">
                  {/* Sharp 1px registration tick linking hairline curve to forehead stamp */}
                  <line
                    x1={foreheadLabelAnchor.apexX}
                    y1={foreheadLabelAnchor.tickTopY}
                    x2={foreheadLabelAnchor.centerX}
                    y2={foreheadLabelAnchor.centerY - foreheadLabelAnchor.tagH / 2}
                    stroke="#0D0D0D"
                    strokeWidth={strokeW * 1.5}
                  />
                  <line
                    x1={foreheadLabelAnchor.apexX}
                    y1={foreheadLabelAnchor.tickTopY}
                    x2={foreheadLabelAnchor.centerX}
                    y2={foreheadLabelAnchor.centerY - foreheadLabelAnchor.tagH / 2}
                    stroke="#FFFFFF"
                    strokeWidth={strokeW * 0.8}
                  />
                  {/* Solid square anchor point right on the hairline */}
                  <rect
                    x={foreheadLabelAnchor.apexX - strokeW * 1.8}
                    y={foreheadLabelAnchor.tickTopY - strokeW * 1.8}
                    width={strokeW * 3.6}
                    height={strokeW * 3.6}
                    fill="#E11D2E"
                    stroke="#FFFFFF"
                    strokeWidth={strokeW * 0.65}
                  />
                  {/* Flat high-contrast paper tag */}
                  <rect
                    x={foreheadLabelAnchor.centerX - foreheadLabelAnchor.tagW / 2}
                    y={foreheadLabelAnchor.centerY - foreheadLabelAnchor.tagH / 2}
                    width={foreheadLabelAnchor.tagW}
                    height={foreheadLabelAnchor.tagH}
                    fill="#0D0D0D"
                    stroke="#FFFFFF"
                    strokeWidth={strokeW * 0.75}
                  />
                  <text
                    x={foreheadLabelAnchor.centerX}
                    y={foreheadLabelAnchor.centerY + foreheadLabelAnchor.fontSz * 0.34}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontFamily='"JetBrains Mono", monospace'
                    fontSize={foreheadLabelAnchor.fontSz}
                    fontWeight="700"
                    letterSpacing={strokeW * 0.35}
                  >
                    TRÁN · CHÂN TÓC
                  </text>
                </g>
              )}

              {/* Open side-hair framing arcs hugging the actual temple-to-cheek hair curtain */}
              {activeEllipses.map((el, i) => {
                const isLeft = i === 0;
                const xEdge = isLeft ? el.cx - el.rx * 0.35 : el.cx + el.rx * 0.35;
                const xMid = isLeft ? el.cx - el.rx * 0.85 : el.cx + el.rx * 0.85;
                const yTop = el.cy - el.ry * 0.82;
                const yBot = el.cy + el.ry * 0.82;
                const arcD = `M ${xEdge.toFixed(1)} ${yTop.toFixed(1)} Q ${xMid.toFixed(1)} ${el.cy.toFixed(1)} ${xEdge.toFixed(1)} ${yBot.toFixed(1)}`;
                return (
                  <g key={`hair-arc-${i}`}>
                    <path
                      d={arcD}
                      fill="none"
                      stroke="#0D0D0D"
                      strokeWidth={strokeW * 2.1}
                    />
                    <path
                      d={arcD}
                      fill="none"
                      stroke="#E11D2E"
                      strokeWidth={strokeW * 1.25}
                    />
                  </g>
                );
              })}
            </>
          ) : (
            activeEllipses.map((el, i) => {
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
                    stroke="#0D0D0D"
                    strokeWidth={strokeW * 1.9}
                    transform={transform}
                  />
                  <ellipse
                    cx={el.cx}
                    cy={el.cy}
                    rx={el.rx}
                    ry={el.ry}
                    fill="none"
                    stroke="#E11D2E"
                    strokeWidth={strokeW * 1.15}
                    transform={transform}
                  />
                </g>
              );
            })
          )}
        </g>

        {/* Crisp Flat Numbered Spot Pins (01 / 02 / 03) — Zero Blur, Zero Drop Shadows */}
        {issues.map((issue, idx) => {
          const isActive = idx === activeIndex;
          const pos = pinPositions[idx];
          const label = `0${idx + 1}`;
          const fontSize = pinSize * 0.44;
          const hitPad = pinHalf * 1.6;

          return (
            <g
              key={`spot-pin-${issue.id}`}
              data-testid={`spotlight-pin-${idx + 1}`}
              data-active={isActive ? "true" : "false"}
              role="button"
              tabIndex={visible ? 0 : -1}
              aria-label={`Điểm ${idx + 1}: ${issue.spotLabelVi}`}
              onClick={visible ? () => onSelectSpot(idx) : undefined}
              onKeyDown={(e) => {
                if (!visible) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectSpot(idx);
                }
              }}
              className={`asymmetry-hotspot-group focus:outline-none ${
                visible ? "pointer-events-auto cursor-pointer" : "pointer-events-none"
              }`}
              transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}
            >
              {/* Generous invisible hit area for mobile thumbs */}
              <rect
                x={-hitPad}
                y={-hitPad}
                width={hitPad * 2}
                height={hitPad * 2}
                fill="transparent"
              />

              <g className="asymmetry-hotspot-visual">
                <rect
                  x={-pinHalf}
                  y={-pinHalf}
                  width={pinSize}
                  height={pinSize}
                  fill={isActive ? "#E11D2E" : "#0D0D0D"}
                  stroke="#FFFFFF"
                  strokeWidth={strokeW * 0.85}
                />
                <text
                  x={0}
                  y={fontSize * 0.35}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontFamily='"JetBrains Mono", monospace'
                  fontSize={fontSize}
                  fontWeight="700"
                >
                  {label}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
