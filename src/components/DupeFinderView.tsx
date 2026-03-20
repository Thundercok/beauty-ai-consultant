import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, ExternalLink, Heart, Search, Sparkles, X } from "lucide-react";
import { findAffordableDupes, selectViralDupeSources } from "../lib/beauty/dupeFinder";
import { catalogProductToBrowseItem } from "../lib/beauty/recommendationIntegrity";
import { buildVnShopLinks, estimateProductPriceVn } from "../lib/beauty/vnBeautyGuide";
import { PRODUCT_FINISH_VI_LABELS, PRODUCT_TYPE_VI_LABELS, TEXTURE_VI_LABELS } from "../lib/beauty/viLabels";
import type { CatalogProduct, MatchedProduct } from "../lib/beauty/types";

interface DupeFinderViewProps {
  products: CatalogProduct[];
  initialSourceProductId?: number | null;
  lipBaseLab?: [number, number, number] | null;
  hasPortrait: boolean;
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onCompareOriginalVsDupe: (original: MatchedProduct, dupe: MatchedProduct) => void;
  onQuickTryOn: (product: MatchedProduct) => void;
  onInspectProduct: (product: MatchedProduct) => void;
}

export const DupeFinderView: React.FC<DupeFinderViewProps> = ({
  products,
  initialSourceProductId = null,
  lipBaseLab = null,
  hasPortrait,
  savedIds,
  onToggleSave,
  onCompareOriginalVsDupe,
  onQuickTryOn,
  onInspectProduct,
}) => {
  const viralShelf = useMemo(() => selectViralDupeSources(products, 10), [products]);
  const [selectedId, setSelectedId] = useState<number | null>(
    initialSourceProductId ?? viralShelf[0]?.id ?? null
  );
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (initialSourceProductId !== null) {
      setSelectedId(initialSourceProductId);
    }
  }, [initialSourceProductId]);

  const tryableCatalog = useMemo(
    () =>
      products.filter(
        (p) =>
          p.product_type === "lipstick" ||
          p.product_type === "blush" ||
          p.product_type === "eyeshadow"
      ),
    [products]
  );

  const selectedSource = useMemo(() => {
    return (
      tryableCatalog.find((p) => p.id === selectedId) ??
      viralShelf[0] ??
      tryableCatalog[0] ??
      null
    );
  }, [tryableCatalog, viralShelf, selectedId]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return tryableCatalog
      .filter((p) =>
        `${p.brand} ${p.product_name} ${p.shade_name} ${p.texture_type}`.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [tryableCatalog, query]);

  const dupes = useMemo(() => {
    if (!selectedSource) return [];
    return findAffordableDupes(selectedSource, products, {
      lipBaseLab,
      limit: 3,
    });
  }, [selectedSource, products, lipBaseLab]);

  const sourcePrice = selectedSource
    ? estimateProductPriceVn(
        selectedSource.brand,
        selectedSource.product_type,
        selectedSource.product_name
      )
    : null;

  const sourceAsMatched = selectedSource ? catalogProductToBrowseItem(selectedSource) : null;

  return (
    <div data-testid="dupe-finder-view" className="space-y-3.5 pr-1.5 pb-1.5">
      {/* Compact Header + Search Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h2 className="font-display text-lg sm:text-xl font-bold text-[#0D0D0D] leading-tight">
          Tìm màu Dupe giá mềm
        </h2>

        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-[#52524E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            data-testid="dupe-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm Dior, YSL, NARS, MAC..."
            aria-label="Tìm sản phẩm gốc cần tìm bản dupe"
            className="w-full min-h-[38px] pl-8 pr-8 py-1.5 text-xs bg-white border-2 border-[#0D0D0D] zine-shadow-sm text-[#0D0D0D] placeholder:text-[#8A8882] focus:outline-none focus:border-[#E11D2E]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Xóa từ khóa"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#52524E] hover:text-[#0D0D0D] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Instant Search Dropdown Strip */}
      {query.trim().length > 0 && (
        <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-md p-2.5 max-h-[180px] overflow-y-auto space-y-1.5">
          {searchResults.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
              {searchResults.map((item) => {
                const p = estimateProductPriceVn(item.brand, item.product_type, item.product_name);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setQuery("");
                    }}
                    className="flex items-center gap-2.5 p-2 hover:bg-[#ECEAE4] text-left transition-colors cursor-pointer"
                  >
                    <span
                      className="w-7 h-7 border-2 border-[#0D0D0D] shrink-0"
                      style={{ backgroundColor: item.hex_color }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#0D0D0D] truncate">
                        {item.brand} · {item.shade_name}
                      </div>
                      <div className="text-[10px] text-[#52524E] truncate">
                        {item.product_name} · {p.priceRangeLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-[#52524E] px-1">
              Không có — thử Dior, NARS, YSL, 3CE.
            </div>
          )}
        </div>
      )}

      {/* Compact Horizontal Viral Shelf */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1.5 -mx-3.5 px-3.5 sm:mx-0 sm:px-0 snap-x">
        {viralShelf.map((item) => {
          const active = selectedSource?.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`viral-source-${item.id}`}
              onClick={() => setSelectedId(item.id)}
              className={`snap-start min-h-[34px] px-2.5 py-1 border-2 border-[#0D0D0D] inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                active
                  ? "bg-[#0D0D0D] text-white font-bold shadow-[3px_3px_0_#E11D2E]"
                  : "bg-white text-[#0D0D0D] hover:bg-[#ECEAE4] font-semibold zine-shadow-sm"
              }`}
            >
              <span
                className="w-3.5 h-3.5 border border-[#0D0D0D] shrink-0"
                style={{ backgroundColor: item.hex_color }}
              />
              <span className="text-[11px] whitespace-nowrap">
                {item.brand} · {item.shade_name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Original vs Top 3 Affordable Dupes (Compact Zero-Scroll Grid) */}
      {selectedSource && sourcePrice && sourceAsMatched && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Source Shade Card (Compact horizontal on mobile, tight card on desktop) */}
          <div className="lg:col-span-4 bg-white border-2 border-[#0D0D0D] zine-shadow overflow-hidden">
            <div className="lg:hidden p-3 flex items-center gap-3">
              <span
                className="w-11 h-11 border-2 border-[#0D0D0D] shrink-0"
                style={{ backgroundColor: selectedSource.hex_color }}
              />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[10px] font-bold uppercase text-[#E11D2E]">Bản gốc</div>
                <div className="text-xs font-bold text-[#0D0D0D] truncate">
                  {selectedSource.brand} · {selectedSource.shade_name}
                </div>
                <div className="text-[11px] text-[#52524E] truncate">
                  {sourcePrice.priceRangeLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onQuickTryOn(sourceAsMatched)}
                className="min-h-[34px] px-3 border-2 border-[#0D0D0D] bg-[#F5F4F0] hover:bg-[#0D0D0D] hover:text-white text-xs font-bold text-[#0D0D0D] zine-shadow-sm zine-press shrink-0 transition-colors cursor-pointer"
              >
                Thử gốc
              </button>
            </div>

            <div className="hidden lg:block">
              <div
                className="h-24 w-full relative border-b-2 border-[#0D0D0D]"
                style={{ backgroundColor: selectedSource.hex_color }}
              >
                <div className="absolute top-2.5 left-2.5 px-2 py-0.5 bg-[#0D0D0D] text-white font-mono text-[10px] font-bold uppercase tracking-[0.08em]">
                  Bản gốc
                </div>
              </div>
              <div className="p-4 space-y-2.5">
                <div className="font-mono text-[10px] uppercase text-[#52524E]">
                  {selectedSource.brand} /{" "}
                  {PRODUCT_TYPE_VI_LABELS[selectedSource.product_type] ?? selectedSource.product_type}
                </div>
                <h3 className="font-display text-base font-bold text-[#0D0D0D] leading-snug">
                  {selectedSource.product_name} — {selectedSource.shade_name}
                </h3>
                <div className="pt-2 border-t-2 border-[#0D0D0D] flex items-center justify-between text-xs">
                  <span className="text-[#52524E]">
                    {selectedSource.finish
                      ? PRODUCT_FINISH_VI_LABELS[selectedSource.finish]
                      : TEXTURE_VI_LABELS[selectedSource.texture_type] ?? selectedSource.texture_type}
                  </span>
                  <span className="font-bold text-[#0D0D0D] tabular-nums">
                    {sourcePrice.priceRangeLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickTryOn(sourceAsMatched)}
                  className="w-full min-h-[38px] px-4 py-1.5 border-2 border-[#0D0D0D] bg-[#F5F4F0] hover:bg-[#0D0D0D] hover:text-white text-xs font-bold text-[#0D0D0D] zine-shadow-md zine-press inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E11D2E]" />
                  <span>Thử bản gốc</span>
                </button>
              </div>
            </div>
          </div>

          {/* Top 3 Affordable Dupe Twins */}
          <div className="lg:col-span-8 space-y-2.5">
            {dupes.length > 0 ? (
              dupes.map((entry, idx) => {
                const isSaved = savedIds.has(entry.product.id);
                const links = buildVnShopLinks(
                  entry.product.brand,
                  entry.product.name,
                  entry.product.shade
                );
                const canSplitCompare =
                  hasPortrait && selectedSource.product_type === "lipstick";

                return (
                  <article
                    key={entry.product.id}
                    data-testid={`dupe-result-card-${idx}`}
                    className="bg-white border-2 border-[#0D0D0D] zine-shadow-md p-3 flex items-center gap-3 justify-between"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onInspectProduct(entry.product)}
                        aria-label={`Xem chi tiết ${entry.product.brand} ${entry.product.shade}`}
                        className="w-12 h-12 overflow-hidden grid grid-cols-2 border-2 border-[#0D0D0D] shrink-0 cursor-pointer"
                      >
                        <span
                          title="Màu bản gốc"
                          style={{ backgroundColor: selectedSource.hex_color }}
                        />
                        <span
                          title="Màu bản Dupe"
                          style={{ backgroundColor: entry.product.renderedHex ?? entry.product.hex }}
                        />
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-mono text-[11px] truncate">
                          <span className="font-bold text-[#E11D2E]">
                            ~{entry.similarityPct}% GIỐNG
                          </span>
                          {entry.estimatedSavingsK > 0 && (
                            <>
                              <span className="text-[#8A8882]" aria-hidden="true">/</span>
                              <span className="font-bold text-[#0D0D0D] truncate">
                                {entry.savingsLabelVi}
                              </span>
                            </>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => onInspectProduct(entry.product)}
                          className="text-left block w-full cursor-pointer"
                        >
                          <div className="text-xs sm:text-sm font-bold text-[#0D0D0D] truncate">
                            {entry.product.brand} — {entry.product.shade}
                          </div>
                        </button>

                        <div className="text-[11px] text-[#52524E] truncate tabular-nums">
                          {entry.price.priceRangeLabel} · {entry.product.name}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {canSplitCompare ? (
                        <button
                          type="button"
                          data-testid={`dupe-compare-ab-${idx}`}
                          onClick={() =>
                            onCompareOriginalVsDupe(sourceAsMatched, entry.product)
                          }
                          className="min-h-[34px] px-3 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-[11px] font-bold shadow-[3px_3px_0_#E11D2E] zine-press inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3 h-3 shrink-0" />
                          <span>So A↔B</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onQuickTryOn(entry.product)}
                          className="min-h-[34px] px-3 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-[11px] font-bold shadow-[3px_3px_0_#E11D2E] zine-press inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3 shrink-0" />
                          <span>Thử</span>
                        </button>
                      )}

                      <a
                        href={links.shopeeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Mua ${entry.product.brand} ${entry.product.shade} trên Shopee`}
                        className="w-8 h-8 border-2 border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] zine-shadow-sm flex items-center justify-center text-[#0D0D0D]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>

                      <button
                        type="button"
                        onClick={() => onToggleSave(entry.product.id)}
                        aria-label={isSaved ? "Bỏ lưu" : "Lưu bản dupe"}
                        className="w-8 h-8 border-2 border-[#0D0D0D] bg-white hover:bg-[#FFF1F2] zine-shadow-sm flex items-center justify-center cursor-pointer"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${
                            isSaved ? "fill-[#E11D2E] text-[#E11D2E]" : "text-[#0D0D0D]"
                          }`}
                        />
                      </button>
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-md p-6 text-center text-xs text-[#52524E]">
                Chưa có bản thay thế giá mềm trong danh mục này.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
