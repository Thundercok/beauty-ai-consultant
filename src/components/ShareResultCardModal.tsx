import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, Share2, X } from "lucide-react";
import {
  SHARE_CARD_DIMENSIONS,
  buildShareCardSpec,
  exportOrShareCanvasCard,
  renderShareCardToCanvas,
  type ShareCardAspect,
  type ShareCardSwatch,
} from "../lib/beauty/shareCard";
import {
  applyVirtualMakeupToRgba,
  type VirtualMakeupOptions,
} from "../lib/beauty/virtualMakeup";
import type { ConsultationReport, FaceLandmarksBox, OccasionType } from "../lib/beauty/types";

interface ShareResultCardModalProps {
  open: boolean;
  onClose: () => void;
  report: ConsultationReport | null;
  faceBox: FaceLandmarksBox;
  occasion: OccasionType;
  swatches: ShareCardSwatch[];
  activeVirtualMakeup?: VirtualMakeupOptions | null;
  activeLookNote?: string | null;
  roastTeaser?: string | null;
  fixTeaser?: string | null;
  onNotify?: (message: string) => void;
}

export const ShareResultCardModal: React.FC<ShareResultCardModalProps> = ({
  open,
  onClose,
  report,
  faceBox,
  occasion,
  swatches,
  activeVirtualMakeup = null,
  activeLookNote = null,
  roastTeaser = null,
  fixTeaser = null,
  onNotify,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [aspect, setAspect] = useState<ShareCardAspect>("story_9_16");
  const [includePortrait, setIncludePortrait] = useState(true);
  const [includeMakeup, setIncludeMakeup] = useState(Boolean(activeVirtualMakeup));
  const [includeRoastRecap, setIncludeRoastRecap] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setIncludeMakeup(Boolean(activeVirtualMakeup));
    setStatusMessage(null);
  }, [open, activeVirtualMakeup]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const renderedPortraitRgba = useMemo(() => {
    if (!open || !report || !includePortrait) return null;
    if (includeMakeup && activeVirtualMakeup) {
      return applyVirtualMakeupToRgba(
        report.correctedRgba,
        report.width,
        report.height,
        report.neuralLandmarks,
        report.skinMask,
        faceBox,
        activeVirtualMakeup
      );
    }
    return report.correctedRgba;
  }, [open, report, includePortrait, includeMakeup, activeVirtualMakeup, faceBox]);

  const cardSpec = useMemo(() => {
    if (!report) return null;
    return buildShareCardSpec({
      report,
      aspect,
      includePortrait,
      includeMakeup: Boolean(includeMakeup && activeVirtualMakeup),
      occasion,
      swatches,
      activeLookNote: includeMakeup ? activeLookNote : null,
      includeRoastRecap,
      roastTeaser,
      fixTeaser,
    });
  }, [
    report,
    aspect,
    includePortrait,
    includeMakeup,
    activeVirtualMakeup,
    occasion,
    swatches,
    activeLookNote,
    includeRoastRecap,
    roastTeaser,
    fixTeaser,
  ]);

  useEffect(() => {
    if (!open || !canvasRef.current || !cardSpec || !report) return;
    renderShareCardToCanvas(
      canvasRef.current,
      cardSpec,
      renderedPortraitRgba
        ? { rgba: renderedPortraitRgba, width: report.width, height: report.height }
        : null
    );
  }, [open, cardSpec, renderedPortraitRgba, report]);

  if (!open || !report || !cardSpec) return null;

  const handleAction = async (mode: "download" | "share") => {
    if (!canvasRef.current) return;
    const res = await exportOrShareCanvasCard(
      canvasRef.current,
      cardSpec.filename,
      cardSpec.headline,
      mode
    );
    if (res === "shared") {
      setStatusMessage("Đã mở bảng chia sẻ");
      onNotify?.("Đã chia sẻ thẻ bảng màu");
    } else if (res === "downloaded") {
      setStatusMessage("Đã tải ảnh PNG độ nét cao");
      onNotify?.("Đã tải thẻ kết quả PNG");
    } else if (res === "cancelled") {
      setStatusMessage(null);
    } else {
      setStatusMessage("Không thể xuất ảnh trên trình duyệt này");
    }
  };

  const supportsNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div
      data-testid="share-result-card-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Tạo thẻ kết quả để chia sẻ"
      className="fixed inset-0 z-50 bg-[#0D0D0D]/65 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#F5F4F0] w-full sm:max-w-[820px] max-h-[94dvh] border border-[#0D0D0D] overflow-hidden flex flex-col animate-view-enter">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#0D0D0D]/20 flex items-center justify-between gap-3 shrink-0">
          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#C81D2E]">
              Thẻ kết quả
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0D0D0D]">
              Xuất bảng màu cá nhân
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thẻ chia sẻ"
            className="w-8 h-8 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] hover:bg-[#0D0D0D] hover:text-white flex items-center justify-center text-[#0D0D0D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          {/* Live High-Res Canvas Preview */}
          <div className="md:col-span-6 flex items-center justify-center bg-[#ECEAE4] border border-[#0D0D0D]/25 p-4">
            <canvas
              ref={canvasRef}
              data-testid="share-card-canvas"
              className="w-auto max-w-full max-h-[46vh] md:max-h-[56vh] border border-[#0D0D0D]"
            />
          </div>

          {/* Controls */}
          <div className="md:col-span-6 space-y-4">
            {/* Highlighted Skin Tone & Lipstick Shade Summary */}
            <div
              data-testid="share-card-skin-lip-summary"
              className="grid grid-cols-2 gap-2.5"
            >
              <div className="bg-white border border-[#0D0D0D]/30 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10px] font-semibold text-[#52524E]">
                  <span>TÔNG DA</span>
                  <span className="tabular-nums">{cardSpec.skinTone.hex}</span>
                </div>
                <div
                  className="h-6 w-full border border-[#0D0D0D]/30"
                  style={{ backgroundColor: cardSpec.skinTone.hex }}
                  aria-hidden="true"
                />
                <div className="text-xs font-bold text-[#0D0D0D] truncate">
                  {cardSpec.skinTone.labelVi}
                </div>
                <div className="text-[10px] text-[#52524E] truncate">
                  {cardSpec.skinTone.undertoneVi}
                </div>
              </div>

              <div className="bg-white border border-[#0D0D0D]/30 border-t-2 border-t-[#C81D2E] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10px] font-semibold text-[#C81D2E]">
                  <span>SẮC ĐỘ SON</span>
                  <span className="text-[#0D0D0D] tabular-nums">{cardSpec.lipHighlight.hex}</span>
                </div>
                <div className="h-6 w-full border border-[#0D0D0D]/30 flex overflow-hidden" aria-hidden="true">
                  <span
                    className="w-[28%] h-full border-r border-[#0D0D0D]/30"
                    style={{ backgroundColor: cardSpec.lipHighlight.baseHex }}
                  />
                  <span
                    className="flex-1 h-full"
                    style={{ backgroundColor: cardSpec.lipHighlight.hex }}
                  />
                </div>
                <div className="text-xs font-bold text-[#0D0D0D] truncate">
                  {cardSpec.lipHighlight.shadeLabel}
                </div>
                <div className="text-[10px] text-[#52524E] truncate">
                  {cardSpec.lipHighlight.finishVi}
                </div>
              </div>
            </div>

            <div className="bg-white border border-[#0D0D0D]/25 p-4 space-y-4">
              <div className="space-y-2">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0D0D0D]">
                  Khổ ảnh
                </div>
                <div className="grid grid-cols-2 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                  {(["story_9_16", "post_4_5"] as const).map((id) => {
                    const active = aspect === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`share-aspect-${id}`}
                        aria-pressed={active}
                        onClick={() => setAspect(id)}
                        className={`min-h-[38px] px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                          active
                            ? "bg-[#0D0D0D] text-white font-semibold"
                            : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                        }`}
                      >
                        {SHARE_CARD_DIMENSIONS[id].labelVi}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-[#0D0D0D]/15">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0D0D0D]">
                  Hiển thị ảnh
                </div>
                <div className="grid grid-cols-2 border border-[#0D0D0D]/30 divide-x divide-[#0D0D0D]/20 bg-white">
                  <button
                    type="button"
                    data-testid="share-mode-with-portrait"
                    aria-pressed={includePortrait}
                    onClick={() => setIncludePortrait(true)}
                    className={`min-h-[38px] px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                      includePortrait
                        ? "bg-[#0D0D0D] text-white font-semibold"
                        : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                    }`}
                  >
                    Kèm ảnh mặt
                  </button>
                  <button
                    type="button"
                    data-testid="share-mode-palette-only"
                    aria-pressed={!includePortrait}
                    onClick={() => setIncludePortrait(false)}
                    className={`min-h-[38px] px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                      !includePortrait
                        ? "bg-[#0D0D0D] text-white font-semibold"
                        : "bg-white text-[#52524E] hover:text-[#0D0D0D] font-medium"
                    }`}
                  >
                    Chỉ bảng màu
                  </button>
                </div>
                <p className="text-[11px] text-[#52524E] leading-relaxed">
                  Chọn &ldquo;Chỉ bảng màu&rdquo; nếu muốn gửi thợ tóc hoặc bạn bè mà không hiện mặt.
                </p>
              </div>

              {includePortrait && activeVirtualMakeup && (
                <div className="pt-3 border-t border-[#0D0D0D]/15 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#0D0D0D]">Kèm lớp makeup đang thử</div>
                    {activeLookNote && (
                      <div className="text-[11px] text-[#52524E] truncate max-w-[220px]">
                        {activeLookNote}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeMakeup}
                    onClick={() => setIncludeMakeup((v) => !v)}
                    className={`w-11 h-6 border border-[#0D0D0D]/40 transition-colors p-0.5 cursor-pointer shrink-0 ${
                      includeMakeup ? "bg-[#0D0D0D]" : "bg-[#ECEAE4]"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 bg-white border border-[#0D0D0D]/40 transition-transform ${
                        includeMakeup ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              )}
              {roastTeaser && fixTeaser && (
                <div className="pt-3 border-t border-[#0D0D0D]/15 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#0D0D0D]">
                      In ghi chú nhận xét lên thẻ
                    </div>
                    <div className="text-[11px] text-[#52524E]">
                      Hiện tóm tắt điểm cần sửa → cách chỉnh trên thẻ.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    data-testid="share-toggle-roast-recap"
                    aria-checked={includeRoastRecap}
                    onClick={() => setIncludeRoastRecap((v) => !v)}
                    className={`w-11 h-6 border border-[#0D0D0D]/40 transition-colors p-0.5 cursor-pointer shrink-0 ${
                      includeRoastRecap ? "bg-[#0D0D0D]" : "bg-[#ECEAE4]"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 bg-white border border-[#0D0D0D]/40 transition-transform ${
                        includeRoastRecap ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>

            {statusMessage && (
              <div className="px-3.5 py-2.5 bg-white border border-[#0D0D0D]/30 text-xs font-semibold text-[#0D0D0D] flex items-center gap-2">
                <Check className="w-4 h-4 text-[#C81D2E] shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="share-card-download-btn"
                onClick={() => void handleAction("download")}
                className="min-h-[42px] px-4 py-2 border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-[#C81D2E] hover:border-[#C81D2E] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Tải ảnh PNG</span>
              </button>

              <button
                type="button"
                data-testid="share-card-native-share-btn"
                onClick={() => void handleAction(supportsNativeShare ? "share" : "download")}
                className="min-h-[42px] px-4 py-2 border border-[#0D0D0D]/40 hover:border-[#0D0D0D] bg-white hover:bg-[#ECEAE4] text-[#0D0D0D] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-[#C81D2E]" />
                <span>{supportsNativeShare ? "Chia sẻ ngay" : "Lưu gửi bạn bè"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
