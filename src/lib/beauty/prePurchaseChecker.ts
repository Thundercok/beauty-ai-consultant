import { hexToLab, hexToRgb, rgbToHex, rgbToLab } from "./bradfordCat";
import type { ConfidenceBlockingReason } from "./analysisConfidence";
import type { AnalysisValidity } from "./analysisValidity";
import { evaluateHonestMakeupAudit, honestDeltaEToScore } from "./honestMakeupAudit";
import { DEFAULT_KS, TEXTURE_KS_MAP, kubelkaMunkLipBlend } from "./kubelkaMunk";
import { ciede2000, classifyColorSimilarityTier } from "./productMatcher";
import {
  answerShadeStabilityCached,
  hardBlockReason,
  softAnswerBadgeVi,
  type HardBlock,
  type ShadeAnswer,
  type ShadeAnswerKind,
} from "./shadeStability";
import { estimateProductPriceVn } from "./vnBeautyGuide";
import type {
  CatalogProduct,
  ConsultationReport,
  MatchedProduct,
  ProductTexture,
} from "./types";

export type PrePurchaseVerdictTier = "buy" | "consider" | "skip";

export type CheckerProductCategory = "lipstick" | "blush" | "eyeshadow";

export interface CheckerCatalogMatch {
  product: CatalogProduct;
  deltaE: number;
  similarityPct: number;
}

export interface SaferAlternativeItem {
  product: CatalogProduct;
  matchedProduct: MatchedProduct;
  score: number;
  deltaEToChecked: number;
  whySaferVi: string;
}

/** Set when the photo is not good enough to decide: no tier, no score, no alternatives. */
export interface WithheldVerdictInfo {
  /** Blocking reason from the certainty gate, or "validity" when the analysis validity is not ok. */
  blockingReason: ConfidenceBlockingReason | "validity";
  reasonVi: string;
  nextStepVi: string;
}

export interface PrePurchaseShadeVerdict {
  /** Present when no verdict is given at all (no skin measured, or the photo was rejected). */
  withheld?: WithheldVerdictInfo | null;
  /** Present only for a real "unclear" (buy and skip both appear): show "Chưa rõ", no score. */
  unclear?: { reasonVi: string } | null;
  /**
   * The answer over the measured colour and 10 shifted copies. "likely" and "unlikely" are
   * estimates: no tier, no score. Absent when no portrait verdict was made.
   */
  answer?: ShadeAnswerKind | null;
  mode: "catalog" | "swatch";
  hasPortrait: boolean;
  category: CheckerProductCategory;
  texture: ProductTexture;
  checkedHex: string;
  renderedHex: string;
  checkedTitle: string;
  checkedSubtitle: string;
  checkedProduct: CatalogProduct | null;
  checkedMatchedProduct: MatchedProduct | null;
  verdictTier: PrePurchaseVerdictTier | null;
  verdictBadgeVi: string;
  headlineVi: string;
  reasonVi: string;
  tipVi: string;
  undertoneSummaryVi: string;
  bestForVi: string;
  avoidIfVi: string;
  score: number | null;
  saferAlternatives: SaferAlternativeItem[];
  closestCatalogMatches: CheckerCatalogMatch[];
}

export interface SampledSwatchResult {
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  sampleCount: number;
  glareRejectedCount: number;
}

const VN_TRUSTED_BRANDS = new Set([
  "romand",
  "black rouge",
  "3ce",
  "merzy",
  "peripera",
  "fwee",
  "laka",
  "hince",
  "dasique",
  "colorkey",
  "judydoll",
  "joocyee",
  "into you",
  "bbia",
  "lemonade",
  "ofelia",
  "m.o.i cosmetics",
  "clio",
  "amuse",
  "etude",
  "maybelline",
  "wakemake",
]);

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

function labHueDeg(a: number, b: number): number {
  const deg = (Math.atan2(b, a) * 180) / Math.PI;
  return deg < 0 ? deg + 360 : deg;
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function normalizeCategory(raw: string): CheckerProductCategory {
  const v = raw.trim().toLowerCase();
  if (v === "blush") return "blush";
  if (v === "eyeshadow") return "eyeshadow";
  return "lipstick";
}

function textureCategoryToOpticalType(texture: ProductTexture): string {
  if (texture === "glossy") return "Juicy Tint";
  if (texture === "matte") return "Matte Lipstick";
  return "Velvet Tint";
}

function inferTextureCategory(product: CatalogProduct): ProductTexture {
  if (product.texture) return product.texture;
  const t = product.texture_type.toLowerCase();
  if (t.includes("gloss") || t.includes("tint") || t.includes("balm") || t.includes("glow") || t.includes("water")) {
    return t.includes("velvet") || t.includes("blur") || t.includes("matte") ? "matte" : "glossy";
  }
  if (t.includes("matte") || t.includes("velvet") || t.includes("powder")) return "matte";
  return "satin";
}

export function catalogToMatchedProduct(
  product: CatalogProduct,
  score: number | null,
  deltaE: number | null,
  renderedHex?: string
): MatchedProduct {
  // The tier comes from the colour distance only, never from the score.
  const matchTier: MatchedProduct["matchTier"] = classifyColorSimilarityTier(deltaE);

  return {
    id: product.id,
    brand: product.brand,
    name: product.product_name,
    shade: product.shade_name,
    productType: product.product_type,
    texture: product.texture_type,
    textureCategory: inferTextureCategory(product),
    finish: product.finish,
    hex: product.hex_color,
    renderedHex: renderedHex ?? product.hex_color,
    deltaE: deltaE !== null ? Number(deltaE.toFixed(2)) : null,
    matchTier,
    isPersonalized: score !== null,
    similarityBasis:
      score === null
        ? "catalog_browse_only"
        : product.product_type.toLowerCase() === "lipstick"
          ? "ciede2000_d65_kubelka_munk_lip"
          : "ciede2000_d65_swatch",
    undertone: product.undertone,
    bestSeasons: product.best_seasons,
  };
}

/**
 * Accent-insensitive Vietnamese/Latin search over lipstick, blush, and eyeshadow catalog items.
 * Prioritizes exact shade code hits, brand matches, and popular Vietnamese brands.
 */
export function searchCheckerCatalog(
  products: CatalogProduct[],
  query: string,
  category: CheckerProductCategory | "all" = "all",
  limit = 24
): CatalogProduct[] {
  const eligible = products.filter((p) => {
    const t = p.product_type.trim().toLowerCase();
    if (t !== "lipstick" && t !== "blush" && t !== "eyeshadow") return false;
    if (category !== "all" && t !== category) return false;
    return true;
  });

  const qNorm = normalizeText(query);
  if (!qNorm) {
    return [...eligible]
      .sort((a, b) => {
        const aPop = VN_TRUSTED_BRANDS.has(normalizeText(a.brand)) ? 1 : 0;
        const bPop = VN_TRUSTED_BRANDS.has(normalizeText(b.brand)) ? 1 : 0;
        if (aPop !== bPop) return bPop - aPop;
        const aType = a.product_type === "lipstick" ? 0 : a.product_type === "blush" ? 1 : 2;
        const bType = b.product_type === "lipstick" ? 0 : b.product_type === "blush" ? 1 : 2;
        if (aType !== bType) return aType - bType;
        const aMin = estimateProductPriceVn(a.brand, a.product_type, a.product_name).minK;
        const bMin = estimateProductPriceVn(b.brand, b.product_type, b.product_name).minK;
        return aMin - bMin || a.id - b.id;
      })
      .slice(0, limit);
  }

  const tokens = qNorm.split(/\s+/).filter(Boolean);
  const scored: Array<{ product: CatalogProduct; rank: number; minK: number }> = [];

  for (const product of eligible) {
    const brandN = normalizeText(product.brand);
    const nameN = normalizeText(product.product_name);
    const shadeN = normalizeText(product.shade_name);
    const textureN = normalizeText(product.texture_type);
    const full = `${brandN} ${nameN} ${shadeN} ${textureN}`;

    let allMatch = true;
    let rank = 0;

    for (const token of tokens) {
      if (!full.includes(token)) {
        allMatch = false;
        break;
      }
      if (shadeN === token || shadeN.startsWith(`${token} `)) rank += 40;
      else if (shadeN.includes(token)) rank += 24;
      if (brandN === token || brandN.startsWith(token)) rank += 30;
      else if (brandN.includes(token)) rank += 16;
      if (nameN.includes(token)) rank += 12;
      if (textureN.includes(token)) rank += 6;
    }

    if (!allMatch) continue;
    if (full.includes(qNorm)) rank += 25;
    if (VN_TRUSTED_BRANDS.has(brandN)) rank += 8;
    if (product.product_type === "lipstick") rank += 4;

    const minK = estimateProductPriceVn(product.brand, product.product_type, product.product_name).minK;
    scored.push({ product, rank, minK });
  }

  scored.sort((a, b) => b.rank - a.rank || a.minK - b.minK || a.product.id - b.product.id);
  return scored.slice(0, limit).map((item) => item.product);
}

/**
 * Extract robust median pigment RGB/Hex around a tapped normalized coordinate on a
 * Shopee/TikTok/Hasaki swatch screenshot while rejecting white specular glare pixels.
 */
export function sampleSwatchColorFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  normX: number,
  normY: number,
  radiusPx = 7
): SampledSwatchResult | null {
  const cx = Math.max(0, Math.min(width - 1, Math.round(normX * (width - 1))));
  const cy = Math.max(0, Math.min(height - 1, Math.round(normY * (height - 1))));
  const r = Math.max(2, Math.min(24, Math.round(radiusPx)));

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const fallbackRs: number[] = [];
  const fallbackGs: number[] = [];
  const fallbackBs: number[] = [];
  let glareRejectedCount = 0;

  for (let dy = -r; dy <= r; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= height) continue;
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = cx + dx;
      if (x < 0 || x >= width) continue;
      const o = (y * width + x) * 4;
      const alpha = rgba[o + 3];
      if (alpha < 128) continue;

      const red = rgba[o];
      const green = rgba[o + 1];
      const blue = rgba[o + 2];
      fallbackRs.push(red);
      fallbackGs.push(green);
      fallbackBs.push(blue);

      // Reject glossy white highlight pixels (near-white, low saturation)
      const maxC = Math.max(red, green, blue);
      const minC = Math.min(red, green, blue);
      const isGlare = maxC >= 244 && maxC - minC <= 18;
      if (isGlare) {
        glareRejectedCount++;
        continue;
      }

      rs.push(red);
      gs.push(green);
      bs.push(blue);
    }
  }

  const useRs = rs.length >= 4 ? rs : fallbackRs;
  const useGs = gs.length >= 4 ? gs : fallbackGs;
  const useBs = bs.length >= 4 ? bs : fallbackBs;

  // No pixel read (outside the picture or fully transparent): do not invent a colour.
  if (useRs.length === 0) return null;

  const rgb: [number, number, number] = [
    Math.round(medianNumber(useRs)),
    Math.round(medianNumber(useGs)),
    Math.round(medianNumber(useBs)),
  ];

  return {
    hex: rgbToHex(rgb),
    rgb,
    lab: rgbToLab(rgb),
    sampleCount: useRs.length,
    glareRejectedCount,
  };
}

/**
 * Describe inherent shade temperature & depth in plain everyday Vietnamese
 * (works even before a user uploads their portrait).
 */
export function describeShadeProfileVi(hex: string): {
  undertoneSummaryVi: string;
  bestForVi: string;
  avoidIfVi: string;
  isWarmPigment: boolean;
  isCoolPigment: boolean;
} {
  const [L, a, b] = hexToLab(hex);
  const chroma = Math.hypot(a, b);
  const hue = labHueDeg(a, b);

  const isWarmPigment = (hue >= 30 && hue <= 82 && b >= 12) || (b - a >= 10 && b >= 16);
  const isCoolPigment = (hue <= 14 || hue >= 308 || b <= 2) && a >= 10;

  const depthVi = L >= 64 ? "sáng nhẹ" : L >= 46 ? "trung bình dễ dùng" : "đậm trầm";
  const familyVi = isWarmPigment
    ? "tông ấm (ánh cam / đất / gạch)"
    : isCoolPigment
      ? "tông lạnh (ánh hồng / dâu / mận)"
      : chroma < 16
        ? "tông trung tính trầm dịu"
        : "tông trung tính cân bằng";

  const undertoneSummaryVi = `Sắc màu ${depthVi}, nghiêng ${familyVi}.`;

  let bestForVi = "Thêm ảnh mặt để biết màu này hợp hay lệch với da của bạn.";
  let avoidIfVi = "Tránh chồng quá nhiều lớp nếu nền môi khô hoặc viền môi sẫm.";

  if (isWarmPigment) {
    bestForVi =
      L >= 62
        ? "Hợp da sáng tông ấm hoặc trung tính; tán nhẹ lòng môi nhìn tươi tắn tự nhiên."
        : "Hợp da tông ấm, da trung bình đến ngăm nhẹ; giúp gương mặt ấm áp, đỡ nhợt.";
    avoidIfVi =
      "Nếu bạn da tông lạnh (ánh hồng/tái), sắc cam đất đậm dễ làm da trông sậm và hơi nặng mặt.";
  } else if (isCoolPigment) {
    bestForVi =
      L >= 62
        ? "Hợp da sáng tông lạnh hoặc hồng dịu."
        : "Hợp da tông lạnh hoặc trung tính.";
    avoidIfVi =
      "Nếu da bạn ngả vàng ấm rõ hoặc đánh không trang điểm nền, sắc hồng tím lạnh dễ bị tách tông.";
  } else if (L >= 66) {
    bestForVi = "Hợp da sáng và nền môi sáng tự nhiên, hợp kiểu trang điểm nhẹ trong trẻo.";
    avoidIfVi = "Nếu viền môi sẫm màu, tông quá sáng sẽ dễ lộ viền và làm môi hơi bợt.";
  }

  return {
    undertoneSummaryVi,
    bestForVi,
    avoidIfVi,
    isWarmPigment,
    isCoolPigment,
  };
}

export function findClosestCatalogShades(
  hex: string,
  products: CatalogProduct[],
  category: CheckerProductCategory,
  excludeProductId?: number | null,
  limit = 3
): CheckerCatalogMatch[] {
  const targetLab = hexToLab(hex);
  const scored: CheckerCatalogMatch[] = [];

  for (const product of products) {
    if (product.product_type.trim().toLowerCase() !== category) continue;
    if (excludeProductId != null && product.id === excludeProductId) continue;
    const deltaE = ciede2000(targetLab, hexToLab(product.hex_color));
    const similarityPct = Math.round(Math.max(0, Math.min(99, 100 - deltaE * 2.15)));
    scored.push({
      product,
      deltaE: Number(deltaE.toFixed(2)),
      similarityPct,
    });
  }

  scored.sort((a, b) => a.deltaE - b.deltaE || a.product.id - b.product.id);
  return scored.slice(0, limit);
}

export function scoreCandidateForPortrait(
  candidate: {
    id: number;
    brand: string;
    name: string;
    shade: string;
    productType: string;
    hex: string;
    textureType: string;
    undertone: string;
  },
  report: ConsultationReport
): {
  verdictTier: PrePurchaseVerdictTier;
  score: number;
  deltaE: number;
  renderedHex: string;
  headlineVi: string;
  reasonVi: string;
  tipVi: string;
} {
  const category = normalizeCategory(candidate.productType);

  if (category === "lipstick") {
    const ks = TEXTURE_KS_MAP[candidate.textureType] ?? DEFAULT_KS;
    const substrateRgb = hexToRgb(report.lipMetrics.lipBaseHex);
    const productRgb = hexToRgb(candidate.hex);
    const renderedRgb = kubelkaMunkLipBlend(substrateRgb, productRgb, {
      textureType: candidate.textureType,
      thickness: ks.thickness,
    });
    const renderedHex = rgbToHex(renderedRgb);

    const honest = evaluateHonestMakeupAudit({
      report,
      lipstick: {
        brand: candidate.brand,
        name: candidate.name,
        shade: candidate.shade,
        hex: candidate.hex,
        texture: candidate.textureType,
        undertone: candidate.undertone,
      },
      renderedLipHex: renderedHex,
      lipThickness: ks.thickness,
      blushEnabled: false,
    });

    const firstFail = honest.checks.find((c) => c.status === "fail");
    const firstWarn = honest.checks.find((c) => c.status === "warn");
    const primaryIssue = firstFail ?? firstWarn ?? null;

    const hasDarkBorder = report.lipMetrics.hasDarkLipBorder;
    const isSheerTexture =
      candidate.textureType.toLowerCase().includes("tint") ||
      candidate.textureType.toLowerCase().includes("balm") ||
      candidate.textureType.toLowerCase().includes("gloss");

    if (honest.verdictTier === "buy") {
      return {
        verdictTier: "buy",
        score: honest.overallScore,
        deltaE: honest.diagnostics.lipDeltaE,
        renderedHex,
        headlineVi: "Hợp màu với da và nền môi đo được của bạn.",
        reasonVi:
          honest.brutalSummaryVi ||
          "Sắc son lên môi hài hòa với tông da, không làm xỉn mặt hay tách viền môi.",
        tipVi: hasDarkBorder && isSheerTexture
          ? "Dặm nhẹ 1 lớp che khuyết điểm viền môi trước khi chồng 2 lớp son để màu lên đều và tươi nhất."
          : "Bấm «Thử lên mặt» bên dưới để xem độ đậm nhạt trên môi bạn.",
      };
    }

    if (honest.verdictTier === "conditional") {
      return {
        verdictTier: "consider",
        score: honest.overallScore,
        deltaE: honest.diagnostics.lipDeltaE,
        renderedHex,
        headlineVi: "Tạm hợp — hơi lệch so với tông da đo được.",
        reasonVi: primaryIssue
          ? `${primaryIssue.verdictShort}. ${primaryIssue.detailVi}`
          : "Màu son hơi lệch so với tông da tối ưu của bạn, dễ khác ảnh mẫu khi đánh dày.",
        tipVi: hasDarkBorder
          ? "Nên tán mỏng lòng môi hoặc lót nền môi trước khi đánh; nếu muốn an toàn khi để mặt mộc, xem 3 màu thay thế ngay bên dưới."
          : "Chỉ nên đánh mỏng lòng môi và kết hợp nền/má nhẹ; nếu muốn màu dễ dùng hằng ngày hơn, xem 3 gợi ý an toàn bên dưới.",
      };
    }

    return {
      verdictTier: "skip",
      score: honest.overallScore,
      deltaE: honest.diagnostics.lipDeltaE,
      renderedHex,
      headlineVi: "Lệch màu so với tông da đo được của bạn.",
      reasonVi: primaryIssue
        ? `${primaryIssue.verdictShort}. ${primaryIssue.detailVi}`
        : "Khi lên sắc môi thật của bạn, màu này lệch khá xa bảng màu hợp da và dễ làm mặt trông tối.",
      tipVi:
        "Xem 3 màu gần tông da hơn ngay bên dưới, bấm «Thử ngay» hoặc «So A↔B» để đối chiếu trực tiếp.",
    };
  }

  // Blush or eyeshadow evaluation
  const targetHex =
    category === "blush" ? report.blendedTargets.blush : report.blendedTargets.eyeshadow;
  const targetLab = hexToLab(targetHex);
  const candLab = hexToLab(candidate.hex);
  const deltaE = Number(ciede2000(targetLab, candLab).toFixed(2));
  const baseScore = honestDeltaEToScore(deltaE);

  const warmProb = report.season.warmProbability;
  const isCoolSkin = warmProb <= 0.42;
  const isWarmSkin = warmProb >= 0.58;
  const profile = describeShadeProfileVi(candidate.hex);
  const tempClash =
    (isCoolSkin && profile.isWarmPigment) || (isWarmSkin && profile.isCoolPigment);

  const score = Math.max(12, Math.min(98, baseScore - (tempClash ? 18 : 0)));
  const itemVi = category === "blush" ? "màu má" : "màu phấn mắt";

  if (score >= 76 && !tempClash) {
    return {
      verdictTier: "buy",
      score,
      deltaE,
      renderedHex: candidate.hex,
      headlineVi: `Hợp màu với tông da đo được — ${itemVi} này.`,
      reasonVi:
        category === "blush"
          ? "Sắc má tệp vào nền da tự nhiên, tán lên cho hiệu ứng ửng hồng tươi mà không bị tách bệt."
          : "Tông phấn mắt hài hòa với sắc da, dễ tán đều cả khi trang điểm đi học hay đi làm.",
      tipVi:
        category === "blush"
          ? "Dặm nhẹ từ giữa gò má tán loang ra ngoài bằng cọ lông thưa."
          : "Tán lớp nền mỏng toàn bầu mắt rồi nhấn nhẹ sát chân mi.",
    };
  }

  if (score >= 54) {
    return {
      verdictTier: "consider",
      score,
      deltaE,
      renderedHex: candidate.hex,
      headlineVi: `Tạm hợp — hơi lệch nhiệt màu da, nên tán rất mỏng.`,
      reasonVi: tempClash
        ? `Nền da bạn nghiêng ${isCoolSkin ? "tông lạnh" : "tông ấm"} trong khi ${itemVi} này ngả chiều ngược lại, tán đậm dễ bị lộ vệt.`
        : `Sắc ${itemVi} ở mức dùng tạm ổn nhưng chưa phải màu tôn da nhất của bạn.`,
      tipVi:
        category === "blush"
          ? "Giũ kỹ phấn thừa trên mu bàn tay rồi phớt 1 lớp mỏng, tránh đánh quá sát mũi."
          : "Chỉ dùng làm màu chuyển nhẹ ở hốc mắt, phối cùng son cùng tông da.",
    };
  }

  return {
    verdictTier: "skip",
    score,
    deltaE,
    renderedHex: candidate.hex,
    headlineVi: `Lệch màu so với nền da đo được — ${itemVi} này.`,
    reasonVi: tempClash
      ? `${itemVi === "màu má" ? "Màu má" : "Màu mắt"} ngược nhiệt màu với nền da, tán lên dễ làm mặt xỉn hoặc gắt rõ.`
      : `Độ lệch màu quá xa sắc độ hợp da của bạn, lên mặt dễ bị bệt hoặc lệch tông cổ.`,
    tipVi: "Chọn một trong các màu an toàn hơn ngay bên dưới để hợp da mà vẫn giữ vibe bạn thích.",
  };
}

type CandidateInput = Parameters<typeof scoreCandidateForPortrait>[0];

/** Scored candidate plus the answer over all 11 colours. */
function scoreCandidateStable(
  candidate: CandidateInput,
  report: ConsultationReport
): ReturnType<typeof scoreCandidateForPortrait> & { answer: ShadeAnswer<PrePurchaseVerdictTier> } {
  const base = scoreCandidateForPortrait(candidate, report);
  const key = [
    candidate.productType,
    candidate.hex,
    candidate.textureType,
    candidate.undertone,
  ].join("|");
  const answer = answerShadeStabilityCached(report, key, (r) =>
    r === report ? base.verdictTier : scoreCandidateForPortrait(candidate, r).verdictTier
  );
  return { ...base, answer };
}

export function tierBadgeVi(tier: PrePurchaseVerdictTier): string {
  return tier === "buy" ? "Hợp màu" : tier === "consider" ? "Tạm hợp" : "Lệch màu";
}

export const BLOCKED_BADGE_VI = "Chưa đủ chắc chắn để chốt";

/**
 * The one answer for a single shade on its own (no blush, no chosen thickness).
 * Every screen that says "hợp / không hợp" for a lipstick must take its badge from here.
 * `blocked` is set when the photo gives no verdict at all; then `answer` and `scored` are null.
 */
export function answerShadeAlone(
  candidate: CandidateInput,
  report: ConsultationReport,
  analysisValidity?: AnalysisValidity | null
):
  | { blocked: HardBlock; scored: null; answer: null; badgeVi: string }
  | {
      blocked: null;
      scored: ReturnType<typeof scoreCandidateForPortrait>;
      answer: ShadeAnswer<PrePurchaseVerdictTier>;
      badgeVi: string;
    } {
  const blocked = hardBlockReason(report, analysisValidity);
  if (blocked) return { blocked, scored: null, answer: null, badgeVi: BLOCKED_BADGE_VI };
  const { answer, ...scored } = scoreCandidateStable(candidate, report);
  const badgeVi =
    answer.kind === "firm" ? tierBadgeVi(answer.tier) : softAnswerBadgeVi(answer.kind);
  return { blocked: null, scored, answer, badgeVi };
}

/**
 * Evaluate a lipstick, blush, or eyeshadow shade before purchasing on Shopee/TikTok/Hasaki.
 * Returns a plain-Vietnamese Buy / Consider / Skip verdict plus top 3 safer catalog alternatives.
 */
export function evaluatePrePurchaseShade(params: {
  mode: "catalog" | "swatch";
  product?: CatalogProduct | null;
  swatchHex?: string;
  category?: CheckerProductCategory;
  texture?: ProductTexture;
  report: ConsultationReport | null;
  catalog: CatalogProduct[];
  /** Validity of the analysed photo; anything other than "ok" withholds the verdict. */
  analysisValidity?: AnalysisValidity | null;
}): PrePurchaseShadeVerdict {
  const { mode, product = null, report, catalog } = params;

  const category: CheckerProductCategory =
    mode === "catalog" && product
      ? normalizeCategory(product.product_type)
      : params.category ?? "lipstick";
  const texture: ProductTexture =
    mode === "catalog" && product ? inferTextureCategory(product) : params.texture ?? "satin";
  const textureType =
    mode === "catalog" && product ? product.texture_type : textureCategoryToOpticalType(texture);
  const checkedHex = mode === "catalog" && product ? product.hex_color : params.swatchHex ?? "#B85C5C";
  const checkedTitle =
    mode === "catalog" && product
      ? `${product.brand} · ${product.shade_name}`
      : "Màu vừa chấm từ ảnh";
  const checkedPrice = product
    ? estimateProductPriceVn(product.brand, product.product_type, product.product_name)
    : null;
  const checkedSubtitle =
    mode === "catalog" && product && checkedPrice
      ? `${product.product_name} · ${checkedPrice.priceRangeLabel}`
      : category === "lipstick"
        ? "Son môi chấm từ ảnh swatch"
        : category === "blush"
          ? "Má hồng chấm từ ảnh swatch"
          : "Phấn mắt chấm từ ảnh swatch";

  const shadeProfile = describeShadeProfileVi(checkedHex);
  const closestCatalogMatches = findClosestCatalogShades(
    checkedHex,
    catalog,
    category,
    product?.id ?? null,
    3
  );

  // Without user portrait: return honest shade undertone breakdown + prompt to add photo
  if (!report) {
    return {
      mode,
      hasPortrait: false,
      category,
      texture,
      checkedHex,
      renderedHex: checkedHex,
      checkedTitle,
      checkedSubtitle,
      checkedProduct: product,
      checkedMatchedProduct: product ? catalogToMatchedProduct(product, null, null) : null,
      verdictTier: null,
      verdictBadgeVi: "Chưa có ảnh da",
      headlineVi: "Thêm 1 tấm ảnh mặt để biết màu này Hợp màu hay Lệch màu với bạn.",
      reasonVi: shadeProfile.undertoneSummaryVi,
      tipVi: shadeProfile.bestForVi,
      undertoneSummaryVi: shadeProfile.undertoneSummaryVi,
      bestForVi: shadeProfile.bestForVi,
      avoidIfVi: shadeProfile.avoidIfVi,
      score: null,
      saferAlternatives: [],
      closestCatalogMatches,
    };
  }

  // Hard gate: no verdict when no real skin was measured or the photo is rejected
  // (no face, several faces). Anything less certain is judged by shade stability instead.
  const alone = answerShadeAlone(
    {
      id: product?.id ?? -1,
      brand: product?.brand ?? "Màu chấm từ ảnh",
      name: product?.product_name ?? checkedSubtitle,
      shade: product?.shade_name ?? checkedHex,
      productType: category,
      hex: checkedHex,
      textureType,
      undertone: product?.undertone ?? "Neutral",
    },
    report,
    params.analysisValidity
  );
  const block = alone.blocked;
  if (block) {
    const blockingReason: WithheldVerdictInfo["blockingReason"] =
      block.kind === "no_skin" ? "no_skin" : "validity";
    const reasonVi = block.reasonVi;
    const nextStepVi = "Hãy chụp hoặc chọn một ảnh mặt chính diện, rõ nét và đủ sáng.";
    return {
      mode,
      hasPortrait: true,
      category,
      texture,
      checkedHex,
      renderedHex: checkedHex,
      checkedTitle,
      checkedSubtitle,
      checkedProduct: product,
      checkedMatchedProduct: product ? catalogToMatchedProduct(product, null, null) : null,
      verdictTier: null,
      verdictBadgeVi: BLOCKED_BADGE_VI,
      headlineVi: "Ảnh này chưa đủ tốt để xét màu này hợp hay lệch.",
      reasonVi,
      tipVi: nextStepVi,
      undertoneSummaryVi: shadeProfile.undertoneSummaryVi,
      bestForVi: shadeProfile.bestForVi,
      avoidIfVi: shadeProfile.avoidIfVi,
      score: null,
      saferAlternatives: [],
      closestCatalogMatches,
      withheld: { blockingReason, reasonVi, nextStepVi },
    };
  }

  const primaryEval = alone.scored;
  const primaryAnswer = alone.answer;

  // Build top 3 safer alternatives from catalog (same category, high portrait compatibility,
  // biased toward similar vibe & accessible Vietnamese price tiers)
  const checkedLab = hexToLab(checkedHex);
  const altCandidates: Array<{
    firm: boolean;
    item: SaferAlternativeItem;
    sortRank: number;
  }> = [];

  for (const cand of catalog) {
    if (cand.product_type.trim().toLowerCase() !== category) continue;
    if (product && cand.id === product.id) continue;

    const candEval = scoreCandidateForPortrait(
      {
        id: cand.id,
        brand: cand.brand,
        name: cand.product_name,
        shade: cand.shade_name,
        productType: cand.product_type,
        hex: cand.hex_color,
        textureType: cand.texture_type,
        undertone: cand.undertone,
      },
      report
    );

    const minNeededScore =
      primaryAnswer.kind !== "firm" || primaryEval.verdictTier === "buy"
        ? 76
        : Math.max(72, primaryEval.score + 8);
    if (candEval.verdictTier !== "buy" && candEval.score < minNeededScore) continue;
    // Only a firm "buy" or a "likely" may be offered.
    const candAnswer = scoreCandidateStable(
      {
        id: cand.id,
        brand: cand.brand,
        name: cand.product_name,
        shade: cand.shade_name,
        productType: cand.product_type,
        hex: cand.hex_color,
        textureType: cand.texture_type,
        undertone: cand.undertone,
      },
      report
    ).answer;
    const candFirm = candAnswer.kind === "firm" && candAnswer.tier === "buy";
    if (!candFirm && candAnswer.kind !== "likely") continue;

    const deltaEToChecked = Number(ciede2000(checkedLab, hexToLab(cand.hex_color)).toFixed(2));
    const price = estimateProductPriceVn(cand.brand, cand.product_type, cand.product_name);

    // Ranked by fit and closeness of colour only: no brand or price bonus.
    const sortRank = candEval.score * 1.35 - deltaEToChecked * 0.65;

    const whySaferVi =
      !candFirm
        ? `Ước tính từ ảnh này, khả năng hợp và dễ đánh hằng ngày (${price.priceRangeLabel}).`
        : primaryAnswer.kind !== "firm"
        ? `Kết luận ổn định trên ảnh của bạn, dễ đánh hằng ngày (${price.priceRangeLabel}).`
        : primaryEval.verdictTier === "buy"
        ? `Cùng vibe dễ đánh, tệp tông da của bạn (${price.priceRangeLabel}).`
        : deltaEToChecked <= 16
          ? `Giữ gần sắc bạn thích nhưng đã điều chỉnh tông để tôn da hơn (${price.priceRangeLabel}).`
          : `An toàn, tôn da và dễ dùng hằng ngày hơn màu bạn vừa kiểm (${price.priceRangeLabel}).`;

    altCandidates.push({
      firm: candFirm,
      item: {
        product: cand,
        matchedProduct: catalogToMatchedProduct(
          cand,
          candEval.score,
          candEval.deltaE,
          candEval.renderedHex
        ),
        score: candEval.score,
        deltaEToChecked,
        whySaferVi,
      },
      sortRank,
    });
  }

  altCandidates.sort((a, b) => Number(b.firm) - Number(a.firm) || b.sortRank - a.sortRank || a.item.product.id - b.item.product.id);

  // Deduplicate by brand so shoppers see diverse alternatives
  const saferAlternatives: SaferAlternativeItem[] = [];
  const seenBrands = new Map<string, number>();
  for (const entry of altCandidates) {
    const bKey = normalizeText(entry.item.product.brand);
    const count = seenBrands.get(bKey) ?? 0;
    if (count >= 2) continue;
    seenBrands.set(bKey, count + 1);
    saferAlternatives.push(entry.item);
    if (saferAlternatives.length >= 3) break;
  }

  if (primaryAnswer.kind !== "firm") {
    const kind = primaryAnswer.kind;
    const soft =
      kind === "likely"
        ? {
            badge: softAnswerBadgeVi("likely"),
            headline: "Màu này có khả năng hợp với bạn, theo ước tính từ ảnh này.",
            reason:
              "Đây là ước tính từ ảnh hiện tại: khi màu da đo lệch nhẹ, không lần nào ra kết quả không hợp, nhưng chưa đủ chắc để chốt.",
          }
        : kind === "unlikely"
          ? {
              badge: softAnswerBadgeVi("unlikely"),
              headline: "Màu này có khả năng không hợp với bạn, theo ước tính từ ảnh này.",
              reason:
                "Đây là ước tính từ ảnh hiện tại: khi màu da đo lệch nhẹ, không lần nào ra kết quả hợp, nhưng chưa đủ chắc để chốt.",
            }
          : {
              badge: softAnswerBadgeVi("unclear"),
              headline: "Màu này chưa rõ hợp hay không với ảnh hiện tại.",
              reason: primaryAnswer.reasonVi,
            };
    return {
      mode,
      hasPortrait: true,
      category,
      texture,
      checkedHex,
      renderedHex: primaryEval.renderedHex,
      checkedTitle,
      checkedSubtitle,
      checkedProduct: product,
      checkedMatchedProduct: product ? catalogToMatchedProduct(product, null, null) : null,
      verdictTier: null,
      verdictBadgeVi: soft.badge,
      headlineVi: soft.headline,
      reasonVi: soft.reason,
      tipVi: "Chụp thêm một ảnh ở ánh sáng khác để chốt chắc hơn.",
      undertoneSummaryVi: shadeProfile.undertoneSummaryVi,
      bestForVi: shadeProfile.bestForVi,
      avoidIfVi: shadeProfile.avoidIfVi,
      score: null,
      saferAlternatives,
      closestCatalogMatches,
      answer: kind,
      unclear: kind === "unclear" ? { reasonVi: primaryAnswer.reasonVi } : null,
    };
  }

  const verdictBadgeVi = tierBadgeVi(primaryEval.verdictTier);

  return {
    mode,
    hasPortrait: true,
    category,
    texture,
    checkedHex,
    renderedHex: primaryEval.renderedHex,
    checkedTitle,
    checkedSubtitle,
    checkedProduct: product,
    checkedMatchedProduct: product
      ? catalogToMatchedProduct(product, primaryEval.score, primaryEval.deltaE, primaryEval.renderedHex)
      : null,
    verdictTier: primaryEval.verdictTier,
    verdictBadgeVi,
    headlineVi: primaryEval.headlineVi,
    reasonVi: primaryEval.reasonVi,
    tipVi: primaryEval.tipVi,
    undertoneSummaryVi: shadeProfile.undertoneSummaryVi,
    bestForVi: shadeProfile.bestForVi,
    avoidIfVi: shadeProfile.avoidIfVi,
    score: primaryEval.score,
    saferAlternatives,
    closestCatalogMatches,
    answer: "firm",
  };
}
