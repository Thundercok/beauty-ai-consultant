import { scoreCandidateForPortrait, type PrePurchaseVerdictTier } from "./prePurchaseChecker";
import { answerShadeStabilityCached, buildShiftedReports } from "./shadeStability";
import type { CatalogProduct, ConsultationReport, SeasonFamily, SeasonName } from "./types";

export type HeldTone =
  | { level: "season"; season: SeasonName }
  | { level: "family"; family: SeasonFamily }
  | { level: "undertone"; undertone: "warm" | "cool" }
  | { level: "neutral" }
  | { level: "none" };

export interface HeldLipstick {
  product: CatalogProduct;
  tier: PrePurchaseVerdictTier;
  score: number;
}

/** One shade in a soft list. `firmTier` is set when all 11 colours agree, null for an estimate. */
export interface HeldShade {
  product: CatalogProduct;
  score: number;
  firmTier: PrePurchaseVerdictTier | null;
}

export interface HeldAnswers {
  tone: HeldTone;
  /** Firm "buy": all 11 colours say buy. */
  firmBuy: HeldShade[];
  /** Estimate: none of the 11 says skip and at least one says buy. */
  likely: HeldShade[];
  /** Estimate: none of the 11 says buy. Firm skip and firm consider are in here, marked by firmTier. */
  unlikely: HeldShade[];
  /** Lipsticks whose tier holds on all 11 colours, "buy" first, then by score. */
  lipsticks: HeldLipstick[];
  /** Count of `lipsticks` (firm answers only). */
  heldCount: number;
  /** Only the real unclear: buy and skip both appear. */
  unclearCount: number;
}

const TIER_ORDER: Record<PrePurchaseVerdictTier, number> = { buy: 0, consider: 1, skip: 2 };

/** The finest season claim that is the same on the measured colour and all 10 shifted copies. */
function holdTone(report: ConsultationReport): HeldTone {
  const reports = [report, ...buildShiftedReports(report).map((c) => c.report)];
  const res = reports.map((r) => r.season.resolution);
  const first = res[0];
  if (res.every((x) => x.level === "neutral")) return { level: "neutral" };
  if (res.every((x) => x.level === "season") && reports.every((r) => r.season.season === report.season.season)) {
    return { level: "season", season: report.season.season };
  }
  if ((first.level === "season" || first.level === "family") &&
      res.every((x) => (x.level === "season" || x.level === "family") && x.family === first.family)) {
    return { level: "family", family: first.family };
  }
  if (res.every((x) => x.level !== "neutral" && x.warm === first.warm)) {
    return { level: "undertone", undertone: first.warm ? "warm" : "cool" };
  }
  return { level: "none" };
}

/** What the photo supports on the measured colour and all 10 shifted copies. */
export function summariseHeldAnswers(
  report: ConsultationReport,
  catalog: CatalogProduct[]
): HeldAnswers {
  const lipsticks: HeldLipstick[] = [];
  const firmBuy: HeldShade[] = [];
  const likely: HeldShade[] = [];
  const unlikely: HeldShade[] = [];
  let unclearCount = 0;
  for (const p of catalog) {
    if (p.product_type.trim().toLowerCase() !== "lipstick") continue;
    const candidate = {
      id: p.id,
      brand: p.brand,
      name: p.product_name,
      shade: p.shade_name,
      productType: p.product_type,
      hex: p.hex_color,
      textureType: p.texture_type,
      undertone: p.undertone,
    };
    const base = scoreCandidateForPortrait(candidate, report);
    // Same key as the checker, so both share one cached answer per shade.
    const key = [p.product_type, p.hex_color, p.texture_type, p.undertone].join("|");
    const answer = answerShadeStabilityCached(report, key, (r) =>
      r === report ? base.verdictTier : scoreCandidateForPortrait(candidate, r).verdictTier
    );
    const firmTier = answer.kind === "firm" ? answer.tier : null;
    const item: HeldShade = { product: p, score: base.score, firmTier };
    if (answer.kind === "firm") lipsticks.push({ product: p, tier: answer.tier, score: base.score });
    if (answer.kind === "firm" && answer.tier === "buy") firmBuy.push(item);
    else if (answer.kind === "likely") likely.push(item);
    else if (answer.kind === "unlikely" || answer.kind === "firm") unlikely.push(item);
    else unclearCount += 1;
  }
  const byScore = (a: HeldShade, b: HeldShade) => b.score - a.score || a.product.id - b.product.id;
  firmBuy.sort(byScore);
  likely.sort(byScore);
  unlikely.sort(byScore);
  lipsticks.sort(
    (a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || b.score - a.score || a.product.id - b.product.id
  );
  return {
    tone: holdTone(report),
    firmBuy,
    likely,
    unlikely,
    lipsticks,
    heldCount: lipsticks.length,
    unclearCount,
  };
}
