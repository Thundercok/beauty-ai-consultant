import { useMemo } from "react";
import { summariseHeldAnswers, type HeldTone } from "../lib/beauty/heldAnswers";
import { catalogToMatchedProduct } from "../lib/beauty/prePurchaseChecker";
import { SKIN_SHADES } from "../lib/beauty/skinShadePick";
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
  /** Id of the skin shade the user picked, or null. */
  skinShadeId?: string | null;
  /** Called with the tapped id, or null when the chosen one is tapped again. */
  onPickSkinShade?: (id: string | null) => void;
}

/** Shown when the photo is not certain: only what holds on the measured colour and 10 shifted copies. */
export function HeldAnswersPanel({ report, catalog, onTryLipstick, skinShadeId = null, onPickSkinShade }: HeldAnswersPanelProps) {
  const held = useMemo(() => summariseHeldAnswers(report, catalog), [report, catalog]);
  const shown = [
    ...held.firmBuy.slice(0, 6).map((h) => ({ ...h, likely: false })),
    ...held.likely.map((h) => ({ ...h, likely: true })),
  ].slice(0, 6);
  const unlikelyShades = held.unlikely.slice(0, 4);
  return (
    <section
      data-testid="held-answers-panel"
      aria-label="Từ ảnh này"
      className="shrink-0 border border-[#0D0D0D]/20 bg-white px-3 py-2.5 flex flex-col gap-2"
    >
      <h3 className="text-sm font-semibold text-[#0D0D0D]">Từ ảnh này</h3>
      <p data-testid="held-tone" className="text-xs text-[#0D0D0D]">
        {heldToneLabelVi(held.tone)}
      </p>
      {shown.length > 0 && (
        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {shown.map(({ product, score, likely }) => (
            <li key={product.id} className="min-w-0">
              <button
                type="button"
                data-testid={likely ? "held-likely-lipstick" : "held-buy-lipstick"}
                onClick={() => onTryLipstick(catalogToMatchedProduct(product, score, null))}
                className="w-full min-h-[40px] flex items-center gap-2 border border-[#0D0D0D]/20 hover:border-[#0D0D0D] px-2 py-1 text-left cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="w-5 h-5 shrink-0 border border-[#0D0D0D]/20"
                  style={{ backgroundColor: product.hex_color }}
                />
                <span className="min-w-0 text-[11px] leading-tight">
                  {likely && <span className="block text-[#9A5B13]">Khả năng hợp</span>}
                  <span className="block font-semibold truncate">{product.brand}</span>
                  <span className="block text-[#52524E] truncate">{product.shade_name}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {unlikelyShades.length > 0 && (
        <p data-testid="held-unlikely" className="text-[11px] text-[#52524E]">
          <span className="font-semibold">Khả năng không hợp: </span>
          {unlikelyShades.map((u) => `${u.product.brand} ${u.product.shade_name}`).join(", ")}
        </p>
      )}
      {held.unclearCount > 0 && (
        <p data-testid="held-unclear-count" className="text-[11px] text-[#52524E]">
          {held.unclearCount} màu chưa rõ với ảnh này
        </p>
      )}
      <p data-testid="held-scope-note" className="text-[11px] text-[#52524E]">
        Chỉ xét màu sắc, chưa xét chất son, độ bền hay dị ứng.
      </p>
      {onPickSkinShade && (
        <div data-testid="skin-shade-row" className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold text-[#0D0D0D]">Da bạn gần ô nào nhất?</p>
          <div className="flex flex-wrap gap-1.5">
            {SKIN_SHADES.map((shade) => {
              const chosen = shade.id === skinShadeId;
              return (
                <button
                  key={shade.id}
                  type="button"
                  data-testid="skin-shade-swatch"
                  aria-label={`Tông da ${shade.position} trên ${SKIN_SHADES.length}${chosen ? ", đang chọn" : ""}`}
                  aria-pressed={chosen}
                  onClick={() => onPickSkinShade(chosen ? null : shade.id)}
                  className={`w-8 h-8 shrink-0 cursor-pointer border ${
                    chosen
                      ? "border-[#0D0D0D] outline outline-2 outline-offset-1 outline-[#0D0D0D]"
                      : "border-[#0D0D0D]/20"
                  }`}
                  style={{ backgroundColor: shade.hex }}
                />
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
