import React, { useEffect } from "react";
import {
  Bookmark,
  Camera,
  Download,
  FlaskConical,
  Grid2x2,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { triggerHaptic } from "../lib/beauty/haptics";
import type { ToneViewportMode } from "./ToneHomeView";
import type {
  IlluminantName,
  OccasionType,
  SkinTextureType,
  WhiteBalanceMethod,
} from "../lib/beauty/types";

interface ExpertSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  hasReport: boolean;
  isDemoPortrait: boolean;
  viewportMode: ToneViewportMode;
  onViewportModeChange: (mode: ToneViewportMode) => void;
  wbMethod: WhiteBalanceMethod;
  onWbMethodChange: (method: WhiteBalanceMethod) => void;
  catalogIlluminant: IlluminantName;
  onCatalogIlluminantChange: (illuminant: IlluminantName) => void;
  texture: SkinTextureType;
  onTextureChange: (texture: SkinTextureType) => void;
  occasion: OccasionType;
  onOccasionChange: (occasion: OccasionType) => void;
  showMeshPreview: boolean;
  onToggleMeshPreview: () => void;
  onResetFaceBox: () => void;
  onPickCamera: () => void;
  onPickGallery: () => void;
  onCycleDemoPortrait: () => void;
  onClearPortrait: () => void;
  onSavePalette: () => void;
  onExportJson: () => void;
  onOpenProInsights: () => void;
  onOpenDevConsole: () => void;
}

const WB_METHOD_OPTIONS: Array<{ id: WhiteBalanceMethod; label: string }> = [
  { id: "adaptive", label: "Thích ứng · Mắt & nền (Mặc định)" },
  { id: "planckian_grey_edge", label: "Planckian Grey-Edge" },
  { id: "planckian_sog", label: "Shades-of-Gray" },
  { id: "none", label: "Tắt cân sáng" },
];

const ILLUMINANT_OPTIONS: Array<{ id: IlluminantName; label: string }> = [
  { id: "D65", label: "D65 · Ánh sáng ngày" },
  { id: "D50", label: "D50 · Đèn studio" },
];

const TEXTURE_OPTIONS: Array<{ id: SkinTextureType; label: string }> = [
  { id: "combination", label: "Hỗn hợp" },
  { id: "oily", label: "Da dầu" },
  { id: "dry", label: "Da khô" },
];

const OCCASION_OPTIONS: Array<{ id: OccasionType; label: string }> = [
  { id: "daily", label: "Đi học" },
  { id: "office", label: "Đi chơi" },
  { id: "glam", label: "Đi tiệc" },
];

export const ExpertSettingsDrawer: React.FC<ExpertSettingsDrawerProps> = ({
  open,
  onClose,
  hasReport,
  isDemoPortrait,
  viewportMode,
  onViewportModeChange,
  wbMethod,
  onWbMethodChange,
  catalogIlluminant,
  onCatalogIlluminantChange,
  texture,
  onTextureChange,
  occasion,
  onOccasionChange,
  showMeshPreview,
  onToggleMeshPreview,
  onResetFaceBox,
  onPickCamera,
  onPickGallery,
  onCycleDemoPortrait,
  onClearPortrait,
  onSavePalette,
  onExportJson,
  onOpenProInsights,
  onOpenDevConsole,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      data-testid="expert-settings-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="Cài đặt chuyên gia"
      className="fixed inset-0 z-50 bg-[#0D0D0D]/60 flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[440px] h-full bg-[#F5F4F0] border-l border-[#0D0D0D] flex flex-col animate-view-enter">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#0D0D0D]/20 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 border border-[#0D0D0D]/25 bg-[#FAF9F6] flex items-center justify-center text-[#C81D2E] shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#C81D2E]">
                Tùy chọn nâng cao
              </div>
              <h2 className="font-display text-lg font-bold text-[#0D0D0D] truncate">
                Cài đặt chuyên gia
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt chuyên gia"
            className="w-8 h-8 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] hover:bg-[#0D0D0D] hover:text-white flex items-center justify-center text-[#0D0D0D] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Expert Controls */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Section 1: Skin & Occasion Preferences */}
          <section className="bg-white border border-[#0D0D0D]/25 p-4 space-y-3.5">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0D0D0D]">
              Chất da &amp; hoàn cảnh
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#52524E]">Hoàn cảnh phối màu</div>
              <div className="grid grid-cols-3 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                {OCCASION_OPTIONS.map((opt) => {
                  const active = occasion === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic("soft");
                        onOccasionChange(opt.id);
                      }}
                      className={`min-h-[34px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] text-white font-semibold"
                          : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#52524E]">Loại da (tối ưu độ lì / bắt sáng)</div>
              <div className="grid grid-cols-3 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                {TEXTURE_OPTIONS.map((opt) => {
                  const active = texture === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic("soft");
                        onTextureChange(opt.id);
                      }}
                      className={`min-h-[34px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] text-white font-semibold"
                          : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Section 2: Lighting & Color Science */}
          <section className="bg-white border border-[#0D0D0D]/25 p-4 space-y-3.5">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0D0D0D]">
              Cân bằng sáng &amp; chuẩn màu
            </div>

            {hasReport && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-[#52524E]">Hiển thị ảnh phân tích</div>
                <div className="grid grid-cols-2 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                  {(
                    [
                      { id: "corrected" as const, label: "Đã cân sáng" },
                      { id: "original" as const, label: "Ảnh gốc" },
                    ] as const
                  ).map((opt) => {
                    const active = viewportMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic("soft");
                          onViewportModeChange(opt.id);
                        }}
                        className={`min-h-[34px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "bg-[#0D0D0D] text-white font-semibold"
                            : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#52524E]">Thuật toán cân bằng trắng</div>
              <div className="grid grid-cols-1 gap-1.5">
                {WB_METHOD_OPTIONS.map((opt) => {
                  const active = wbMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic("soft");
                        onWbMethodChange(opt.id);
                      }}
                      className={`min-h-[36px] px-3.5 border text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] border-[#0D0D0D] text-white font-semibold"
                          : "bg-white border-[#0D0D0D]/25 text-[#52524E] hover:border-[#0D0D0D] hover:text-[#0D0D0D] font-medium"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <span className="w-2 h-2 bg-[#E11D2E]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#52524E]">Chuẩn chiếu sáng bảng màu</div>
              <div className="grid grid-cols-2 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                {ILLUMINANT_OPTIONS.map((opt) => {
                  const active = catalogIlluminant === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic("soft");
                        onCatalogIlluminantChange(opt.id);
                      }}
                      className={`min-h-[34px] px-2 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] text-white font-semibold"
                          : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Section 3: Portrait & Face Landmark Tools */}
          <section className="bg-white border border-[#0D0D0D]/25 p-4 space-y-2.5">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0D0D0D]">
              Ảnh &amp; khung định vị
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPickCamera();
                }}
                className="min-h-[38px] px-3 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-[#FAF9F6] hover:bg-[#0D0D0D] hover:text-white text-xs font-semibold text-[#0D0D0D] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#C81D2E]" />
                <span>Chụp ảnh mới</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPickGallery();
                }}
                className="min-h-[38px] px-3 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-[#FAF9F6] hover:bg-[#0D0D0D] hover:text-white text-xs font-semibold text-[#0D0D0D] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Từ thư viện</span>
              </button>
            </div>

            {hasReport && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("soft");
                    onToggleMeshPreview();
                  }}
                  className={`min-h-[38px] px-3 border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    showMeshPreview
                      ? "bg-[#FFF1F2] border-[#C81D2E] text-[#C81D2E]"
                      : "bg-white border-[#0D0D0D]/30 hover:border-[#0D0D0D] text-[#0D0D0D] hover:bg-[#ECEAE4]"
                  }`}
                >
                  <Grid2x2 className="w-3.5 h-3.5" />
                  <span>{showMeshPreview ? "Ẩn lưới mặt" : "Hiện lưới mặt"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("soft");
                    onResetFaceBox();
                  }}
                  className="min-h-[38px] px-3 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-xs font-semibold text-[#0D0D0D] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Đặt lại khung</span>
                </button>
              </div>
            )}

            {hasReport && (
              <div className="pt-1 flex items-center justify-between gap-2">
                {isDemoPortrait ? (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("soft");
                      onCycleDemoPortrait();
                    }}
                    className="text-xs font-semibold text-[#C81D2E] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Đổi ảnh mẫu</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onClearPortrait();
                    }}
                    className="text-xs font-medium text-[#52524E] hover:text-[#C81D2E] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa ảnh này</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="expert-save-palette-btn"
                  onClick={() => {
                    triggerHaptic("success");
                    onSavePalette();
                  }}
                  className="text-xs font-semibold text-[#0D0D0D] hover:text-[#C81D2E] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Bookmark className="w-3.5 h-3.5 text-[#C81D2E]" />
                  <span>Lưu bảng màu</span>
                </button>
              </div>
            )}
          </section>

          {/* Section 4: Deep Diagnostics & Export */}
          <section className="bg-white border border-[#0D0D0D]/25 p-4 space-y-2">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0D0D0D]">
              Phân tích sâu &amp; dữ liệu
            </div>

            {hasReport && (
              <button
                type="button"
                data-testid="expert-open-pro-insights"
                onClick={() => {
                  triggerHaptic("selection");
                  onClose();
                  onOpenProInsights();
                }}
                className="w-full min-h-[40px] px-4 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-[#FAF9F6] hover:bg-[#0D0D0D] hover:text-white text-xs font-semibold text-[#0D0D0D] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#C81D2E]" />
                  <span>Góc chuyên sâu (CIELAB, ITA° &amp; CCT)</span>
                </span>
              </button>
            )}

            {hasReport && (
              <button
                type="button"
                data-testid="expert-export-json"
                onClick={() => {
                  triggerHaptic("soft");
                  onExportJson();
                }}
                className="w-full min-h-[40px] px-4 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-xs font-semibold text-[#0D0D0D] flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Xuất báo cáo kỹ thuật (JSON)</span>
              </button>
            )}

            <button
              type="button"
              data-testid="expert-open-dev-console"
              onClick={() => {
                triggerHaptic("soft");
                onClose();
                onOpenDevConsole();
              }}
              className="w-full min-h-[40px] px-4 border border-[#0D0D0D]/20 bg-white hover:border-[#0D0D0D] text-xs font-medium text-[#52524E] hover:text-[#0D0D0D] flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Terminal className="w-4 h-4" />
              <span>Bảng kiểm thử thuật toán (Dev Console)</span>
            </button>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white border-t border-[#0D0D0D]/20 font-mono text-[10px] tracking-[0.04em] text-[#52524E] shrink-0 pb-safe flex items-center justify-between">
          <span>Áp dụng tức thì trên thiết bị</span>
          <span>Huynh Nhat Huy</span>
        </div>
      </div>
    </div>
  );
};
