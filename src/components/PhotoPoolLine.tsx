import { Layers, X } from "lucide-react";
import type { PhotoPoolResult } from "../lib/beauty/photoPool";

interface PhotoPoolLineProps {
  pool: PhotoPoolResult;
  /** Once true the prompt never comes back this session. */
  dismissed: boolean;
  isChecking: boolean;
  onAdd: () => void;
  onDismiss: () => void;
  onRemove: (index: number) => void;
}

/**
 * One small, quiet line about the photo pool. Never blocks the screen and never pops up:
 * the add button appears only while the state is "need_more" and the user has not dismissed it.
 */
export function PhotoPoolLine({
  pool,
  dismissed,
  isChecking,
  onAdd,
  onDismiss,
  onRemove,
}: PhotoPoolLineProps) {
  const showPrompt = pool.state === "need_more" && !dismissed;
  const left = pool.photos.filter((p) => !p.used);
  if (!showPrompt && pool.photos.length < 2) return null;

  return (
    <div
      data-testid="photo-pool-line"
      className="shrink-0 border border-[#0D0D0D]/15 bg-[#FAFAF7] px-2.5 py-1.5 text-[11px] sm:text-xs text-[#52524E] leading-snug"
    >
      {showPrompt && (
        <div className="flex items-start gap-2">
          <p className="flex-1 min-w-0">
            {pool.nextTipVi ?? ""}
            {pool.giveUpVi ? ` ${pool.giveUpVi}` : ""}
          </p>
          <button
            type="button"
            data-testid="photo-pool-add-btn"
            disabled={isChecking}
            onClick={onAdd}
            className="shrink-0 min-h-[30px] px-2 border border-[#0D0D0D] bg-white text-[#0D0D0D] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-[#0D0D0D] hover:text-white disabled:opacity-60"
          >
            <Layers className="w-3.5 h-3.5" />
            {isChecking ? "Đang ghép…" : "Thêm 1 ảnh để chắc hơn"}
          </button>
          <button
            type="button"
            data-testid="photo-pool-dismiss-btn"
            aria-label="Không nhắc nữa"
            onClick={onDismiss}
            className="shrink-0 min-h-[30px] px-1 cursor-pointer hover:text-[#0D0D0D]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {pool.photos.length >= 2 && (
        <details className={showPrompt ? "mt-1" : ""}>
          <summary className="cursor-pointer">
            Đã ghép {pool.mergedCount}/{pool.photos.length} ảnh
            {left.length > 0 ? ` · ${left.length} ảnh chưa dùng` : ""}
          </summary>
          <ul className="mt-1 space-y-1">
            {pool.photos.map((p) => (
              <li key={p.index} className="flex items-start gap-2">
                <span className="flex-1 min-w-0">
                  Ảnh {p.index + 1}: {p.used ? "đã dùng" : `chưa dùng — ${p.reasonVi ?? ""}`}
                </span>
                <button
                  type="button"
                  data-testid={`photo-pool-remove-${p.index}`}
                  onClick={() => onRemove(p.index)}
                  className="shrink-0 underline cursor-pointer hover:text-[#0D0D0D]"
                >
                  Xóa ảnh
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
