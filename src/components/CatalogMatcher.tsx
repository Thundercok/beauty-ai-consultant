import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, ExternalLink, Heart, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { hexToLab, labToRgb, rgbToHex } from "../lib/beauty/bradfordCat";
import { deltaEToDupeSimilarityPct } from "../lib/beauty/dupeFinder";
import {
  ciede2000,
  isColorimetricMatchProductType,
  matchProducts,
  scoreMatchedProductsPopularity,
  type TrendingProductItem,
} from "../lib/beauty/productMatcher";
import type { AnalysisConfidenceResult } from "../lib/beauty/analysisConfidence";
import type { AnalysisValidity } from "../lib/beauty/analysisValidity";
import {
  catalogProductToBrowseItem,
  evaluateRecommendationEligibility,
} from "../lib/beauty/recommendationIntegrity";
import { canQuickTryOnProduct } from "../lib/beauty/quickTryOn";
import {
  buildVnShopLinks,
  estimateProductPriceVn,
  evaluateVnStudentTraits,
  type PriceTierId,
} from "../lib/beauty/vnBeautyGuide";
import {
  PRODUCT_FINISH_VI_LABELS,
  PRODUCT_TEXTURE_VI_LABELS,
  PRODUCT_TYPE_VI_LABELS,
  TEXTURE_VI_LABELS,
  translateMatchTier,
} from "../lib/beauty/viLabels";
import type {
  CatalogProduct,
  IlluminantName,
  MatchedProduct,
  ProductTexture,
  SeasonName,
  SkinMetrics,
} from "../lib/beauty/types";

export type CatalogFilterId =
  | "vn_popular"
  | "popular_only"
  | "saved"
  | "lipstick"
  | "blush"
  | "eyeshadow"
  | "foundation"
  | "contour"
  | "concealer"
  | "glasses"
  | "all";

interface CatalogMatcherProps {
  products: CatalogProduct[];
  blendedTargets: { lip: string; blush: string; eyeshadow: string } | null;
  lipBaseLab: [number, number, number] | null;
  skinMetrics: SkinMetrics | null;
  userSeason: SeasonName | null;
  analysisValidity?: AnalysisValidity | null;
  analysisConfidence?: AnalysisConfidenceResult | null;
  catalogIlluminant: IlluminantName;
  initialCategory?: CatalogFilterId;
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onInspectProduct: (product: MatchedProduct) => void;
  onTryLipstick: (product: MatchedProduct) => void;
  onQuickTryOn?: (product: MatchedProduct) => void;
  onFindDupe?: (product: MatchedProduct) => void;
  onCompareProducts?: (productA: MatchedProduct, productB: MatchedProduct) => void;
  onRequestAnalysis?: () => void;
}

type UndertoneFilterId = "all" | "warm" | "cool" | "neutral";
type TextureFilterId = "all" | ProductTexture;

const UNDERTONE_FILTER_OPTIONS: Array<{ id: UndertoneFilterId; label: string }> = [
  { id: "all", label: "Mọi tông" },
  { id: "warm", label: "Tông Ấm" },
  { id: "cool", label: "Tông Lạnh" },
  { id: "neutral", label: "Trung tính" },
];

const TEXTURE_FILTER_OPTIONS: Array<{ id: TextureFilterId; label: string }> = [
  { id: "all", label: "Mọi chất" },
  { id: "matte", label: PRODUCT_TEXTURE_VI_LABELS.matte },
  { id: "satin", label: PRODUCT_TEXTURE_VI_LABELS.satin },
  { id: "glossy", label: PRODUCT_TEXTURE_VI_LABELS.glossy },
];

function matchesUndertoneFilter(undertoneRaw: string, filter: UndertoneFilterId): boolean {
  if (filter === "all") return true;
  const u = undertoneRaw.toLowerCase();
  if (filter === "warm") return u.includes("warm") || u.includes("ấm");
  if (filter === "cool") return u.includes("cool") || u.includes("lạnh");
  return u.includes("neutral") || u.includes("trung");
}

const VN_POPULAR_BRANDS = new Set([
  "Romand",
  "Fwee",
  "Laka",
  "Hince",
  "Dasique",
  "Peripera",
  "Black Rouge",
  "Merzy",
  "Colorkey",
  "Judydoll",
  "Joocyee",
  "Flower Knows",
  "Into You",
  "TirTir",
  "BBIA",
  "Lemonade",
  "OFÉLIA",
  "SUGARPLUM",
  "M.O.I Cosmetics",
  "Cỏ Mềm Homelab",
  "Gilaa",
  "3CE",
  "Maybelline",
  "Clio",
  "Amuse",
  "Muzigae Mansion",
  "Etude",
  "Wakemake",
]);

const CATEGORY_TABS: Array<{ id: CatalogFilterId; label: string }> = [
  { id: "vn_popular", label: "Gợi ý" },
  { id: "lipstick", label: "Son môi" },
  { id: "blush", label: "Má hồng" },
  { id: "eyeshadow", label: "Phấn mắt" },
  { id: "foundation", label: "Nền & Cushion" },
  { id: "saved", label: "Đã lưu" },
  { id: "all", label: "Tất cả" },
];

const BUDGET_OPTIONS: Array<{ id: PriceTierId; label: string }> = [
  { id: "all", label: "Mọi giá" },
  { id: "under_200k", label: "Dưới 200k" },
  { id: "mid_200_350k", label: "200–350k" },
  { id: "luxury_350k_plus", label: "Trên 350k" },
];

export const CatalogMatcher: React.FC<CatalogMatcherProps> = ({
  products,
  blendedTargets,
  lipBaseLab,
  skinMetrics,
  userSeason,
  analysisValidity = null,
  analysisConfidence = null,
  catalogIlluminant,
  initialCategory = "vn_popular",
  savedIds,
  onToggleSave,
  onInspectProduct,
  onTryLipstick,
  onQuickTryOn,
  onFindDupe,
  onCompareProducts,
  onRequestAnalysis,
}) => {
  const hasPortraitData = Boolean(blendedTargets && lipBaseLab && skinMetrics && userSeason);
  const eligibility = useMemo(
    () =>
      evaluateRecommendationEligibility({
        catalogCount: products.length,
        hasAnalysis: hasPortraitData,
        analysisValidity,
        confidence: analysisConfidence,
        targetHex: blendedTargets?.lip,
      }),
    [products.length, hasPortraitData, analysisValidity, analysisConfidence, blendedTargets?.lip]
  );
  const hasPortraitProfile = eligibility.canPersonalize && hasPortraitData;

  const [activeType, setActiveType] = useState<CatalogFilterId>(initialCategory);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [budgetTier, setBudgetTier] = useState<PriceTierId>("all");
  const [selectedBrand, setSelectedBrand] = useState<string>("all");
  const [selectedUndertone, setSelectedUndertone] = useState<UndertoneFilterId>("all");
  const [selectedTexture, setSelectedTexture] = useState<TextureFilterId>("all");
  const [onlyBareFace, setOnlyBareFace] = useState(false);
  const [onlyTeethBright, setOnlyTeethBright] = useState(false);
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(12);
  const [comparePair, setComparePair] = useState<MatchedProduct[]>([]);

  const toggleCompareProduct = (product: MatchedProduct) => {
    setComparePair((prev) => {
      if (prev.some((p) => p.id === product.id)) {
        return prev.filter((p) => p.id !== product.id);
      }
      if (prev.length >= 2) {
        return [prev[1], product];
      }
      return [...prev, product];
    });
  };

  const activeFilterCount =
    (budgetTier !== "all" ? 1 : 0) +
    (selectedBrand !== "all" ? 1 : 0) +
    (selectedUndertone !== "all" ? 1 : 0) +
    (selectedTexture !== "all" ? 1 : 0) +
    (onlyBareFace ? 1 : 0) +
    (onlyTeethBright ? 1 : 0);

  const resetSecondaryFilters = () => {
    setBudgetTier("all");
    setSelectedBrand("all");
    setSelectedUndertone("all");
    setSelectedTexture("all");
    setOnlyBareFace(false);
    setOnlyTeethBright(false);
    setVisibleCount(12);
  };

  useEffect(() => {
    setActiveType(initialCategory);
    setVisibleCount(12);
  }, [initialCategory]);

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.brand) set.add(p.brand);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const skinHex = useMemo(() => {
    if (!skinMetrics) return "#E6C7B5";
    return rgbToHex(labToRgb([skinMetrics.L_star, skinMetrics.a_star, skinMetrics.b_star]));
  }, [skinMetrics]);

  const rankedItems: TrendingProductItem[] = useMemo(() => {
    const sourceList =
      activeType === "vn_popular"
        ? products.filter((p) => VN_POPULAR_BRANDS.has(p.brand))
        : activeType === "saved"
          ? products.filter((p) => savedIds.has(p.id))
          : activeType === "all" || activeType === "popular_only"
            ? products
            : products.filter((p) => p.product_type === activeType);

    if (!hasPortraitProfile || !blendedTargets || !lipBaseLab || !userSeason) {
      return sourceList.map((p) => ({
        ...catalogProductToBrowseItem(p),
        popularityScore: VN_POPULAR_BRANDS.has(p.brand) ? 80 : 50,
        isPopular: VN_POPULAR_BRANDS.has(p.brand),
        hotReason: "",
      }));
    }

    const getTargetForType = (type: string): string | null => {
      if (type === "lipstick") return blendedTargets.lip;
      if (type === "blush") return blendedTargets.blush;
      if (type === "eyeshadow") return blendedTargets.eyeshadow;
      if (isColorimetricMatchProductType(type)) return skinHex;
      return null;
    };

    const matchOrBrowseType = (type: string, list: CatalogProduct[]): MatchedProduct[] => {
      const targetHex = getTargetForType(type);
      if (!targetHex) {
        return list
          .filter((p) => p.product_type === type)
          .map((p) => catalogProductToBrowseItem(p));
      }
      return matchProducts(targetHex, list, {
        productType: type,
        lipBaseLab: type === "lipstick" ? lipBaseLab : undefined,
        topK: 180,
        catalogIlluminant,
      });
    };

    let baseMatched: MatchedProduct[] = [];
    if (
      activeType === "all" ||
      activeType === "vn_popular" ||
      activeType === "popular_only" ||
      activeType === "saved"
    ) {
      const types = Array.from(new Set(sourceList.map((p) => p.product_type)));
      for (const t of types) {
        baseMatched.push(...matchOrBrowseType(t, sourceList));
      }
    } else {
      baseMatched = matchOrBrowseType(activeType, sourceList);
    }

    const scored = scoreMatchedProductsPopularity(baseMatched, userSeason);
    if (activeType === "popular_only") {
      return scored
        .filter((item) => item.isPopular)
        .sort((a, b) => b.popularityScore - a.popularityScore);
    }

    if (activeType === "vn_popular") {
      const budgetRank = { under_200k: 0, mid_200_350k: 1, luxury_350k_plus: 2 };
      scored.sort((a, b) => {
        const aPrice = estimateProductPriceVn(a.brand, a.productType, a.name);
        const bPrice = estimateProductPriceVn(b.brand, b.productType, b.name);
        return (
          budgetRank[aPrice.tier] - budgetRank[bPrice.tier] ||
          (a.deltaE ?? Infinity) - (b.deltaE ?? Infinity)
        );
      });
      return scored;
    }

    scored.sort((a, b) => (a.deltaE ?? Infinity) - (b.deltaE ?? Infinity));
    return scored;
  }, [
    hasPortraitProfile,
    activeType,
    products,
    blendedTargets,
    lipBaseLab,
    skinHex,
    userSeason,
    catalogIlluminant,
    savedIds,
  ]);

  const enrichedAndFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rankedItems
      .map((item) => {
        const price = estimateProductPriceVn(item.brand, item.productType, item.name);
        const traits = evaluateVnStudentTraits({
          productType: item.productType,
          texture: item.texture,
          hex: item.hex,
          renderedHex: item.renderedHex,
          deltaE: typeof item.deltaE === "number" ? item.deltaE : undefined,
        });
        return { item, price, traits };
      })
      .filter(({ item, price, traits }) => {
        if (budgetTier !== "all" && price.tier !== budgetTier) return false;
        if (selectedBrand !== "all" && item.brand !== selectedBrand) return false;
        if (!matchesUndertoneFilter(item.undertone, selectedUndertone)) return false;
        if (selectedTexture !== "all" && item.textureCategory !== selectedTexture) return false;
        if (onlyBareFace && !traits.bareFaceFriendly) return false;
        if (onlyTeethBright && !traits.teethBrightening) return false;
        if (q) {
          const finishLabel = item.finish ? PRODUCT_FINISH_VI_LABELS[item.finish].toLowerCase() : "";
          return (
            item.brand.toLowerCase().includes(q) ||
            item.name.toLowerCase().includes(q) ||
            item.shade.toLowerCase().includes(q) ||
            (item.textureCategory ?? "").toLowerCase().includes(q) ||
            (item.finish ?? "").toLowerCase().includes(q) ||
            finishLabel.includes(q)
          );
        }
        return true;
      });
  }, [
    rankedItems,
    budgetTier,
    selectedBrand,
    selectedUndertone,
    selectedTexture,
    onlyBareFace,
    onlyTeethBright,
    query,
  ]);

  const displayedItems = enrichedAndFiltered.slice(0, visibleCount);

  return (
    <div data-testid="catalog-matcher-view" className="space-y-4 sm:space-y-5 pb-6 md:pb-2 pr-1.5">
      {/* Guest Browse Prompt Banner */}
      {!hasPortraitProfile && (
        <div
          data-testid="catalog-guest-banner"
          className="bg-white border-2 border-[#0D0D0D] zine-shadow-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <div className="font-mono text-xs font-bold uppercase tracking-[0.04em] text-[#0D0D0D]">
              {eligibility.bannerTitleVi ?? `Đang xem toàn bộ ${products.length} sản phẩm`}
            </div>
            <p className="text-xs text-[#52524E]">
              {eligibility.bannerMessageVi ??
                "Lọc theo tầm giá, chất son hoặc thử nhanh ngay — đo tông da để ưu tiên những màu tôn da bạn nhất."}
            </p>
          </div>
          {onRequestAnalysis && (
            <button
              type="button"
              onClick={onRequestAnalysis}
              className="min-h-[38px] px-4 py-1.5 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-xs font-bold zine-shadow-red zine-press whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              Đo tông da
            </button>
          )}
        </div>
      )}

      {/* Header + Search + Single Filter Toggle */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#E11D2E]">
            Kho mỹ phẩm chọn lọc
          </div>
          <h2 className="font-display text-2xl sm:text-[28px] font-bold text-[#0D0D0D] leading-tight">
            {hasPortraitProfile ? "Mỹ phẩm hợp tông da bạn" : "Tất cả sản phẩm"}
          </h2>
          <p className="text-xs sm:text-sm text-[#52524E] mt-0.5">
            Chạm &ldquo;Thử nhanh&rdquo; trên bất kỳ thỏi son, phấn má hay phấn mắt nào để xem trực tiếp trên mặt.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
          <div className="relative flex-1 md:w-64">
            <Search className="w-4 h-4 text-[#52524E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(12);
              }}
              placeholder="Tìm Romand, Fwee, Laka, son lì..."
              aria-label="Tìm tên son, hãng hoặc mã màu"
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm md:text-xs bg-white border-2 border-[#0D0D0D] zine-shadow-sm text-[#0D0D0D] placeholder:text-[#8A8882] focus:outline-none focus:border-[#E11D2E]"
            />
          </div>

          <button
            type="button"
            data-testid="catalog-filter-toggle"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((v) => !v)}
            className={`min-h-[40px] px-4 py-1.5 border-2 border-[#0D0D0D] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 zine-press transition-colors cursor-pointer ${
              filtersOpen || activeFilterCount > 0
                ? "bg-[#0D0D0D] text-white shadow-[3px_3px_0_#E11D2E]"
                : "bg-white text-[#0D0D0D] hover:bg-[#ECEAE4] zine-shadow-sm"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{activeFilterCount > 0 ? `Bộ lọc (${activeFilterCount})` : "Bộ lọc"}</span>
          </button>
        </div>
      </div>

      {/* Category Row */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1.5 -mx-4 px-4 sm:mx-0 sm:px-0 snap-x">
        {CATEGORY_TABS.map((tab) => {
          const isActive = activeType === tab.id;
          const label =
            tab.id === "saved" && savedIds.size > 0
              ? `${tab.label} (${savedIds.size})`
              : tab.label;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveType(tab.id);
                setVisibleCount(12);
              }}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 snap-start border-2 border-[#0D0D0D] transition-colors cursor-pointer ${
                isActive
                  ? "bg-[#0D0D0D] text-white shadow-[3px_3px_0_#E11D2E]"
                  : "bg-white text-[#0D0D0D] hover:bg-[#ECEAE4] zine-shadow-sm"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Collapsible Filter Drawer */}
      {filtersOpen && (
        <div
          data-testid="budget-filter-bar"
          className="bg-white border-2 border-[#0D0D0D] zine-shadow-md p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b-2 border-[#0D0D0D]">
            <span className="font-mono text-xs font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
              Tùy chọn lọc
            </span>
            <div className="flex items-center gap-3">
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetSecondaryFilters}
                  className="text-xs font-bold text-[#E11D2E] hover:underline cursor-pointer"
                >
                  Đặt lại
                </button>
              )}
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label="Đóng bộ lọc"
                className="w-7 h-7 border-2 border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white flex items-center justify-center text-[#0D0D0D] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#52524E]">
                Tầm giá
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BUDGET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`budget-btn-${opt.id}`}
                    aria-pressed={budgetTier === opt.id}
                    onClick={() => {
                      setBudgetTier(opt.id);
                      setVisibleCount(12);
                    }}
                    className={`min-h-[34px] px-3 py-1 text-xs font-bold whitespace-nowrap border-2 border-[#0D0D0D] transition-colors cursor-pointer ${
                      budgetTier === opt.id
                        ? "bg-[#0D0D0D] text-white"
                        : "bg-[#F5F4F0] text-[#0D0D0D] hover:bg-[#ECEAE4]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5" data-testid="texture-filter-group">
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#52524E]">
                Chất sản phẩm
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TEXTURE_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`texture-filter-${opt.id}`}
                    aria-pressed={selectedTexture === opt.id}
                    onClick={() => {
                      setSelectedTexture(opt.id);
                      setVisibleCount(12);
                    }}
                    className={`min-h-[34px] px-3 py-1 text-xs font-bold whitespace-nowrap border-2 border-[#0D0D0D] transition-colors cursor-pointer ${
                      selectedTexture === opt.id
                        ? "bg-[#0D0D0D] text-white"
                        : "bg-[#F5F4F0] text-[#0D0D0D] hover:bg-[#ECEAE4]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#52524E]">
                Tông màu
              </div>
              <div className="flex flex-wrap gap-1.5">
                {UNDERTONE_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`undertone-filter-${opt.id}`}
                    aria-pressed={selectedUndertone === opt.id}
                    onClick={() => {
                      setSelectedUndertone(opt.id);
                      setVisibleCount(12);
                    }}
                    className={`min-h-[34px] px-3 py-1 text-xs font-bold whitespace-nowrap border-2 border-[#0D0D0D] transition-colors cursor-pointer ${
                      selectedUndertone === opt.id
                        ? "bg-[#0D0D0D] text-white"
                        : "bg-[#F5F4F0] text-[#0D0D0D] hover:bg-[#ECEAE4]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="space-y-1">
                <label
                  htmlFor="catalog-brand-filter"
                  className="block font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#52524E]"
                >
                  Thương hiệu
                </label>
                <select
                  id="catalog-brand-filter"
                  data-testid="catalog-brand-select"
                  value={selectedBrand}
                  onChange={(e) => {
                    setSelectedBrand(e.target.value);
                    setVisibleCount(12);
                  }}
                  className="w-full min-h-[36px] px-3 py-1 text-xs font-semibold bg-[#F5F4F0] border-2 border-[#0D0D0D] text-[#0D0D0D] focus:outline-none focus:border-[#E11D2E]"
                >
                  <option value="all">Tất cả ({availableBrands.length} hãng)</option>
                  {availableBrands.map((brand) => (
                    <option key={brand} value={brand}>
                      {brand}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="filter-bareface"
                  aria-pressed={onlyBareFace}
                  onClick={() => {
                    setOnlyBareFace((v) => !v);
                    setVisibleCount(12);
                  }}
                  className={`min-h-[32px] px-3 py-1 text-[11px] font-bold whitespace-nowrap border-2 border-[#0D0D0D] transition-colors cursor-pointer ${
                    onlyBareFace
                      ? "bg-[#E11D2E] text-white"
                      : "bg-[#F5F4F0] text-[#0D0D0D] hover:bg-[#ECEAE4]"
                  }`}
                >
                  Hợp mặt mộc
                </button>
                <button
                  type="button"
                  data-testid="filter-teeth-bright"
                  aria-pressed={onlyTeethBright}
                  onClick={() => {
                    setOnlyTeethBright((v) => !v);
                    setVisibleCount(12);
                  }}
                  className={`min-h-[32px] px-3 py-1 text-[11px] font-bold whitespace-nowrap border-2 border-[#0D0D0D] transition-colors cursor-pointer ${
                    onlyTeethBright
                      ? "bg-[#E11D2E] text-white"
                      : "bg-[#F5F4F0] text-[#0D0D0D] hover:bg-[#ECEAE4]"
                  }`}
                >
                  Sáng răng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Result Count & Reference Disclaimer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-mono text-[11px] text-[#52524E]">
        <span>
          Hiển thị{" "}
          <strong className="font-bold text-[#0D0D0D]">{enrichedAndFiltered.length}</strong> sản
          phẩm
        </span>
        <span data-testid="price-estimate-disclaimer">
          Giá tham khảo tại Việt Nam, có thể khác tùy nơi bán.
        </span>
      </div>

      {/* 2-Product Side-by-Side Shade Comparison Tray */}
      {comparePair.length > 0 && (() => {
        const prodA = comparePair[0];
        const prodB = comparePair[1] ?? null;
        if (!prodB) {
          return (
            <div
              data-testid="catalog-compare-tray"
              className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm px-3.5 py-2.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-6 h-6 border-2 border-[#0D0D0D] shrink-0"
                  style={{ backgroundColor: prodA.renderedHex ?? prodA.hex }}
                />
                <span className="text-xs text-[#0D0D0D] truncate">
                  <strong className="font-bold">Đã chọn 1/2:</strong> {prodA.brand} · {prodA.shade} — chọn thêm 1 màu nữa để so sánh song song.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setComparePair([])}
                aria-label="Hủy so sánh"
                className="text-xs font-bold text-[#E11D2E] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Bỏ chọn
              </button>
            </div>
          );
        }

        const labA = hexToLab(prodA.renderedHex ?? prodA.hex);
        const labB = hexToLab(prodB.renderedHex ?? prodB.hex);
        const pairDeltaE = ciede2000(labA, labB);
        const pairSimPct = deltaEToDupeSimilarityPct(pairDeltaE);
        const deltaL = Number((labB[0] - labA[0]).toFixed(1));
        const lightnessNote =
          Math.abs(deltaL) <= 2.2
            ? "Độ sáng tương đương"
            : deltaL > 0
              ? `${prodB.brand} sáng hơn (+${deltaL})`
              : `${prodB.brand} đậm hơn (${deltaL})`;
        const priceA = estimateProductPriceVn(prodA.brand, prodA.productType, prodA.name);
        const priceB = estimateProductPriceVn(prodB.brand, prodB.productType, prodB.name);
        const finishA = prodA.finish
          ? PRODUCT_FINISH_VI_LABELS[prodA.finish]
          : TEXTURE_VI_LABELS[prodA.texture] ?? prodA.texture;
        const finishB = prodB.finish
          ? PRODUCT_FINISH_VI_LABELS[prodB.finish]
          : TEXTURE_VI_LABELS[prodB.texture] ?? prodB.texture;
        const canLipSplitCompare =
          Boolean(onCompareProducts) &&
          hasPortraitProfile &&
          prodA.productType === "lipstick" &&
          prodB.productType === "lipstick";

        return (
          <section
            data-testid="catalog-compare-tray"
            aria-label="So sánh song song hai sắc độ"
            className="bg-white border-2 border-[#0D0D0D] zine-shadow-md overflow-hidden"
          >
            <div className="px-3.5 py-2 bg-[#0D0D0D] text-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#E11D2E]" />
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em]">
                  So sánh 2 sắc độ
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] font-bold text-[#E11D2E] tabular-nums">
                  Giống nhau ~{pairSimPct}% · ΔE {pairDeltaE.toFixed(1)}
                </span>
                <button
                  type="button"
                  data-testid="catalog-compare-clear"
                  onClick={() => setComparePair([])}
                  className="text-[11px] font-bold text-white hover:text-[#E11D2E] underline cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 h-11 divide-x-2 divide-[#0D0D0D] border-b-2 border-[#0D0D0D]">
              <div
                className="flex items-end px-3 py-1"
                style={{ backgroundColor: prodA.renderedHex ?? prodA.hex }}
              >
                <span className="px-1.5 py-0.5 bg-[#0D0D0D] text-white font-mono text-[9px] font-bold uppercase truncate">
                  A · {prodA.brand}
                </span>
              </div>
              <div
                className="flex items-end justify-end px-3 py-1"
                style={{ backgroundColor: prodB.renderedHex ?? prodB.hex }}
              >
                <span className="px-1.5 py-0.5 bg-[#0D0D0D] text-white font-mono text-[9px] font-bold uppercase truncate">
                  B · {prodB.brand}
                </span>
              </div>
            </div>

            <div className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-4 space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-[#0D0D0D] truncate">
                  {prodA.brand} — {prodA.shade}
                </div>
                <div className="text-[11px] text-[#52524E] truncate">
                  {finishA} · {prodA.undertone || "Tự nhiên"} ·{" "}
                  <strong className="text-[#0D0D0D] tabular-nums">{priceA.priceRangeLabel}</strong>
                </div>
              </div>

              <div className="md:col-span-4 space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-[#0D0D0D] truncate">
                  {prodB.brand} — {prodB.shade}
                </div>
                <div className="text-[11px] text-[#52524E] truncate">
                  {finishB} · {prodB.undertone || "Tự nhiên"} ·{" "}
                  <strong className="text-[#0D0D0D] tabular-nums">{priceB.priceRangeLabel}</strong>
                </div>
              </div>

              <div className="md:col-span-4 flex flex-wrap items-center md:justify-end gap-2">
                <span className="font-mono text-[10px] font-bold text-[#52524E]">
                  {lightnessNote}
                </span>
                {canLipSplitCompare && onCompareProducts && (
                  <button
                    type="button"
                    data-testid="catalog-try-compare-ab"
                    onClick={() => onCompareProducts(prodA, prodB)}
                    className="min-h-[32px] px-3 py-1 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-[11px] font-bold zine-press inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span>So A↔B trên môi</span>
                  </button>
                )}
              </div>
            </div>
          </section>
        );
      })()}

      {/* Editorial Product Grid */}
      {displayedItems.length > 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {displayedItems.map(({ item, price, traits }) => {
            const typeLabel = PRODUCT_TYPE_VI_LABELS[item.productType] ?? item.productType;
            const textureLabel = TEXTURE_VI_LABELS[item.texture] ?? item.texture;
            const finishLabel = item.finish
              ? PRODUCT_FINISH_VI_LABELS[item.finish]
              : textureLabel;
            const validDelta =
              hasPortraitProfile &&
              item.isPersonalized !== false &&
              typeof item.deltaE === "number" &&
              Number.isFinite(item.deltaE)
                ? item.deltaE
                : null;
            const isSaved = savedIds.has(item.id);
            const isLip = item.productType === "lipstick";
            const canTry = canQuickTryOnProduct(item.productType);
            const showDupeShortcut =
              Boolean(onFindDupe) && canTry && price.tier !== "under_200k";
            const shopLinks = buildVnShopLinks(item.brand, item.name, item.shade);

            return (
              <article
                key={item.id}
                data-popular={item.isPopular ? "true" : "false"}
                data-texture={item.textureCategory ?? ""}
                data-finish={item.finish ?? ""}
                className="bg-white border-2 border-[#0D0D0D] zine-shadow-md flex flex-col justify-between transition-transform hover:-translate-y-0.5"
              >
                <div>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => onInspectProduct(item)}
                      aria-label={`Xem chi tiết ${item.brand} ${item.name} ${item.shade}`}
                      className="block w-full text-left cursor-pointer"
                    >
                      {hasPortraitProfile && isLip && item.renderedHex ? (
                        <>
                          <div className="grid grid-cols-2 h-20 sm:h-24 divide-x-2 divide-[#0D0D0D]">
                            <div style={{ backgroundColor: item.hex }} />
                            <div style={{ backgroundColor: item.renderedHex }} />
                          </div>
                          <div className="grid grid-cols-2 px-2.5 py-1 bg-[#F5F4F0] border-y-2 border-[#0D0D0D] font-mono text-[9px] uppercase text-[#52524E]">
                            <span className="truncate">Màu thỏi</span>
                            <span className="text-right font-bold text-[#0D0D0D] truncate">
                              Lên môi bạn
                            </span>
                          </div>
                        </>
                      ) : (
                        <div
                          className="h-20 sm:h-24 border-b-2 border-[#0D0D0D]"
                          style={{ backgroundColor: item.hex }}
                        />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleSave(item.id)}
                      aria-label={isSaved ? `Bỏ lưu ${item.name}` : `Lưu ${item.name}`}
                      className="absolute top-2 right-2 w-8 h-8 border-2 border-[#0D0D0D] bg-white hover:bg-[#FFF1F2] flex items-center justify-center shadow-[2px_2px_0_#0D0D0D] transition-colors cursor-pointer"
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          isSaved ? "fill-[#E11D2E] text-[#E11D2E]" : "text-[#0D0D0D]"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Clean Editorial Typography (Zero Raw ΔE Clutter, Zero Pill Spam) */}
                  <button
                    type="button"
                    onClick={() => onInspectProduct(item)}
                    className="w-full text-left p-3 sm:p-3.5 space-y-1 cursor-pointer"
                  >
                    <div className="font-mono text-[10px] uppercase text-[#52524E] truncate">
                      {item.brand} / {typeLabel}
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-[#0D0D0D] leading-snug line-clamp-2">
                      {item.name}
                    </h3>
                    <div className="text-xs text-[#3F3F3B] truncate">{item.shade}</div>

                    <div className="pt-1 flex flex-wrap items-baseline justify-between gap-x-1.5 gap-y-0.5 text-[11px]">
                      {validDelta !== null ? (
                        <span
                          title={`Độ gần màu CIEDE2000 ΔE₀₀ = ${validDelta.toFixed(2)}`}
                          className="font-bold text-[#E11D2E] whitespace-nowrap"
                        >
                          {translateMatchTier(item.matchTier)}
                        </span>
                      ) : (
                        <span className="font-semibold text-[#52524E] truncate">
                          {item.undertone || "Tự nhiên"}
                        </span>
                      )}
                      <span className="font-bold text-[#0D0D0D] tabular-nums whitespace-nowrap">
                        {price.priceRangeLabel}
                      </span>
                    </div>

                    <div className="text-[11px] leading-snug truncate text-[#52524E]">
                      <span>{finishLabel}</span>
                      {(traits.bareFaceFriendly || traits.teethBrightening) && (
                        <span className="font-bold text-[#0D0D0D]">
                          {" · "}
                          {[
                            traits.bareFaceFriendly ? "Hợp mặt mộc" : null,
                            traits.teethBrightening ? "Sáng răng" : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </div>
                  </button>
                </div>

                {/* Card Actions */}
                <div className="px-3 sm:px-3.5 pb-3.5 pt-2 border-t-2 border-[#0D0D0D] bg-[#F5F4F0] space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    {canTry ? (
                      <button
                        type="button"
                        data-testid={`quick-tryon-card-${item.id}`}
                        onClick={() =>
                          onQuickTryOn ? onQuickTryOn(item) : onTryLipstick(item)
                        }
                        className="flex-1 min-h-[36px] px-2.5 py-1.5 text-xs font-bold text-white border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] shadow-[3px_3px_0_#E11D2E] zine-press inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>Thử nhanh</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onInspectProduct(item)}
                        className="flex-1 min-h-[36px] px-2.5 py-1.5 text-xs font-bold border-2 border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-[#0D0D0D] zine-shadow-sm zine-press transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Chi tiết
                      </button>
                    )}

                    <a
                      href={shopLinks.shopeeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Tìm kiếm ${item.brand} ${item.name} trên Shopee`}
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-bold border-2 border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-[#0D0D0D] zine-shadow-sm zine-press inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Mua</span>
                    </a>
                  </div>

                  {(() => {
                    const isComparing = comparePair.some((p) => p.id === item.id);
                    return (
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          data-testid={`catalog-compare-btn-${item.id}`}
                          aria-pressed={isComparing}
                          onClick={() => toggleCompareProduct(item)}
                          className={`min-h-[26px] px-2 border text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            isComparing
                              ? "border-[#0D0D0D] bg-[#0D0D0D] text-white"
                              : "border-[#0D0D0D]/30 bg-white text-[#0D0D0D] hover:border-[#0D0D0D]"
                          }`}
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          <span>{isComparing ? "Đang so" : "So màu"}</span>
                        </button>

                        {showDupeShortcut && onFindDupe && (
                          <button
                            type="button"
                            data-testid={`card-find-dupe-${item.id}`}
                            onClick={() => onFindDupe(item)}
                            className="min-h-[26px] text-[10px] font-bold text-[#E11D2E] hover:underline inline-flex items-center gap-1 truncate transition-colors cursor-pointer"
                          >
                            <span>Tìm bản Dupe</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-md py-12 px-4 text-center space-y-2.5">
          <div className="font-display text-base font-bold text-[#0D0D0D]">
            {activeType === "saved"
              ? "Bạn chưa lưu sản phẩm nào"
              : "Không tìm thấy sản phẩm khớp bộ lọc"}
          </div>
          <p className="text-xs text-[#52524E] max-w-xs mx-auto">
            {activeType === "saved"
              ? "Chạm biểu tượng trái tim trên bất kỳ sản phẩm nào để lưu lại so sánh."
              : "Thử nới lỏng tầm giá, thương hiệu hoặc xóa từ khóa để xem thêm gợi ý."}
          </p>
          {(activeFilterCount > 0 || query) && (
            <button
              type="button"
              onClick={() => {
                resetSecondaryFilters();
                setQuery("");
              }}
              className="mt-1 min-h-[38px] px-5 py-1.5 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-xs font-bold zine-shadow-red zine-press transition-colors cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      )}

      {enrichedAndFiltered.length > visibleCount && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + 12)}
            className="w-full sm:w-auto min-h-[42px] px-7 py-2 text-xs font-bold text-[#0D0D0D] bg-white border-2 border-[#0D0D0D] hover:bg-[#0D0D0D] hover:text-white zine-shadow-md zine-press transition-colors cursor-pointer"
          >
            Xem thêm ({enrichedAndFiltered.length - visibleCount} sản phẩm)
          </button>
        </div>
      )}
    </div>
  );
};
