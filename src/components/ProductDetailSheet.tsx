import React, { useEffect, useState } from "react";
import { ArrowLeftRight, Check, ChevronDown, Copy, ExternalLink, Heart, Sparkles, X } from "lucide-react";
import { describeColorSimilarity } from "../lib/beauty/productMatcher";
import { canQuickTryOnProduct } from "../lib/beauty/quickTryOn";
import {
  buildRecommendationTransparency,
  evaluateProductCompatibility,
  getProductDataProvenance,
} from "../lib/beauty/recommendationIntegrity";
import {
  buildVnShopLinks,
  estimateProductPriceVn,
  evaluateVnStudentTraits,
} from "../lib/beauty/vnBeautyGuide";
import {
  PRODUCT_FINISH_VI_LABELS,
  PRODUCT_TEXTURE_VI_LABELS,
  PRODUCT_TYPE_VI_LABELS,
  SEASON_VI_LABELS,
  TEXTURE_VI_LABELS,
  translateMatchTier,
} from "../lib/beauty/viLabels";
import type { MatchedProduct, SeasonClassification, SeasonName } from "../lib/beauty/types";

interface ProductDetailSheetProps {
  product: MatchedProduct | null;
  skinHex?: string | null;
  lipBaseHex?: string | null;
  userSeason?: SeasonName | null;
  userUndertone?: SeasonClassification["undertone"] | null;
  hasPortraitProfile?: boolean;
  verdictLabel?: string;
  isSaved: boolean;
  onClose: () => void;
  onToggleSave: (id: number) => void;
  onTryLipstick: (product: MatchedProduct) => void;
  onQuickTryOn?: (product: MatchedProduct) => void;
  onFindDupe?: (product: MatchedProduct) => void;
  onRequestAnalysis?: () => void;
}

export const ProductDetailSheet: React.FC<ProductDetailSheetProps> = ({
  product,
  skinHex,
  lipBaseHex,
  userSeason,
  userUndertone = null,
  hasPortraitProfile = false,
  verdictLabel,
  isSaved,
  onClose,
  onToggleSave,
  onTryLipstick,
  onQuickTryOn,
  onFindDupe,
  onRequestAnalysis,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [product]);

  useEffect(() => {
    if (!product) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [product, onClose]);

  if (!product) return null;

  const isAnalyzed = Boolean(hasPortraitProfile && skinHex && lipBaseHex && userSeason);
  const hasVerifiedMatchScore = Boolean(
    isAnalyzed &&
      product.isPersonalized !== false &&
      typeof product.deltaE === "number" &&
      Number.isFinite(product.deltaE)
  );
  const isLip = product.productType === "lipstick";
  const canTry = canQuickTryOnProduct(product.productType);
  const colorSimilarity = hasVerifiedMatchScore ? describeColorSimilarity(product.deltaE) : null;
  const compatibility = evaluateProductCompatibility(
    product,
    isAnalyzed ? userSeason ?? null : null,
    isAnalyzed ? userUndertone : null
  );
  const provenance = getProductDataProvenance(product);
  const transparency = buildRecommendationTransparency({
    product,
    userSeason: isAnalyzed ? userSeason ?? null : null,
    userUndertone: isAnalyzed ? userUndertone : null,
  });
  const typeLabel = PRODUCT_TYPE_VI_LABELS[product.productType] ?? product.productType;
  const textureLabel = TEXTURE_VI_LABELS[product.texture] ?? product.texture;
  const canonicalTextureLabel = product.textureCategory
    ? PRODUCT_TEXTURE_VI_LABELS[product.textureCategory]
    : null;
  const finishLabel = product.finish ? PRODUCT_FINISH_VI_LABELS[product.finish] : null;
  const seasonShort = verdictLabel ?? (userSeason ? SEASON_VI_LABELS[userSeason].title : null);
  const priceInfo = estimateProductPriceVn(product.brand, product.productType, product.name);
  const traits = evaluateVnStudentTraits({
    productType: product.productType,
    texture: product.texture,
    hex: product.hex,
    renderedHex: product.renderedHex,
    deltaE:
      hasVerifiedMatchScore && typeof product.deltaE === "number" ? product.deltaE : undefined,
  });
  const shopLinks = buildVnShopLinks(product.brand, product.name, product.shade);

  const handleCopy = async () => {
    const text = `${product.brand} ${product.name} ${product.shade}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Ignore clipboard failures in restricted iframes
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1F1B18]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-[#E6DFD3] max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Swatch Showcase */}
        <div className="relative">
          <div className="sm:hidden absolute top-2.5 inset-x-0 flex justify-center pointer-events-none z-10">
            <span className="w-10 h-1.5 rounded-full bg-white/75 shadow-xs" />
          </div>

          {isAnalyzed && isLip && product.renderedHex && lipBaseHex ? (
            <div className="grid grid-cols-3 h-28">
              <div className="relative" style={{ backgroundColor: lipBaseHex }}>
                <span className="absolute bottom-2 left-2.5 text-[10px] font-medium text-white bg-black/45 px-1.5 py-0.5 rounded-md">
                  Môi mộc
                </span>
              </div>
              <div className="relative" style={{ backgroundColor: product.hex }}>
                <span className="absolute bottom-2 left-2.5 text-[10px] font-medium text-white bg-black/45 px-1.5 py-0.5 rounded-md">
                  Màu thỏi
                </span>
              </div>
              <div className="relative" style={{ backgroundColor: product.renderedHex }}>
                <span className="absolute bottom-2 left-2.5 text-[10px] font-semibold text-white bg-black/60 px-1.5 py-0.5 rounded-md">
                  Lên môi bạn
                </span>
              </div>
            </div>
          ) : isAnalyzed && skinHex ? (
            <div className="grid grid-cols-2 h-28">
              <div className="relative" style={{ backgroundColor: skinHex }}>
                <span className="absolute bottom-2 left-2.5 text-[10px] font-medium text-white bg-black/45 px-1.5 py-0.5 rounded-md">
                  Sắc da bạn
                </span>
              </div>
              <div className="relative" style={{ backgroundColor: product.hex }}>
                <span className="absolute bottom-2 left-2.5 text-[10px] font-semibold text-white bg-black/55 px-1.5 py-0.5 rounded-md">
                  Màu sản phẩm
                </span>
              </div>
            </div>
          ) : (
            <div className="relative h-28" style={{ backgroundColor: product.hex }} />
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết sản phẩm"
            className="absolute top-3 right-3 min-h-[40px] min-w-[40px] rounded-full bg-[#1F1B18]/45 hover:bg-[#1F1B18]/65 text-white flex items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 pb-7 bg-white space-y-4">
          <div className="space-y-1">
            <div className="text-xs text-[#746A61]">
              {product.brand} · {typeLabel} · {textureLabel}
            </div>
            <h2
              id="product-sheet-title"
              className="font-display text-xl font-semibold text-[#1F1B18] leading-snug"
            >
              {product.name}
            </h2>
            <div className="text-sm text-[#4D453E]">{product.shade}</div>
            {(canonicalTextureLabel || finishLabel) && (
              <div
                data-testid="product-sheet-texture-finish"
                className="text-xs text-[#746A61] pt-0.5"
              >
                <span>Chất &amp; hiệu ứng: </span>
                <span className="font-medium text-[#1F1B18]">
                  {[canonicalTextureLabel, finishLabel].filter(Boolean).join(" · ")}
                </span>
              </div>
            )}
            {traits.badges.length > 0 && (
              <div className="text-xs font-semibold text-[#2E6B4E] pt-0.5">
                {traits.badges.join(" · ")}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 py-3 border-y border-[#EFE9DF] text-xs">
            <div>
              {colorSimilarity && colorSimilarity.deltaE !== null && seasonShort ? (
                <>
                  <div className="text-[#746A61]">Độ hợp với nhóm {seasonShort}</div>
                  <div className="text-sm font-semibold text-[#A64B3E] mt-0.5">
                    {translateMatchTier(colorSimilarity.tier)}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-[#746A61]">Tông màu sản phẩm</div>
                  <div className="text-sm font-semibold text-[#1F1B18] mt-0.5">
                    {product.undertone || "Tự nhiên"}
                  </div>
                </>
              )}
            </div>
            <div className="text-right">
              <div className="text-[#746A61]">Giá tham khảo VN</div>
              <div className="text-sm font-semibold text-[#1F1B18] tabular-nums mt-0.5">
                {priceInfo.priceRangeLabel}
              </div>
            </div>
          </div>

          {isAnalyzed && (
            <div className="grid grid-cols-2 gap-2.5 text-[11px] bg-[#FAF7F2] border border-[#E6DFD3] rounded-xl px-3.5 py-2.5">
              <div>
                <div className="text-[#746A61]">Hướng tông</div>
                <div className="font-semibold text-[#1F1B18] mt-0.5">
                  {compatibility.undertoneLabelVi}
                </div>
              </div>
              <div>
                <div className="text-[#746A61]">Nhóm mùa</div>
                <div className="font-semibold text-[#1F1B18] mt-0.5">
                  {compatibility.seasonLabelVi}
                </div>
              </div>
            </div>
          )}

          {/* Optional Collapsible Transparency & Technical Detail */}
          <details
            data-testid="product-transparency-details"
            className="border border-[#E6DFD3] rounded-xl bg-[#FAF7F2] px-3.5 py-2.5 group"
          >
            <summary className="list-none flex items-center justify-between gap-2 text-[11px] font-semibold text-[#4D453E] cursor-pointer select-none">
              <span>Thông tin nguồn màu &amp; độ gần sắc độ</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#746A61] transition-transform group-open:rotate-180 shrink-0" />
            </summary>
            <div className="pt-2 mt-2 border-t border-[#E6DFD3] space-y-2 text-[11px] text-[#746A61] leading-relaxed">
              <p>{transparency.whyRecommendedVi}</p>
              {colorSimilarity?.deltaELabel && (
                <p className="font-mono text-[#4D453E]">
                  Khoảng cách màu CIEDE2000: {colorSimilarity.deltaELabel}
                </p>
              )}
              <p>
                {provenance.colorSourceLabelVi}. {provenance.priceStatusLabelVi}.
              </p>
            </div>
          </details>

          <div className="space-y-2.5 pt-1">
            {canTry && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onQuickTryOn) {
                    onQuickTryOn(product);
                  } else if (isAnalyzed) {
                    onTryLipstick(product);
                  } else if (onRequestAnalysis) {
                    onRequestAnalysis();
                  } else {
                    onTryLipstick(product);
                  }
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-[#A64B3E] hover:bg-[#8D3D32] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Thử màu này ngay lên mặt</span>
              </button>
            )}

            {canTry && onFindDupe && (
              <button
                type="button"
                data-testid="detail-find-dupe-btn"
                onClick={() => {
                  onClose();
                  onFindDupe(product);
                }}
                className="w-full min-h-[42px] px-4 py-2 rounded-full border border-[#D7CEC0] bg-[#FAF7F2] hover:border-[#1F1B18] text-[#1F1B18] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#A64B3E]" />
                <span>Tìm bản Dupe giá mềm cho màu này</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <a
                href={shopLinks.shopeeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 rounded-full bg-[#1F1B18] hover:bg-[#3A332E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Tìm Shopee</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <a
                href={shopLinks.tiktokShopUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 rounded-full border border-[#D7CEC0] bg-white hover:border-[#1F1B18] text-[#1F1B18] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>TikTok Shop</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onToggleSave(product.id)}
                className={`min-h-[42px] px-3 py-2 rounded-full border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isSaved
                    ? "bg-[#F6EAE7] border-[#E3C0B8] text-[#A64B3E]"
                    : "bg-white border-[#E6DFD3] text-[#1F1B18] hover:border-[#1F1B18]"
                }`}
              >
                <Heart className={`w-4 h-4 ${isSaved ? "fill-[#A64B3E] text-[#A64B3E]" : ""}`} />
                <span>{isSaved ? "Đã lưu" : "Lưu lại"}</span>
              </button>

              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[42px] px-3 py-2 rounded-full border border-[#E6DFD3] bg-[#FAF7F2] hover:border-[#1F1B18] text-[#1F1B18] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-[#2E6B4E]" />
                    <span className="text-[#2E6B4E]">Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Chép tên màu</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
