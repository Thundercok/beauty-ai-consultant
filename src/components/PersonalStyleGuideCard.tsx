import React, { useMemo, useState } from "react";
import { ArrowRight, Gem, Scissors, Shirt } from "lucide-react";
import { getPersonalStyleGuide } from "../lib/beauty/personalStyleGuide";
import type { SeasonName } from "../lib/beauty/types";

export type StyleTabId = "hair" | "outfit" | "jewelry";

interface PersonalStyleGuideCardProps {
  season: SeasonName;
  controlledTab?: StyleTabId;
  onControlledTabChange?: (tab: StyleTabId) => void;
  onTryHairstyle?: (colorHex?: string) => void;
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
  onTryHairstyle,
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
          ? "space-y-2.5"
          : "bg-white border border-[#0D0D0D] p-4 sm:p-5 space-y-3.5"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Chọn nhóm phong cách"
          className="grid grid-cols-3 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 w-full"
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
                className={`min-h-[32px] px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "bg-[#0D0D0D] text-white"
                    : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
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
        <div data-testid="style-guide-panel-hair" className="space-y-2 animate-view-enter">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-bold text-[#0D0D0D] leading-snug">
              {guide.hair.headlineVi}
            </div>
            {onTryHairstyle && (
              <button
                type="button"
                data-testid="style-guide-try-hair-btn"
                onClick={() => onTryHairstyle(guide.hair.best[0]?.hex)}
                className="shrink-0 min-h-[28px] px-2.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white font-mono text-[10px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>Thử tóc</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
            {guide.hair.best.slice(0, 4).map((shade) => (
              <button
                key={shade.name}
                type="button"
                onClick={() => onTryHairstyle?.(shade.hex)}
                className={`group flex items-center gap-2 p-2 bg-[#FAF9F6] border border-[#0D0D0D]/20 text-left transition-colors ${
                  onTryHairstyle
                    ? "hover:border-[#0D0D0D] hover:bg-white cursor-pointer"
                    : "cursor-default"
                }`}
              >
                <span
                  data-testid="style-hair-swatch"
                  className="w-6 h-6 sm:w-7 sm:h-7 border border-[#0D0D0D]/40 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-110 group-focus-visible:scale-110 hover:scale-110 motion-reduce:transition-none"
                  style={{ backgroundColor: shade.hex }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#0D0D0D] truncate">{shade.name}</div>
                  <div className="text-[11px] text-[#52524E] line-clamp-1">{shade.note}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52524E] py-0.5">
            <span className="font-mono font-bold text-[#C81D2E]">NÉ:</span>
            {guide.hair.avoid.slice(0, 2).map((item) => (
              <span key={item.name} className="group inline-flex items-center gap-1 text-[#0D0D0D]">
                <span
                  className="relative w-3 h-3 border border-[#0D0D0D]/60 shrink-0 overflow-hidden transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-125 hover:scale-125 motion-reduce:transition-none"
                  style={{ backgroundColor: item.hex }}
                  aria-hidden="true"
                >
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-[150%] h-[1.2px] bg-white rotate-45" />
                  </span>
                </span>
                <span>{item.name}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {activeTab === "outfit" && (
        <div data-testid="style-guide-panel-outfit" className="space-y-2 animate-view-enter">
          <div className="text-xs sm:text-sm font-bold text-[#0D0D0D] leading-snug">
            {guide.outfit.headlineVi}
          </div>

          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {guide.outfit.best.slice(0, 6).map((swatch) => (
              <div
                key={swatch.name}
                data-testid="style-outfit-swatch-card"
                className="group border border-[#0D0D0D]/25 hover:border-[#0D0D0D] bg-white transition-[transform,border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-[1.04] hover:z-10 relative motion-reduce:transition-none"
              >
                <div className="h-7 w-full border-b border-[#0D0D0D]/20 overflow-hidden">
                  <div
                    className="h-full w-full transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-110 motion-reduce:transition-none"
                    style={{ backgroundColor: swatch.hex }}
                    aria-hidden="true"
                  />
                </div>
                <div className="px-2 py-1">
                  <div className="text-[11px] font-semibold text-[#0D0D0D] truncate">
                    {swatch.name}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52524E] py-0.5">
            <span className="font-mono font-bold text-[#C81D2E]">NÉ GẦN MẶT:</span>
            {guide.outfit.avoid.slice(0, 3).map((item) => (
              <span key={item.name} className="group inline-flex items-center gap-1 text-[#0D0D0D]">
                <span
                  className="relative w-3 h-3 border border-[#0D0D0D]/60 shrink-0 overflow-hidden transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-125 hover:scale-125 motion-reduce:transition-none"
                  style={{ backgroundColor: item.hex }}
                  aria-hidden="true"
                >
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-[150%] h-[1.2px] bg-white rotate-45" />
                  </span>
                </span>
                <span>{item.name}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {activeTab === "jewelry" && (
        <div data-testid="style-guide-panel-jewelry" className="space-y-2 animate-view-enter">
          <div className="text-xs sm:text-sm font-bold text-[#0D0D0D] leading-snug">
            {guide.jewelry.headlineVi}
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
            {[
              { tag: "HỢP NHẤT", ...guide.jewelry.primaryMetal },
              { tag: "DỄ PHỐI", ...guide.jewelry.secondaryMetal },
            ].map((metal) => (
              <div
                key={metal.name}
                className="group flex items-center gap-2.5 p-2 bg-[#FAF9F6] border border-[#0D0D0D]/20 hover:border-[#0D0D0D]/45 transition-colors"
              >
                <span
                  data-testid="style-jewelry-swatch"
                  className="w-7 h-7 border border-[#0D0D0D]/40 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-110 hover:scale-110 motion-reduce:transition-none"
                  style={{ backgroundColor: metal.hex }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="font-mono text-[9px] font-bold text-[#C81D2E]">{metal.tag}</div>
                  <div className="text-xs font-semibold text-[#0D0D0D] truncate">{metal.name}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-1 text-[11px] sm:text-xs text-[#52524E] leading-snug">
            <p>{guide.jewelry.pearlAndStoneVi}</p>
            <p>
              <span className="font-mono font-bold text-[#C81D2E]">TRÁNH:</span>{" "}
              <span className="font-semibold text-[#0D0D0D]">{guide.jewelry.avoidMetal.name}</span>{" "}
              — {guide.jewelry.avoidMetal.reason}
            </p>
          </div>
        </div>
      )}
    </section>
  );
};
