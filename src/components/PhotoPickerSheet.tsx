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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0D0D0D]/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#F5F4F0] p-5 pb-7 sm:p-6 border-t-2 sm:border-2 border-[#0D0D0D] sm:zine-shadow-lg space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b-2 border-[#0D0D0D] pb-3">
          <div>
            <div className="font-mono text-[10px] font-bold tracking-[0.1em] text-[#E11D2E]">
              01 / ĐỔI ẢNH
            </div>
            <h2
              id="photo-sheet-title"
              className="font-display text-xl font-bold text-[#0D0D0D]"
            >
              Chọn ảnh chân dung
            </h2>
            <p className="text-xs text-[#52524E] mt-0.5">
              Xử lý 100% trên máy bạn, không gửi đi đâu.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại chọn ảnh"
            className="min-h-[40px] min-w-[40px] border-2 border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white flex items-center justify-center text-[#0D0D0D] zine-shadow-sm transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera & Gallery Primary Actions */}
        <div className="divide-y-2 divide-[#0D0D0D] border-2 border-[#0D0D0D] bg-white zine-shadow-md">
          <button
            type="button"
            onClick={() => {
              onPickCamera();
              onClose();
            }}
            className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 text-left bg-white hover:bg-[#F5F4F0] transition-colors cursor-pointer"
          >
            <span className="w-10 h-10 border-2 border-[#0D0D0D] bg-[#E11D2E] text-white flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-[#0D0D0D]">Chụp selfie ngay</div>
              <div className="text-xs text-[#52524E] truncate">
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
            className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 text-left bg-white hover:bg-[#F5F4F0] transition-colors cursor-pointer"
          >
            <span className="w-10 h-10 border-2 border-[#0D0D0D] bg-[#0D0D0D] text-white flex items-center justify-center shrink-0">
              <ImagePlus className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-[#0D0D0D]">Chọn từ thư viện</div>
              <div className="text-xs text-[#52524E] truncate">
                Ưu tiên ảnh mặt mộc, ánh sáng tự nhiên
              </div>
            </div>
          </button>
        </div>

        {/* 3 Sharp Proof-Sheet Demo Portraits */}
        <div className="space-y-2">
          <div className="font-mono text-[11px] font-semibold text-[#52524E] tracking-wide">
            HOẶC CHẤM TẠM ẢNH MẪU
          </div>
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
                  className={`group text-left overflow-hidden border-2 transition-all cursor-pointer bg-white zine-shadow-sm zine-press ${
                    isSelected
                      ? "border-[#E11D2E] shadow-[4px_4px_0_#E11D2E]"
                      : "border-[#0D0D0D] hover:border-[#E11D2E]"
                  }`}
                >
                  <div className="aspect-[3/4] w-full bg-[#ECEAE4] overflow-hidden">
                    <img
                      src={preset.url}
                      alt={preset.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  </div>
                  <div className="px-2 py-1.5 bg-white border-t-2 border-[#0D0D0D]">
                    <div className="text-[11px] font-bold text-[#0D0D0D] truncate">
                      {preset.label}
                    </div>
                    <div className="text-[10px] text-[#52524E] truncate">{preset.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-xs text-[#52524E] leading-relaxed">
          Mẹo: Chụp thẳng mặt nơi đủ sáng, không bật filter cà da thì soi mới chuẩn.
        </p>

        {hasPortrait && onClearPortrait && (
          <div className="pt-2 border-t border-[#D4D1C7] flex justify-end">
            <button
              type="button"
              onClick={() => {
                onClose();
                onClearPortrait();
              }}
              className="min-h-[36px] px-3 py-1 font-mono text-xs font-semibold text-[#52524E] hover:text-[#E11D2E] transition-colors cursor-pointer"
            >
              Xóa ảnh hiện tại
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
