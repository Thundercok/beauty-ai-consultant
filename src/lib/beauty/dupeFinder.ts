import { hexToLab, labToRgb, rgbToHex, rgbToLab } from "./bradfordCat";
import { kubelkaMunkLipBlend } from "./kubelkaMunk";
import { ciede2000, classifyColorSimilarityTier } from "./productMatcher";
import { isValidHexColor, validateCatalogRecord } from "./recommendationIntegrity";
import {
  estimateProductPriceVn,
  type PriceTierId,
  type ProductPriceEstimate,
} from "./vnBeautyGuide";
import type { CatalogProduct, MatchedProduct } from "./types";

export interface DupeShadeComparison {
  deltaL: number;
  lightnessNoteVi: string;
  undertoneMatch: boolean;
  undertoneNoteVi: string;
  finishMatch: boolean;
  finishNoteVi: string;
  sourceHex: string;
  dupeHex: string;
  sourceRenderedHex?: string;
  dupeRenderedHex?: string;
}

export interface DupeMatch {
  product: MatchedProduct;
  price: ProductPriceEstimate;
  sourcePrice: ProductPriceEstimate;
  deltaE: number;
  similarityPct: number;
  matchLabelVi: string;
  textureMatch: boolean;
  estimatedSavingsK: number;
  savingsLabelVi: string;
  comparison: DupeShadeComparison;
}

export type DupeSortBy = "similarity" | "savings" | "price_asc";

export interface FindDupesOptions {
  lipBaseLab?: [number, number, number] | null;
  limit?: number;
  priceTier?: PriceTierId;
  brand?: string;
  sameTextureOnly?: boolean;
  sortBy?: DupeSortBy;
}

const VIRAL_SOURCE_BRAND_PRIORITY: readonly string[] = [
  "Dior",
  "YSL",
  "NARS",
  "MAC",
  "Rare Beauty",
  "Armani",
  "Fenty Beauty",
  "Estee Lauder",
  "Clinique",
  "Laneige",
  "Hince",
  "3CE",
  "Fwee",
  "Dasique",
  "Clio",
  "Laka",
];

/**
 * Monotonically maps a CIEDE2000 color difference ΔE₀₀ to a friendly 40–99%
 * visual similarity readout for shoppers (never claims lab perfection at 100%).
 */
export function deltaEToDupeSimilarityPct(deltaE: number): number {
  if (!Number.isFinite(deltaE) || deltaE < 0) return 40;
  // Smooth calibrated decay: ΔE=0 -> 99%, ΔE=1.5 -> 96%, ΔE=3.0 -> 92%, ΔE=5.0 -> 86%, ΔE=10 -> 72%
  const raw = 40 + 59 * Math.exp(-Math.pow(deltaE / 14.5, 1.15));
  return Math.max(40, Math.min(99, Math.round(raw)));
}

export function describeDupeMatchVi(similarityPct: number): string {
  if (similarityPct >= 94) return "Rất giống bản gốc";
  if (similarityPct >= 87) return "Tương đồng cao";
  if (similarityPct >= 78) return "Cùng tông dễ thay thế";
  return "Gần sắc độ nhất";
}

function getMidPriceK(price: ProductPriceEstimate): number {
  return (price.minK + price.maxK) / 2;
}

function formatSavingsLabelVi(savingsK: number): string {
  if (savingsK <= 0) return "Mức giá tương đương";
  if (savingsK >= 1000) {
    const tr = (savingsK / 1000).toFixed(1).replace(/\.0$/, "");
    return `Tiết kiệm ~${tr}tr`;
  }
  const rounded = Math.max(20, Math.round(savingsK / 10) * 10);
  return `Tiết kiệm ~${rounded}k`;
}

function normalizeSourceProduct(source: CatalogProduct | MatchedProduct): {
  id: number;
  brand: string;
  name: string;
  shade: string;
  productType: string;
  texture: string;
  textureCategory?: MatchedProduct["textureCategory"];
  finish?: MatchedProduct["finish"];
  undertone: string;
  hex: string;
} {
  if ("product_name" in source) {
    return {
      id: source.id,
      brand: source.brand,
      name: source.product_name,
      shade: source.shade_name,
      productType: source.product_type,
      texture: source.texture_type,
      textureCategory: source.texture,
      finish: source.finish,
      undertone: source.undertone,
      hex: source.hex_color,
    };
  }
  return {
    id: source.id,
    brand: source.brand,
    name: source.name,
    shade: source.shade,
    productType: source.productType,
    texture: source.texture,
    textureCategory: source.textureCategory,
    finish: source.finish,
    undertone: source.undertone,
    hex: source.hex,
  };
}

function buildShadeComparison(params: {
  sourceLab: [number, number, number];
  candLab: [number, number, number];
  sourceHex: string;
  dupeHex: string;
  sourceRenderedHex?: string;
  dupeRenderedHex?: string;
  sourceUndertone: string;
  candUndertone: string;
  textureMatch: boolean;
  finishMatch: boolean;
}): DupeShadeComparison {
  const deltaL = Number((params.candLab[0] - params.sourceLab[0]).toFixed(1));
  const lightnessNoteVi =
    Math.abs(deltaL) <= 2.2
      ? "Độ sáng tương đương"
      : deltaL > 0
        ? "Sáng hơn nhẹ"
        : "Đậm hơn nhẹ";

  const srcU = params.sourceUndertone.trim().toLowerCase();
  const candU = params.candUndertone.trim().toLowerCase();
  const undertoneMatch = Boolean(srcU && candU && srcU === candU);
  const undertoneNoteVi = !candU
    ? "Chưa rõ tông"
    : undertoneMatch
      ? `Khớp tông (${params.candUndertone})`
      : srcU
        ? `Chênh nhẹ (${params.candUndertone} vs ${params.sourceUndertone})`
        : params.candUndertone;

  const finishNoteVi = params.finishMatch
    ? "Cùng hiệu ứng chất"
    : params.textureMatch
      ? "Cùng độ lì/bóng"
      : "Khác chất bề mặt";

  return {
    deltaL,
    lightnessNoteVi,
    undertoneMatch,
    undertoneNoteVi,
    finishMatch: params.finishMatch,
    finishNoteVi,
    sourceHex: params.sourceHex,
    dupeHex: params.dupeHex,
    sourceRenderedHex: params.sourceRenderedHex,
    dupeRenderedHex: params.dupeRenderedHex,
  };
}

export function getDupeCandidateBrands(
  sourceInput: CatalogProduct | MatchedProduct | null,
  catalog: readonly CatalogProduct[]
): string[] {
  if (!sourceInput) return [];
  const source = normalizeSourceProduct(sourceInput);
  const set = new Set<string>();
  for (const row of catalog) {
    if (row.id !== source.id && row.product_type === source.productType && row.brand) {
      set.add(row.brand);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Deterministic, perceptual CIEDE2000 Affordable Dupe Finder.
 * Finds the closest budget-friendly twins in the same product category, prioritizing
 * strictly cheaper / under-200k / mid-tier alternatives and computing estimated VND savings.
 */
export function findAffordableDupes(
  sourceInput: CatalogProduct | MatchedProduct,
  catalog: readonly CatalogProduct[],
  options: FindDupesOptions = {}
): DupeMatch[] {
  const source = normalizeSourceProduct(sourceInput);
  if (!isValidHexColor(source.hex)) return [];

  const limit = Math.max(1, Math.min(8, options.limit ?? 3));
  const sourcePrice = estimateProductPriceVn(source.brand, source.productType, source.name);
  const sourceMidK = getMidPriceK(sourcePrice);

  const validLipBaseLab =
    Array.isArray(options.lipBaseLab) &&
    options.lipBaseLab.length === 3 &&
    options.lipBaseLab.every((v) => typeof v === "number" && Number.isFinite(v))
      ? options.lipBaseLab
      : null;
  const substrateRgb = validLipBaseLab && source.productType === "lipstick" ? labToRgb(validLipBaseLab) : null;

  let sourceLab = hexToLab(source.hex);
  let sourceRenderedHex: string | undefined;
  if (substrateRgb) {
    const blended = kubelkaMunkLipBlend(substrateRgb, labToRgb(sourceLab), {
      textureType: source.texture || "standard",
      texture: source.textureCategory,
    });
    sourceLab = rgbToLab(blended);
    sourceRenderedHex = rgbToHex(blended);
  }

  const priceTier = options.priceTier ?? "all";
  const brandFilter = options.brand?.trim() && options.brand !== "all" ? options.brand.trim() : null;
  const sameTextureOnly = Boolean(options.sameTextureOnly);
  const sortBy: DupeSortBy = options.sortBy ?? "similarity";
  const hasExplicitFilter = priceTier !== "all" || Boolean(brandFilter) || sameTextureOnly;

  const sameCategory = catalog
    .filter((row) => row.id !== source.id && row.product_type === source.productType)
    .filter((row) => validateCatalogRecord(row).validForColorMatch)
    .filter((row) => {
      if (brandFilter && row.brand !== brandFilter) return false;
      if (priceTier !== "all") {
        const p = estimateProductPriceVn(row.brand, row.product_type, row.product_name);
        if (p.tier !== priceTier) return false;
      }
      if (sameTextureOnly && source.textureCategory && row.texture !== source.textureCategory) {
        return false;
      }
      return true;
    });

  if (sameCategory.length === 0) return [];

  // Prefer strictly more affordable candidates when unfiltered; honor explicit user filters verbatim
  const strictlyCheaper = hasExplicitFilter
    ? sameCategory
    : sameCategory.filter((row) => {
        const p = estimateProductPriceVn(row.brand, row.product_type, row.product_name);
        const midK = getMidPriceK(p);
        if (sourcePrice.tier === "luxury_350k_plus") {
          return p.tier !== "luxury_350k_plus" || midK <= sourceMidK - 120;
        }
        if (sourcePrice.tier === "mid_200_350k") {
          return p.tier === "under_200k" || midK <= sourceMidK - 25;
        }
        return p.tier === "under_200k" && midK <= sourceMidK + 15;
      });

  const candidatePool = hasExplicitFilter
    ? sameCategory
    : strictlyCheaper.length >= limit
      ? strictlyCheaper
      : sameCategory.filter((row) => {
          const p = estimateProductPriceVn(row.brand, row.product_type, row.product_name);
          return p.tier !== "luxury_350k_plus" || getMidPriceK(p) <= sourceMidK;
        });

  const effectivePool = candidatePool.length > 0 ? candidatePool : sameCategory;

  const scored: Array<DupeMatch & { rankMetric: number; midPriceK: number }> = [];

  for (const row of effectivePool) {
    const candPrice = estimateProductPriceVn(row.brand, row.product_type, row.product_name);
    let candLab = hexToLab(row.hex_color);
    let renderedHex: string | undefined;

    if (substrateRgb) {
      const renderedRgb = kubelkaMunkLipBlend(substrateRgb, labToRgb(candLab), {
        textureType: row.texture_type || "standard",
        texture: row.texture,
      });
      candLab = rgbToLab(renderedRgb);
      renderedHex = rgbToHex(renderedRgb);
    }

    const deltaE = ciede2000(sourceLab, candLab);
    if (!Number.isFinite(deltaE)) continue;

    const similarityPct = deltaEToDupeSimilarityPct(deltaE);
    const textureMatch = Boolean(
      source.textureCategory && row.texture && source.textureCategory === row.texture
    );
    const finishMatch = Boolean(source.finish && row.finish && source.finish === row.finish);
    const midPriceK = getMidPriceK(candPrice);
    const savingsK = Math.max(0, Math.round(sourceMidK - midPriceK));
    // Mild tie-breaker for matching finish/texture and under-200k accessibility without overriding real color fidelity
    const rankMetric =
      deltaE - (textureMatch ? 0.35 : 0) - (candPrice.tier === "under_200k" ? 0.2 : 0);

    const matchedProduct: MatchedProduct = {
      id: row.id,
      brand: row.brand,
      name: row.product_name,
      shade: row.shade_name,
      productType: row.product_type,
      texture: row.texture_type || "Standard",
      textureCategory: row.texture,
      finish: row.finish,
      hex: row.hex_color,
      renderedHex,
      deltaE: Number(deltaE.toFixed(2)),
      matchTier: classifyColorSimilarityTier(deltaE),
      isPersonalized: Boolean(substrateRgb),
      similarityBasis: substrateRgb ? "ciede2000_d65_kubelka_munk_lip" : "ciede2000_d65_swatch",
      undertone: row.undertone,
      bestSeasons: row.best_seasons,
    };

    scored.push({
      product: matchedProduct,
      price: candPrice,
      sourcePrice,
      deltaE: Number(deltaE.toFixed(2)),
      similarityPct,
      matchLabelVi: describeDupeMatchVi(similarityPct),
      textureMatch,
      estimatedSavingsK: savingsK,
      savingsLabelVi: formatSavingsLabelVi(savingsK),
      comparison: buildShadeComparison({
        sourceLab,
        candLab,
        sourceHex: source.hex,
        dupeHex: row.hex_color,
        sourceRenderedHex,
        dupeRenderedHex: renderedHex,
        sourceUndertone: source.undertone,
        candUndertone: row.undertone,
        textureMatch,
        finishMatch,
      }),
      rankMetric,
      midPriceK,
    });
  }

  if (sortBy === "savings") {
    scored.sort(
      (a, b) =>
        b.estimatedSavingsK - a.estimatedSavingsK ||
        a.rankMetric - b.rankMetric ||
        a.deltaE - b.deltaE ||
        a.product.id - b.product.id
    );
  } else if (sortBy === "price_asc") {
    scored.sort(
      (a, b) =>
        a.midPriceK - b.midPriceK ||
        a.rankMetric - b.rankMetric ||
        a.deltaE - b.deltaE ||
        a.product.id - b.product.id
    );
  } else {
    scored.sort(
      (a, b) =>
        a.rankMetric - b.rankMetric ||
        a.deltaE - b.deltaE ||
        b.estimatedSavingsK - a.estimatedSavingsK ||
        a.product.id - b.product.id
    );
  }

  // Deduplicate brands where possible unless user filtered to a single brand
  const picked: DupeMatch[] = [];
  const usedBrands = new Set<string>();
  const usedIds = new Set<number>();

  for (const entry of scored) {
    if (picked.length >= limit) break;
    if (!brandFilter && usedBrands.has(entry.product.brand) && scored.length > limit * 2) continue;
    const { rankMetric: _rank, midPriceK: _mid, ...clean } = entry;
    picked.push(clean);
    usedBrands.add(entry.product.brand);
    usedIds.add(entry.product.id);
  }

  if (picked.length < limit) {
    for (const entry of scored) {
      if (picked.length >= limit) break;
      if (usedIds.has(entry.product.id)) continue;
      const { rankMetric: _rank, midPriceK: _mid, ...clean } = entry;
      picked.push(clean);
      usedIds.add(entry.product.id);
    }
  }

  return picked;
}

/**
 * Curates popular high-end and viral mid-tier shades from the bundled catalog
 * to showcase immediately in the Dupe Finder shelf.
 */
export function selectViralDupeSources(
  catalog: readonly CatalogProduct[],
  limit = 10
): CatalogProduct[] {
  const tryable = catalog.filter(
    (row) =>
      (row.product_type === "lipstick" ||
        row.product_type === "blush" ||
        row.product_type === "eyeshadow") &&
      validateCatalogRecord(row).validForColorMatch
  );

  const prioritized = [...tryable].sort((a, b) => {
    const pA = estimateProductPriceVn(a.brand, a.product_type, a.product_name);
    const pB = estimateProductPriceVn(b.brand, b.product_type, b.product_name);
    const tierScore = (tier: ProductPriceEstimate["tier"]) =>
      tier === "luxury_350k_plus" ? 0 : tier === "mid_200_350k" ? 1 : 2;
    const brandIdx = (brand: string) => {
      const idx = VIRAL_SOURCE_BRAND_PRIORITY.indexOf(brand);
      return idx === -1 ? 99 : idx;
    };
    return (
      tierScore(pA.tier) - tierScore(pB.tier) ||
      brandIdx(a.brand) - brandIdx(b.brand) ||
      a.id - b.id
    );
  });

  const picked: CatalogProduct[] = [];
  const brandCount = new Map<string, number>();

  for (const item of prioritized) {
    if (picked.length >= limit) break;
    const count = brandCount.get(item.brand) ?? 0;
    if (count >= 2) continue;
    picked.push(item);
    brandCount.set(item.brand, count + 1);
  }

  return picked;
}
