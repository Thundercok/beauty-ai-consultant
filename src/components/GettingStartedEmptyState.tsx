import React from "react";
import { ArrowRight, Camera, ImagePlus, ShieldCheck } from "lucide-react";
import type { DemoPortraitPreset } from "./PhotoPickerSheet";

export type EmptyStateTab = "photo" | "verdict" | "studio" | "insights";

interface GettingStartedEmptyStateProps {
  tab: EmptyStateTab;
  demoPresets: DemoPortraitPreset[];
  hasActivePortrait?: boolean;
  onReturnToVerdict?: () => void;
  onPickGallery: () => void;
  onPickCamera: () => void;
  onSelectDemo: (preset: DemoPortraitPreset) => void;
  onBrowseDupes?: () => void;
  onBrowseCatalog?: () => void;
}

const STEP_COPY: Record<EmptyStateTab, { kicker: string; title: string; subtitle: string }> = {
  photo: {
    kicker: "01 · Chọn ảnh",
    title: "Phân tích tông da & nét mặt",
    subtitle: "Dùng một ảnh selfie rõ mặt để xem bảng màu hợp da và thử son, má, mắt.",
  },
  verdict: {
    kicker: "02 · Kết quả",
    title: "Chọn ảnh để xem nhận xét",
    subtitle: "Chụp ảnh hoặc chọn một gương mặt mẫu bên dưới.",
  },
  studio: {
    kicker: "03 · Thử & Mua",
    title: "Thử son, má & phấn mắt",
    subtitle: "Chụp ảnh hoặc chọn một gương mặt mẫu bên dưới.",
  },
  insights: {
    kicker: "Góc chuyên sâu",
    title: "Chọn ảnh để xem biểu đồ màu",
    subtitle: "Cần một ảnh rõ mặt để đo ánh sáng và tỷ lệ.",
  },
};

export const GettingStartedEmptyState: React.FC<GettingStartedEmptyStateProps> = ({
  tab,
  demoPresets,
  hasActivePortrait = false,
  onReturnToVerdict,
  onPickGallery,
  onPickCamera,
  onSelectDemo,
  onBrowseDupes,
  onBrowseCatalog,
}) => {
  const copy = STEP_COPY[tab];

  return (
    <section
      data-testid={`getting-started-${tab}`}
      aria-label="Bước 1: Chọn ảnh chân dung"
      className="max-w-2xl mx-auto w-full my-auto"
    >
      <div className="bg-white border border-[#E6DFD3] rounded-3xl px-4 py-5 sm:px-8 sm:py-7 space-y-5">
        <div className="max-w-md mx-auto text-center space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A64B3E]">
            {copy.kicker}
          </div>

          <h1 className="font-display text-[26px] sm:text-[36px] font-semibold text-[#1F1B18] leading-[1.1] text-balance">
            {copy.title}
          </h1>

          <p className="text-xs sm:text-sm text-[#746A61] leading-snug text-pretty">
            {copy.subtitle}
          </p>

          <div className="pt-1.5 grid grid-cols-2 gap-2.5 max-w-sm mx-auto">
            <button
              type="button"
              data-testid="empty-camera-btn"
              onClick={onPickCamera}
              className="min-h-[44px] px-4 py-2.5 rounded-full bg-[#A64B3E] hover:bg-[#8D3D32] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>Chụp selfie</span>
            </button>

            <button
              type="button"
              data-testid="empty-upload-btn"
              onClick={onPickGallery}
              className="min-h-[44px] px-4 py-2.5 rounded-full bg-[#FAF7F2] hover:bg-[#F3EEE6] text-[#1F1B18] border border-[#D7CEC0] hover:border-[#1F1B18] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ImagePlus className="w-4 h-4 shrink-0" />
              <span>Chọn ảnh</span>
            </button>
          </div>

          {hasActivePortrait && onReturnToVerdict && tab === "photo" && (
            <div>
              <button
                type="button"
                onClick={onReturnToVerdict}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#A64B3E] hover:text-[#8D3D32] cursor-pointer"
              >
                <span>Xem lại kết quả ảnh đang dùng</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="pt-0.5 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 text-[11px] sm:text-xs text-[#746A61]">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A64B3E] shrink-0" />
              <span>Riêng tư trên máy</span>
            </span>
            {onBrowseDupes && (
              <button
                type="button"
                data-testid="empty-browse-dupes-btn"
                onClick={onBrowseDupes}
                className="font-semibold text-[#1F1B18] hover:text-[#A64B3E] underline underline-offset-4 cursor-pointer"
              >
                Tìm dupe
              </button>
            )}
            {onBrowseCatalog && (
              <button
                type="button"
                data-testid="empty-browse-catalog-btn"
                onClick={onBrowseCatalog}
                className="hover:text-[#1F1B18] underline underline-offset-4 cursor-pointer"
              >
                Kho màu
              </button>
            )}
          </div>
        </div>

        {/* 3 Compact Instant Demo Portraits */}
        {demoPresets.length > 0 && (
          <div data-testid="empty-demo-section" className="pt-4 border-t border-[#EFE9DF] space-y-2.5">
            <div className="text-[11px] font-medium text-[#746A61] text-center">
              Hoặc chạm 1 gương mặt mẫu để thử ngay
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {demoPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`demo-preset-${preset.id}`}
                  onClick={() => onSelectDemo(preset)}
                  className="group text-left rounded-2xl overflow-hidden border border-[#E6DFD3] hover:border-[#A64B3E] transition-colors bg-[#FAF7F2] cursor-pointer"
                >
                  <div className="h-[88px] sm:h-[116px] w-full bg-[#EFE9DF] overflow-hidden">
                    <img
                      src={preset.url}
                      alt={preset.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-[50%_20%] group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </div>
                  <div className="px-2 py-1.5 bg-white border-t border-[#EFE9DF]">
                    <div className="text-[11px] sm:text-xs font-semibold text-[#1F1B18] truncate text-center">
                      {preset.label}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
