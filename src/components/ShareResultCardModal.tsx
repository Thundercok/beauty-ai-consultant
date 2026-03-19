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
      className="fixed inset-0 z-50 bg-[#1F1B18]/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#FAF7F2] w-full sm:max-w-[820px] max-h-[94dvh] rounded-t-3xl sm:rounded-3xl border border-[#E6DFD3] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#E6DFD3] flex items-center justify-between gap-3 shrink-0">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A64B3E]">
              Thẻ bảng màu tạp chí
            </div>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#1F1B18]">
              Chia sẻ kết quả với bạn bè
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thẻ chia sẻ"
            className="w-10 h-10 rounded-full hover:bg-[#F3EEE6] flex items-center justify-center text-[#1F1B18] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          {/* Live High-Res Canvas Preview */}
          <div className="md:col-span-6 flex items-center justify-center bg-[#F3EEE6] rounded-2xl border border-[#E6DFD3] p-4">
            <canvas
              ref={canvasRef}
              data-testid="share-card-canvas"
              className="w-auto max-w-full max-h-[46vh] md:max-h-[56vh] rounded-xl shadow-md border border-[#E6DFD3]"
            />
          </div>

          {/* Controls */}
          <div className="md:col-span-6 space-y-4">
            <div className="bg-white rounded-2xl border border-[#E6DFD3] p-4 space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#1F1B18]">Khổ ảnh chia sẻ</div>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F3EEE6] rounded-xl">
                  {(["story_9_16", "post_4_5"] as const).map((id) => {
                    const active = aspect === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`share-aspect-${id}`}
                        aria-pressed={active}
                        onClick={() => setAspect(id)}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                            : "text-[#746A61] hover:text-[#1F1B18]"
                        }`}
                      >
                        {SHARE_CARD_DIMENSIONS[id].labelVi}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-[#EFE9DF]">
                <div className="text-xs font-semibold text-[#1F1B18]">Quyền riêng tư</div>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F3EEE6] rounded-xl">
                  <button
                    type="button"
                    data-testid="share-mode-with-portrait"
                    aria-pressed={includePortrait}
                    onClick={() => setIncludePortrait(true)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      includePortrait
                        ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                        : "text-[#746A61] hover:text-[#1F1B18]"
                    }`}
                  >
                    Kèm ảnh chân dung
                  </button>
                  <button
                    type="button"
                    data-testid="share-mode-palette-only"
                    aria-pressed={!includePortrait}
                    onClick={() => setIncludePortrait(false)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      !includePortrait
                        ? "bg-white text-[#1F1B18] font-semibold shadow-2xs"
                        : "text-[#746A61] hover:text-[#1F1B18]"
                    }`}
                  >
                    Chỉ bảng màu
                  </button>
                </div>
                <p className="text-[11px] text-[#746A61] leading-relaxed">
                  Chọn &ldquo;Chỉ bảng màu&rdquo; nếu bạn muốn gửi bạn bè hoặc thợ làm tóc mà không lộ khuôn mặt.
                </p>
              </div>

              {includePortrait && activeVirtualMakeup && (
                <div className="pt-2 border-t border-[#EFE9DF] flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#1F1B18]">Kèm lớp makeup đang thử</div>
                    {activeLookNote && (
                      <div className="text-[11px] text-[#746A61] truncate max-w-[220px]">
                        {activeLookNote}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeMakeup}
                    onClick={() => setIncludeMakeup((v) => !v)}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                      includeMakeup ? "bg-[#A64B3E]" : "bg-[#D9D0C3]"
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                        includeMakeup ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              )}
              {roastTeaser && fixTeaser && (
                <div className="pt-2 border-t border-[#EFE9DF] flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#1F1B18]">
                      Thêm ghi chú ngắn lên thẻ
                    </div>
                    <div className="text-[11px] text-[#746A61]">
                      Hiển thị tóm tắt lưu ý và gợi ý điều chỉnh trên ảnh kết quả.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    data-testid="share-toggle-roast-recap"
                    aria-checked={includeRoastRecap}
                    onClick={() => setIncludeRoastRecap((v) => !v)}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                      includeRoastRecap ? "bg-[#A64B3E]" : "bg-[#D9D0C3]"
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                        includeRoastRecap ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>

            {statusMessage && (
              <div className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E6DFD3] text-xs font-medium text-[#1F1B18] flex items-center gap-2">
                <Check className="w-4 h-4 text-[#A64B3E] shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="share-card-download-btn"
                onClick={() => void handleAction("download")}
                className="min-h-[44px] px-4 py-2.5 rounded-full bg-[#A64B3E] hover:bg-[#8D3D32] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Tải ảnh PNG</span>
              </button>

              <button
                type="button"
                data-testid="share-card-native-share-btn"
                onClick={() => void handleAction(supportsNativeShare ? "share" : "download")}
                className="min-h-[44px] px-4 py-2.5 rounded-full border border-[#D7CEC0] bg-white hover:border-[#1F1B18] text-[#1F1B18] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>{supportsNativeShare ? "Chia sẻ ngay" : "Lưu gửi bạn bè"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
