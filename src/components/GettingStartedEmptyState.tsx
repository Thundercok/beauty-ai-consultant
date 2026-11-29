import React from "react";
import {
  Camera,
  Droplets,
  ImagePlus,
  ScanFace,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import type { DemoPortraitPreset } from "./PhotoPickerSheet";

export type EmptyStateTab = "tone" | "tryon" | "shop" | "insights";

interface GettingStartedEmptyStateProps {
  tab: EmptyStateTab;
  demoPresets: DemoPortraitPreset[];
  onPickGallery: () => void;
  onPickCamera: () => void;
  onSelectDemo: (preset: DemoPortraitPreset) => void;
  onOpenOnboarding?: () => void;
  onBrowseCatalog?: () => void;
}

const TAB_COPY: Record<
  EmptyStateTab,
  {
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  tone: {
    title: "Đo tông da & chọn màu hợp mặt",
    description:
      "Chụp hoặc chọn 1 ảnh rõ mặt gần cửa sổ. Ảnh chỉ xử lý trên máy bạn.",
    icon: ScanFace,
  },
  tryon: {
    title: "Thử son & má hồng trực tiếp lên mặt",
    description:
      "Tải 1 ảnh chính diện hoặc chạm ảnh mẫu bên dưới để thử màu ngay.",
    icon: Droplets,
  },
  shop: {
    title: "Tìm mỹ phẩm hợp tông da của bạn",
    description:
      "Tải ảnh chân dung để xếp hạng hơn 300 mã son, má hồng và nền theo màu da thật.",
    icon: ShoppingBag,
  },
  insights: {
    title: "Phân tích ánh sáng & tỷ lệ khuôn mặt",
    description:
      "Chọn ảnh chính diện để xem biểu đồ tông da, dáng mặt và thử ánh đèn phòng.",
    icon: Sparkles,
  },
};

export const GettingStartedEmptyState: React.FC<GettingStartedEmptyStateProps> = ({
  tab,
  demoPresets,
  onPickGallery,
  onPickCamera,
  onSelectDemo,
  onOpenOnboarding,
  onBrowseCatalog,
}) => {
  const copy = TAB_COPY[tab];
  const Icon = copy.icon;

  return (
    <section
      data-testid={`getting-started-${tab}`}
      aria-label="Bắt đầu phân tích chân dung"
      className="max-w-3xl mx-auto bg-white border border-[#E5E5E5] rounded-2xl p-5 sm:p-8 space-y-6"
    >
      {/* Focused Hero Action Block */}
      <div className="flex flex-col items-center text-center space-y-4 max-w-lg mx-auto">
        <div className="w-10 h-10 rounded-xl bg-[#111111] text-white flex items-center justify-center">
          <Icon className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl sm:text-[26px] font-bold tracking-[-0.03em] text-[#111111] leading-tight text-balance">
            {copy.title}
          </h1>
          <p className="text-xs sm:text-sm text-[#525252] leading-relaxed text-pretty">
            {copy.description}
          </p>
        </div>

        {/* 2 Clear Primary Actions */}
        <div className="w-full sm:w-auto flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            data-testid="empty-camera-btn"
            onClick={onPickCamera}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#2B2B2B] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4" />
            <span>Chụp selfie</span>
          </button>

          <button
            type="button"
            data-testid="empty-upload-btn"
            onClick={onPickGallery}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-[#F5F5F5] text-[#111111] border border-[#D4D4D4] hover:border-[#111111] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-4 h-4" />
            <span>Chọn ảnh từ máy</span>
          </button>
        </div>

        {/* Quiet 1-line privacy & quick-browse row */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[#666666]">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Xử lý ngay trên máy</span>
          </span>
          {onBrowseCatalog && tab === "tone" && (
            <button
              type="button"
              onClick={onBrowseCatalog}
              className="font-semibold text-[#111111] hover:text-[#DC2626] underline underline-offset-4 cursor-pointer"
            >
              Xem 300+ sản phẩm ngay
            </button>
          )}
          {onOpenOnboarding && (
            <button
              type="button"
              data-testid="empty-open-onboarding-btn"
              onClick={onOpenOnboarding}
              className="hover:text-[#111111] underline underline-offset-4 cursor-pointer"
            >
              Mẹo chụp ảnh chuẩn
            </button>
          )}
        </div>
      </div>

      {/* 1-Tap Demo Portraits */}
      {demoPresets.length > 0 && (
        <div
          data-testid="empty-demo-section"
          className="pt-5 border-t border-[#EFEFEF] space-y-2.5"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-[#111111]">
              Hoặc thử nhanh với ảnh mẫu
            </span>
            <span className="text-[11px] text-[#737373]">1 chạm để xem thử</span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {demoPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`demo-preset-${preset.id}`}
                onClick={() => onSelectDemo(preset)}
                className="group text-left rounded-xl overflow-hidden border border-[#E5E5E5] hover:border-[#111111] transition-colors bg-white cursor-pointer"
              >
                <div className="aspect-square sm:aspect-[4/3] w-full bg-[#F5F5F5] overflow-hidden">
                  <img
                    src={preset.url}
                    alt={`Ảnh mẫu: ${preset.label}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-[50%_22%] group-hover:scale-[1.03] transition-transform duration-200"
                  />
                </div>
                <div className="px-2.5 py-2">
                  <div className="text-xs font-semibold text-[#111111] truncate">
                    {preset.label}
                  </div>
                  <div className="text-[11px] text-[#666666] truncate">{preset.subtitle}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
