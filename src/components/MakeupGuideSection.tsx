import React, { useMemo, useState } from "react";
import { Eye } from "lucide-react";
import {
  mapConcernToGuideZone,
  type FaceGuideZoneId,
} from "../lib/beauty/faceGuideMap";
import {
  VN_BEAUTY_STYLE_OPTIONS,
  buildVnBeautyStyleRecipe,
  type VnBeautyStyleId,
} from "../lib/beauty/vnBeautyGuide";
import {
  analyzeVnFacialFeaturesFromReport,
  buildPersonalizedMakeupGuide,
  buildVnHighlightContourPlan,
  type ConcernCategoryId,
  type ConcernSeverity,
} from "../lib/beauty/vnFeatureAnalysis";
import type { ConsultationReport, SkinTextureType } from "../lib/beauty/types";

interface MakeupGuideSectionProps {
  report: ConsultationReport;
  texture: SkinTextureType;
  activeGuideLayers?: readonly FaceGuideZoneId[];
  onShowZoneOnFace?: (zone: FaceGuideZoneId) => void;
  onShowContourOnFace?: () => void;
}

const SEVERITY_META: Record<ConcernSeverity, { label: string; className: string }> = {
  notable: { label: "Nên ưu tiên", className: "text-[#DC2626] font-semibold" },
  mild: { label: "Chỉnh nhẹ sẽ đẹp hơn", className: "text-amber-700 font-semibold" },
  balanced: { label: "Hài hòa sẵn · Mẹo tham khảo", className: "text-emerald-700 font-semibold" },
};

const FEATURED_ALWAYS_IDS: ReadonlySet<ConcernCategoryId> = new Set([
  "skin_blemish",
  "eyes",
  "nose",
]);

function splitStepLead(step: string): { lead: string | null; detail: string } {
  const sep = step.indexOf(": ");
  if (sep > 0 && sep < 58) {
    return { lead: step.slice(0, sep), detail: step.slice(sep + 2) };
  }
  return { lead: null, detail: step };
}

export const MakeupGuideSection: React.FC<MakeupGuideSectionProps> = ({
  report,
  texture,
  activeGuideLayers = [],
  onShowZoneOnFace,
  onShowContourOnFace,
}) => {
  const analysis = useMemo(() => analyzeVnFacialFeaturesFromReport(report), [report]);
  const guide = useMemo(
    () => buildPersonalizedMakeupGuide(analysis, report.season.undertone, texture),
    [analysis, report.season.undertone, texture]
  );
  const highlightContour = useMemo(
    () => buildVnHighlightContourPlan(report.faceShape, report.season.undertone),
    [report.faceShape, report.season.undertone]
  );

  const [vnStyleId, setVnStyleId] = useState<VnBeautyStyleId>("han_viet");
  const [activeTab, setActiveTab] = useState<ConcernCategoryId | "priority">("priority");

  const vnStyleRecipe = useMemo(
    () =>
      buildVnBeautyStyleRecipe({
        styleId: vnStyleId,
        season: report.season.season,
        undertone: report.season.undertone,
        texture,
        faceShape: report.faceShape.primary,
      }),
    [vnStyleId, report.season.season, report.season.undertone, texture, report.faceShape.primary]
  );

  const featuredItems = useMemo(
    () => guide.items.filter((item) => FEATURED_ALWAYS_IDS.has(item.id) || item.autoDetected),
    [guide.items]
  );

  const visibleItems = useMemo(() => {
    if (activeTab !== "priority") {
      return guide.items.filter((item) => item.id === activeTab);
    }
    return featuredItems;
  }, [guide.items, featuredItems, activeTab]);

  const contourActive =
    activeGuideLayers.includes("nose") && activeGuideLayers.includes("cheek_jaw");

  return (
    <section
      data-testid="makeup-guide-section"
      aria-label="Hướng dẫn Makeup chuẩn gu Việt theo hình dáng mặt và tông da"
      className="bg-white border border-[#E5E5E5] p-5 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold tracking-[-0.025em] text-[#111111]">
            Hướng dẫn Makeup chuẩn gu Việt
          </h2>
          <span className="text-xs font-medium text-[#666666]">
            Dáng mặt:{" "}
            <strong className="font-semibold text-[#111111]">{highlightContour.faceShapeVi}</strong>
          </span>
        </div>
        <p className="text-xs text-[#525252] leading-relaxed">{guide.summaryLineVi}</p>
      </div>

      {/* Contemporary Vietnamese Beauty Aesthetic Switcher (Hàn–Việt · Douyin Việt hóa · Thanh lịch) */}
      <div
        data-testid="vn-beauty-style-section"
        className="pt-4 pb-4 border-y border-[#EAEAEA] space-y-3.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-[#111111]">
              Chọn layout hợp gu trang điểm Việt
            </h3>
            <p className="text-[11px] text-[#737373]">
              {vnStyleRecipe.shortTag} · {vnStyleRecipe.recommendedFinishLabel}
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Chọn phong cách trang điểm Việt"
            className="grid grid-cols-3 gap-0.5 p-0.5 bg-[#F2F2F2] rounded-[4px] shrink-0"
          >
            {VN_BEAUTY_STYLE_OPTIONS.map((opt) => {
              const active = vnStyleId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  data-testid={`vn-style-tab-${opt.id}`}
                  aria-selected={active}
                  onClick={() => setVnStyleId(opt.id)}
                  className={`min-h-[34px] sm:min-h-[30px] px-2.5 text-[11px] font-medium rounded-[3px] whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? "bg-white text-[#111111] shadow-2xs font-semibold"
                      : "text-[#666666] hover:text-[#111111]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-xs text-[#333333] leading-relaxed">{vnStyleRecipe.taglineVi}</p>

        <div
          data-testid="vn-beauty-style-recipe"
          className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 text-xs leading-relaxed"
        >
          <div className="space-y-0.5">
            <div className="font-semibold text-[#111111]">Nền mỏng khí hậu nóng ẩm</div>
            <p className="text-[#525252]">{vnStyleRecipe.baseClimateVi}</p>
          </div>
          <div className="space-y-0.5 sm:border-l sm:border-[#EAEAEA] sm:pl-4">
            <div className="font-semibold text-[#111111]">Chân mày gẩy sợi tự nhiên</div>
            <p className="text-[#525252]">{vnStyleRecipe.browsVi}</p>
          </div>
          <div className="space-y-0.5 pt-2.5 border-t border-[#F0F0F0]">
            <div className="font-semibold text-[#111111]">Mắt, bọng mắt &amp; má hồng</div>
            <p className="text-[#525252]">{vnStyleRecipe.eyesAndBlushVi}</p>
          </div>
          <div className="space-y-0.5 pt-2.5 border-t border-[#F0F0F0] sm:border-l sm:border-l-[#EAEAEA] sm:pl-4">
            <div className="font-semibold text-[#111111]">Son lòng môi tôn da sáng răng</div>
            <p className="text-[#525252]">{vnStyleRecipe.lipsVi}</p>
          </div>
        </div>

        <p className="text-[11px] text-[#737373] leading-relaxed">
          <span className="font-semibold text-[#333333]">Tránh lỗi dễ bị già / mốc nền: </span>
          {vnStyleRecipe.avoidVi}
        </p>
      </div>

      {/* Face-Shape Highlight & Contour Plan (Natural Vietnamese Aesthetic) */}
      <div
        data-testid="highlight-contour-plan"
        className="pb-4 border-b border-[#EAEAEA] space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-xs font-bold text-[#111111]">
              Tạo khối &amp; bắt sáng nhẹ cho dáng {highlightContour.faceShapeVi.toLowerCase()}
            </h3>
            <div className="text-[11px] text-[#737373]">{highlightContour.goalVi}</div>
          </div>

          {onShowContourOnFace && (
            <button
              type="button"
              data-testid="show-contour-on-face-btn"
              onClick={onShowContourOnFace}
              className={`min-h-[30px] px-2.5 py-1 rounded-[4px] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                contourActive
                  ? "border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]"
                  : "border-[#D4D4D4] bg-white hover:border-[#111111] text-[#111111]"
              }`}
            >
              <Eye className="w-3 h-3" />
              <span>{contourActive ? "Đang vẽ khối" : "Xem khối trên mặt"}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs leading-relaxed">
          <div className="space-y-0.5">
            <div className="font-semibold text-[#111111]">Đánh bắt sáng (Highlight)</div>
            <p className="text-[#525252]">{highlightContour.highlightZonesVi}</p>
          </div>
          <div className="space-y-0.5 sm:border-l sm:border-[#EAEAEA] sm:pl-4">
            <div className="font-semibold text-[#111111]">Tạo khối nhẹ (Contour)</div>
            <p className="text-[#525252]">{highlightContour.contourZonesVi}</p>
          </div>
        </div>

        <p className="text-[11px] text-[#737373]">
          <span className="font-semibold text-[#333333]">Tông màu gợi ý tự nhiên: </span>
          {highlightContour.productToneVi}
        </p>
      </div>

      {/* Interactive Concern Tabs: Featured + Quick-Pick Common Concerns */}
      <div
        role="tablist"
        aria-label="Chọn chủ đề hướng dẫn trang điểm"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "priority"}
          onClick={() => setActiveTab("priority")}
          className={`min-h-[36px] sm:min-h-[32px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
            activeTab === "priority"
              ? "bg-zinc-900 text-white border-zinc-900 font-semibold"
              : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
          }`}
        >
          Nổi bật cho bạn ({featuredItems.length})
        </button>

        {guide.items.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[36px] sm:min-h-[32px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                active
                  ? "bg-zinc-900 text-white border-zinc-900 font-semibold"
                  : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
              }`}
            >
              {item.quickTabLabel}
            </button>
          );
        })}
      </div>

      {/* Step-by-Step Personalized Makeup Instructions (Hairline Divided, Zero Nested Cards) */}
      <div className="divide-y divide-zinc-100">
        {visibleItems.map((item) => {
          const meta = SEVERITY_META[item.severity];
          const mappedZone = mapConcernToGuideZone(item.id);
          const isShownOnFace = Boolean(mappedZone && activeGuideLayers.includes(mappedZone));

          return (
            <article key={item.id} className="py-4 first:pt-1 last:pb-0 space-y-2.5">
              {/* Kicker + Title + Direct Portrait Overlay Link */}
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px]">
                  <span className="text-zinc-500 font-medium">{item.detectedStatusVi}</span>
                  <span className={`whitespace-nowrap ${meta.className}`}>{meta.label}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-zinc-900 leading-snug">{item.titleVi}</h3>
                  {mappedZone && onShowZoneOnFace && (
                    <button
                      type="button"
                      data-testid={`show-on-face-${item.id}`}
                      onClick={() => onShowZoneOnFace(mappedZone)}
                      className={`min-h-[28px] px-2.5 py-0.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                        isShownOnFace
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : "border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-800"
                      }`}
                    >
                      <Eye className="w-3 h-3" />
                      <span>{isShownOnFace ? "Đang vẽ trên mặt" : "Xem vẽ trên mặt"}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 3 Concrete Numbered Steps */}
              <ol className="space-y-2 text-xs text-zinc-700 leading-relaxed">
                {item.stepsVi.map((step, idx) => {
                  const { lead, detail } = splitStepLead(step);
                  return (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-zinc-400 pt-0.5 shrink-0">
                        0{idx + 1}
                      </span>
                      <span>
                        {lead && <span className="font-semibold text-zinc-900">{lead}: </span>}
                        {detail}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {/* Tailored Product/Color Note + What to Avoid */}
              <div className="pt-1 space-y-1 text-xs leading-relaxed">
                <p className="text-zinc-800">
                  <span className="font-semibold text-zinc-900">Hợp tông da bạn: </span>
                  {item.shadePickVi}
                </p>
                <p className="text-zinc-500">
                  <span className="font-semibold text-zinc-700">Tránh lỗi này: </span>
                  {item.avoidVi}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
