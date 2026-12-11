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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0D0D0D]/60 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#F5F4F0] border-t-2 sm:border-2 border-[#0D0D0D] sm:zine-shadow-lg overflow-hidden max-h-[90vh] overflow-y-auto animate-view-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Swatch Showcase */}
        <div className="relative border-b-2 border-[#0D0D0D]">
          {isAnalyzed && isLip && product.renderedHex && lipBaseHex ? (
            <div className="grid grid-cols-3 h-28 divide-x-2 divide-[#0D0D0D]">
              <div className="relative" style={{ backgroundColor: lipBaseHex }}>
                <span className="absolute bottom-2 left-2 font-mono text-[10px] font-bold uppercase text-white bg-[#0D0D0D] px-1.5 py-0.5">
                  Môi mộc
                </span>
              </div>
              <div className="relative" style={{ backgroundColor: product.hex }}>
                <span className="absolute bottom-2 left-2 font-mono text-[10px] font-bold uppercase text-white bg-[#0D0D0D] px-1.5 py-0.5">
                  Màu thỏi
                </span>
              </div>
              <div className="relative" style={{ backgroundColor: product.renderedHex }}>
                <span className="absolute bottom-2 left-2 font-mono text-[10px] font-bold uppercase text-white bg-[#E11D2E] px-1.5 py-0.5">
                  Lên môi bạn
                </span>
              </div>
            </div>
          ) : isAnalyzed && skinHex ? (
            <div className="grid grid-cols-2 h-28 divide-x-2 divide-[#0D0D0D]">
              <div className="relative" style={{ backgroundColor: skinHex }}>
                <span className="absolute bottom-2 left-2 font-mono text-[10px] font-bold uppercase text-white bg-[#0D0D0D] px-1.5 py-0.5">
                  Sắc da bạn
                </span>
              </div>
              <div className="relative" style={{ backgroundColor: product.hex }}>
                <span className="absolute bottom-2 left-2 font-mono text-[10px] font-bold uppercase text-white bg-[#E11D2E] px-1.5 py-0.5">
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
            className="absolute top-3 right-3 w-9 h-9 border-2 border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] zine-shadow-sm zine-press flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 pb-7 bg-white space-y-4">
          <div className="space-y-1">
            <div className="font-mono text-[11px] uppercase text-[#52524E]">
              {product.brand} / {typeLabel} / {textureLabel}
            </div>
            <h2
              id="product-sheet-title"
              className="font-display text-xl font-bold text-[#0D0D0D] leading-snug"
            >
              {product.name}
            </h2>
            <div className="text-sm font-semibold text-[#3F3F3B]">{product.shade}</div>
            {(canonicalTextureLabel || finishLabel) && (
              <div
                data-testid="product-sheet-texture-finish"
                className="text-xs text-[#52524E] pt-0.5"
              >
                <span>Chất &amp; hiệu ứng: </span>
                <span className="font-bold text-[#0D0D0D]">
                  {[canonicalTextureLabel, finishLabel].filter(Boolean).join(" · ")}
                </span>
              </div>
            )}
            {traits.badges.length > 0 && (
              <div className="text-xs font-bold text-[#0D0D0D] pt-0.5">
                {traits.badges.join(" · ")}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 py-3 border-y-2 border-[#0D0D0D] text-xs">
            <div>
              {colorSimilarity && colorSimilarity.deltaE !== null && seasonShort ? (
                <>
                  <div className="font-mono text-[10px] uppercase text-[#52524E]">
                    Độ hợp nhóm {seasonShort}
                  </div>
                  <div className="text-sm font-bold text-[#E11D2E] mt-0.5">
                    {translateMatchTier(colorSimilarity.tier)}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-mono text-[10px] uppercase text-[#52524E]">
                    Tông màu sản phẩm
                  </div>
                  <div className="text-sm font-bold text-[#0D0D0D] mt-0.5">
                    {product.undertone || "Tự nhiên"}
                  </div>
                </>
              )}
            </div>
            <div className="text-right">
              <div className="font-mono text-[10px] uppercase text-[#52524E]">Giá tham khảo VN</div>
              <div className="text-sm font-bold text-[#0D0D0D] tabular-nums mt-0.5">
                {priceInfo.priceRangeLabel}
              </div>
            </div>
          </div>

          {isAnalyzed && (
            <div className="grid grid-cols-2 divide-x-2 divide-[#0D0D0D] text-[11px] bg-[#F5F4F0] border-2 border-[#0D0D0D] zine-shadow-sm">
              <div className="px-3.5 py-2.5">
                <div className="font-mono text-[10px] uppercase text-[#52524E]">Hướng tông</div>
                <div className="font-bold text-[#0D0D0D] mt-0.5">
                  {compatibility.undertoneLabelVi}
                </div>
              </div>
              <div className="px-3.5 py-2.5">
                <div className="font-mono text-[10px] uppercase text-[#52524E]">Nhóm mùa</div>
                <div className="font-bold text-[#0D0D0D] mt-0.5">
                  {compatibility.seasonLabelVi}
                </div>
              </div>
            </div>
          )}

          {/* Optional Collapsible Transparency & Technical Detail */}
          <details
            data-testid="product-transparency-details"
            className="border-2 border-[#0D0D0D] bg-[#F5F4F0] zine-shadow-sm px-3.5 py-2.5 group"
          >
            <summary className="list-none flex items-center justify-between gap-2 text-[11px] font-bold text-[#0D0D0D] cursor-pointer select-none">
              <span>Thông tin nguồn màu &amp; độ gần sắc độ</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#0D0D0D] transition-transform group-open:rotate-180 shrink-0" />
            </summary>
            <div className="pt-2 mt-2 border-t-2 border-[#0D0D0D] space-y-2 text-[11px] text-[#3F3F3B] leading-relaxed">
              <p>{transparency.whyRecommendedVi}</p>
              {colorSimilarity?.deltaELabel && (
                <p className="font-mono font-bold text-[#0D0D0D]">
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
                className="w-full min-h-[44px] px-4 py-2.5 border-2 border-[#0D0D0D] bg-[#E11D2E] hover:bg-[#BE1224] text-white text-sm font-bold zine-shadow-md zine-press inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
                className="w-full min-h-[42px] px-4 py-2 border-2 border-[#0D0D0D] bg-[#F5F4F0] hover:bg-[#ECEAE4] text-[#0D0D0D] text-xs font-bold zine-shadow-sm zine-press inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#E11D2E]" />
                <span>Tìm bản Dupe giá mềm cho màu này</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <a
                href={shopLinks.shopeeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-xs font-bold zine-shadow-red zine-press inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Tìm Shopee</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <a
                href={shopLinks.tiktokShopUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 border-2 border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-[#0D0D0D] text-xs font-bold zine-shadow-sm zine-press inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>TikTok Shop</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onToggleSave(product.id)}
                className={`min-h-[42px] px-3 py-2 border-2 text-xs font-bold zine-shadow-sm zine-press inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isSaved
                    ? "bg-[#FFF1F2] border-[#E11D2E] text-[#E11D2E]"
                    : "bg-white border-[#0D0D0D] text-[#0D0D0D] hover:bg-[#ECEAE4]"
                }`}
              >
                <Heart className={`w-4 h-4 ${isSaved ? "fill-[#E11D2E] text-[#E11D2E]" : ""}`} />
                <span>{isSaved ? "Đã lưu" : "Lưu lại"}</span>
              </button>

              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[42px] px-3 py-2 border-2 border-[#0D0D0D] bg-[#F5F4F0] hover:bg-[#ECEAE4] text-[#0D0D0D] text-xs font-bold zine-shadow-sm zine-press inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-[#0D0D0D]" />
                    <span>Đã sao chép</span>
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
