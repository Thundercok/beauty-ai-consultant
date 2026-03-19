import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Loader2, Play, RotateCcw, Terminal, X } from "lucide-react";
import {
  FIXED_SUITE_SEED,
  buildDevDiagnosticsSnapshot,
  buildLightingBiasChartData,
  diffSeededSuiteRuns,
  type DevPipelineParameters,
  type LightingBiasChartPoint,
  type LightingBiasInputPoint,
  type SeededSuiteSummary,
} from "../lib/beauty/devConsoleState";
import type { ConsultationReport, LightingConditionLabel } from "../lib/beauty/types";

interface DevConsoleOverlayProps {
  open: boolean;
  onClose: () => void;
  overrideSeed: string | null;
  onOverrideSeedChange: (nextSeed: string | null) => void;
  pipelineParams: DevPipelineParameters;
  report: ConsultationReport | null;
  presetCount: number;
  onRunSeededSuite: (suiteSeed: string) => Promise<SeededSuiteSummary>;
}

const LIGHTING_POINT_COLORS: Record<LightingConditionLabel, string> = {
  daylight: "#38BDF8",
  warm_indoor: "#F59E0B",
  cool_fluorescent: "#34D399",
  mixed_cast: "#C084FC",
  side_lit: "#FB923C",
  dim: "#94A3B8",
};

function formatSignedDuv(duv: number | null | undefined): string {
  if (duv === null || duv === undefined || !Number.isFinite(duv)) return "—";
  const prefix = duv > 0 ? "+" : "";
  return `${prefix}${duv.toFixed(4)}`;
}

export const DevConsoleOverlay: React.FC<DevConsoleOverlayProps> = ({
  open,
  onClose,
  overrideSeed,
  onOverrideSeedChange,
  pipelineParams,
  report,
  presetCount,
  onRunSeededSuite,
}) => {
  const [draftSeed, setDraftSeed] = useState(overrideSeed ?? "");
  const [copied, setCopied] = useState(false);
  const [suiteRunning, setSuiteRunning] = useState(false);
  const [suiteError, setSuiteError] = useState<string | null>(null);
  const [suiteResult, setSuiteResult] = useState<SeededSuiteSummary | null>(null);
  const [previousSuite, setPreviousSuite] = useState<SeededSuiteSummary | null>(null);
  const [selectedChartPointId, setSelectedChartPointId] = useState<string | null>(null);

  useEffect(() => {
    setDraftSeed(overrideSeed ?? "");
  }, [overrideSeed]);

  const snapshot = useMemo(
    () => buildDevDiagnosticsSnapshot(overrideSeed, pipelineParams, report, suiteResult),
    [overrideSeed, pipelineParams, report, suiteResult]
  );

  const suiteDiff = useMemo(
    () => (suiteResult ? diffSeededSuiteRuns(previousSuite, suiteResult) : null),
    [previousSuite, suiteResult]
  );

  const chartSourceInputs = useMemo<LightingBiasInputPoint[]>(() => {
    if (suiteResult) {
      return suiteResult.rows
        .filter((r) => r.status === "ok")
        .map((r) => ({
          id: r.presetId,
          label: r.presetId,
          estimatedCctK: r.estimatedCctK,
          signedDuv: r.signedDuv,
          offLocusDeg: r.offLocusDeg,
          duvTint: r.duvTint,
          duvCorrectionApplied: r.duvCorrectionApplied,
          lightingCondition: r.lightingCondition,
        }));
    }
    if (snapshot.measurements && snapshot.measurements.estimatedCctK !== null) {
      return [
        {
          id: "active_portrait",
          label: pipelineParams.sourceLabel ? pipelineParams.sourceLabel.slice(0, 16) : "current",
          estimatedCctK: snapshot.measurements.estimatedCctK,
          signedDuv: snapshot.measurements.signedDuv,
          offLocusDeg: snapshot.measurements.offLocusDeg,
          duvTint: snapshot.measurements.duvTint,
          duvCorrectionApplied: snapshot.measurements.duvCorrectionApplied,
          lightingCondition: snapshot.measurements.lightingCondition,
        },
      ];
    }
    return [];
  }, [suiteResult, snapshot.measurements, pipelineParams.sourceLabel]);

  const lightingChart = useMemo(
    () => buildLightingBiasChartData(chartSourceInputs),
    [chartSourceInputs]
  );

  const inspectedPoint: LightingBiasChartPoint | null = useMemo(() => {
    if (!selectedChartPointId) return null;
    return lightingChart.points.find((p) => p.id === selectedChartPointId) ?? null;
  }, [lightingChart.points, selectedChartPointId]);

  if (!open) return null;

  const { prng, measurements } = snapshot;
  const activeSuiteSeed =
    overrideSeed && overrideSeed.trim().length > 0 ? overrideSeed.trim() : FIXED_SUITE_SEED;

  const handleApplySeed = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftSeed.trim();
    onOverrideSeedChange(trimmed.length > 0 ? trimmed : null);
  };

  const handleResetSeed = () => {
    setDraftSeed("");
    onOverrideSeedChange(null);
  };

  const handleRunSuiteClick = async () => {
    if (suiteRunning) return;
    setSuiteRunning(true);
    setSuiteError(null);
    try {
      const nextSummary = await onRunSeededSuite(activeSuiteSeed);
      setPreviousSuite(suiteResult);
      setSuiteResult(nextSummary);
    } catch (err) {
      setSuiteError(err instanceof Error ? err.message : "Failed to run seeded suite.");
    } finally {
      setSuiteRunning(false);
    }
  };

  const handleCopyJson = async () => {
    const payload = JSON.stringify(snapshot, null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const seedSourceLabel =
    prng.seedSource === "explicit"
      ? "EXPLICIT OVERRIDE"
      : prng.seedSource === "content_hash"
        ? "CONTENT HASH"
        : "DEFAULT FALLBACK";

  const seedSourceTone =
    prng.seedSource === "explicit"
      ? "text-amber-300 border-amber-500/40 bg-amber-500/10"
      : prng.seedSource === "content_hash"
        ? "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"
        : "text-zinc-300 border-zinc-600/50 bg-zinc-800/70";

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label="Development Console"
      data-testid="dev-console-overlay"
      className={`fixed bottom-4 right-4 z-[85] ${
        suiteResult ? "w-[710px]" : "w-[460px]"
      } max-w-[calc(100vw-2rem)] max-h-[86vh] flex flex-col bg-[#0C0C0F]/96 text-[#F4F4F5] border border-[#27272F] shadow-[0_24px_64px_rgba(0,0,0,0.55)] backdrop-blur-md font-mono text-xs overflow-hidden transition-[width] duration-200`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#121217] border-b border-[#27272F] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-semibold tracking-wide text-[11px] uppercase text-white truncate">
            Pipeline Dev Console
          </span>
          <span className="text-[10px] text-zinc-400 border border-zinc-700 px-1.5 py-0.5 shrink-0">
            Ctrl+Shift+D
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            aria-label="Copy diagnostics JSON"
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] uppercase tracking-wider text-zinc-200 bg-[#1B1B22] hover:bg-[#262630] border border-[#30303B] transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? "Copied" : "JSON"}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close development console"
            className="p-1 text-zinc-400 hover:text-white hover:bg-[#262630] border border-transparent hover:border-[#30303B] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Diagnostic Body */}
      <div className="p-3.5 space-y-3.5 overflow-y-auto">
        {/* Section 1: Seeded PRNG State */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              Seeded PRNG State
            </h2>
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 border ${seedSourceTone}`}>
              {seedSourceLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-[#14141A] border border-[#24242D] p-2.5 tabular-nums">
            <div>
              <div className="text-[10px] text-zinc-500">Algorithm</div>
              <div className="text-zinc-100 font-semibold">{prng.algorithm}</div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Active Seed (u32 / hex)</div>
              <div
                className="text-zinc-100 font-semibold truncate"
                title={`${prng.activeSeed} (0x${prng.activeSeedHex})`}
              >
                0x{prng.activeSeedHex}{" "}
                <span className="text-zinc-400 font-normal">({prng.activeSeed})</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Input Hash (FNV-1a)</div>
              <div className="text-emerald-300 font-semibold">
                {prng.inputHash ? `0x${prng.inputHash}` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Output Hash (FNV-1a)</div>
              <div className="text-sky-300 font-semibold">
                {prng.outputHash ? `0x${prng.outputHash}` : "—"}
              </div>
            </div>
            <div className="col-span-2 flex items-center justify-between pt-1.5 mt-0.5 border-t border-[#24242D]">
              <span className="text-[10px] text-zinc-500">Pipeline Random Draws</span>
              <span className="text-zinc-200 font-semibold">
                {prng.randomDraws} <span className="text-zinc-500 font-normal">(Math.random: 0)</span>
              </span>
            </div>
          </div>

          {/* Interactive Seed Override */}
          <form onSubmit={handleApplySeed} className="flex items-end gap-1.5">
            <div className="flex-1 min-w-0">
              <label
                htmlFor="dev-console-seed-input"
                className="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1"
              >
                Debug Seed Override
              </label>
              <input
                id="dev-console-seed-input"
                type="text"
                value={draftSeed}
                onChange={(e) => setDraftSeed(e.target.value)}
                placeholder={`e.g. ${FIXED_SUITE_SEED} or debug-42`}
                className="w-full px-2.5 py-1.5 bg-[#14141A] border border-[#2F2F3A] focus:border-emerald-400 focus:outline-none text-xs text-white placeholder:text-zinc-600"
              />
            </div>
            <button
              type="submit"
              className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] border border-emerald-500 transition-colors cursor-pointer shrink-0"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={handleResetSeed}
              aria-label="Reset seed to automatic content hash"
              title="Reset to automatic content hash"
              className="inline-flex items-center gap-1 px-2 py-1.5 bg-[#1B1B22] hover:bg-[#262630] text-zinc-200 text-[11px] border border-[#30303B] transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Auto</span>
            </button>
          </form>

          {/* Scoped Forked PRNG Stream Previews */}
          <div className="bg-[#14141A] border border-[#24242D] p-2 space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 pb-0.5">
              Forked Stage Streams (next 3 draws)
            </div>
            {prng.streams.map((stream) => (
              <div
                key={stream.stage}
                className="flex items-center justify-between gap-2 text-[10px] tabular-nums py-0.5 border-t border-[#1E1E26] first:border-t-0"
              >
                <span className="text-zinc-300 font-medium truncate">
                  {stream.stage} <span className="text-zinc-500">0x{stream.streamSeedHex}</span>
                </span>
                <span className="text-zinc-400 shrink-0">{stream.sampleDraws.join(", ")}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: Seeded Consistency Suite across all DEMO_PORTRAIT_PRESETS */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Seeded Consistency Suite
              </h2>
              <p className="text-[10px] text-zinc-500">
                Processes all {presetCount} demo presets with fixed seed{" "}
                <span className="text-zinc-300 font-semibold">{activeSuiteSeed}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunSuiteClick()}
              disabled={suiteRunning}
              data-testid="run-seeded-suite-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold text-[11px] border border-sky-500 transition-colors cursor-pointer shrink-0"
            >
              {suiteRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span>{suiteRunning ? "Running Suite…" : "Run Seeded Suite"}</span>
            </button>
          </div>

          {suiteError && (
            <div className="bg-red-950/50 border border-red-700/60 text-red-200 px-2.5 py-2 text-[11px]">
              {suiteError}
            </div>
          )}

          {suiteResult && (
            <div
              data-testid="seeded-suite-table"
              className="bg-[#14141A] border border-[#24242D] overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#181820] border-b border-[#24242D] text-[10px] tabular-nums">
                <div className="flex items-center gap-2">
                  <span className="text-zinc-400">
                    Seed: <strong className="text-zinc-100">{suiteResult.suiteSeed}</strong>
                  </span>
                  <span className="text-zinc-400">
                    Suite Hash: <strong className="text-sky-300">0x{suiteResult.suiteHash}</strong>
                  </span>
                  <span className="text-zinc-400">
                    WB: <strong className="text-zinc-200">{suiteResult.wbMethod}</strong>
                  </span>
                </div>
                {suiteDiff?.comparable && (
                  <span
                    data-testid="suite-consistency-badge"
                    className={`px-1.5 py-0.5 font-semibold border ${
                      suiteDiff.identical
                        ? "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"
                        : "text-amber-300 border-amber-500/40 bg-amber-500/10"
                    }`}
                  >
                    {suiteDiff.identical
                      ? "100% IDENTICAL VS PREV"
                      : `DRIFT (${suiteDiff.changedPresetIds.length})`}
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse tabular-nums text-[10px]">
                  <thead>
                    <tr className="border-b border-[#24242D] text-zinc-500 uppercase tracking-wider">
                      <th className="py-1.5 px-1.5 font-medium">Preset</th>
                      <th className="py-1.5 px-1.5 font-medium">Lighting</th>
                      <th className="py-1.5 px-1.5 font-medium">Skin L*a*b*</th>
                      <th className="py-1.5 px-1.5 font-medium">Season / Shape</th>
                      <th className="py-1.5 px-1.5 font-medium text-right">Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suiteResult.rows.map((row) => (
                      <tr
                        key={row.presetId}
                        className="border-t border-[#1E1E26] hover:bg-[#1A1A23] align-top"
                      >
                        <td className="py-1.5 px-1.5">
                          <div className="text-zinc-100 font-semibold whitespace-nowrap">
                            {row.label}
                          </div>
                          <div className="text-zinc-500 whitespace-nowrap">
                            {row.presetId} · {row.durationMs}ms
                          </div>
                        </td>
                        {row.status === "error" ? (
                          <td colSpan={4} className="py-1.5 px-1.5 text-red-300">
                            {row.error ?? "Processing error"}
                          </td>
                        ) : (
                          <>
                            <td className="py-1.5 px-1.5 whitespace-nowrap">
                              <div className="text-zinc-200">
                                {row.estimatedCctK !== null
                                  ? `${Math.round(row.estimatedCctK)}K`
                                  : "Off"}{" "}
                                · <span className="text-zinc-400">{row.lightingCondition}</span>
                              </div>
                              <div className="text-zinc-500">
                                Duv:{formatSignedDuv(row.signedDuv)}
                                {row.duvCorrectionApplied ? "*" : ""} · Shd:
                                {Math.round(row.sideShadowAsymmetry * 100)}%
                                {row.shadowSideFiltered ? "*" : ""}
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 whitespace-nowrap">
                              <div className="text-zinc-200">
                                {row.skinLab.map((v) => v.toFixed(1)).join(", ")}
                              </div>
                              <div className="text-zinc-500">
                                ITA {row.itaDeg.toFixed(1)}° · {row.verifiedSkinPixels}px
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 whitespace-nowrap">
                              <div className="text-zinc-100">
                                {row.season}{" "}
                                <span className="text-zinc-400">({row.resolutionLevel})</span>
                              </div>
                              <div className="text-zinc-500 flex items-center gap-1">
                                <span
                                  aria-hidden="true"
                                  className="inline-block w-2 h-2 border border-zinc-600 shrink-0"
                                  style={{ backgroundColor: row.targetLipHex }}
                                />
                                <span>
                                  {row.faceShape} ·{" "}
                                  {row.landmarkSource === "mediapipe_468"
                                    ? `${row.landmarkCount}pt`
                                    : "box"}
                                </span>
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                              <div className="text-sky-300 font-semibold">0x{row.outputHash}</div>
                              <div className="text-zinc-500">in:0x{row.inputHash}</div>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CCT vs Signed Duv Distribution & Lighting Bias Diagnostic Chart */}
          <div
            data-testid="cct-duv-diagnostic-chart"
            className="bg-[#14141A] border border-[#24242D] p-2.5 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300">
                  CCT vs Duv Distribution &amp; Bias Chart
                </h3>
                <p className="text-[10px] text-zinc-500">
                  {suiteResult
                    ? `All ${lightingChart.summary.count} suite presets · CIE 1960 UCS Δuv (+Green / -Magenta)`
                    : lightingChart.summary.count > 0
                      ? "Active portrait sample · Run Seeded Suite to inspect all presets"
                      : "Run Seeded Suite or load a portrait with WB enabled"}
                </p>
              </div>
              {lightingChart.summary.tintBiasStatus !== "none" && (
                <span
                  data-testid="lighting-bias-status-badge"
                  className={`text-[10px] font-semibold px-1.5 py-0.5 border uppercase ${
                    lightingChart.summary.tintBiasStatus === "green_bias"
                      ? "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"
                      : lightingChart.summary.tintBiasStatus === "magenta_bias"
                        ? "text-fuchsia-300 border-fuchsia-500/40 bg-fuchsia-500/10"
                        : "text-sky-300 border-sky-500/40 bg-sky-500/10"
                  }`}
                >
                  {lightingChart.summary.tintBiasStatus === "green_bias"
                    ? "+Green Bias"
                    : lightingChart.summary.tintBiasStatus === "magenta_bias"
                      ? "-Magenta Bias"
                      : "Duv Balanced"}
                </span>
              )}
            </div>

            {(() => {
              const svgW = 540;
              const svgH = 178;
              const padL = 52;
              const padR = 16;
              const padT = 16;
              const padB = 30;
              const plotW = svgW - padL - padR;
              const plotH = svgH - padT - padB;
              const { cctMin, cctMax, duvMin, duvMax, d65CctK, ansiNeutralDuvLimit } =
                lightingChart.domain;

              const toX = (cct: number) =>
                padL + ((Math.min(cctMax, Math.max(cctMin, cct)) - cctMin) / (cctMax - cctMin)) * plotW;
              const toY = (duv: number) =>
                padT + (1 - (Math.min(duvMax, Math.max(duvMin, duv)) - duvMin) / (duvMax - duvMin)) * plotH;

              const d65X = toX(d65CctK);
              const zeroY = toY(0);
              const ansiTopY = toY(ansiNeutralDuvLimit);
              const ansiBotY = toY(-ansiNeutralDuvLimit);
              const cctTicks = [2500, 4500, 6504, 8500];
              const duvTicks = [0.02, 0.006, 0, -0.006, -0.02];

              return (
                <div className="space-y-2">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    role="img"
                    aria-label="Diagnostic scatter chart of estimated Correlated Color Temperature in Kelvin versus signed CIE 1960 Duv tint"
                    className="w-full h-auto bg-[#0D0D12] border border-[#20202A] block"
                  >
                    {/* Subtle Warm / Cool CCT Zones */}
                    <rect
                      x={padL}
                      y={padT}
                      width={Math.max(0, toX(4500) - padL)}
                      height={plotH}
                      fill="rgba(245, 158, 11, 0.05)"
                    />
                    <rect
                      x={toX(7200)}
                      y={padT}
                      width={Math.max(0, padL + plotW - toX(7200))}
                      height={plotH}
                      fill="rgba(56, 189, 248, 0.05)"
                    />

                    {/* Shaded ANSI ±0.006 Neutral Tint Tolerance Band */}
                    <rect
                      x={padL}
                      y={ansiTopY}
                      width={plotW}
                      height={Math.max(1, ansiBotY - ansiTopY)}
                      fill="rgba(52, 211, 153, 0.08)"
                    />

                    {/* Horizontal Grid Lines & Y-Axis Ticks (Duv) */}
                    {duvTicks.map((tick) => {
                      const y = toY(tick);
                      const isZero = tick === 0;
                      const isAnsi = Math.abs(tick) === ansiNeutralDuvLimit;
                      return (
                        <g key={tick}>
                          <line
                            x1={padL}
                            y1={y}
                            x2={padL + plotW}
                            y2={y}
                            stroke={isZero ? "#525266" : isAnsi ? "#245746" : "#1E1E28"}
                            strokeWidth={isZero ? 1.1 : 0.8}
                            strokeDasharray={isZero ? "4 3" : isAnsi ? "2 3" : undefined}
                          />
                          <text
                            x={padL - 6}
                            y={y + 3}
                            textAnchor="end"
                            fill={isZero ? "#E4E4E7" : "#71717A"}
                            fontSize="8.5"
                            fontFamily="monospace"
                          >
                            {tick === 0 ? "0.000" : `${tick > 0 ? "+" : ""}${tick.toFixed(3)}`}
                          </text>
                        </g>
                      );
                    })}

                    {/* Vertical Grid Lines & X-Axis Ticks (CCT K) */}
                    {cctTicks.map((tick) => {
                      const x = toX(tick);
                      const isD65 = tick === d65CctK;
                      return (
                        <g key={tick}>
                          <line
                            x1={x}
                            y1={padT}
                            x2={x}
                            y2={padT + plotH}
                            stroke={isD65 ? "#38BDF8" : "#1E1E28"}
                            strokeOpacity={isD65 ? 0.55 : 1}
                            strokeWidth={isD65 ? 1.1 : 0.8}
                            strokeDasharray={isD65 ? "4 3" : undefined}
                          />
                          <text
                            x={x}
                            y={svgH - 12}
                            textAnchor="middle"
                            fill={isD65 ? "#7DD3FC" : "#71717A"}
                            fontSize="8.5"
                            fontFamily="monospace"
                          >
                            {isD65 ? "6504K D65" : `${tick}K`}
                          </text>
                        </g>
                      );
                    })}

                    {/* Quadrant / Polarity Labels */}
                    <text
                      x={padL + 4}
                      y={padT + 9}
                      fill="#34D399"
                      fillOpacity="0.8"
                      fontSize="8"
                      fontFamily="monospace"
                    >
                      +G (Green / Fluorescent)
                    </text>
                    <text
                      x={padL + 4}
                      y={padT + plotH - 4}
                      fill="#E879F9"
                      fillOpacity="0.8"
                      fontSize="8"
                      fontFamily="monospace"
                    >
                      -M (Magenta)
                    </text>
                    <text
                      x={padL + plotW - 4}
                      y={ansiTopY + 9}
                      textAnchor="end"
                      fill="#6EE7B7"
                      fillOpacity="0.7"
                      fontSize="7.5"
                      fontFamily="monospace"
                    >
                      ANSI ±0.006
                    </text>

                    {/* Plot Frame */}
                    <rect
                      x={padL}
                      y={padT}
                      width={plotW}
                      height={plotH}
                      fill="none"
                      stroke="#2A2A36"
                      strokeWidth="1"
                    />

                    {/* Mean Bias Vector & Centroid Diamond (when >= 2 samples) */}
                    {lightingChart.summary.count >= 2 &&
                      lightingChart.summary.meanCctK !== null &&
                      lightingChart.summary.meanSignedDuv !== null && (() => {
                        const mx = toX(lightingChart.summary.meanCctK);
                        const my = toY(lightingChart.summary.meanSignedDuv);
                        const meanLabelY = my - 10 < padT + 10 ? my + 16 : my - 10;
                        return (
                          <g>
                            <line
                              x1={d65X}
                              y1={zeroY}
                              x2={mx}
                              y2={my}
                              stroke="#FACC15"
                              strokeOpacity="0.65"
                              strokeWidth="1.2"
                              strokeDasharray="3 2"
                            />
                            <polygon
                              points={`${mx},${my - 5.5} ${mx + 5.5},${my} ${mx},${my + 5.5} ${mx - 5.5},${my}`}
                              fill="#FACC15"
                              stroke="#0D0D12"
                              strokeWidth="1.2"
                            >
                              <title>
                                {`Mean Centroid: ${Math.round(lightingChart.summary.meanCctK)}K, Duv ${formatSignedDuv(lightingChart.summary.meanSignedDuv)}`}
                              </title>
                            </polygon>
                            <text
                              x={mx}
                              y={meanLabelY}
                              textAnchor="middle"
                              fill="#FDE047"
                              fontSize="8"
                              fontFamily="monospace"
                              fontWeight="600"
                            >
                              MEAN
                            </text>
                          </g>
                        );
                      })()}

                    {/* Preset Scatter Points with deterministic label de-collision */}
                    {(() => {
                      const plotted = lightingChart.points.map((pt) => ({
                        pt,
                        cx: toX(pt.cctK),
                        cy: toY(pt.signedDuv),
                      }));
                      // Sort left-to-right to assign clean, non-overlapping label slots
                      const sortedByX = [...plotted].sort((a, b) => a.cx - b.cx || a.cy - b.cy);
                      const placedLabels: Array<{ x0: number; x1: number; y: number }> = [];
                      // Reserve MEAN label zone if >= 2 points
                      if (
                        lightingChart.summary.count >= 2 &&
                        lightingChart.summary.meanCctK !== null &&
                        lightingChart.summary.meanSignedDuv !== null
                      ) {
                        const mx = toX(lightingChart.summary.meanCctK);
                        const my = toY(lightingChart.summary.meanSignedDuv);
                        const mly = my - 10 < padT + 10 ? my + 16 : my - 10;
                        placedLabels.push({ x0: mx - 20, x1: mx + 20, y: mly });
                      }

                      return sortedByX.map(({ pt, cx, cy }) => {
                        const fill = LIGHTING_POINT_COLORS[pt.lightingCondition] ?? "#38BDF8";
                        const isSelected = inspectedPoint?.id === pt.id;
                        const textW = pt.label.length * 5.2 + 8;

                        // Candidate label slots: [dx, dy, anchor]
                        const candidates: Array<[number, number, "start" | "end" | "middle"]> = [
                          [9, -9, "start"],
                          [-9, -9, "end"],
                          [9, 15, "start"],
                          [-9, 15, "end"],
                          [0, -18, "middle"],
                          [0, 24, "middle"],
                        ];

                        let chosenX = cx + 9;
                        let chosenY = cy - 9;
                        let chosenAnchor: "start" | "end" | "middle" = "start";

                        for (const [dx, dy, anchor] of candidates) {
                          const lx = cx + dx;
                          const ly = cy + dy;
                          const x0 =
                            anchor === "start" ? lx : anchor === "end" ? lx - textW : lx - textW / 2;
                          const x1 = x0 + textW;

                          // Keep inside plot bounds
                          if (x0 < padL + 2 || x1 > padL + plotW - 2) continue;
                          if (ly < padT + 14 || ly > padT + plotH - 6) continue;

                          const collides = placedLabels.some(
                            (box) =>
                              Math.abs(box.y - ly) < 13 && !(x1 < box.x0 - 4 || x0 > box.x1 + 4)
                          );
                          if (!collides) {
                            chosenX = lx;
                            chosenY = ly;
                            chosenAnchor = anchor;
                            placedLabels.push({ x0, x1, y: ly });
                            break;
                          }
                        }

                        const needsLeader = Math.hypot(chosenX - cx, chosenY - 3 - cy) > 13;

                        return (
                          <g
                            key={pt.id}
                            onMouseEnter={() => setSelectedChartPointId(pt.id)}
                            onMouseLeave={() =>
                              setSelectedChartPointId((cur) => (cur === pt.id ? null : cur))
                            }
                            onClick={() =>
                              setSelectedChartPointId((cur) => (cur === pt.id ? null : pt.id))
                            }
                            className="cursor-pointer"
                          >
                            {needsLeader && (
                              <line
                                x1={cx}
                                y1={cy}
                                x2={chosenX}
                                y2={chosenY - 3}
                                stroke={fill}
                                strokeOpacity="0.45"
                                strokeWidth="0.9"
                              />
                            )}
                            {isSelected && (
                              <circle
                                cx={cx}
                                cy={cy}
                                r={8.5}
                                fill={fill}
                                fillOpacity="0.22"
                                stroke={fill}
                                strokeWidth="1"
                              />
                            )}
                            <circle
                              cx={cx}
                              cy={cy}
                              r={4.5}
                              fill={fill}
                              stroke="#0D0D12"
                              strokeWidth="1.4"
                            >
                              <title>
                                {`${pt.label}: ${Math.round(pt.cctK)}K · Duv ${formatSignedDuv(pt.signedDuv)} · ${pt.lightingCondition}`}
                              </title>
                            </circle>
                            <text
                              x={chosenX}
                              y={chosenY}
                              textAnchor={chosenAnchor}
                              fill={isSelected ? "#FFFFFF" : "#E4E4E7"}
                              fontSize="8.5"
                              fontFamily="monospace"
                            >
                              {pt.label}
                            </text>
                          </g>
                        );
                      });
                    })()}

                    {/* X-Axis Title */}
                    <text
                      x={padL + plotW / 2}
                      y={svgH - 2}
                      textAnchor="middle"
                      fill="#52525B"
                      fontSize="7.5"
                      fontFamily="monospace"
                    >
                      Estimated Correlated Color Temperature (K)
                    </text>
                  </svg>

                  {/* Selected Point Inspector OR Bias Summary Stats */}
                  {inspectedPoint ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 bg-[#1A1A23] border border-[#2C2C38] text-[10px] tabular-nums">
                      <span className="text-white font-semibold">{inspectedPoint.label}</span>
                      <span className="text-zinc-300">
                        CCT {Math.round(inspectedPoint.cctK)}K · Duv{" "}
                        {formatSignedDuv(inspectedPoint.signedDuv)} ·{" "}
                        {inspectedPoint.lightingCondition}
                        {inspectedPoint.duvCorrectionApplied ? " (Duv corr)" : ""}
                      </span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5 tabular-nums text-[10px]">
                      <div className="bg-[#101016] border border-[#20202A] px-2 py-1.5">
                        <div className="text-zinc-500">Mean CCT / ΔD65</div>
                        <div className="text-zinc-100 font-semibold">
                          {lightingChart.summary.meanCctK !== null
                            ? `${Math.round(lightingChart.summary.meanCctK)}K (${
                                (lightingChart.summary.cctBiasFromD65K ?? 0) > 0 ? "+" : ""
                              }${Math.round(lightingChart.summary.cctBiasFromD65K ?? 0)}K)`
                            : "—"}
                        </div>
                      </div>
                      <div className="bg-[#101016] border border-[#20202A] px-2 py-1.5">
                        <div className="text-zinc-500">Mean Duv / Spread</div>
                        <div className="text-zinc-100 font-semibold">
                          {formatSignedDuv(lightingChart.summary.meanSignedDuv)}
                          {lightingChart.summary.duvSpread !== null && lightingChart.summary.count > 1
                            ? ` (Δ${lightingChart.summary.duvSpread.toFixed(4)})`
                            : ""}
                        </div>
                      </div>
                      <div className="bg-[#101016] border border-[#20202A] px-2 py-1.5">
                        <div className="text-zinc-500">In ANSI ±0.006</div>
                        <div className="text-zinc-100 font-semibold">
                          {lightingChart.summary.ansiInBandCount}/{lightingChart.summary.count}{" "}
                          <span className="text-zinc-500 font-normal">
                            ({lightingChart.summary.cctSpreadK !== null && lightingChart.summary.count > 1
                              ? `Δ${Math.round(lightingChart.summary.cctSpreadK)}K`
                              : "1pt"})
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="text-[10px] text-zinc-400">
                    {lightingChart.summary.diagnosisText}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>

        {/* Section 3: Active Pipeline Parameters */}
        <section className="space-y-1.5">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            Active Pipeline Parameters
          </h2>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 bg-[#14141A] border border-[#24242D] p-2.5 tabular-nums text-[11px]">
            <div>
              <div className="text-[10px] text-zinc-500">White Balance</div>
              <div className="text-zinc-100">{pipelineParams.wbMethod}</div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Catalog Illuminant</div>
              <div className="text-zinc-100">{pipelineParams.catalogIlluminant}</div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Occasion / Texture</div>
              <div className="text-zinc-100">
                {pipelineParams.occasion} / {pipelineParams.texture}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Landmarks / Face Gate</div>
              <div className="text-zinc-100">
                {pipelineParams.landmarkStatus} / {pipelineParams.faceDetection}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Buffer Resolution</div>
              <div className="text-zinc-100">
                {pipelineParams.imageWidth && pipelineParams.imageHeight
                  ? `${pipelineParams.imageWidth}×${pipelineParams.imageHeight}px`
                  : "No image loaded"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Fallback Box (cx,cy,w,h)</div>
              <div className="text-zinc-300">
                {pipelineParams.faceBox.centerX.toFixed(2)},{" "}
                {pipelineParams.faceBox.centerY.toFixed(2)},{" "}
                {pipelineParams.faceBox.faceWidth.toFixed(2)},{" "}
                {pipelineParams.faceBox.faceHeight.toFixed(2)}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Live Optical & Lighting Telemetry */}
        <section className="space-y-1.5">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            Current Pipeline &amp; Lighting Telemetry
          </h2>
          {measurements ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 bg-[#14141A] border border-[#24242D] p-2.5 tabular-nums text-[11px]">
              <div>
                <div className="text-[10px] text-zinc-500">Illuminant CCT / Off-Locus</div>
                <div className="text-zinc-100">
                  {measurements.estimatedCctK !== null ? `${measurements.estimatedCctK}K` : "Off"}{" "}
                  {measurements.offLocusDeg !== null ? `(${measurements.offLocusDeg}°)` : ""}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500">Lighting / Signed Duv / Shadow</div>
                <div className="text-zinc-100">
                  {measurements.lightingCondition} · {formatSignedDuv(measurements.signedDuv)}
                  {measurements.duvCorrectionApplied ? "*" : ""} ·{" "}
                  {Math.round(measurements.sideShadowAsymmetry * 100)}%
                  {measurements.shadowSideFiltered ? " (lit)" : ""}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500">Skin Lab (D65) / ITA°</div>
                <div className="text-zinc-100">
                  [{measurements.skinLab.map((v) => v.toFixed(1)).join(", ")}] ·{" "}
                  {measurements.itaDeg.toFixed(1)}°
                </div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-500">Season / Resolution</div>
                <div className="text-zinc-100">
                  {measurements.season} ({measurements.resolutionLevel})
                </div>
              </div>
              {measurements.vnBeautyIdealLab && measurements.vnBeautyDeltas && (
                <div
                  data-testid="dev-console-vn-lab-transform"
                  className="col-span-2 pt-1.5 mt-0.5 border-t border-[#24242D] flex flex-wrap items-center justify-between gap-2 text-[10px]"
                >
                  <span className="text-emerald-300">
                    VN Ideal Lab: [
                    {measurements.vnBeautyIdealLab.map((v) => v.toFixed(1)).join(", ")}]
                  </span>
                  <span className="text-zinc-300">
                    ΔL {measurements.vnBeautyDeltas.deltaL >= 0 ? "+" : ""}
                    {measurements.vnBeautyDeltas.deltaL.toFixed(1)} · Δb{" "}
                    {measurements.vnBeautyDeltas.deltaB >= 0 ? "+" : ""}
                    {measurements.vnBeautyDeltas.deltaB.toFixed(1)} · ΔC{" "}
                    {measurements.vnBeautyDeltas.deltaChroma >= 0 ? "+" : ""}
                    {measurements.vnBeautyDeltas.deltaChroma.toFixed(1)} · −
                    {measurements.vnBeautyDeltas.sallowReductionPct.toFixed(0)}% sallow
                  </span>
                </div>
              )}
              <div className="col-span-2 flex items-center justify-between pt-1.5 mt-0.5 border-t border-[#24242D] text-[10px]">
                <span className="text-zinc-400">
                  Source: <strong className="text-zinc-200">{measurements.landmarkSource}</strong> (
                  {measurements.landmarkCount} pts) · {measurements.faceShape}
                </span>
                <span className="text-zinc-400">
                  Skin px: <strong className="text-zinc-200">{measurements.verifiedSkinPixels}</strong>
                  {measurements.recoveredHighlightPixels > 0
                    ? ` (+${measurements.recoveredHighlightPixels} rec)`
                    : ""}
                </span>
              </div>
            </div>
          ) : (
            <div className="bg-[#14141A] border border-[#24242D] p-2.5 text-[11px] text-zinc-400">
              Load a portrait or click &ldquo;Run Seeded Suite&rdquo; to inspect live input/output
              hashes and optical lighting diagnostics.
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
