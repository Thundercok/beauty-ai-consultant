import React, { useMemo, useState } from "react";
import { ArrowRight, Gem, Palette, Scissors, Shirt } from "lucide-react";
import { getPersonalStyleGuide } from "../lib/beauty/personalStyleGuide";
import {
  HAIRSTYLE_PRESETS,
  recommendHairstyleForFaceShape,
  type HairstyleId,
} from "../lib/beauty/virtualHairstyle";
import {
  VN_BEAUTY_STYLE_OPTIONS,
  buildVnBeautyStyleRecipe,
  type VnBeautyStyleId,
} from "../lib/beauty/vnBeautyGuide";
import type {
  FaceShapeName,
  SeasonClassification,
  SeasonName,
  SkinTextureType,
} from "../lib/beauty/types";

export type StyleTabId = "makeup" | "hair" | "outfit" | "jewelry";

interface PersonalStyleGuideCardProps {
  season: SeasonName;
  undertone?: SeasonClassification["undertone"];
  texture?: SkinTextureType;
  faceShape?: FaceShapeName;
  controlledTab?: StyleTabId;
  onControlledTabChange?: (tab: StyleTabId) => void;
  onTryBeautyStyle?: (styleId: VnBeautyStyleId) => void;
  onTryHairstyle?: (colorHex?: string, hairstyleId?: HairstyleId) => void;
  embedded?: boolean;
}

const STYLE_TABS: Array<{
  id: StyleTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "makeup", label: "Layout", icon: Palette },
  { id: "hair", label: "Tóc", icon: Scissors },
  { id: "outfit", label: "Áo quần", icon: Shirt },
  { id: "jewelry", label: "Trang sức", icon: Gem },
];

export const PersonalStyleGuideCard: React.FC<PersonalStyleGuideCardProps> = ({
  season,
  undertone = "Neutral",
  texture = "combination",
  faceShape = "Oval",
  controlledTab,
  onControlledTabChange,
  onTryBeautyStyle,
  onTryHairstyle,
  embedded = false,
}) => {
  const [internalTab, setInternalTab] = useState<StyleTabId>("makeup");
  const [selectedStyleId, setSelectedStyleId] = useState<VnBeautyStyleId>("han_viet");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: StyleTabId) => {
    setInternalTab(tab);
    onControlledTabChange?.(tab);
  };

  const guide = useMemo(() => getPersonalStyleGuide(season), [season]);
  const recommendedHairstyle = useMemo(
    () => recommendHairstyleForFaceShape(faceShape),
    [faceShape]
  );
  const styleRecipe = useMemo(
    () =>
      buildVnBeautyStyleRecipe({
        styleId: selectedStyleId,
        season,
        undertone,
        texture,
        faceShape,
      }),
    [selectedStyleId, season, undertone, texture, faceShape]
  );

  return (
    <section
      data-testid="personal-style-guide-card"
      aria-label="Phong cách trang điểm, kiểu tóc, trang phục và trang sức"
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
          className="grid grid-cols-4 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 w-full"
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
                className={`min-h-[32px] px-1.5 sm:px-2 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "bg-[#0D0D0D] text-white"
                    : "bg-white text-[#52524E] hover:text-[#0D0D0D]"
                }`}
              >
                <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: VIETNAMESE MAKEUP STYLES (Hàn–Việt · Douyin Việt · Thanh lịch) */}
      {activeTab === "makeup" && (
        <div data-testid="style-guide-panel-makeup" className="space-y-2.5 animate-view-enter">
          <div className="grid grid-cols-3 gap-1.5">
            {VN_BEAUTY_STYLE_OPTIONS.map((opt) => {
              const active = selectedStyleId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`vn-style-option-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setSelectedStyleId(opt.id)}
                  className={`min-h-[44px] px-2 py-1.5 border text-left transition-colors cursor-pointer ${
                    active
                      ? "border-[#0D0D0D] bg-[#0D0D0D] text-white"
                      : "border-[#0D0D0D]/25 bg-[#FAF9F6] text-[#0D0D0D] hover:border-[#0D0D0D] hover:bg-white"
                  }`}
                >
                  <div className="text-[11px] sm:text-xs font-semibold leading-tight truncate">
                    {opt.label}
                  </div>
                  <div
                    className={`font-mono text-[9px] truncate mt-0.5 ${
                      active ? "text-[#F5F4F0]/75" : "text-[#6B6A65]"
                    }`}
                  >
                    {opt.shortTag}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="p-2.5 sm:p-3 bg-[#FAF9F6] border border-[#0D0D0D]/20 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-[#0D0D0D] truncate">
                  {styleRecipe.styleLabel}
                </div>
                <div className="font-mono text-[10px] text-[#C81D2E] font-semibold">
                  {styleRecipe.recommendedFinishLabel}
                </div>
              </div>
              {onTryBeautyStyle && (
                <button
                  type="button"
                  data-testid="style-guide-try-makeup-btn"
                  onClick={() => onTryBeautyStyle(selectedStyleId)}
                  className="shrink-0 min-h-[30px] px-2.5 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white font-mono text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <span>Thử style</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-[#3F3E3B] leading-snug">
              <div className="bg-white border border-[#0D0D0D]/12 px-2.5 py-1.5">
                <span className="font-mono text-[10px] font-bold text-[#0D0D0D] mr-1.5">NỀN</span>
                <span className="line-clamp-2">{styleRecipe.baseClimateVi}</span>
              </div>
              <div className="bg-white border border-[#0D0D0D]/12 px-2.5 py-1.5">
                <span className="font-mono text-[10px] font-bold text-[#0D0D0D] mr-1.5">MẮT &amp; MÁ</span>
                <span className="line-clamp-2">{styleRecipe.eyesAndBlushVi}</span>
              </div>
              <div className="bg-white border border-[#0D0D0D]/12 px-2.5 py-1.5">
                <span className="font-mono text-[10px] font-bold text-[#0D0D0D] mr-1.5">MÀY</span>
                <span className="line-clamp-2">{styleRecipe.browsVi}</span>
              </div>
              <div className="bg-white border border-[#0D0D0D]/12 px-2.5 py-1.5">
                <span className="font-mono text-[10px] font-bold text-[#C81D2E] mr-1.5">SON</span>
                <span className="line-clamp-2">{styleRecipe.lipsVi}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: HAIRSTYLES + HAIR COLOR */}
      {activeTab === "hair" && (
        <div data-testid="style-guide-panel-hair" className="space-y-2.5 animate-view-enter">
          {/* Quick Face-Shape Hairstyle Cuts */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-[#52524E]">
                Kiểu tóc thử ngay
              </div>
              {onTryHairstyle && (
                <button
                  type="button"
                  data-testid="style-guide-try-hair-btn"
                  onClick={() => onTryHairstyle(guide.hair.best[0]?.hex, recommendedHairstyle)}
                  className="shrink-0 min-h-[26px] px-2 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white font-mono text-[10px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <span>Thử tóc</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {HAIRSTYLE_PRESETS.filter((p) => p.id !== "original").map((preset) => {
                const isRec = preset.id === recommendedHairstyle;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onTryHairstyle?.(undefined, preset.id)}
                    className={`min-h-[30px] px-2.5 py-1 border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      isRec
                        ? "border-[#0D0D0D] bg-[#0D0D0D] text-white"
                        : "border-[#0D0D0D]/25 bg-white text-[#0D0D0D] hover:border-[#0D0D0D]"
                    } ${onTryHairstyle ? "cursor-pointer" : "cursor-default"}`}
                  >
                    <span>{preset.labelVi}</span>
                    {isRec && <span className="font-mono text-[9px] text-[#E11D2E] ml-1.5">HỢP</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="text-xs font-bold text-[#0D0D0D] leading-snug">
            {guide.hair.headlineVi}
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

      {/* TAB 3: OUTFIT */}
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

      {/* TAB 4: JEWELRY */}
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
