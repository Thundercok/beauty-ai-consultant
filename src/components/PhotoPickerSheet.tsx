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
  mode?: "primary" | "second_check";
  customTitle?: string;
  customSubtitle?: string;
  targetLightHint?: string;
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
  mode = "primary",
  customTitle,
  customSubtitle,
  targetLightHint,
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
        className="w-full sm:max-w-md bg-[#F5F4F0] p-5 pb-7 sm:p-6 border-t sm:border border-[#0D0D0D] space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#0D0D0D]/20 pb-3">
          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#C81D2E]">
              {mode === "second_check"
                ? targetLightHint
                  ? `Kiểm tra CCT 5000K–6500K · ${targetLightHint}`
                  : "Ghép 2 nguồn sáng · Chuẩn 5000K–6500K"
                : "Đổi ảnh"}
            </div>
            <h2
              id="photo-sheet-title"
              className="font-display text-xl font-bold text-[#0D0D0D]"
            >
              {mode === "second_check"
                ? customTitle ?? "Thêm ảnh ngoài trời (5000K–6500K) để ghép"
                : "Chọn ảnh chân dung"}
            </h2>
            <p className="text-xs text-[#52524E] mt-0.5 leading-relaxed">
              {mode === "second_check"
                ? customSubtitle ??
                  "Hệ thống tự động kiểm tra nhiệt độ màu 5000K–6500K trước khi ghép trọng số để giữ chuẩn màu da và màu son."
                : "Xử lý 100% trên máy bạn, không gửi đi đâu."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại chọn ảnh"
            className="min-h-[44px] min-w-[44px] border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white flex items-center justify-center text-[#0D0D0D] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera & Gallery Primary Actions */}
        <div className="divide-y divide-[#0D0D0D]/15 border border-[#0D0D0D]/30 bg-white">
          <button
            type="button"
            onClick={() => {
              onPickCamera();
              onClose();
            }}
            className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-left bg-white hover:bg-[#FAF9F6] transition-colors cursor-pointer"
          >
            <span className="w-9 h-9 border border-[#0D0D0D] bg-[#0D0D0D] text-white flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[#0D0D0D]">Chụp selfie ngay</div>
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
            className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-left bg-white hover:bg-[#FAF9F6] transition-colors cursor-pointer"
          >
            <span className="w-9 h-9 border border-[#0D0D0D]/30 bg-[#FAF9F6] text-[#0D0D0D] flex items-center justify-center shrink-0">
              <ImagePlus className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[#0D0D0D]">Chọn từ thư viện</div>
              <div className="text-xs text-[#52524E] truncate">
                Ưu tiên ảnh mặt mộc, ánh sáng tự nhiên
              </div>
            </div>
          </button>
        </div>

        {/* 3 Clean Proof-Sheet Demo Portraits */}
        <div className="space-y-2">
          <div className="font-mono text-[10.5px] font-semibold text-[#52524E] tracking-wide">
            HOẶC THỬ NHANH VỚI ẢNH MẪU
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
                  className={`group text-left overflow-hidden border transition-colors cursor-pointer bg-white ${
                    isSelected
                      ? "border-[#C81D2E] ring-1 ring-[#C81D2E]"
                      : "border-[#0D0D0D]/25 hover:border-[#0D0D0D]"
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
                  <div className="px-2 py-1.5 bg-white border-t border-[#0D0D0D]/15">
                    <div className="text-[11px] font-semibold text-[#0D0D0D] truncate">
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
          Mẹo: Chụp thẳng mặt nơi đủ sáng, không bật filter cà da thì đo màu chuẩn nhất.
        </p>

        {mode === "primary" && hasPortrait && onClearPortrait && (
          <div className="pt-2 border-t border-[#0D0D0D]/15 flex justify-end">
            <button
              type="button"
              onClick={() => {
                onClose();
                onClearPortrait();
              }}
              className="min-h-[34px] px-3 py-1 font-mono text-xs font-semibold text-[#52524E] hover:text-[#C81D2E] transition-colors cursor-pointer"
            >
              Xóa ảnh hiện tại
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
