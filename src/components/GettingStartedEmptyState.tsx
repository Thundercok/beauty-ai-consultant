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
  onOpenShadeChecker?: () => void;
  onBrowseDupes?: () => void;
  onBrowseCatalog?: () => void;
}

const STEP_COPY: Record<
  EmptyStateTab,
  { kicker: string; titleLead: string; titleAccent: string; subtitle: string }
> = {
  photo: {
    kicker: "Bước 1 · Chọn ảnh",
    titleLead: "Chọn một tấm rõ mặt",
    titleAccent: "để tìm màu hợp da nhất.",
    subtitle: "Đủ sáng, không filter. Xem ngay tông da, màu son, kiểu tóc và trang phục hợp với bạn.",
  },
  verdict: {
    kicker: "Bước 2 · Kết quả",
    titleLead: "Chưa có ảnh phân tích",
    titleAccent: "chọn một tấm để bắt đầu.",
    subtitle: "Chụp trực tiếp hoặc thử nhanh bằng một gương mặt mẫu bên dưới.",
  },
  studio: {
    kicker: "Bước 3 · Thử màu",
    titleLead: "Thêm ảnh để thử màu son",
    titleAccent: "trực tiếp trên gương mặt.",
    subtitle: "Hoặc xem ngay kho màu và bản dupe phù hợp ở bên dưới.",
  },
  insights: {
    kicker: "Góc chuyên sâu",
    titleLead: "Chưa có dữ liệu màu da",
    titleAccent: "chọn ảnh rõ mặt trước.",
    subtitle: "Chỉ cần một ảnh đủ sáng để đo ánh sáng và sắc độ chính xác.",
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
  onOpenShadeChecker,
  onBrowseDupes,
  onBrowseCatalog,
}) => {
  const copy = STEP_COPY[tab];

  return (
    <section
      data-testid={`getting-started-${tab}`}
      aria-label="Bước 1: Chọn ảnh chân dung"
      className="max-w-[680px] mx-auto w-full my-auto"
    >
      <div className="bg-white border border-[#0D0D0D] overflow-hidden">
        {/* Quiet Editorial Header Strip */}
        <div className="px-4 py-2 sm:px-6 bg-[#FAF9F6] border-b border-[#0D0D0D]/15 flex items-center justify-between gap-2 font-mono text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] text-[#52524E]">
          <span className="text-[#0D0D0D] font-bold">{copy.kicker}</span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0D0D0D]/65 shrink-0" />
            <span>Xử lý 100% trên máy</span>
          </span>
        </div>

        <div className="px-4 py-5 sm:px-8 sm:py-7 space-y-5">
          <div className="max-w-md mx-auto text-center space-y-3">
            <h1 className="font-display text-[26px] sm:text-[38px] font-bold text-[#0D0D0D] leading-[1.18] tracking-[-0.02em] text-balance">
              <span className="block">{copy.titleLead}</span>
              <span className="inline-block mt-1 italic font-semibold text-[#C81D2E] border-b-2 border-[#E11D2E]/35 pb-0.5">
                {copy.titleAccent}
              </span>
            </h1>

            <p className="text-xs sm:text-sm text-[#52524E] leading-relaxed max-w-sm mx-auto text-pretty">
              {copy.subtitle}
            </p>

            {/* Clean, Balanced Action Buttons — Crisp & Confident, Zero Visual Aggression */}
            <div className="pt-1 grid grid-cols-2 gap-2.5 sm:gap-3 max-w-xs sm:max-w-sm mx-auto">
              <button
                type="button"
                data-testid="empty-camera-btn"
                onClick={onPickCamera}
                className="min-h-[44px] px-3.5 py-2.5 border-[1.5px] border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#262624] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>Chụp selfie</span>
              </button>

              <button
                type="button"
                data-testid="empty-upload-btn"
                onClick={onPickGallery}
                className="min-h-[44px] px-3.5 py-2.5 border-[1.5px] border-[#0D0D0D] bg-white hover:bg-[#F5F4F0] text-[#0D0D0D] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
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
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#C81D2E] hover:text-[#0D0D0D] cursor-pointer"
                >
                  <span>Quay lại kết quả ảnh đang dùng</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {(onOpenShadeChecker || onBrowseDupes || onBrowseCatalog) && (
              <div className="pt-0.5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-xs text-[#52524E]">
                {onOpenShadeChecker && (
                  <button
                    type="button"
                    data-testid="empty-shade-checker-btn"
                    onClick={onOpenShadeChecker}
                    className="font-semibold text-[#C81D2E] hover:text-[#0D0D0D] underline decoration-[#C81D2E]/40 hover:decoration-[#0D0D0D] underline-offset-4 transition-colors cursor-pointer"
                  >
                    Kiểm màu sắp mua
                  </button>
                )}
                {onBrowseDupes && (
                  <button
                    type="button"
                    data-testid="empty-browse-dupes-btn"
                    onClick={onBrowseDupes}
                    className="font-semibold text-[#0D0D0D] hover:text-[#C81D2E] underline decoration-[#0D0D0D]/30 hover:decoration-[#C81D2E] underline-offset-4 transition-colors cursor-pointer"
                  >
                    Tìm bản dupe
                  </button>
                )}
                {onBrowseCatalog && (
                  <button
                    type="button"
                    data-testid="empty-browse-catalog-btn"
                    onClick={onBrowseCatalog}
                    className="font-medium text-[#52524E] hover:text-[#0D0D0D] underline decoration-[#0D0D0D]/20 hover:decoration-[#0D0D0D] underline-offset-4 transition-colors cursor-pointer"
                  >
                    Xem kho màu
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3 Clean Proof-Sheet Demo Portraits — Zero Heavy Shadows, Zero Truncated Labels */}
          {demoPresets.length > 0 && (
            <div
              data-testid="empty-demo-section"
              className="pt-4 border-t border-[#0D0D0D]/15 space-y-2.5"
            >
              <div className="font-mono text-[10px] font-semibold text-[#6E6D68] text-center tracking-[0.1em]">
                HOẶC THỬ NHANH VỚI ẢNH MẪU
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {demoPresets.map((preset, idx) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`demo-preset-${preset.id}`}
                    onClick={() => onSelectDemo(preset)}
                    className="group text-left overflow-hidden border border-[#0D0D0D]/25 hover:border-[#0D0D0D] bg-white transition-colors cursor-pointer"
                  >
                    <div className="relative h-[80px] sm:h-[112px] w-full bg-[#ECEAE4] overflow-hidden">
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-[50%_20%] group-hover:scale-[1.03] transition-transform duration-200"
                      />
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 bg-[#0D0D0D]/80 text-white font-mono text-[9px] font-semibold leading-none">
                        0{idx + 1}
                      </span>
                    </div>
                    <div className="px-1.5 py-1.5 sm:px-2 sm:py-2 bg-white border-t border-[#0D0D0D]/15">
                      <div className="text-[11px] sm:text-xs font-semibold text-[#0D0D0D] text-center leading-tight whitespace-nowrap">
                        {preset.label}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-2 sm:px-6 bg-[#FAF9F6] border-t border-[#0D0D0D]/15 flex items-center justify-between text-[10px] font-mono text-[#6E6D68]">
          <span>Sắc Tông</span>
          <span>Thiết kế bởi Huynh Nhat Huy</span>
        </div>
      </div>
    </section>
  );
};
