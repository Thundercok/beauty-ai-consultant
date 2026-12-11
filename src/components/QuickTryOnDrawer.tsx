import React, { useEffect, useMemo, useState } from "react";
import {
  Camera,
  Columns2,
  ExternalLink,
  Eye,
  Heart,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { hexToRgb, rgbToHex } from "../lib/beauty/bradfordCat";
import { kubelkaMunkLipBlend } from "../lib/beauty/kubelkaMunk";
import {
  QUICK_TRYON_INTENSITIES,
  pickNearbyQuickShades,
  type QuickTryOnIntensityId,
} from "../lib/beauty/quickTryOn";
import {
  buildVnShopLinks,
  estimateProductPriceVn,
  evaluateVnStudentTraits,
} from "../lib/beauty/vnBeautyGuide";
import { PRODUCT_FINISH_VI_LABELS, TEXTURE_VI_LABELS } from "../lib/beauty/viLabels";
import type { VirtualMakeupOptions } from "../lib/beauty/virtualMakeup";
import type { ConsultationReport, FaceLandmarksBox, MatchedProduct } from "../lib/beauty/types";
import type { DemoPortraitPreset } from "./PhotoPickerSheet";
import { PortraitCanvas } from "./PortraitCanvas";

interface QuickTryOnDrawerProps {
  product: MatchedProduct | null;
  allProducts: readonly MatchedProduct[];
  report: ConsultationReport | null;
  faceBox: FaceLandmarksBox;
  demoPresets: DemoPortraitPreset[];
  savedIds: Set<number>;
  onClose: () => void;
  onSelectProduct: (product: MatchedProduct) => void;
  onToggleSave: (id: number) => void;
  onOpenFullStudio: (product: MatchedProduct) => void;
  onPickCamera: () => void;
  onSelectDemo: (preset: DemoPortraitPreset) => void;
}

export const QuickTryOnDrawer: React.FC<QuickTryOnDrawerProps> = ({
  product,
  allProducts,
  report,
  faceBox,
  demoPresets,
  savedIds,
  onClose,
  onSelectProduct,
  onToggleSave,
  onOpenFullStudio,
  onPickCamera,
  onSelectDemo,
}) => {
  const [intensityId, setIntensityId] = useState<QuickTryOnIntensityId>("natural");
  const [holdingBare, setHoldingBare] = useState(false);
  const [showBare, setShowBare] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setShowBare(false);
    setHoldingBare(false);
    if (product) {
      setZoomed(product.productType === "lipstick");
    }
  }, [product?.id, product?.productType]);

  useEffect(() => {
    if (!product) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [product, onClose]);

  const activeIntensity =
    QUICK_TRYON_INTENSITIES.find((p) => p.id === intensityId) ?? QUICK_TRYON_INTENSITIES[1];

  const nearbyShades = useMemo(() => {
    if (!product) return [];
    return pickNearbyQuickShades(product, allProducts, 7);
  }, [product, allProducts]);

  const renderedSwatchHex = useMemo(() => {
    if (!product) return "#C85A53";
    if (product.productType !== "lipstick" || !report) {
      return product.renderedHex ?? product.hex;
    }
    const blended = kubelkaMunkLipBlend(
      hexToRgb(report.lipMetrics.lipBaseHex),
      hexToRgb(product.hex),
      {
        textureType: product.texture,
        thickness: activeIntensity.lipThickness,
      }
    );
    return rgbToHex(blended);
  }, [product, report, activeIntensity.lipThickness]);

  const isBareActive = showBare || holdingBare;

  const virtualMakeup: VirtualMakeupOptions | undefined = useMemo(() => {
    if (!product || !report) return undefined;
    const isLip = product.productType === "lipstick";
    const isBlush = product.productType === "blush";
    const isEyeshadow = product.productType === "eyeshadow";
    return {
      lipEnabled: isLip && !isBareActive,
      lipHex: isLip ? product.hex : report.lipMetrics.lipBaseHex,
      lipTexture: product.texture,
      lipThickness: activeIntensity.lipThickness,
      blushEnabled: isBlush && !isBareActive,
      blushHex: isBlush ? product.hex : report.blendedTargets.blush,
      blushIntensity: activeIntensity.blushIntensity,
      eyeshadowEnabled: isEyeshadow && !isBareActive,
      eyeshadowHex: isEyeshadow ? product.hex : report.blendedTargets.eyeshadow,
      eyeshadowIntensity: activeIntensity.eyeshadowIntensity,
      faceShape: report.faceShape.primary,
    };
  }, [product, report, isBareActive, activeIntensity]);

  if (!product) return null;

  const isLip = product.productType === "lipstick";
  const isSaved = savedIds.has(product.id);
  const priceInfo = estimateProductPriceVn(product.brand, product.productType, product.name);
  const finishLabel = product.finish
    ? PRODUCT_FINISH_VI_LABELS[product.finish]
    : TEXTURE_VI_LABELS[product.texture] ?? product.texture;
  const shopLinks = buildVnShopLinks(product.brand, product.name, product.shade);
  const traits = evaluateVnStudentTraits({
    productType: product.productType,
    texture: product.texture,
    hex: product.hex,
    renderedHex: renderedSwatchHex,
    deltaE: typeof product.deltaE === "number" ? product.deltaE : undefined,
  });

  return (
    <div
      data-testid="quick-tryon-drawer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-tryon-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center sm:justify-end bg-[#0D0D0D]/60"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[420px] sm:h-full bg-[#F5F4F0] border-t-2 sm:border-t-0 sm:border-l-2 border-[#0D0D0D] sm:shadow-[-8px_0_0_#0D0D0D] flex flex-col max-h-[92vh] sm:max-h-none overflow-hidden animate-view-enter"
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-white border-b-2 border-[#0D0D0D] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase text-[#52524E] truncate">
              Thử nhanh / {product.brand} / {priceInfo.priceRangeLabel}
            </div>
            <h2
              id="quick-tryon-title"
              className="font-display text-base font-bold text-[#0D0D0D] truncate"
            >
              {product.name} — {product.shade}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ thử nhanh"
            className="w-9 h-9 border-2 border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] zine-shadow-sm zine-press flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {report && virtualMakeup ? (
            <div
              className="relative aspect-[4/4] sm:aspect-[4/5] w-full max-w-[340px] mx-auto bg-[#0D0D0D] overflow-hidden select-none border-2 border-[#0D0D0D] zine-shadow"
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                setHoldingBare(true);
              }}
              onPointerUp={() => setHoldingBare(false)}
              onPointerLeave={() => setHoldingBare(false)}
              onPointerCancel={() => setHoldingBare(false)}
            >
              <div className="absolute top-2.5 inset-x-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
                <button
                  type="button"
                  data-testid="quick-tryon-bare-btn"
                  aria-pressed={isBareActive}
                  onClick={() => setShowBare((v) => !v)}
                  className={`pointer-events-auto min-h-[34px] px-3 py-1 border-2 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isBareActive
                      ? "bg-white text-[#0D0D0D] border-[#0D0D0D] shadow-[2px_2px_0_#E11D2E]"
                      : "bg-[#0D0D0D]/85 text-white border-white/80 hover:bg-[#0D0D0D]"
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isBareActive ? "Đang xem mặt mộc" : "So mặt mộc"}</span>
                </button>

                {isLip && (
                  <button
                    type="button"
                    aria-label={zoomed ? "Xem toàn mặt" : "Phóng cận vùng môi"}
                    aria-pressed={zoomed}
                    onClick={() => setZoomed((v) => !v)}
                    className="pointer-events-auto min-h-[34px] min-w-[34px] border-2 border-white/80 bg-[#0D0D0D]/85 hover:bg-[#E11D2E] text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                  </button>
                )}
              </div>

              <PortraitCanvas
                report={report}
                mode="corrected"
                showOverlay={false}
                box={faceBox}
                virtualMakeup={virtualMakeup}
                zoomToLips={isLip && zoomed}
                fit="cover"
                containerClassName="h-full w-full bg-[#0D0D0D]"
              />

              <div className="absolute inset-x-0 bottom-0 pt-8 pb-2.5 px-3 bg-gradient-to-t from-[#0D0D0D]/88 via-[#0D0D0D]/40 to-transparent pointer-events-none flex items-center justify-between gap-2 text-[11px] text-white">
                <span className="font-mono truncate">
                  {isBareActive ? "Mặt mộc (chưa thoa)" : `${finishLabel} · Giữ ảnh để xem mặt mộc`}
                </span>
                <span
                  className="w-3.5 h-3.5 border border-white shrink-0"
                  style={{ backgroundColor: renderedSwatchHex }}
                  aria-hidden="true"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="border-2 border-[#0D0D0D] zine-shadow-md bg-white overflow-hidden">
                <div className="h-24 w-full border-b-2 border-[#0D0D0D]" style={{ backgroundColor: product.hex }} />
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#0D0D0D] truncate">{finishLabel}</span>
                  <span className="font-mono text-[11px] text-[#52524E]">
                    {product.undertone || "Tự nhiên"}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0D0D0D]">
                    Chọn mặt mẫu hoặc selfie để thử ngay
                  </span>
                  <button
                    type="button"
                    onClick={onPickCamera}
                    className="text-xs font-bold text-[#E11D2E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Chụp selfie</span>
                  </button>
                </div>

                {demoPresets.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {demoPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`quick-tryon-demo-${preset.id}`}
                        onClick={() => onSelectDemo(preset)}
                        className="group text-left border-2 border-[#0D0D0D] zine-shadow-sm hover:-translate-y-0.5 transition-transform bg-white cursor-pointer"
                      >
                        <div className="aspect-square bg-[#ECEAE4] overflow-hidden border-b-2 border-[#0D0D0D]">
                          <img
                            src={preset.url}
                            alt={`Thử trên ${preset.label}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover object-[50%_22%] group-hover:scale-[1.03] transition-transform"
                          />
                        </div>
                        <div className="px-2 py-1.5 text-[11px] font-bold text-[#0D0D0D] truncate">
                          {preset.label}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {report && (
            <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                  Độ đậm khi thoa
                </span>
                {traits.badges.length > 0 && (
                  <span className="text-[11px] font-bold text-[#E11D2E] truncate">
                    {traits.badges[0]}
                  </span>
                )}
              </div>
              <div
                role="group"
                aria-label="Chọn độ đậm khi thử sản phẩm"
                className="grid grid-cols-3 border-2 border-[#0D0D0D] divide-x-2 divide-[#0D0D0D] bg-white"
              >
                {QUICK_TRYON_INTENSITIES.map((preset) => {
                  const active = !isBareActive && intensityId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`quick-intensity-${preset.id}`}
                      aria-pressed={active}
                      onClick={() => {
                        setIntensityId(preset.id);
                        setShowBare(false);
                      }}
                      className={`min-h-[38px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] text-white font-bold"
                          : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-semibold"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {nearbyShades.length > 1 && (
            <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-3.5 space-y-2">
              <div className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#0D0D0D]">
                Lướt nhanh các màu tương tự
              </div>
              <div className="flex items-start gap-2.5 overflow-x-auto no-scrollbar py-1 -mx-1 px-1">
                {nearbyShades.map((item) => {
                  const isCurrent = item.id === product.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`quick-shade-${item.id}`}
                      aria-pressed={isCurrent}
                      onClick={() => onSelectProduct(item)}
                      className="flex flex-col items-center gap-1 w-[58px] shrink-0 cursor-pointer group focus:outline-none"
                    >
                      <span
                        className={`w-10 h-10 border-2 transition-transform ${
                          isCurrent
                            ? "border-[#E11D2E] shadow-[3px_3px_0_#E11D2E] -translate-y-0.5"
                            : "border-[#0D0D0D] group-hover:-translate-y-0.5"
                        }`}
                        style={{ backgroundColor: item.renderedHex ?? item.hex }}
                      />
                      <span
                        className={`text-[10px] leading-tight text-center line-clamp-2 w-full ${
                          isCurrent ? "font-bold text-[#0D0D0D]" : "text-[#52524E]"
                        }`}
                      >
                        {item.shade}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Bottom Action Strip */}
        <div className="px-4 py-3 border-t-2 border-[#0D0D0D] bg-white flex items-center gap-2 shrink-0 pb-safe">
          <button
            type="button"
            onClick={() => onToggleSave(product.id)}
            aria-label={isSaved ? "Bỏ lưu sản phẩm" : "Lưu sản phẩm"}
            className={`min-h-[42px] px-3 border-2 text-xs font-bold zine-shadow-sm zine-press inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              isSaved
                ? "bg-[#FFF1F2] border-[#E11D2E] text-[#E11D2E]"
                : "bg-white border-[#0D0D0D] text-[#0D0D0D] hover:bg-[#ECEAE4]"
            }`}
          >
            <Heart className={`w-4 h-4 ${isSaved ? "fill-[#E11D2E] text-[#E11D2E]" : ""}`} />
            <span>{isSaved ? "Đã lưu" : "Lưu"}</span>
          </button>

          {report && (
            <button
              type="button"
              data-testid="quick-tryon-open-studio-btn"
              onClick={() => {
                onClose();
                onOpenFullStudio(product);
              }}
              className="min-h-[42px] px-3 border-2 border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-[#0D0D0D] text-xs font-bold zine-shadow-sm zine-press inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Columns2 className="w-4 h-4" />
              <span>Thử trọn mặt</span>
            </button>
          )}

          <a
            href={shopLinks.shopeeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-h-[42px] px-4 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-xs font-bold zine-shadow-red zine-press inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span>Tìm Shopee</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};
