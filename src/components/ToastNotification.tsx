import React from "react";
import { CheckCircle2, Heart, SlidersHorizontal, Sparkles } from "lucide-react";

export type ToastTone = "success" | "heart" | "setting" | "info";

export interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

interface ToastNotificationProps {
  toast: ToastMessage | null;
}

const ICON_MAP: Record<ToastTone, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  heart: Heart,
  setting: SlidersHorizontal,
  info: Sparkles,
};

const ACCENT_MAP: Record<ToastTone, string> = {
  success: "text-white",
  heart: "text-[#E11D2E]",
  setting: "text-[#F5F4F0]",
  info: "text-white",
};

export const ToastNotification: React.FC<ToastNotificationProps> = ({ toast }) => {
  if (!toast) return null;

  const Icon = ICON_MAP[toast.tone];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="floating-toast"
      className="fixed bottom-[72px] md:bottom-6 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 w-full flex justify-center"
    >
      <div
        key={toast.id}
        className="animate-view-enter inline-flex items-center gap-2 max-w-[360px] bg-[#0D0D0D] text-white px-4 py-2.5 border-2 border-[#0D0D0D] shadow-[4px_4px_0_#E11D2E]"
      >
        <Icon
          className={`w-4 h-4 shrink-0 ${ACCENT_MAP[toast.tone]} ${
            toast.tone === "heart" ? "fill-[#E11D2E]" : ""
          }`}
          aria-hidden="true"
        />
        <span className="text-xs font-semibold leading-snug truncate">{toast.text}</span>
      </div>
    </div>
  );
};
