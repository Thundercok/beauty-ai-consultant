import React from "react";

export const PortraitSkeleton: React.FC<{
  className?: string;
  variant?: "light" | "studio";
  statusMessage?: string;
}> = ({ className = "", variant = "light", statusMessage = "Đang đọc ảnh…" }) => {
  const isStudio = variant === "studio";
  return (
    <div
      role="status"
      aria-label={statusMessage}
      className={`w-full flex flex-col items-center justify-center p-6 aspect-[4/5] max-h-[340px] sm:max-h-[420px] border-2 border-[#0D0D0D] zine-shadow ${
        isStudio ? "bg-[#0D0D0D]" : "bg-[#F5F4F0]"
      } ${className}`}
    >
      <div className="relative w-36 h-44 sm:w-44 sm:h-52 border-2 border-[#0D0D0D]/40 flex flex-col items-center justify-center">
        <span className="absolute -top-1 -left-1 w-3 h-3 border-t-2 border-l-2 border-[#E11D2E]" />
        <span className="absolute -top-1 -right-1 w-3 h-3 border-t-2 border-r-2 border-[#E11D2E]" />
        <span className="absolute -bottom-1 -left-1 w-3 h-3 border-b-2 border-l-2 border-[#E11D2E]" />
        <span className="absolute -bottom-1 -right-1 w-3 h-3 border-b-2 border-r-2 border-[#E11D2E]" />
        <div
          className={`w-16 h-20 sm:w-20 sm:h-24 ${
            isStudio ? "bg-white/12 animate-pulse" : "skeleton-shimmer"
          }`}
        />
      </div>

      <div
        className={`mt-4 font-mono text-[11px] font-medium tracking-wider ${
          isStudio ? "text-white/75" : "text-[#52524E]"
        }`}
      >
        {statusMessage}
      </div>
    </div>
  );
};

export const ResultsSkeleton: React.FC = () => {
  return (
    <div
      role="status"
      aria-label="Đang phân tích tông da và gợi ý màu"
      className="space-y-4"
    >
      <div className="bg-white border-2 border-[#0D0D0D] zine-shadow p-5 sm:p-6 space-y-5">
        <div className="space-y-3">
          <div className="h-3 w-40 skeleton-shimmer" />
          <div className="h-8 w-56 sm:w-64 skeleton-shimmer" />
          <div className="h-8 w-44 bg-[#E11D2E]/20" />
          <div className="space-y-2 pt-1">
            <div className="h-3.5 w-full skeleton-shimmer" />
            <div className="h-3.5 w-5/6 skeleton-shimmer" />
          </div>
        </div>

        <div className="pt-4 border-t-2 border-[#0D0D0D] grid grid-cols-3 gap-2.5">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="border-2 border-[#0D0D0D] zine-shadow-sm overflow-hidden">
              <div className="h-14 w-full skeleton-shimmer" />
              <div className="p-2 bg-white space-y-1.5">
                <div className="h-3 w-14 skeleton-shimmer" />
                <div className="h-2.5 w-12 skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <span className="sr-only">Đang phân tích tông da và gợi ý màu trang điểm...</span>
    </div>
  );
};
