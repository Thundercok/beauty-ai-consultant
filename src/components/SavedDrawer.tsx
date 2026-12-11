import React, { useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  ExternalLink,
  Heart,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { catalogProductToBrowseItem } from "../lib/beauty/recommendationIntegrity";
import { canQuickTryOnProduct } from "../lib/beauty/quickTryOn";
import { buildVnShopLinks, estimateProductPriceVn } from "../lib/beauty/vnBeautyGuide";
import { SEASON_VI_LABELS } from "../lib/beauty/viLabels";
import type { LocalProfileSnapshot } from "../lib/beauty/localProfileStore";
import type { CatalogProduct, MatchedProduct } from "../lib/beauty/types";

interface SavedDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: LocalProfileSnapshot;
  products: CatalogProduct[];
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onQuickTryOn: (product: MatchedProduct) => void;
  onDeletePalette: (id: string) => void;
  onDeleteAnalysis: (id: string) => void;
  onClearAllData: () => void;
  onOpenExpertSettings: () => void;
}

type DrawerTab = "products" | "palettes" | "history";

export const SavedDrawer: React.FC<SavedDrawerProps> = ({
  open,
  onClose,
  profile,
  products,
  savedIds,
  onToggleSave,
  onQuickTryOn,
  onDeletePalette,
  onDeleteAnalysis,
  onClearAllData,
  onOpenExpertSettings,
}) => {
  const [tab, setTab] = useState<DrawerTab>("products");
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const savedProducts = useMemo(() => {
    return products
      .filter((p) => savedIds.has(p.id))
      .map((p) => catalogProductToBrowseItem(p));
  }, [products, savedIds]);

  if (!open) return null;

  return (
    <div
      data-testid="saved-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="Bộ sưu tập đã lưu và tùy chọn"
      className="fixed inset-0 z-50 bg-[#0D0D0D]/55 flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[440px] h-full bg-[#F5F4F0] border-l-2 border-[#0D0D0D] shadow-[-8px_0_0_#0D0D0D] flex flex-col animate-view-enter">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b-2 border-[#0D0D0D] flex items-center justify-between gap-3 shrink-0">
          <div>
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#E11D2E]">
              Tủ đồ cá nhân
            </div>
            <h2 className="font-display text-lg font-bold text-[#0D0D0D]">
              Đã lưu trên thiết bị
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng tủ đồ đã lưu"
            className="w-9 h-9 border-2 border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white zine-shadow-sm zine-press flex items-center justify-center text-[#0D0D0D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 3-tab Switcher */}
        <div className="px-5 pt-4 pb-2 shrink-0">
          <div className="grid grid-cols-3 border-2 border-[#0D0D0D] divide-x-2 divide-[#0D0D0D] bg-white zine-shadow-sm">
            {(
              [
                { id: "products", label: `Mỹ phẩm (${savedProducts.length})` },
                { id: "palettes", label: `Bảng màu (${profile.palettes.length})` },
                { id: "history", label: `Lịch sử (${profile.analyses.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[36px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                  tab === item.id
                    ? "bg-[#0D0D0D] text-white font-bold"
                    : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-semibold"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3">
          {tab === "products" &&
            (savedProducts.length > 0 ? (
              savedProducts.map((item) => {
                const price = estimateProductPriceVn(item.brand, item.productType, item.name);
                const links = buildVnShopLinks(item.brand, item.name, item.shade);
                return (
                  <div
                    key={item.id}
                    className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-3.5 flex items-center gap-3"
                  >
                    <span
                      className="w-11 h-11 border-2 border-[#0D0D0D] shrink-0"
                      style={{ backgroundColor: item.hex }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[10px] uppercase text-[#52524E] truncate">
                        {item.brand}
                      </div>
                      <div className="text-xs font-bold text-[#0D0D0D] truncate">
                        {item.name} — {item.shade}
                      </div>
                      <div className="text-[11px] font-semibold text-[#52524E] tabular-nums">
                        {price.priceRangeLabel}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canQuickTryOnProduct(item.productType) && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onQuickTryOn(item);
                          }}
                          aria-label={`Thử nhanh ${item.shade}`}
                          className="min-h-[32px] px-2.5 border-2 border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#E11D2E] text-white text-[11px] font-bold shadow-[2px_2px_0_#E11D2E] inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Thử</span>
                        </button>
                      )}
                      <a
                        href={links.shopeeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Mua ${item.name} trên Shopee`}
                        className="w-8 h-8 border-2 border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] flex items-center justify-center text-[#0D0D0D]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onToggleSave(item.id)}
                        aria-label="Bỏ lưu sản phẩm"
                        className="w-8 h-8 border-2 border-[#0D0D0D] bg-[#FFF1F2] hover:bg-[#E11D2E] hover:text-white flex items-center justify-center text-[#E11D2E] transition-colors cursor-pointer"
                      >
                        <Heart className="w-3.5 h-3.5 fill-current" />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-8 text-center space-y-2">
                <Heart className="w-6 h-6 text-[#0D0D0D] mx-auto" />
                <div className="font-display text-base font-bold text-[#0D0D0D]">
                  Chưa có sản phẩm đã lưu
                </div>
                <p className="text-xs text-[#52524E] leading-relaxed">
                  Chạm biểu tượng trái tim trên bất kỳ thỏi son, phấn má hay bản dupe nào để lưu lại so sánh.
                </p>
              </div>
            ))}

          {tab === "palettes" &&
            (profile.palettes.length > 0 ? (
              profile.palettes.map((pal) => (
                <div
                  key={pal.id}
                  className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0D0D0D] truncate">{pal.name}</div>
                      {pal.note && (
                        <div className="text-[11px] text-[#52524E] truncate">{pal.note}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeletePalette(pal.id)}
                      aria-label="Xóa bảng màu"
                      className="p-1 text-[#52524E] hover:text-[#E11D2E] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 h-9 border-2 border-[#0D0D0D] divide-x-2 divide-[#0D0D0D]">
                    <div style={{ backgroundColor: pal.lipHex }} title="Son môi" />
                    <div style={{ backgroundColor: pal.blushHex }} title="Má hồng" />
                    <div style={{ backgroundColor: pal.eyeshadowHex }} title="Phấn mắt" />
                  </div>
                </div>
              ))
            ) : (
              <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-8 text-center space-y-2">
                <Bookmark className="w-6 h-6 text-[#0D0D0D] mx-auto" />
                <div className="font-display text-base font-bold text-[#0D0D0D]">
                  Chưa có bảng màu đã lưu
                </div>
                <p className="text-xs text-[#52524E]">
                  Bạn có thể lưu bảng màu yêu thích ngay trong bước Kết quả.
                </p>
              </div>
            ))}

          {tab === "history" &&
            (profile.analyses.length > 0 ? (
              profile.analyses.slice(0, 10).map((entry) => (
                <div
                  key={entry.id}
                  className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-9 h-9 border-2 border-[#0D0D0D] shrink-0"
                      style={{ backgroundColor: entry.skinHex }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0D0D0D] truncate">
                        {SEASON_VI_LABELS[entry.season]?.title ?? entry.season}
                      </div>
                      <div className="font-mono text-[10px] text-[#52524E] truncate">
                        {entry.sourceLabel} /{" "}
                        {new Date(entry.createdAt).toLocaleDateString("vi-VN")}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteAnalysis(entry.id)}
                    aria-label="Xóa lịch sử phân tích"
                    className="p-1.5 text-[#52524E] hover:text-[#E11D2E] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <div className="bg-white border-2 border-[#0D0D0D] zine-shadow-sm p-8 text-center text-xs text-[#52524E]">
                Lịch sử phân tích tông da của bạn sẽ được lưu riêng tư ngay tại đây.
              </div>
            ))}
        </div>

        {/* Footer: Hidden Expert Settings Entry + Local Privacy Clear */}
        <div className="px-5 py-4 bg-white border-t-2 border-[#0D0D0D] space-y-2.5 shrink-0 pb-safe">
          <button
            type="button"
            data-testid="open-expert-settings-from-drawer"
            onClick={() => {
              onClose();
              onOpenExpertSettings();
            }}
            className="w-full min-h-[40px] px-4 py-2 border-2 border-[#0D0D0D] bg-[#F5F4F0] hover:bg-[#0D0D0D] hover:text-white text-xs font-bold text-[#0D0D0D] zine-shadow-md zine-press inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#E11D2E]" />
            <span>Cài đặt chuyên gia</span>
          </button>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[#52524E]">
            <span>Ảnh của bạn không bao giờ tải lên máy chủ.</span>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="font-bold text-[#52524E] hover:text-[#E11D2E] whitespace-nowrap cursor-pointer"
              >
                Xóa dữ liệu
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmClear(false);
                }}
                className="font-bold text-[#E11D2E] underline whitespace-nowrap cursor-pointer"
              >
                Xác nhận xóa hết?
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
