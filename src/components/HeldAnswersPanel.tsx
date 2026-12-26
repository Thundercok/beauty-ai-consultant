import { useMemo } from "react";
import { summariseHeldAnswers, type HeldTone } from "../lib/beauty/heldAnswers";
import { catalogToMatchedProduct } from "../lib/beauty/prePurchaseChecker";
import { SEASON_VI_LABELS } from "../lib/beauty/viLabels";
import type { CatalogProduct, ConsultationReport, MatchedProduct, SeasonFamily } from "../lib/beauty/types";

const FAMILY_VI: Record<SeasonFamily, string> = {
  Spring: "Xuân",
  Summer: "Hè",
  Autumn: "Thu",
  Winter: "Đông",
};

export function heldToneLabelVi(tone: HeldTone): string {
  switch (tone.level) {
    case "season":
      return SEASON_VI_LABELS[tone.season].title;
    case "family":
      return `Họ màu ${FAMILY_VI[tone.family]}`;
    case "undertone":
      return tone.undertone === "warm" ? "Tông da ấm" : "Tông da lạnh";
    case "neutral":
      return "Tông da trung tính";
    default:
      return "Chưa rõ tông da";
  }
}

interface HeldAnswersPanelProps {
  report: ConsultationReport;
  catalog: CatalogProduct[];
  onTryLipstick: (product: MatchedProduct) => void;
}

/** Shown when the photo is not certain: only what holds on the measured colour and 10 shifted copies. */
export function HeldAnswersPanel({ report, catalog, onTryLipstick }: HeldAnswersPanelProps) {
  const held = useMemo(() => summariseHeldAnswers(report, catalog), [report, catalog]);
  const buys = held.lipsticks.filter((l) => l.tier === "buy").slice(0, 6);
  return (
    <section
      data-testid="held-answers-panel"
      aria-label="Những điều chắc từ ảnh này"
      className="shrink-0 border border-[#0D0D0D]/20 bg-white px-3 py-2.5 flex flex-col gap-2"
    >
      <h3 className="text-sm font-semibold text-[#0D0D0D]">Những điều chắc từ ảnh này</h3>
      <p data-testid="held-tone" className="text-xs text-[#0D0D0D]">
        {heldToneLabelVi(held.tone)}
      </p>
      {buys.length > 0 && (
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {buys.map(({ product, score }) => (
            <li key={product.id} className="min-w-0">
              <button
                type="button"
                data-testid="held-buy-lipstick"
                onClick={() => onTryLipstick(catalogToMatchedProduct(product, score, null))}
                className="w-full min-h-[40px] flex items-center gap-2 border border-[#0D0D0D]/20 hover:border-[#0D0D0D] px-2 py-1 text-left cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="w-5 h-5 shrink-0 border border-[#0D0D0D]/20"
                  style={{ backgroundColor: product.hex_color }}
                />
                <span className="min-w-0 text-[11px] leading-tight">
                  <span className="block font-semibold truncate">{product.brand}</span>
                  <span className="block text-[#52524E] truncate">{product.shade_name}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {held.unclearCount > 0 && (
        <p data-testid="held-unclear-count" className="text-[11px] text-[#52524E]">
          {held.unclearCount} màu chưa rõ với ảnh này
        </p>
      )}
    </section>
  );
}
