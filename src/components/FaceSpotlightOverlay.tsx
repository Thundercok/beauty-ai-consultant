import React, { useId, useMemo } from "react";
import {
  buildEditorialCalloutLayouts,
  type FaceAnatomyWireframe,
} from "../lib/beauty/anatomyWireframe";
import type { FaceSpotlightMap, FaceViewportTransform } from "../lib/beauty/faceSpotlight";
import type { DiagnosisIssueCard } from "../lib/beauty/honestDiagnosis";

interface FaceSpotlightOverlayProps {
  spotlightMap: FaceSpotlightMap;
  wireframe: FaceAnatomyWireframe;
  issues: readonly DiagnosisIssueCard[];
  activeIndex: number;
  visible?: boolean;
  showMesh?: boolean;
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
 * Editorial Anatomical Facial Wireframe Overlay (Act 1 — Nhận xét):
 * - Ultra-fine white full-face wireframe cage with subtle dark hairline backing for effortless
 *   readability across light walls, fair skin, and deep skin tones.
 * - Editorial crimson (#E11D2E) active anatomical bone/region highlight that draws smoothly
 *   with a synchronized vertical scan sweep and illuminating joint nodes on spot transitions.
 * - Fine hairline leader lines and minimalist margin index callouts (01 / 02 / 03) that stay
 *   outside central facial features instead of flat boxed stickers over the skin.
 */
export const FaceSpotlightOverlay: React.FC<FaceSpotlightOverlayProps> = ({
  spotlightMap,
  wireframe,
  issues,
  activeIndex,
  visible = true,
  showMesh = true,
  viewportTransform = null,
  onSelectSpot,
}) => {
  const activeIssue = issues[activeIndex] ?? issues[0] ?? null;
  const uid = useId().replace(/:/g, "");
  const labelShadowId = `anat-lbl-shadow-${uid}`;

  const vb = useMemo(
    () => parseViewBox(viewportTransform?.viewBox, wireframe.width, wireframe.height),
    [viewportTransform?.viewBox, wireframe.width, wireframe.height]
  );
  const scaleFactor = viewportTransform ? Math.max(0.25, viewportTransform.scale) : 1;
  const unit = 1 / scaleFactor;

  const callouts = useMemo(() => {
    if (!issues.length) return [];
    return buildEditorialCalloutLayouts({
      wireframe,
      zones: issues.map((item) => item.spotlightZone),
      viewBox: vb,
      scaleFactor,
    });
  }, [wireframe, issues, vb, scaleFactor]);

  if (!activeIssue) return null;

  const activeHighlight = wireframe.zoneHighlights[activeIssue.spotlightZone];
  const isHairFrame = activeIssue.spotlightZone === "hair_frame";

  const visibleHairlinePoints =
    isHairFrame && wireframe.hairlineCurve.length >= 3
      ? wireframe.hairlineCurve
          .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
          .map<[number, number]>(([x, y]) => [
            clamp(x, vb.x + 6 * unit, vb.x + vb.w - 6 * unit),
            clamp(y, vb.y + 6 * unit, vb.y + vb.h - 6 * unit),
          ])
      : [];

  const hairlineLabelPos = (() => {
    if (!isHairFrame || visibleHairlinePoints.length < 3) return null;
    const midIdx = Math.floor(visibleHairlinePoints.length / 2);
    const [apexX, apexY] = visibleHairlinePoints[midIdx];
    const safeX = clamp(apexX, vb.x + 56 * unit, vb.x + vb.w - 56 * unit);
    const safeY = clamp(apexY + 22 * unit, vb.y + 44 * unit, vb.y + vb.h * 0.34);
    return { apexX: clamp(apexX, vb.x + 8 * unit, vb.x + vb.w - 8 * unit), apexY: clamp(apexY, vb.y + 8 * unit, vb.y + vb.h * 0.3), safeX, safeY };
  })();

  const fontSizeCode = 11 * unit;
  const fontSizeLabel = 9.5 * unit;
  const hitPadX = 48 * unit;
  const hitPadY = 20 * unit;

  return (
    <div
      data-testid="face-spotlight-overlay"
      data-active-zone={activeIssue.spotlightZone}
      data-visible={visible ? "true" : "false"}
      data-mesh-visible={showMesh ? "true" : "false"}
      data-has-neural={spotlightMap.hasNeuralLandmarks ? "true" : "false"}
      aria-hidden={!visible}
      className={`absolute inset-0 z-10 pointer-events-none select-none overflow-hidden transition-opacity duration-200 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* Subtle compositor-only scan sweep plane triggered on spot switch */}
      {showMesh && visible && (
        <div
          key={`scan-sweep-${activeIssue.id}-${activeIndex}`}
          aria-hidden="true"
          className="anatomy-scan-sweep absolute inset-x-0 top-0 h-[18%] pointer-events-none"
          style={{
            background:
              "linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.16) 72%, rgba(225,29,46,0.38) 98%, rgba(225,29,46,0) 100%)",
          }}
        />
      )}

      <svg
        viewBox={
          viewportTransform
            ? viewportTransform.viewBox
            : `0 0 ${wireframe.width} ${wireframe.height}`
        }
        preserveAspectRatio={viewportTransform ? "none" : "xMidYMid slice"}
        shapeRendering="geometricPrecision"
        className="w-full h-full block"
      >
        <defs>
          <filter id={labelShadowId} x="-35%" y="-35%" width="170%" height="170%">
            <feDropShadow
              dx="0"
              dy="1"
              stdDeviation="1.8"
              floodColor="#0D0D0D"
              floodOpacity="0.95"
            />
          </filter>
        </defs>

        {/* FULL-FACE FAINT ANATOMICAL WIREFRAME (Editorial White Hairline + Micro Backing) */}
        {showMesh && (
          <g className="transition-opacity duration-200" aria-hidden="true">
            {/* Dark micro-backing prevents white hairlines from vanishing on bright walls */}
            <g opacity={0.22}>
              {wireframe.basePolylines.map((seg, i) => (
                <path
                  key={`base-bg-${i}`}
                  d={seg.d}
                  fill="none"
                  stroke="#0D0D0D"
                  strokeWidth={seg.role === "primary" ? 1.7 : 1.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>

            {/* Primary white editorial anatomy lines */}
            <g>
              {wireframe.basePolylines.map((seg, i) => (
                <path
                  key={`base-fg-${i}`}
                  d={seg.d}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity={
                    seg.role === "primary" ? 0.36 : seg.role === "secondary" ? 0.24 : 0.16
                  }
                  strokeWidth={
                    seg.role === "primary" ? 0.9 : seg.role === "secondary" ? 0.72 : 0.58
                  }
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>

            {/* Anthropometric vertical symmetry axis */}
            <path
              d={wireframe.midline.d}
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity={0.3}
              strokeWidth={0.7}
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />

            {/* Subtle full-face anatomical landmark nodes */}
            {wireframe.baseNodes.map((n, i) => (
              <circle
                key={`bnode-${i}`}
                cx={n.x}
                cy={n.y}
                r={(n.primary ? 1.75 : 1.15) * unit}
                fill="#FFFFFF"
                fillOpacity={n.primary ? 0.58 : 0.34}
              />
            ))}
          </g>
        )}

        {/* ACTIVE ANATOMICAL ZONE HIGHLIGHT (Editorial Crimson Draw + Facet Sheen + Nodes) */}
        {showMesh && activeHighlight && (
          <g key={`active-anat-${activeIssue.id}-${activeIndex}`} aria-hidden="true">
            {/* Ultra-subtle polygonal bone-plane facet depth */}
            {activeHighlight.facets.map((f, i) => (
              <polygon
                key={`facet-${i}`}
                points={f.points}
                fill="#E11D2E"
                fillOpacity={f.opacity}
                className="anatomy-facet-fade"
              />
            ))}

            {/* Thin dark under-stroke for high-contrast crispness on fair/bright pixels */}
            {activeHighlight.paths.map((seg, i) => (
              <path
                key={`act-bg-${i}`}
                d={seg.d}
                pathLength={1}
                fill="none"
                stroke="#0D0D0D"
                strokeOpacity={0.42}
                strokeWidth={
                  seg.role === "primary" ? 2.55 : seg.role === "secondary" ? 1.9 : 1.4
                }
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="anatomy-seg-draw"
                style={{ animationDelay: `${Math.min(i * 22, 160)}ms` }}
              />
            ))}

            {/* Razor-sharp editorial crimson bone contours */}
            {activeHighlight.paths.map((seg, i) => (
              <path
                key={`act-fg-${i}`}
                d={seg.d}
                pathLength={1}
                fill="none"
                stroke={seg.role === "strut" ? "#FFFFFF" : "#E11D2E"}
                strokeOpacity={
                  seg.role === "primary" ? 0.96 : seg.role === "secondary" ? 0.85 : 0.72
                }
                strokeWidth={
                  seg.role === "primary" ? 1.45 : seg.role === "secondary" ? 1.05 : 0.78
                }
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="anatomy-seg-draw"
                style={{ animationDelay: `${Math.min(i * 22, 160)}ms` }}
              />
            ))}

            {/* Dedicated hairline boundary curve & minimal specimen note for hair_frame */}
            {isHairFrame && visibleHairlinePoints.length >= 3 && (
              <g>
                <path
                  d={smoothCurvePath(visibleHairlinePoints)}
                  pathLength={1}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity={0.92}
                  strokeWidth={1.15}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                />
                {hairlineLabelPos && (
                  <g
                    data-testid="forehead-hairline-label"
                    filter={`url(#${labelShadowId})`}
                    className="anatomy-label-in"
                  >
                    <line
                      x1={hairlineLabelPos.apexX}
                      y1={hairlineLabelPos.apexY}
                      x2={hairlineLabelPos.safeX}
                      y2={hairlineLabelPos.safeY - 10 * unit}
                      stroke="#FFFFFF"
                      strokeOpacity={0.85}
                      strokeWidth={0.85}
                      vectorEffect="non-scaling-stroke"
                    />
                    <circle
                      cx={hairlineLabelPos.apexX}
                      cy={hairlineLabelPos.apexY}
                      r={2.8 * unit}
                      fill="#E11D2E"
                      stroke="#FFFFFF"
                      strokeWidth={1 * unit}
                    />
                    <text
                      x={hairlineLabelPos.safeX}
                      y={hairlineLabelPos.safeY}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontFamily='"JetBrains Mono", monospace'
                      fontSize={9 * unit}
                      fontWeight="600"
                      letterSpacing={0.6 * unit}
                    >
                      TRÁN · CHÂN TÓC
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* Illuminating joint vertices */}
            {activeHighlight.nodes.map((node, i) => (
              <g
                key={`act-node-${i}`}
                className="anatomy-node-pop"
                style={{ animationDelay: `${Math.min(70 + i * 24, 260)}ms` }}
              >
                {node.primary && (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={4.2 * unit}
                    fill="#E11D2E"
                    fillOpacity={0.28}
                    stroke="#E11D2E"
                    strokeOpacity={0.92}
                    strokeWidth={0.9 * unit}
                  />
                )}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={(node.primary ? 2.1 : 1.45) * unit}
                  fill="#FFFFFF"
                  stroke="#E11D2E"
                  strokeWidth={0.8 * unit}
                />
              </g>
            ))}
          </g>
        )}

        {/* EDITORIAL HAIRLINE LEADER LINES & MARGIN INDEX CALLOUTS (01 / 02 / 03) */}
        {callouts.map((c) => {
          const isActive = c.index === activeIndex;
          const issue = issues[c.index];
          if (!issue) return null;

          const shelfLen = Math.min(58 * unit, vb.w * 0.22);
          const shelfX = c.side === "left" ? c.end.x : c.end.x - shelfLen;
          const shelfEndX = c.side === "left" ? c.end.x + shelfLen : c.end.x;
          const hitX = c.side === "left" ? c.end.x - 6 * unit : c.end.x - Math.max(shelfLen, hitPadX);

          return (
            <g
              key={`callout-${issue.id}`}
              data-testid={`spotlight-pin-${c.index + 1}`}
              data-active={isActive ? "true" : "false"}
              role="button"
              tabIndex={visible ? 0 : -1}
              aria-label={`Điểm ${c.index + 1}: ${issue.spotLabelVi}`}
              onClick={visible ? () => onSelectSpot(c.index) : undefined}
              onKeyDown={(e) => {
                if (!visible) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectSpot(c.index);
                }
              }}
              className={`group focus:outline-none ${
                visible ? "pointer-events-auto cursor-pointer" : "pointer-events-none"
              }`}
            >
              {/* Generous invisible hit area for comfortable mobile tapping */}
              <rect
                x={hitX}
                y={c.end.y - hitPadY}
                width={Math.max(shelfLen, hitPadX) + 12 * unit}
                height={hitPadY * 2}
                fill="transparent"
              />

              {/* Leader line dark micro-backing + crisp foreground line */}
              <path
                d={c.leaderD}
                fill="none"
                stroke="#0D0D0D"
                strokeOpacity={isActive ? 0.62 : 0.42}
                strokeWidth={isActive ? 2.2 : 1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              <path
                key={`leader-${issue.id}-${isActive ? "on" : "off"}`}
                d={c.leaderD}
                pathLength={1}
                fill="none"
                stroke={isActive ? "#E11D2E" : "#FFFFFF"}
                strokeOpacity={isActive ? 1 : 0.82}
                strokeWidth={isActive ? 1.15 : 0.82}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className={isActive ? "anatomy-leader-draw" : undefined}
              />

              {/* Minimal horizontal editorial shelf directly framing the margin text */}
              <line
                x1={shelfX}
                y1={c.end.y + 1 * unit}
                x2={shelfEndX}
                y2={c.end.y + 1 * unit}
                stroke={isActive ? "#E11D2E" : "#FFFFFF"}
                strokeOpacity={isActive ? 0.98 : 0.58}
                strokeWidth={isActive ? 1.35 : 0.85}
                vectorEffect="non-scaling-stroke"
              />

              {/* Crisp anchor joint circle directly on the anatomical bone edge */}
              <circle
                cx={c.anchor.x}
                cy={c.anchor.y}
                r={(isActive ? 3.2 : 2.15) * unit}
                fill={isActive ? "#E11D2E" : "#FFFFFF"}
                fillOpacity={isActive ? 1 : 0.88}
                stroke="#FFFFFF"
                strokeWidth={(isActive ? 1.15 : 0.75) * unit}
              />

              {/* Typographic specimen index & concise region label strictly inside safe frame */}
              <g
                filter={`url(#${labelShadowId})`}
                className={isActive ? "anatomy-label-in" : "opacity-90 group-hover:opacity-100 transition-opacity"}
              >
                <text
                  x={c.labelX}
                  y={c.end.y - 4 * unit}
                  textAnchor={c.textAnchor}
                  fill="#FFFFFF"
                  fontFamily='"JetBrains Mono", monospace'
                  fontSize={fontSizeCode}
                  fontWeight="700"
                  letterSpacing={0.5 * unit}
                >
                  {c.code}
                </text>
                {isActive && (
                  <text
                    x={c.labelX}
                    y={c.end.y + 12.5 * unit}
                    textAnchor={c.textAnchor}
                    fill="#FFFFFF"
                    fontFamily='"Plus Jakarta Sans", sans-serif'
                    fontSize={fontSizeLabel}
                    fontWeight="600"
                    letterSpacing={0.2 * unit}
                  >
                    {c.labelVi}
                  </text>
                )}
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
