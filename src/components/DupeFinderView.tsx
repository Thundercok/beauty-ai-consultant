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
    <div data-testid="dupe-finder-view" className="space-y-3">
      {/* Compact Header + Search Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h2 className="font-display text-lg sm:text-xl font-semibold text-[#1F1B18] leading-tight">
          Tìm màu Dupe giá mềm
        </h2>

        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-[#746A61] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            data-testid="dupe-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm Dior, YSL, NARS, MAC..."
            aria-label="Tìm sản phẩm gốc cần tìm bản dupe"
            className="w-full min-h-[36px] pl-8 pr-8 py-1.5 text-xs bg-white border border-[#D7CEC0] rounded-full text-[#1F1B18] placeholder:text-[#9A8F84] focus:outline-none focus:border-[#A64B3E]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Xóa từ khóa"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#746A61] hover:text-[#1F1B18] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Instant Search Dropdown Strip */}
      {query.trim().length > 0 && (
        <div className="bg-white border border-[#E6DFD3] rounded-2xl p-2.5 max-h-[180px] overflow-y-auto space-y-1.5">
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
                    className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#FAF7F2] text-left transition-colors cursor-pointer"
                  >
                    <span
                      className="w-7 h-7 rounded-full ring-1 ring-black/10 shrink-0"
                      style={{ backgroundColor: item.hex_color }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#1F1B18] truncate">
                        {item.brand} · {item.shade_name}
                      </div>
                      <div className="text-[10px] text-[#746A61] truncate">
                        {item.product_name} · {p.priceRangeLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-[#746A61] px-1">
              Không tìm thấy — thử Dior, NARS, YSL, 3CE.
            </div>
          )}
        </div>
      )}

      {/* Compact Horizontal Viral Shelf */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-3.5 px-3.5 sm:mx-0 sm:px-0 snap-x">
        {viralShelf.map((item) => {
          const active = selectedSource?.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`viral-source-${item.id}`}
              onClick={() => setSelectedId(item.id)}
              className={`snap-start min-h-[34px] px-2.5 py-1 rounded-full border inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                active
                  ? "bg-[#1F1B18] text-white border-[#1F1B18]"
                  : "bg-white text-[#1F1B18] border-[#E6DFD3] hover:border-[#A64B3E]"
              }`}
            >
              <span
                className="w-4 h-4 rounded-full ring-1 ring-black/15 shrink-0"
                style={{ backgroundColor: item.hex_color }}
              />
              <span className="text-[11px] font-medium whitespace-nowrap">
                {item.brand} · {item.shade_name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Original vs Top 3 Affordable Dupes (Compact Zero-Scroll Grid) */}
      {selectedSource && sourcePrice && sourceAsMatched && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* Source Shade Card (Compact horizontal on mobile, tight card on desktop) */}
          <div className="lg:col-span-4 bg-white border border-[#E6DFD3] rounded-2xl overflow-hidden">
            <div className="lg:hidden p-3 flex items-center gap-3">
              <span
                className="w-11 h-11 rounded-xl ring-1 ring-black/10 shrink-0"
                style={{ backgroundColor: selectedSource.hex_color }}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-semibold text-[#A64B3E]">Bản gốc</div>
                <div className="text-xs font-semibold text-[#1F1B18] truncate">
                  {selectedSource.brand} · {selectedSource.shade_name}
                </div>
                <div className="text-[11px] text-[#746A61] truncate">
                  {sourcePrice.priceRangeLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onQuickTryOn(sourceAsMatched)}
                className="min-h-[34px] px-3 rounded-full border border-[#D7CEC0] bg-[#FAF7F2] text-xs font-semibold text-[#1F1B18] shrink-0 cursor-pointer"
              >
                Thử gốc
              </button>
            </div>

            <div className="hidden lg:block">
              <div
                className="h-24 w-full relative"
                style={{ backgroundColor: selectedSource.hex_color }}
              >
                <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-white/92 text-[10px] font-semibold text-[#1F1B18]">
                  Bản gốc
                </div>
              </div>
              <div className="p-4 space-y-2">
                <div className="text-[11px] text-[#746A61]">
                  {selectedSource.brand} ·{" "}
                  {PRODUCT_TYPE_VI_LABELS[selectedSource.product_type] ?? selectedSource.product_type}
                </div>
                <h3 className="font-display text-base font-semibold text-[#1F1B18] leading-snug">
                  {selectedSource.product_name} — {selectedSource.shade_name}
                </h3>
                <div className="pt-1.5 border-t border-[#EFE9DF] flex items-center justify-between text-xs">
                  <span className="text-[#746A61]">
                    {selectedSource.finish
                      ? PRODUCT_FINISH_VI_LABELS[selectedSource.finish]
                      : TEXTURE_VI_LABELS[selectedSource.texture_type] ?? selectedSource.texture_type}
                  </span>
                  <span className="font-semibold text-[#1F1B18] tabular-nums">
                    {sourcePrice.priceRangeLabel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickTryOn(sourceAsMatched)}
                  className="w-full min-h-[38px] px-4 py-1.5 rounded-full border border-[#D7CEC0] bg-[#FAF7F2] hover:border-[#1F1B18] text-xs font-semibold text-[#1F1B18] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#A64B3E]" />
                  <span>Thử bản gốc</span>
                </button>
              </div>
            </div>
          </div>

          {/* Top 3 Affordable Dupe Twins */}
          <div className="lg:col-span-8 space-y-2">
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
                    className="bg-white border border-[#E6DFD3] rounded-2xl p-3 flex items-center gap-3 justify-between"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onInspectProduct(entry.product)}
                        aria-label={`Xem chi tiết ${entry.product.brand} ${entry.product.shade}`}
                        className="w-12 h-12 rounded-xl overflow-hidden grid grid-cols-2 ring-1 ring-black/10 shrink-0 cursor-pointer"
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
                        <div className="flex items-center gap-1.5 text-[11px] truncate">
                          <span className="font-semibold text-[#A64B3E]">
                            ~{entry.similarityPct}% giống
                          </span>
                          {entry.estimatedSavingsK > 0 && (
                            <>
                              <span className="text-[#C7BEB2]" aria-hidden="true">·</span>
                              <span className="font-semibold text-[#2E6B4E] truncate">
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
                          <div className="text-xs sm:text-sm font-semibold text-[#1F1B18] truncate">
                            {entry.product.brand} — {entry.product.shade}
                          </div>
                        </button>

                        <div className="text-[11px] text-[#746A61] truncate tabular-nums">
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
                          className="min-h-[34px] px-3 rounded-full bg-[#A64B3E] hover:bg-[#8D3D32] text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3 h-3 shrink-0" />
                          <span>So A↔B</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onQuickTryOn(entry.product)}
                          className="min-h-[34px] px-3 rounded-full bg-[#A64B3E] hover:bg-[#8D3D32] text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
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
                        className="w-8 h-8 rounded-full border border-[#E6DFD3] bg-white hover:border-[#1F1B18] flex items-center justify-center text-[#1F1B18]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>

                      <button
                        type="button"
                        onClick={() => onToggleSave(entry.product.id)}
                        aria-label={isSaved ? "Bỏ lưu" : "Lưu bản dupe"}
                        className="w-8 h-8 rounded-full hover:bg-[#F6EAE7] flex items-center justify-center cursor-pointer"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${
                            isSaved ? "fill-[#A64B3E] text-[#A64B3E]" : "text-[#746A61]"
                          }`}
                        />
                      </button>
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="bg-white border border-[#E6DFD3] rounded-2xl p-6 text-center text-xs text-[#746A61]">
                Chưa tìm thấy bản thay thế giá mềm trong cùng danh mục.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
