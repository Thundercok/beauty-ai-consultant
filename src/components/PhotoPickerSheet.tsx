import React, { useEffect } from "react";
import { Camera, ImagePlus, X } from "lucide-react";

export interface DemoPortraitPreset {
  id: string;
  label: string;
  subtitle: string;
  url: string;
  simulatedCctK?: number;
}

interface PhotoPickerSheetProps {
  open: boolean;
  demoPresets: DemoPortraitPreset[];
  activeDemoId: string | null;
  hasPortrait?: boolean;
  onClose: () => void;
  onPickCamera: () => void;
  onPickGallery: () => void;
  onSelectDemo: (preset: DemoPortraitPreset) => void;
  onClearPortrait?: () => void;
}

export const PhotoPickerSheet: React.FC<PhotoPickerSheetProps> = ({
  open,
  demoPresets,
  activeDemoId,
  hasPortrait = false,
  onClose,
  onPickCamera,
  onPickGallery,
  onSelectDemo,
  onClearPortrait,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1F1B18]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#FAF7F2] rounded-t-3xl sm:rounded-3xl p-5 pb-7 sm:p-6 shadow-2xl border border-[#E6DFD3] space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-[#D8CFC2] mx-auto -mt-1 mb-2" />

        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="photo-sheet-title"
              className="font-serif text-lg font-semibold text-[#1F1B18]"
            >
              Chọn ảnh chân dung
            </h2>
            <p className="text-xs text-[#746A61] mt-0.5">
              Ảnh xử lý trực tiếp trên máy bạn, không gửi lên máy chủ.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại chọn ảnh"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#746A61] hover:text-[#1F1B18] hover:bg-[#F3EEE6] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Camera & Gallery Primary Actions */}
        <div className="divide-y divide-[#EFE9DF] border border-[#E6DFD3] rounded-2xl overflow-hidden bg-white">
          <button
            type="button"
            onClick={() => {
              onPickCamera();
              onClose();
            }}
            className="w-full min-h-[60px] px-4 py-3 flex items-center gap-3.5 text-left bg-white hover:bg-[#FAF7F2] active:bg-[#F3EEE6] transition-colors cursor-pointer"
          >
            <span className="w-10 h-10 rounded-full bg-[#A64B3E] text-white flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[#1F1B18]">Chụp ảnh selfie ngay</div>
              <div className="text-xs text-[#746A61] truncate">
                Mở camera trước ở chế độ chụp ảnh tĩnh
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onPickGallery();
              onClose();
            }}
            className="w-full min-h-[60px] px-4 py-3 flex items-center gap-3.5 text-left bg-white hover:bg-[#FAF7F2] active:bg-[#F3EEE6] transition-colors cursor-pointer"
          >
            <span className="w-10 h-10 rounded-full bg-[#F3EEE6] text-[#1F1B18] flex items-center justify-center shrink-0">
              <ImagePlus className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[#1F1B18]">Chọn ảnh từ thư viện</div>
              <div className="text-xs text-[#746A61] truncate">
                Dùng ảnh mặt mộc hoặc ảnh chụp ánh sáng tự nhiên
              </div>
            </div>
          </button>
        </div>

        {/* 3 Curated Editorial Demo Portraits */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-[#746A61]">Hoặc thử nhanh với ảnh mẫu</div>
          <div className="grid grid-cols-3 gap-2.5">
            {demoPresets.map((preset) => {
              const isSelected = activeDemoId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectDemo(preset);
                  }}
                  className={`group text-left rounded-2xl overflow-hidden border transition-all cursor-pointer bg-white ${
                    isSelected
                      ? "border-[#A64B3E] ring-2 ring-[#A64B3E]/15"
                      : "border-[#E6DFD3] hover:border-[#C5B9A8]"
                  }`}
                >
                  <div className="aspect-[3/4] w-full bg-[#F3EEE6] overflow-hidden">
                    <img
                      src={preset.url}
                      alt={preset.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  </div>
                  <div className="px-2 py-1.5 bg-white">
                    <div className="text-[11px] font-semibold text-[#1F1B18] truncate">
                      {preset.label}
                    </div>
                    <div className="text-[10px] text-[#746A61] truncate">{preset.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-xs text-[#746A61] leading-relaxed">
          Mẹo: Chụp chính diện nơi đủ sáng, vén gọn tóc mái và hạn chế dùng filter chỉnh màu để
          kết quả chọn màu son chuẩn nhất.
        </p>

        {hasPortrait && onClearPortrait && (
          <div className="pt-2 border-t border-[#E6DFD3] flex justify-end">
            <button
              type="button"
              onClick={() => {
                onClose();
                onClearPortrait();
              }}
              className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#746A61] hover:text-[#A64B3E] transition-colors cursor-pointer"
            >
              Xóa ảnh hiện tại
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
