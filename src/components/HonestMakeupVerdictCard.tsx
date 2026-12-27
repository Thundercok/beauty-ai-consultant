import React from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { softAnswerBadgeVi, type ShadeAnswerKind } from "../lib/beauty/shadeStability";
import type {
  AuditCheckStatus,
  HonestMakeupAuditResult,
  HonestVerdictTier,
} from "../lib/beauty/honestMakeupAudit";

interface HonestMakeupVerdictCardProps {
  audit: HonestMakeupAuditResult;
  /** Set when the verdict changes under small colour errors: show "Chưa rõ", no score or tag. */
  unclearReasonVi?: string | null;
  /** The answer kind; picks the badge when the verdict is not firm. */
  answerKind?: ShadeAnswerKind;
  onApplyBestAiPair?: () => void;
  showAiPairCta?: boolean;
  /** Blush is on: this judges the whole look, not the lipstick alone. */
  wholeLook?: boolean;
}

const TIER_TEXT_STYLES: Record<HonestVerdictTier, string> = {
  buy: "text-[#0D0D0D]",
  conditional: "text-[#9A5B13]",
  risky: "text-[#E11D2E]",
  skip: "text-[#E11D2E]",
};

const TIER_BAR_STYLES: Record<HonestVerdictTier, string> = {
  buy: "bg-[#0D0D0D]",
  conditional: "bg-[#9A5B13]",
  risky: "bg-[#E11D2E]",
  skip: "bg-[#E11D2E]",
};

function renderStatusIcon(status: AuditCheckStatus) {
  if (status === "pass") {
    return <CheckCircle2 className="w-3.5 h-3.5 text-[#0D0D0D] shrink-0" aria-hidden="true" />;
  }
  if (status === "warn") {
    return <AlertTriangle className="w-3.5 h-3.5 text-[#9A5B13] shrink-0" aria-hidden="true" />;
  }
  return <XCircle className="w-3.5 h-3.5 text-[#E11D2E] shrink-0" aria-hidden="true" />;
}

function statusTextClass(status: AuditCheckStatus): string {
  if (status === "pass") return "text-[#0D0D0D]";
  if (status === "warn") return "text-[#9A5B13]";
  return "text-[#E11D2E]";
}

export const HonestMakeupVerdictCard: React.FC<HonestMakeupVerdictCardProps> = ({
  audit,
  unclearReasonVi = null,
  answerKind,
  onApplyBestAiPair,
  showAiPairCta = false,
  wholeLook = false,
}) => {
  const unclear = unclearReasonVi !== null;
  const needsCorrection =
    !unclear &&
    (audit.verdictTier === "risky" ||
    audit.verdictTier === "skip" ||
    audit.checks.some((c) => c.status === "fail"));

  return (
    <section
      data-testid="honest-makeup-audit"
      data-verdict-tier={unclear ? "unclear" : audit.verdictTier}
      data-honest-score={unclear ? undefined : audit.overallScore}
      aria-label="Đánh giá thẳng thắn màu son và phấn má"
      className="bg-white border border-[#0D0D0D]/25 p-4 space-y-3"
    >
      {/* Editorial Header + Real Un-Floored Score */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#52524E]">
            Đánh giá thẳng · {wholeLook ? "Cả son và má" : "Đo theo da & môi thật"}
          </div>
          <div
            className={`font-mono text-xs font-bold tabular-nums inline-flex items-center gap-1.5 ${
              unclear ? "text-[#52524E]" : TIER_TEXT_STYLES[audit.verdictTier]
            }`}
          >
            {unclear ? (
              <span className="uppercase">{softAnswerBadgeVi(answerKind && answerKind !== "firm" ? answerKind : "unclear")}</span>
            ) : (
              <>
                <span>{audit.overallScore}/100</span>
                <span aria-hidden="true">/</span>
                <span className="uppercase">{audit.verdictTagVi}</span>
              </>
            )}
          </div>
        </div>

        {/* Sharp Ink Meter Bar */}
        {!unclear && (
        <div className="h-2 w-full border border-[#0D0D0D] bg-[#ECEAE4] overflow-hidden" aria-hidden="true">
          <div
            className={`h-full transition-all duration-300 ${
              TIER_BAR_STYLES[audit.verdictTier]
            }`}
            style={{ width: `${audit.overallScore}%` }}
          />
        </div>
        )}

        <div className="space-y-1 pt-0.5">
          {unclear ? (
            <p className="text-xs text-[#3F3F3B] leading-relaxed">{unclearReasonVi}</p>
          ) : (
            <>
              <h2 className="font-display text-sm sm:text-base font-bold tracking-tight text-[#0D0D0D] leading-snug">
                {audit.headlineVi}
              </h2>
              <p className="text-xs text-[#3F3F3B] leading-relaxed">{audit.brutalSummaryVi}</p>
            </>
          )}
        </div>
      </div>

      {/* Structured Colorimetric Check Rows */}
      <div className="divide-y divide-[#D4D1C7] border-t border-[#0D0D0D]/20">
        {audit.checks.map((check) => (
          <div key={check.id} className="py-2.5 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#0D0D0D]">{check.label}</span>
              <span
                className={`font-mono text-[11px] font-bold inline-flex items-center gap-1 shrink-0 ${statusTextClass(
                  check.status
                )}`}
              >
                {renderStatusIcon(check.status)}
                <span>{check.verdictShort}</span>
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-[#52524E] leading-relaxed">
              {check.detailVi}
            </p>
          </div>
        ))}
      </div>

      {/* Actionable Advice + Instant Best-Pair Fix when Clashing */}
      <div className="pt-3 border-t border-[#0D0D0D]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[#3F3F3B] leading-relaxed">
          <span className="font-bold text-[#0D0D0D] uppercase font-mono text-[10px] mr-1">
            Chốt nhanh:
          </span>
          {audit.actionableTipVi}
        </p>

        {onApplyBestAiPair && (needsCorrection || showAiPairCta) && (
          <button
            type="button"
            data-testid="apply-best-ai-pair-btn"
            onClick={onApplyBestAiPair}
            className="min-h-[34px] px-3 py-1.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <span>Áp dụng bộ hợp da nhất</span>
          </button>
        )}
      </div>

      {/* Radical Transparency: Photo Lighting & Measurement Caveat */}
      {audit.measurementCaveatVi && (
        <div className="pt-2.5 border-t border-[#D4D1C7] flex items-start gap-2 text-[11px] text-[#52524E] leading-relaxed">
          <Info className="w-3.5 h-3.5 text-[#0D0D0D] shrink-0 mt-0.5" aria-hidden="true" />
          <span>{audit.measurementCaveatVi}</span>
        </div>
      )}
    </section>
  );
};
