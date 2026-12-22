import React, { useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  Columns2,
  ExternalLink,
  Heart,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  auditOwnedMakeupProduct,
  summarizeMakeupBagAudits,
  type MakeupBagItemAudit,
} from "../lib/beauty/makeupBagAudit";
import { catalogProductToBrowseItem } from "../lib/beauty/recommendationIntegrity";
import { canQuickTryOnProduct } from "../lib/beauty/quickTryOn";
import { buildVnShopLinks, estimateProductPriceVn } from "../lib/beauty/vnBeautyGuide";
import { SEASON_VI_LABELS } from "../lib/beauty/viLabels";
import type { LocalProfileSnapshot } from "../lib/beauty/localProfileStore";
import type { CatalogProduct, ConsultationReport, MatchedProduct } from "../lib/beauty/types";

interface SavedDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: LocalProfileSnapshot;
  products: CatalogProduct[];
  savedIds: Set<number>;
  report?: ConsultationReport | null;
  bestLipstick?: MatchedProduct | null;
  onToggleSave: (id: number) => void;
  onQuickTryOn: (product: MatchedProduct) => void;
  onCompareOwnedVsBest?: (owned: MatchedProduct, best: MatchedProduct) => void;
  onRequestAnalysis?: () => void;
  onDeletePalette: (id: string) => void;
  onDeleteAnalysis: (id: string) => void;
  onClearAllData: () => void;
  onOpenExpertSettings: () => void;
}

type DrawerTab = "products" | "palettes" | "history";

const VERDICT_TEXT_CLASS: Record<MakeupBagItemAudit["verdict"], string> = {
  keep: "text-[#166534]",
  tweak: "text-[#92400E]",
  replace: "text-[#C81D2E]",
};

export const SavedDrawer: React.FC<SavedDrawerProps> = ({
  open,
  onClose,
  profile,
  products,
  savedIds,
  report = null,
  bestLipstick = null,
  onToggleSave,
  onQuickTryOn,
  onCompareOwnedVsBest,
  onRequestAnalysis,
  onDeletePalette,
  onDeleteAnalysis,
  onClearAllData,
  onOpenExpertSettings,
}) => {
  const [tab, setTab] = useState<DrawerTab>("products");
  const [confirmClear, setConfirmClear] = useState(false);
  const [bagSearchQuery, setBagSearchQuery] = useState("");

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setBagSearchQuery("");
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

  const quickAddMatches = useMemo(() => {
    const q = bagSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: MatchedProduct[] = [];
    for (const p of products) {
      if (savedIds.has(p.id)) continue;
      const type = p.product_type.trim().toLowerCase();
      if (type !== "lipstick" && type !== "blush" && type !== "eyeshadow") continue;
      const hay = `${p.brand} ${p.product_name} ${p.shade_name} ${p.texture_type}`.toLowerCase();
      if (hay.includes(q)) {
        results.push(catalogProductToBrowseItem(p));
        if (results.length >= 5) break;
      }
    }
    return results;
  }, [bagSearchQuery, products, savedIds]);

  const bagAuditMap = useMemo(() => {
    const map = new Map<number, MakeupBagItemAudit>();
    if (!report) return map;
    for (const item of savedProducts) {
      map.set(item.id, auditOwnedMakeupProduct(item, report));
    }
    return map;
  }, [report, savedProducts]);

  const bagSummary = useMemo(() => {
    if (!report || savedProducts.length === 0) return null;
    const audits = savedProducts
      .map((item) => bagAuditMap.get(item.id))
      .filter((a): a is MakeupBagItemAudit => Boolean(a));
    return summarizeMakeupBagAudits(audits);
  }, [report, savedProducts, bagAuditMap]);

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
      <div className="w-full max-w-[440px] h-full bg-[#F5F4F0] border-l border-[#0D0D0D] flex flex-col animate-view-enter">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#0D0D0D]/20 flex items-center justify-between gap-3 shrink-0">
          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#C81D2E]">
              Tủ đồ cá nhân
            </div>
            <h2 className="font-display text-lg font-bold text-[#0D0D0D]">
              Đã lưu &amp; Chấm hợp da
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng tủ đồ đã lưu"
            className="w-8 h-8 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white flex items-center justify-center text-[#0D0D0D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 3-tab Switcher */}
        <div className="px-5 pt-4 pb-2 shrink-0">
          <div className="grid grid-cols-3 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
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
                className={`min-h-[34px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                  tab === item.id
                    ? "bg-[#0D0D0D] text-white font-semibold"
                    : "bg-white text-[#52524E] hover:bg-[#ECEAE4] hover:text-[#0D0D0D] font-medium"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5">
          {tab === "products" && (
            <>
              {/* Quick-Add Owned Item Search */}
              <div className="bg-white border border-[#0D0D0D]/25 p-3 space-y-2">
                <label
                  htmlFor="bag-quick-add-input"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#52524E]"
                >
                  Thêm son, má hoặc phấn mắt đang có
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#52524E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="bag-quick-add-input"
                    data-testid="bag-quick-add-input"
                    type="text"
                    value={bagSearchQuery}
                    onChange={(e) => setBagSearchQuery(e.target.value)}
                    placeholder="Gõ tên hãng hoặc mã màu (vd: Romand, Dior, 3CE)..."
                    className="w-full min-h-[34px] pl-8 pr-7 py-1.5 border border-[#0D0D0D]/30 focus:border-[#0D0D0D] focus:outline-none bg-[#FAF9F6] text-xs text-[#0D0D0D] placeholder:text-[#767670]"
                  />
                  {bagSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setBagSearchQuery("")}
                      aria-label="Xóa từ khóa tìm kiếm tủ đồ"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#52524E] hover:text-[#0D0D0D] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {bagSearchQuery.trim().length > 0 && (
                  <div className="border-t border-[#0D0D0D]/15 pt-2 space-y-1.5">
                    {quickAddMatches.length > 0 ? (
                      quickAddMatches.map((cand) => (
                        <div
                          key={cand.id}
                          className="flex items-center justify-between gap-2 py-1"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-5 h-5 border border-[#0D0D0D]/30 shrink-0"
                              style={{ backgroundColor: cand.hex }}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#0D0D0D] truncate">
                                {cand.brand} · {cand.shade}
                              </div>
                              <div className="text-[10px] text-[#52524E] truncate">
                                {cand.name}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onToggleSave(cand.id);
                              setBagSearchQuery("");
                            }}
                            aria-label={`Thêm ${cand.brand} ${cand.shade} vào tủ đồ`}
                            className="min-h-[28px] px-2 border border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[11px] font-semibold text-[#0D0D0D] inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Thêm</span>
                          </button>
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-[#52524E] py-1">
                        Không tìm thấy sản phẩm khớp &ldquo;{bagSearchQuery.trim()}&rdquo; chưa lưu.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Calibrated Bag Audit Summary */}
              {bagSummary && (
                <div
                  data-testid="makeup-bag-audit-summary"
                  className="bg-white border border-[#0D0D0D] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#52524E]">
                      Đánh giá theo sắc da thật
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums">
                      <span className="text-[#166534]">{bagSummary.keepCount} giữ</span>
                      <span className="text-[#52524E]"> · </span>
                      <span className="text-[#92400E]">{bagSummary.tweakCount} mẹo</span>
                      <span className="text-[#52524E]"> · </span>
                      <span className="text-[#C81D2E]">{bagSummary.replaceCount} đổi</span>
                    </span>
                  </div>
                  <p className="text-xs font-medium text-[#0D0D0D] leading-snug">
                    {bagSummary.headlineVi}
                  </p>
                  {savedProducts.some((p) => p.productType.trim().toLowerCase() === "lipstick") && (
                    <p className="text-[10px] text-[#52524E]">
                      Ô màu tách đôi ở son: trái là màu thỏi · phải là màu khi lên sắc môi thật.
                    </p>
                  )}
                </div>
              )}

              {/* Prompt to scan photo if saved items exist but no portrait analyzed yet */}
              {!report && savedProducts.length > 0 && (
                <div className="bg-white border border-[#0D0D0D]/25 p-3 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-[#52524E] leading-snug">
                    Phân tích một tấm chân dung để chấm từng món trong tủ theo sắc da &amp; môi thật của bạn.
                  </p>
                  {onRequestAnalysis && (
                    <button
                      type="button"
                      onClick={onRequestAnalysis}
                      className="min-h-[30px] px-2.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      Chọn ảnh
                    </button>
                  )}
                </div>
              )}

              {savedProducts.length > 0 ? (
                savedProducts.map((item) => {
                  const price = estimateProductPriceVn(item.brand, item.productType, item.name);
                  const links = buildVnShopLinks(item.brand, item.name, item.shade);
                  const audit = bagAuditMap.get(item.id) ?? null;
                  const isLipstick = item.productType.trim().toLowerCase() === "lipstick";
                  const canCompareWithBest =
                    Boolean(report) &&
                    isLipstick &&
                    Boolean(bestLipstick) &&
                    bestLipstick!.id !== item.id &&
                    Boolean(onCompareOwnedVsBest);

                  return (
                    <div
                      key={item.id}
                      data-testid={`saved-bag-item-${item.id}`}
                      className="bg-white border border-[#0D0D0D]/25 p-3 space-y-2.5"
                    >
                      <div className="flex items-start gap-3">
                        {audit && isLipstick ? (
                          <div
                            className="w-10 h-10 border border-[#0D0D0D]/30 shrink-0 grid grid-cols-2 overflow-hidden"
                            title={`Màu thỏi: ${item.hex} · Lên môi bạn: ${audit.renderedHex}`}
                          >
                            <span style={{ backgroundColor: item.hex }} />
                            <span style={{ backgroundColor: audit.renderedHex }} />
                          </div>
                        ) : (
                          <span
                            className="w-10 h-10 border border-[#0D0D0D]/30 shrink-0"
                            style={{ backgroundColor: item.hex }}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] uppercase text-[#52524E] truncate">
                              {item.brand}
                            </span>
                            {audit && (
                              <span
                                className={`font-mono text-[10px] font-semibold uppercase tracking-[0.06em] shrink-0 ${VERDICT_TEXT_CLASS[audit.verdict]}`}
                              >
                                {audit.labelVi}
                                {audit.score !== null ? ` · ${audit.score}/100` : ""}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-[#0D0D0D] truncate">
                            {item.name} — {item.shade}
                          </div>
                          <div className="text-[11px] text-[#52524E] tabular-nums">
                            {price.priceRangeLabel}
                          </div>
                        </div>
                      </div>

                      {audit && (
                        <p className="text-[11px] text-[#3F3F3C] leading-relaxed border-t border-[#0D0D0D]/10 pt-2">
                          {audit.reasonVi}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {canCompareWithBest && (
                            <button
                              type="button"
                              data-testid="bag-compare-best-btn"
                              onClick={() => {
                                onClose();
                                onCompareOwnedVsBest!(item, bestLipstick!);
                              }}
                              aria-label={`So màu ${item.shade} với màu hợp da nhất`}
                              className="min-h-[30px] px-2.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Columns2 className="w-3 h-3" />
                              <span>So màu chuẩn</span>
                            </button>
                          )}
                          {canQuickTryOnProduct(item.productType) && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onQuickTryOn(item);
                              }}
                              aria-label={`Thử nhanh ${item.shade}`}
                              className={`min-h-[30px] px-2.5 border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                                canCompareWithBest
                                  ? "border-[#0D0D0D]/35 hover:border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-[#0D0D0D]"
                                  : "border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white"
                              }`}
                            >
                              <span>Thử</span>
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={links.shopeeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Mua ${item.name} trên Shopee`}
                            className="w-8 h-8 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] flex items-center justify-center text-[#0D0D0D]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => onToggleSave(item.id)}
                            aria-label={`Bỏ lưu ${item.brand} ${item.shade}`}
                            className="w-8 h-8 border border-[#C81D2E]/40 bg-[#FFF1F2] hover:bg-[#C81D2E] hover:text-white flex items-center justify-center text-[#C81D2E] transition-colors cursor-pointer"
                          >
                            <Heart className="w-3.5 h-3.5 fill-current" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="bg-white border border-[#0D0D0D]/20 p-7 text-center space-y-2">
                  <Heart className="w-5 h-5 text-[#0D0D0D] mx-auto" />
                  <div className="font-display text-base font-bold text-[#0D0D0D]">
                    Tủ đồ cá nhân đang trống
                  </div>
                  <p className="text-xs text-[#52524E] leading-relaxed">
                    Gõ tên thỏi son hoặc phấn má bạn đang dùng ở ô trên để chấm xem có hợp nền da thật hay không.
                  </p>
                </div>
              )}
            </>
          )}

          {tab === "palettes" &&
            (profile.palettes.length > 0 ? (
              profile.palettes.map((pal) => (
                <div
                  key={pal.id}
                  className="bg-white border border-[#0D0D0D]/25 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0D0D0D] truncate">{pal.name}</div>
                      {pal.note && (
                        <div className="text-[11px] text-[#52524E] truncate">{pal.note}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeletePalette(pal.id)}
                      aria-label="Xóa bảng màu"
                      className="p-1 text-[#52524E] hover:text-[#C81D2E] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 h-8 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/25">
                    <div style={{ backgroundColor: pal.lipHex }} title="Son môi" />
                    <div style={{ backgroundColor: pal.blushHex }} title="Má hồng" />
                    <div style={{ backgroundColor: pal.eyeshadowHex }} title="Phấn mắt" />
                  </div>
                </div>
              ))
            ) : (
              <div className="bg-white border border-[#0D0D0D]/20 p-8 text-center space-y-2">
                <Bookmark className="w-5 h-5 text-[#0D0D0D] mx-auto" />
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
                  className="bg-white border border-[#0D0D0D]/25 p-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-9 h-9 border border-[#0D0D0D]/30 shrink-0"
                      style={{ backgroundColor: entry.skinHex }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0D0D0D] truncate">
                        {SEASON_VI_LABELS[entry.season]?.title ?? entry.season}
                      </div>
                      <div className="font-mono text-[10px] text-[#52524E] truncate">
                        {entry.sourceLabel} ·{" "}
                        {new Date(entry.createdAt).toLocaleDateString("vi-VN")}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteAnalysis(entry.id)}
                    aria-label="Xóa lịch sử phân tích"
                    className="p-1.5 text-[#52524E] hover:text-[#C81D2E] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <div className="bg-white border border-[#0D0D0D]/20 p-8 text-center text-xs text-[#52524E]">
                Lịch sử phân tích tông da của bạn sẽ được lưu riêng tư ngay tại đây.
              </div>
            ))}
        </div>

        {/* Footer: Hidden Expert Settings Entry + Local Privacy Clear */}
        <div className="px-5 py-4 bg-white border-t border-[#0D0D0D]/20 space-y-2.5 shrink-0 pb-safe">
          <button
            type="button"
            data-testid="open-expert-settings-from-drawer"
            onClick={() => {
              onClose();
              onOpenExpertSettings();
            }}
            className="w-full min-h-[38px] px-4 py-2 border border-[#0D0D0D]/35 hover:border-[#0D0D0D] bg-[#FAF9F6] hover:bg-[#0D0D0D] hover:text-white text-xs font-semibold text-[#0D0D0D] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C81D2E]" />
            <span>Cài đặt chuyên gia</span>
          </button>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[#52524E]">
            <span>Ảnh của bạn không bao giờ tải lên máy chủ.</span>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="font-semibold text-[#52524E] hover:text-[#C81D2E] whitespace-nowrap cursor-pointer"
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
                className="font-semibold text-[#C81D2E] underline whitespace-nowrap cursor-pointer"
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
