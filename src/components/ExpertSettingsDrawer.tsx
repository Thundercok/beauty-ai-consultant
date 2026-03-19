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
  { id: "planckian_grey_edge", label: "Tự động (Planckian)" },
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
      className="fixed inset-0 z-50 bg-[#1F1B18]/45 backdrop-blur-xs flex justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[440px] h-full bg-[#FAF7F2] border-l border-[#E6DFD3] shadow-2xl flex flex-col animate-view-enter">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#E6DFD3] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#F3EEE6] flex items-center justify-center text-[#A64B3E] shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A64B3E]">
                Tùy chọn nâng cao
              </div>
              <h2 className="font-display text-lg font-semibold text-[#1F1B18] truncate">
                Cài đặt chuyên gia
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt chuyên gia"
            className="w-10 h-10 rounded-full hover:bg-[#F3EEE6] flex items-center justify-center text-[#1F1B18] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Expert Controls */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Section 1: Skin & Occasion Preferences */}
          <section className="bg-white border border-[#E6DFD3] rounded-2xl p-4 space-y-3.5">
            <div className="text-xs font-semibold text-[#1F1B18]">Chất da &amp; hoàn cảnh</div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#746A61]">Hoàn cảnh phối màu</div>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F3EEE6] rounded-xl">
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
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                          : "text-[#746A61] hover:text-[#1F1B18]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#746A61]">Loại da (tối ưu độ lì / bắt sáng)</div>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F3EEE6] rounded-xl">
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
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                          : "text-[#746A61] hover:text-[#1F1B18]"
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
          <section className="bg-white border border-[#E6DFD3] rounded-2xl p-4 space-y-3.5">
            <div className="text-xs font-semibold text-[#1F1B18]">Cân bằng sáng &amp; chuẩn màu</div>

            {hasReport && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-[#746A61]">Hiển thị ảnh phân tích</div>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F3EEE6] rounded-xl">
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
                        className={`min-h-[36px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                            : "text-[#746A61] hover:text-[#1F1B18]"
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
              <div className="text-[11px] text-[#746A61]">Thuật toán cân bằng trắng</div>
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
                      className={`min-h-[38px] px-3.5 rounded-xl border text-left text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                        active
                          ? "bg-[#FAF7F2] border-[#A64B3E] text-[#1F1B18] font-semibold"
                          : "bg-white border-[#E6DFD3] text-[#746A61] hover:border-[#1F1B18]"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <span className="w-2 h-2 rounded-full bg-[#A64B3E]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#746A61]">Chuẩn chiếu sáng bảng màu</div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F3EEE6] rounded-xl">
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
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                          : "text-[#746A61] hover:text-[#1F1B18]"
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
          <section className="bg-white border border-[#E6DFD3] rounded-2xl p-4 space-y-2.5">
            <div className="text-xs font-semibold text-[#1F1B18]">Ảnh &amp; khung định vị</div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPickCamera();
                }}
                className="min-h-[40px] px-3 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] hover:border-[#1F1B18] text-xs font-medium text-[#1F1B18] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#A64B3E]" />
                <span>Chụp ảnh mới</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPickGallery();
                }}
                className="min-h-[40px] px-3 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] hover:border-[#1F1B18] text-xs font-medium text-[#1F1B18] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#746A61]" />
                <span>Chọn từ thư viện</span>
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
                  className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    showMeshPreview
                      ? "bg-[#F6EAE7] border-[#E3C0B8] text-[#A64B3E] font-semibold"
                      : "bg-white border-[#E6DFD3] text-[#1F1B18] hover:border-[#1F1B18]"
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
                  className="min-h-[40px] px-3 rounded-xl border border-[#E6DFD3] bg-white hover:border-[#1F1B18] text-xs font-medium text-[#1F1B18] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#746A61]" />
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
                    className="text-xs font-semibold text-[#A64B3E] hover:text-[#8D3D32] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Đổi gương mặt mẫu</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onClearPortrait();
                    }}
                    className="text-xs font-medium text-[#746A61] hover:text-[#A64B3E] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa ảnh hiện tại</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="expert-save-palette-btn"
                  onClick={() => {
                    triggerHaptic("success");
                    onSavePalette();
                  }}
                  className="text-xs font-semibold text-[#1F1B18] hover:text-[#A64B3E] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Bookmark className="w-3.5 h-3.5 text-[#A64B3E]" />
                  <span>Lưu bảng màu</span>
                </button>
              </div>
            )}
          </section>

          {/* Section 4: Deep Diagnostics & Export */}
          <section className="bg-white border border-[#E6DFD3] rounded-2xl p-4 space-y-2">
            <div className="text-xs font-semibold text-[#1F1B18]">Phân tích sâu &amp; dữ liệu</div>

            {hasReport && (
              <button
                type="button"
                data-testid="expert-open-pro-insights"
                onClick={() => {
                  triggerHaptic("selection");
                  onClose();
                  onOpenProInsights();
                }}
                className="w-full min-h-[42px] px-4 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] hover:border-[#1F1B18] text-xs font-semibold text-[#1F1B18] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#A64B3E]" />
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
                className="w-full min-h-[42px] px-4 rounded-xl border border-[#E6DFD3] bg-white hover:border-[#1F1B18] text-xs font-medium text-[#1F1B18] flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#746A61]" />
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
              className="w-full min-h-[42px] px-4 rounded-xl border border-[#E6DFD3] bg-white hover:border-[#1F1B18] text-xs font-medium text-[#746A61] hover:text-[#1F1B18] flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Terminal className="w-4 h-4" />
              <span>Bảng kiểm thử thuật toán (Dev Console)</span>
            </button>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-[#E6DFD3] text-[11px] text-[#746A61] shrink-0 pb-safe">
          Mọi thông số nâng cao đều được áp dụng tức thì trên thiết bị của bạn.
        </div>
      </div>
    </div>
  );
};
