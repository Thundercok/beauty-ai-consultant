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

  // Reset transient bare-face state when switching products or closing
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
    return {
      lipEnabled: isLip && !isBareActive,
      lipHex: isLip ? product.hex : report.lipMetrics.lipBaseHex,
      lipTexture: product.texture,
      lipThickness: activeIntensity.lipThickness,
      blushEnabled: isBlush && !isBareActive,
      blushHex: isBlush ? product.hex : report.blendedTargets.blush,
      blushIntensity: activeIntensity.blushIntensity,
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
      className="fixed inset-0 z-50 flex items-end sm:items-center sm:justify-end bg-black/50 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[420px] sm:h-full bg-white rounded-t-3xl sm:rounded-none shadow-2xl border-t sm:border-t-0 sm:border-l border-[#E5E5E5] flex flex-col max-h-[92vh] sm:max-h-none overflow-hidden"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#D4D4D4]" />
        </div>

        {/* Clean compact header */}
        <div className="px-4 py-3 border-b border-[#EFEFEF] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] text-[#737373] truncate">
              Thử nhanh · {product.brand} · {priceInfo.priceRangeLabel}
            </div>
            <h2
              id="quick-tryon-title"
              className="text-sm font-bold text-[#111111] truncate"
            >
              {product.name} — {product.shade}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ thử nhanh"
            className="min-h-[40px] min-w-[40px] rounded-full hover:bg-[#F5F5F5] text-[#525252] hover:text-[#111111] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable lightweight body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {report && virtualMakeup ? (
            <div
              className="relative aspect-[4/4] sm:aspect-[4/5] w-full max-w-[340px] mx-auto bg-[#111111] rounded-2xl overflow-hidden select-none border border-[#E5E5E5]"
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                setHoldingBare(true);
              }}
              onPointerUp={() => setHoldingBare(false)}
              onPointerLeave={() => setHoldingBare(false)}
              onPointerCancel={() => setHoldingBare(false)}
            >
              {/* Minimal floating controls: Bare compare + Zoom */}
              <div className="absolute top-2.5 inset-x-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
                <button
                  type="button"
                  data-testid="quick-tryon-bare-btn"
                  aria-pressed={isBareActive}
                  onClick={() => setShowBare((v) => !v)}
                  className={`pointer-events-auto min-h-[34px] px-3 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isBareActive
                      ? "bg-white text-[#111111] shadow-xs"
                      : "bg-black/65 text-white hover:bg-black/80"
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
                    className="pointer-events-auto min-h-[34px] min-w-[34px] rounded-full bg-black/65 hover:bg-black/80 text-white backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer"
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
                containerClassName="h-full w-full bg-[#111111]"
              />

              {/* Subtle bottom shade caption */}
              <div className="absolute inset-x-0 bottom-0 pt-8 pb-2.5 px-3 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none flex items-center justify-between gap-2 text-[11px] text-white/90">
                <span className="truncate">
                  {isBareActive ? "Mặt mộc (chưa thoa)" : `${finishLabel} · Giữ ảnh để xem mặt mộc`}
                </span>
                <span
                  className="w-3.5 h-3.5 rounded-full ring-1 ring-white/70 shrink-0"
                  style={{ backgroundColor: renderedSwatchHex }}
                  aria-hidden="true"
                />
              </div>
            </div>
          ) : (
            /* Guest zero-friction swatch + 1-tap demo portrait strip */
            <div className="space-y-3">
              <div className="rounded-2xl overflow-hidden border border-[#E5E5E5]">
                <div
                  className="h-24 w-full"
                  style={{ backgroundColor: product.hex }}
                />
                <div className="px-3.5 py-2.5 bg-[#FAFAFA] flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#111111] truncate">{finishLabel}</span>
                  <span className="text-[#666666] font-mono tabular-nums">{product.hex}</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#111111]">
                    Thử ngay lên gương mặt
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onPickCamera();
                    }}
                    className="text-xs font-semibold text-[#DC2626] hover:text-[#B91C1C] inline-flex items-center gap-1 cursor-pointer"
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
                        className="group text-left rounded-xl overflow-hidden border border-[#E5E5E5] hover:border-[#111111] transition-colors bg-white cursor-pointer"
                      >
                        <div className="aspect-square bg-[#F5F5F5] overflow-hidden">
                          <img
                            src={preset.url}
                            alt={`Thử trên ${preset.label}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover object-[50%_22%] group-hover:scale-[1.03] transition-transform"
                          />
                        </div>
                        <div className="px-2 py-1.5 text-[11px] font-medium text-[#111111] truncate">
                          {preset.label}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3 Gentle Intensity Presets */}
          {report && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#111111]">Độ đậm khi thoa</span>
                {traits.badges.length > 0 && (
                  <span className="text-[11px] font-medium text-[#DC2626] truncate">
                    {traits.badges[0]}
                  </span>
                )}
              </div>
              <div
                role="group"
                aria-label="Chọn độ đậm khi thử sản phẩm"
                className="grid grid-cols-3 gap-1 p-1 bg-[#F3F3F3] rounded-xl"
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
                      className={`min-h-[38px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-white text-[#111111] font-semibold shadow-2xs"
                          : "text-[#666666] hover:text-[#111111]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1-Tap Nearby Shades Strip */}
          {nearbyShades.length > 1 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#111111]">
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
                        className={`w-10 h-10 rounded-full transition-transform ${
                          isCurrent
                            ? "ring-2 ring-[#111111] ring-offset-2 scale-105"
                            : "ring-1 ring-black/15 group-hover:scale-105"
                        }`}
                        style={{ backgroundColor: item.renderedHex ?? item.hex }}
                      />
                      <span
                        className={`text-[10px] leading-tight text-center line-clamp-2 w-full ${
                          isCurrent ? "font-semibold text-[#111111]" : "text-[#666666]"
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

        {/* Sticky Bottom Action Strip (Thumb-friendly >=44px) */}
        <div className="px-4 py-3 border-t border-[#EFEFEF] bg-white flex items-center gap-2 shrink-0 pb-safe">
          <button
            type="button"
            onClick={() => onToggleSave(product.id)}
            aria-label={isSaved ? "Bỏ lưu sản phẩm" : "Lưu sản phẩm"}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              isSaved
                ? "bg-rose-50 border-rose-200 text-rose-700"
                : "bg-white border-[#D4D4D4] text-[#111111] hover:border-[#111111]"
            }`}
          >
            <Heart className={`w-4 h-4 ${isSaved ? "fill-rose-600 text-rose-600" : ""}`} />
            <span>{isSaved ? "Đã lưu" : "Lưu"}</span>
          </button>

          {isLip && report && (
            <button
              type="button"
              data-testid="quick-tryon-open-studio-btn"
              onClick={() => {
                onClose();
                onOpenFullStudio(product);
              }}
              className="min-h-[44px] px-3.5 rounded-xl border border-[#D4D4D4] bg-white hover:border-[#111111] text-[#111111] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Columns2 className="w-4 h-4" />
              <span>So 2 màu</span>
            </button>
          )}

          <a
            href={shopLinks.shopeeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#111111] hover:bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span>Tìm Shopee</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};
