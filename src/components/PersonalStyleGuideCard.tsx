import React, { useMemo, useState } from "react";
import { Gem, Scissors, Shirt } from "lucide-react";
import { getPersonalStyleGuide } from "../lib/beauty/personalStyleGuide";
import type { SeasonName } from "../lib/beauty/types";

export type StyleTabId = "hair" | "outfit" | "jewelry";

interface PersonalStyleGuideCardProps {
  season: SeasonName;
  /** Optional controlled sub-tab so fix cards can jump straight to Hair, Outfit, or Jewelry. */
  controlledTab?: StyleTabId;
  onControlledTabChange?: (tab: StyleTabId) => void;
  /** When embedded inside the zero-scroll Act 2 workspace, keeps layout compact without outer card chrome. */
  embedded?: boolean;
}

const STYLE_TABS: Array<{
  id: StyleTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "hair", label: "Tóc", icon: Scissors },
  { id: "outfit", label: "Áo quần", icon: Shirt },
  { id: "jewelry", label: "Trang sức", icon: Gem },
];

export const PersonalStyleGuideCard: React.FC<PersonalStyleGuideCardProps> = ({
  season,
  controlledTab,
  onControlledTabChange,
  embedded = false,
}) => {
  const [internalTab, setInternalTab] = useState<StyleTabId>("hair");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: StyleTabId) => {
    setInternalTab(tab);
    onControlledTabChange?.(tab);
  };
  const guide = useMemo(() => getPersonalStyleGuide(season), [season]);

  return (
    <section
      data-testid="personal-style-guide-card"
      aria-label="Gợi ý màu tóc, trang phục và trang sức"
      className={
        embedded
          ? "space-y-3"
          : "bg-white border border-[#E6DFD3] rounded-2xl p-4 sm:p-5 space-y-3.5"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Chọn nhóm phong cách"
          className="grid grid-cols-3 gap-1 p-1 bg-[#F3EEE6] rounded-xl w-full"
        >
          {STYLE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={`style-guide-tab-${tab.id}`}
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[34px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                    : "text-[#746A61] hover:text-[#1F1B18]"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === "hair" && (
        <div data-testid="style-guide-panel-hair" className="space-y-2.5 animate-view-enter">
          <div className="text-xs sm:text-sm font-semibold text-[#1F1B18] leading-snug">
            {guide.hair.headlineVi}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {guide.hair.best.slice(0, 4).map((shade) => (
              <div
                key={shade.name}
                className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3]"
              >
                <span
                  className="w-8 h-8 rounded-full ring-1 ring-black/10 shrink-0"
                  style={{ backgroundColor: shade.hex }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#1F1B18] truncate">{shade.name}</div>
                  <div className="text-[11px] text-[#746A61] line-clamp-1">{shade.note}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#746A61] pt-0.5">
            <span className="font-semibold text-[#8C4A32]">Tránh:</span>
            {guide.hair.avoid.slice(0, 2).map((item) => (
              <span key={item.name} className="inline-flex items-center gap-1">
                <span
                  className="relative w-3.5 h-3.5 rounded-full ring-1 ring-black/15 shrink-0 overflow-hidden"
                  style={{ backgroundColor: item.hex }}
                  aria-hidden="true"
                >
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-[140%] h-[1.5px] bg-white/95 rotate-45" />
                  </span>
                </span>
                <span>{item.name}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {activeTab === "outfit" && (
        <div data-testid="style-guide-panel-outfit" className="space-y-2.5 animate-view-enter">
          <div className="text-xs sm:text-sm font-semibold text-[#1F1B18] leading-snug">
            {guide.outfit.headlineVi}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {guide.outfit.best.slice(0, 6).map((swatch) => (
              <div
                key={swatch.name}
                className="rounded-xl overflow-hidden border border-[#E6DFD3] bg-[#FAF7F2]"
              >
                <div
                  className="h-9 w-full border-b border-[#E6DFD3]/70"
                  style={{ backgroundColor: swatch.hex }}
                  aria-hidden="true"
                />
                <div className="px-2 py-1.5">
                  <div className="text-[11px] font-semibold text-[#1F1B18] truncate">
                    {swatch.name}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#746A61] pt-0.5">
            <span className="font-semibold text-[#8C4A32]">Tránh gần mặt:</span>
            {guide.outfit.avoid.slice(0, 3).map((item) => (
              <span key={item.name} className="inline-flex items-center gap-1">
                <span
                  className="relative w-3.5 h-3.5 rounded-full ring-1 ring-black/15 shrink-0 overflow-hidden"
                  style={{ backgroundColor: item.hex }}
                  aria-hidden="true"
                >
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-[140%] h-[1.5px] bg-white/95 rotate-45" />
                  </span>
                </span>
                <span>{item.name}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {activeTab === "jewelry" && (
        <div data-testid="style-guide-panel-jewelry" className="space-y-2.5 animate-view-enter">
          <div className="text-xs sm:text-sm font-semibold text-[#1F1B18] leading-snug">
            {guide.jewelry.headlineVi}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[
              { tag: "Hợp nhất", item: guide.jewelry.primaryMetal },
              { tag: "Hợp nhì", item: guide.jewelry.secondaryMetal },
            ].map(({ tag, item }) => (
              <div
                key={item.name}
                className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#FAF7F2] border border-[#E6DFD3]"
              >
                <span
                  className="w-8 h-8 rounded-full ring-1 ring-black/10 shrink-0"
                  style={{
                    background: `radial-gradient(circle at 32% 30%, #FFFFFF 0%, ${item.hex} 58%, ${item.hex} 100%)`,
                  }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold text-[#A64B3E]">{tag}</div>
                  <div className="text-xs font-semibold text-[#1F1B18] truncate">{item.name}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="p-2.5 rounded-xl bg-[#FAF7F2] border border-[#EFE9DF]">
              <div className="font-semibold text-[#746A61] mb-0.5">Đá &amp; ngọc</div>
              <div className="text-[#1F1B18] line-clamp-2">{guide.jewelry.pearlAndStoneVi}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#FAF7F2] border border-[#EFE9DF]">
              <div className="font-semibold text-[#746A61] mb-0.5">Gọng kính</div>
              <div className="text-[#1F1B18] line-clamp-2">{guide.jewelry.eyewearFrameVi}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-[#746A61]">
            <span className="font-semibold text-[#8C4A32] shrink-0">Tránh:</span>
            <span className="truncate">{guide.jewelry.avoidMetal.name}</span>
          </div>
        </div>
      )}
    </section>
  );
};
