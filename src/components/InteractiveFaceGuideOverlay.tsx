import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  FACE_GUIDE_ZONE_ORDER,
  projectImagePointToCoverPercent,
  type FaceGuideGeometry,
  type FaceGuideIntensity,
  type FaceGuideZoneContent,
  type FaceGuideZoneId,
} from "../lib/beauty/faceGuideMap";

import type { FaceAnatomyWireframe } from "../lib/beauty/anatomyWireframe";
import type { FaceViewportTransform } from "../lib/beauty/faceSpotlight";

interface InteractiveFaceGuideOverlayProps {
  geometry: FaceGuideGeometry;
  zones: Record<FaceGuideZoneId, FaceGuideZoneContent>;
  activeLayers: readonly FaceGuideZoneId[];
  showPins: boolean;
  intensity?: FaceGuideIntensity;
  viewportTransform?: FaceViewportTransform | null;
  wireframe?: FaceAnatomyWireframe | null;
  showAnatomyMesh?: boolean;
  onTapPin: (zone: FaceGuideZoneId) => void;
}

export const InteractiveFaceGuideOverlay: React.FC<InteractiveFaceGuideOverlayProps> = ({
  geometry,
  zones,
  activeLayers,
  showPins,
  intensity = "crisp",
  viewportTransform = null,
  wireframe = null,
  showAnatomyMesh = true,
  onTapPin,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const filterUid = useId().replace(/:/g, "");

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setFrameSize({ w: rect.width, h: rect.height });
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

  const projectedPins = useMemo(() => {
    const w = frameSize.w || geometry.width;
    const h = frameSize.h || geometry.height;
    return FACE_GUIDE_ZONE_ORDER.map((id) => {
      const raw = geometry.pins[id];
      if (viewportTransform && w > 0 && h > 0) {
        const fx = raw.x * viewportTransform.scale + viewportTransform.offsetX;
        const fy = raw.y * viewportTransform.scale + viewportTransform.offsetY;
        const leftPct = Math.max(7, Math.min(93, (fx / w) * 100));
        const topPct = Math.max(12, Math.min(88, (fy / h) * 100));
        const visible = fx >= -10 && fx <= w + 10 && fy >= -10 && fy <= h + 10;
        return { id, pos: { leftPct, topPct, visible }, zone: zones[id] };
      }
      const pos = projectImagePointToCoverPercent(
        raw.x,
        raw.y,
        geometry.width,
        geometry.height,
        w,
        h
      );
      return { id, pos, zone: zones[id] };
    });
  }, [frameSize, geometry, viewportTransform, zones]);

  const hasActiveLayers = activeLayers.length > 0;
  const renderMesh = Boolean(wireframe && showAnatomyMesh);
  if (!showPins && !hasActiveLayers && !renderMesh) {
    return null;
  }

  const isSoft = intensity === "soft";
  const opacityScale = isSoft ? 0.78 : 0.9;

  const softBlurStd = Math.max(1.5, geometry.width * 0.0075);
  const blushBlurStd = Math.max(3.2, geometry.width * 0.015);
  const dotGlowStd = Math.max(1.4, geometry.width * 0.006);
  const dashUnit = Math.max(4, geometry.width * 0.014);
  const microDash = Math.max(2.6, geometry.width * 0.008);
  const guideThinStroke = Math.max(1.1, geometry.width * 0.0032);
  const arrowStrokeW = Math.max(1.3, geometry.width * 0.0038);
  const arrowHeadSize = Math.max(3.4, geometry.width * 0.011);

  const softBlurId = `fg-soft-${filterUid}`;
  const blushBlurId = `fg-blush-${filterUid}`;
  const dotGlowId = `fg-glow-${filterUid}`;
  const hairShadowId = `fg-hair-${filterUid}`;
  const blushGradId = `fg-blush-grad-${filterUid}`;
  const blushColor = zones.cheek_jaw.swatchColor;

  return (
    <div
      ref={containerRef}
      data-testid="face-guide-overlay"
      data-active-layers={activeLayers.join(",") || "none"}
      data-intensity={intensity}
      data-mesh-synced={renderMesh ? "true" : "false"}
      className="absolute inset-0 z-10 pointer-events-none select-none overflow-hidden"
    >
      {/* Multi-Layer Translucent Makeup & Hair Blueprint (Locked 1:1 to Face Viewport) */}
      <svg
        viewBox={viewportTransform ? viewportTransform.viewBox : `0 0 ${geometry.width} ${geometry.height}`}
        preserveAspectRatio={viewportTransform ? "none" : "xMidYMid slice"}
        className="w-full h-full block transition-opacity duration-200 ease-out"
        style={{ opacity: hasActiveLayers || renderMesh ? 1 : 0 }}
        aria-hidden="true"
      >
        <defs>
          <filter id={softBlurId} x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation={softBlurStd} />
          </filter>
          <filter id={blushBlurId} x="-45%" y="-45%" width="190%" height="190%">
            <feGaussianBlur stdDeviation={blushBlurStd} />
          </filter>
          <filter id={dotGlowId} x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation={dotGlowStd} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={hairShadowId} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow
              dx="0"
              dy="1"
              stdDeviation="1.35"
              floodColor="#09090B"
              floodOpacity="0.62"
            />
          </filter>
          <radialGradient id={blushGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={blushColor} stopOpacity="0.88" />
            <stop offset="58%" stopColor={blushColor} stopOpacity="0.46" />
            <stop offset="100%" stopColor={blushColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Synchronized Faint Anatomical Wireframe Underlay (seamless transition from Act 1) */}
        {renderMesh && wireframe && (
          <g className="transition-opacity duration-200" aria-hidden="true">
            <g opacity={0.18}>
              {wireframe.basePolylines.map((seg, i) => (
                <path
                  key={`g-base-bg-${i}`}
                  d={seg.d}
                  fill="none"
                  stroke="#0D0D0D"
                  strokeWidth={seg.role === "primary" ? 1.45 : 1.0}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
            <g>
              {wireframe.basePolylines.map((seg, i) => (
                <path
                  key={`g-base-fg-${i}`}
                  d={seg.d}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity={
                    seg.role === "primary" ? 0.3 : seg.role === "secondary" ? 0.2 : 0.12
                  }
                  strokeWidth={
                    seg.role === "primary" ? 0.8 : seg.role === "secondary" ? 0.65 : 0.5
                  }
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
            <path
              d={wireframe.midline.d}
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity={0.22}
              strokeWidth={0.65}
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}

        {activeLayers.map((layerId) => {
          const visual = geometry.visuals[layerId];
          if (!visual) return null;

          return (
            <g key={layerId} data-layer={layerId}>
              {/* Soft Radial Cloud Blush + Delicate Dotted Boundary */}
              {visual.blobs.map((blob, idx) => (
                <g key={`blob-${idx}`}>
                  <ellipse
                    cx={blob.cx}
                    cy={blob.cy}
                    rx={blob.rx}
                    ry={blob.ry}
                    fill={blob.softRadial ? `url(#${blushGradId})` : blob.fill}
                    fillOpacity={blob.opacity * opacityScale}
                    transform={`rotate(${blob.rotateDeg} ${blob.cx} ${blob.cy})`}
                    filter={`url(#${blushBlurId})`}
                  />
                  {!isSoft && blob.outlineColor && (
                    <ellipse
                      cx={blob.cx}
                      cy={blob.cy}
                      rx={blob.rx * 0.88}
                      ry={blob.ry * 0.88}
                      fill="none"
                      stroke={blob.outlineColor}
                      strokeWidth={guideThinStroke}
                      strokeOpacity={0.76}
                      strokeDasharray={`${microDash.toFixed(1)} ${(microDash * 1.15).toFixed(1)}`}
                      transform={`rotate(${blob.rotateDeg} ${blob.cx} ${blob.cy})`}
                      filter={`url(#${hairShadowId})`}
                    />
                  )}
                </g>
              ))}

              {/* Translucent Lip Tint Fill */}
              {visual.polygons.map((poly, idx) => (
                <polygon
                  key={`poly-${idx}`}
                  points={poly.points}
                  fill={poly.fill}
                  fillOpacity={poly.opacity * opacityScale}
                  filter={`url(#${softBlurId})`}
                />
              ))}

              {/* Contour, Eyeshadow, Outer-V, Brow Arch, Eyeliner, & Hair Framing Paths */}
              {visual.strokes.map((st, idx) => {
                if (isSoft && layerId === "eyes" && st.dashed) {
                  return null;
                }
                const strokeOpacity =
                  st.opacity * (st.dashed && isSoft ? 0.72 : opacityScale);
                return (
                  <g key={`stroke-${idx}`}>
                    <path
                      d={st.d}
                      fill="none"
                      stroke={st.stroke}
                      strokeWidth={st.strokeWidth}
                      strokeOpacity={strokeOpacity}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={
                        st.dashed
                          ? `${dashUnit.toFixed(1)} ${(dashUnit * 0.85).toFixed(1)}`
                          : undefined
                      }
                      filter={
                        st.blur
                          ? `url(#${softBlurId})`
                          : st.dashed
                            ? `url(#${hairShadowId})`
                            : undefined
                      }
                    />
                    {!isSoft && st.crispOutline && (
                      <path
                        d={st.d}
                        fill="none"
                        stroke={st.crispOutline}
                        strokeWidth={guideThinStroke}
                        strokeOpacity={0.68}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={`${microDash.toFixed(1)} ${(microDash * 1.15).toFixed(1)}`}
                        filter={`url(#${hairShadowId})`}
                      />
                    )}
                  </g>
                );
              })}

              {/* Directional Curved Brush-Sweep Arrows (Shown in Crisp Blueprint Mode) */}
              {!isSoft &&
                visual.arrows.map((arrow, idx) => (
                  <g key={`arrow-${idx}`} filter={`url(#${hairShadowId})`} opacity={arrow.opacity}>
                    <path
                      d={arrow.d}
                      fill="none"
                      stroke={arrow.stroke}
                      strokeWidth={arrowStrokeW}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={`M ${(-arrowHeadSize).toFixed(1)} ${(-arrowHeadSize * 0.65).toFixed(1)} L 0 0 L ${(-arrowHeadSize).toFixed(1)} ${(arrowHeadSize * 0.65).toFixed(1)}`}
                      fill="none"
                      stroke={arrow.stroke}
                      strokeWidth={arrowStrokeW}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      transform={`translate(${arrow.tipX.toFixed(1)} ${arrow.tipY.toFixed(1)}) rotate(${arrow.angleDeg})`}
                    />
                  </g>
                ))}

              {/* Pearl Highlight & Accent Points (Supports Tapered Vertical Nose-Bridge Oval) */}
              {visual.dots.map((dot, idx) =>
                dot.ry ? (
                  <ellipse
                    key={`dot-${idx}`}
                    cx={dot.x}
                    cy={dot.y}
                    rx={dot.r}
                    ry={dot.ry}
                    fill={dot.fill}
                    fillOpacity={dot.opacity * (isSoft ? 0.88 : 1)}
                    filter={dot.glow ? `url(#${dotGlowId})` : undefined}
                  />
                ) : (
                  <circle
                    key={`dot-${idx}`}
                    cx={dot.x}
                    cy={dot.y}
                    r={dot.r}
                    fill={dot.fill}
                    fillOpacity={dot.opacity * (isSoft ? 0.88 : 1)}
                    filter={dot.glow ? `url(#${dotGlowId})` : undefined}
                  />
                )
              )}
            </g>
          );
        })}
      </svg>

      {/* Idle Interactive Anchor Pins: Cleanly Disappear When Visual Routine Layers Are Active */}
      {showPins &&
        !hasActiveLayers &&
        projectedPins.map(({ id, pos, zone }) => {
          if (!pos.visible) return null;
          const labelOnLeft = pos.leftPct > 68;

          return (
            <button
              key={id}
              type="button"
              data-testid={`face-pin-${id}`}
              aria-label={`Bật chỉ dẫn ${zone.shortLabel} trên mặt`}
              onClick={() => onTapPin(id)}
              style={{ left: `${pos.leftPct}%`, top: `${pos.topPct}%` }}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D2E]"
            >
              <span className="relative flex items-center justify-center">
                <span className="block w-4.5 h-4.5 rounded-full border border-white/65 bg-transparent group-hover:border-[#E11D2E] transition-colors duration-150" />
                <span className="absolute block w-1.5 h-1.5 rounded-full bg-white group-hover:bg-[#E11D2E] ring-1 ring-[#0D0D0D]/60 transition-transform duration-150 group-hover:scale-125" />
              </span>
              <span
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 flex items-center gap-1.5 whitespace-nowrap ${
                  labelOnLeft ? "right-7 flex-row-reverse" : "left-7"
                }`}
              >
                <span className="block w-4 h-px bg-white/80 group-hover:bg-[#E11D2E] transition-colors" />
                <span className="px-1.5 py-0.5 bg-[#0D0D0D]/55 backdrop-blur-[2px] border-b border-white/65 group-hover:border-[#E11D2E] font-mono text-[10px] font-semibold tracking-[0.04em] text-white">
                  {zone.pinLabel}
                </span>
              </span>
            </button>
          );
        })}
    </div>
  );
};
