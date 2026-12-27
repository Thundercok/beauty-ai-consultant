import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  CheckCircle2,
  ExternalLink,
  Heart,
  ImagePlus,
  Pipette,
  ScanFace,
  Search,
  X,
  XCircle,
} from "lucide-react";
import {
  catalogToMatchedProduct,
  evaluatePrePurchaseShade,
  sampleSwatchColorFromRgba,
  searchCheckerCatalog,
  type CheckerProductCategory,
} from "../lib/beauty/prePurchaseChecker";
import { buildVnShopLinks, estimateProductPriceVn } from "../lib/beauty/vnBeautyGuide";
import type { AnalysisValidity } from "../lib/beauty/analysisValidity";
import type {
  CatalogProduct,
  ConsultationReport,
  MatchedProduct,
  ProductTexture,
} from "../lib/beauty/types";

interface ShadeCheckerViewProps {
  products: CatalogProduct[];
  report: ConsultationReport | null;
  savedIds: Set<number>;
  onToggleSave: (id: number) => void;
  onTryProduct: (product: MatchedProduct) => void;
  onCompareProducts?: (productA: MatchedProduct, productB: MatchedProduct) => void;
  onRequestAnalysis: () => void;
  /** Validity of the analysed photo; anything but "ok" withholds the verdict. */
  analysisValidity?: AnalysisValidity | null;
}

type InputMode = "search" | "swatch";

const QUICK_SEARCH_TERMS = [
  "Romand 25",
  "Black Rouge A12",
  "Merzy V6",
  "3CE",
  "Peripera",
];

const CATEGORY_FILTER_OPTIONS: Array<{ id: CheckerProductCategory | "all"; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "lipstick", label: "Son môi" },
  { id: "blush", label: "Má hồng" },
  { id: "eyeshadow", label: "Phấn mắt" },
];

const SWATCH_CATEGORY_OPTIONS: Array<{ id: CheckerProductCategory; label: string }> = [
  { id: "lipstick", label: "Son môi" },
  { id: "blush", label: "Má hồng" },
  { id: "eyeshadow", label: "Phấn mắt" },
];

const SWATCH_TEXTURE_OPTIONS: Array<{ id: ProductTexture; label: string }> = [
  { id: "glossy", label: "Tint bóng" },
  { id: "satin", label: "Kem nhung" },
  { id: "matte", label: "Son lì" },
];

const DEMO_SWATCH_STRIPES = [
  { label: "Hồng lạnh", hex: "#B86578" },
  { label: "Đỏ gạch", hex: "#A33B2E" },
  { label: "Cam cháy", hex: "#D26B3E" },
  { label: "Hồng đất", hex: "#C27D7B" },
];

function drawDemoSwatchBoard(canvas: HTMLCanvasElement) {
  const w = 360;
  const h = 216;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  // Soft neutral paper-skin backdrop representing a wrist/arm swatch sheet
  ctx.fillStyle = "#EDE4DA";
  ctx.fillRect(0, 0, w, h);

  const marginX = 24;
  const gap = 14;
  const colW = Math.floor((w - marginX * 2 - gap * 3) / 4);
  const topY = 26;
  const barH = 148;

  DEMO_SWATCH_STRIPES.forEach((stripe, idx) => {
    const x = marginX + idx * (colW + gap);
    ctx.fillStyle = stripe.hex;
    ctx.fillRect(x, topY, colW, barH);

    // Subtle matte pigment grain + top sheen strip (tests glare rejection!)
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(x + 8, topY + 12, Math.max(4, Math.floor(colW * 0.12)), barH - 24);

    ctx.fillStyle = "#2E2B28";
    ctx.font = "600 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(stripe.label, x + colW / 2, topY + barH + 22);
  });
}

export const ShadeCheckerView: React.FC<ShadeCheckerViewProps> = ({
  products,
  report,
  savedIds,
  onToggleSave,
  onTryProduct,
  onCompareProducts,
  onRequestAnalysis,
  analysisValidity = null,
}) => {
  const [inputMode, setInputMode] = useState<InputMode>("search");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchCategory, setSearchCategory] = useState<CheckerProductCategory | "all">("all");

  const eligibleProducts = useMemo(
    () =>
      products.filter((p) => {
        const t = p.product_type.trim().toLowerCase();
        return t === "lipstick" || t === "blush" || t === "eyeshadow";
      }),
    [products]
  );

  const searchResults = useMemo(
    () => searchCheckerCatalog(products, searchQuery, searchCategory, 28),
    [products, searchQuery, searchCategory]
  );

  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const verdictCardRef = useRef<HTMLDivElement | null>(null);

  const selectedProduct: CatalogProduct | null = useMemo(() => {
    if (selectedProductId !== null) {
      const exact = eligibleProducts.find((p) => p.id === selectedProductId);
      if (exact) return exact;
    }
    return searchResults[0] ?? eligibleProducts[0] ?? null;
  }, [eligibleProducts, searchResults, selectedProductId]);

  const handleSelectProductRow = useCallback((id: number) => {
    setSelectedProductId(id);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      window.requestAnimationFrame(() => {
        verdictCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  }, []);

  // Swatch photo picker state
  const swatchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const swatchFileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedSwatchUrl, setUploadedSwatchUrl] = useState<string | null>(null);
  const [swatchCategory, setSwatchCategory] = useState<CheckerProductCategory>("lipstick");
  const [swatchTexture, setSwatchTexture] = useState<ProductTexture>("glossy");
  const [sampledSwatchHex, setSampledSwatchHex] = useState<string>(DEMO_SWATCH_STRIPES[0].hex);
  const [swatchReadFailed, setSwatchReadFailed] = useState(false);
  const [crosshairNorm, setCrosshairNorm] = useState<{ x: number; y: number }>({
    x: 0.16,
    y: 0.46,
  });

  // Render either uploaded swatch screenshot or built-in demo swatch card onto canvas
  useEffect(() => {
    if (inputMode !== "swatch") return;
    const canvas = swatchCanvasRef.current;
    if (!canvas) return;

    if (!uploadedSwatchUrl) {
      drawDemoSwatchBoard(canvas);
      return;
    }

    const img = new Image();
    img.onload = () => {
      const maxW = 480;
      const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
      const w = Math.max(80, Math.round(img.naturalWidth * scale));
      const h = Math.max(80, Math.round(img.naturalHeight * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const id = ctx.getImageData(0, 0, w, h);
      const sampled = sampleSwatchColorFromRgba(id.data, w, h, 0.5, 0.5, 8);
      if (!sampled) {
        setSwatchReadFailed(true);
        return;
      }
      setSwatchReadFailed(false);
      setSampledSwatchHex(sampled.hex);
      setCrosshairNorm({ x: 0.5, y: 0.5 });
    };
    img.src = uploadedSwatchUrl;
  }, [inputMode, uploadedSwatchUrl]);

  useEffect(() => {
    return () => {
      if (uploadedSwatchUrl) URL.revokeObjectURL(uploadedSwatchUrl);
    };
  }, [uploadedSwatchUrl]);

  const handleUploadSwatchFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      const nextUrl = URL.createObjectURL(file);
      setUploadedSwatchUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    },
    []
  );

  const handleSampleCanvasAtClientPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = swatchCanvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
    const normY = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const sampled = sampleSwatchColorFromRgba(id.data, canvas.width, canvas.height, normX, normY, 8);
    if (!sampled) {
      setSwatchReadFailed(true);
      return;
    }
    setSwatchReadFailed(false);
    setSampledSwatchHex(sampled.hex);
    setCrosshairNorm({ x: normX, y: normY });
  }, []);

  const verdict = useMemo(
    () =>
      evaluatePrePurchaseShade({
        mode: inputMode === "search" ? "catalog" : "swatch",
        product: inputMode === "search" ? selectedProduct : null,
        swatchHex: sampledSwatchHex,
        category: swatchCategory,
        texture: swatchTexture,
        report,
        catalog: products,
        analysisValidity,
      }),
    [inputMode, selectedProduct, sampledSwatchHex, swatchCategory, swatchTexture, report, products, analysisValidity]
  );

  const shopLinks = useMemo(() => {
    if (verdict.checkedProduct) {
      return buildVnShopLinks(
        verdict.checkedProduct.brand,
        verdict.checkedProduct.product_name,
        verdict.checkedProduct.shade_name
      );
    }
    const closest = verdict.closestCatalogMatches[0]?.product;
    if (closest) {
      return buildVnShopLinks(closest.brand, closest.product_name, closest.shade_name);
    }
    return null;
  }, [verdict]);

  const isUnclear = Boolean(verdict.unclear);
  const verdictStyle = useMemo(() => {
    if (isUnclear) {
      return {
        bannerBg: "bg-[#FAF9F6] border-[#0D0D0D]/20 text-[#0D0D0D]",
        stampBg: "bg-[#52524E] text-white",
        Icon: Pipette,
      };
    }
    if (verdict.verdictTier === "buy") {
      return {
        bannerBg: "bg-[#ECFDF5] border-[#047857]/35 text-[#065F46]",
        stampBg: "bg-[#047857] text-white",
        Icon: CheckCircle2,
      };
    }
    if (verdict.verdictTier === "consider") {
      return {
        bannerBg: "bg-[#FFFBEB] border-[#B45309]/35 text-[#92400E]",
        stampBg: "bg-[#B45309] text-white",
        Icon: AlertTriangle,
      };
    }
    if (verdict.verdictTier === "skip") {
      return {
        bannerBg: "bg-[#FFF1F2] border-[#C81D2E]/35 text-[#9F1239]",
        stampBg: "bg-[#C81D2E] text-white",
        Icon: XCircle,
      };
    }
    return {
      bannerBg: "bg-[#FAF9F6] border-[#0D0D0D]/20 text-[#0D0D0D]",
      stampBg: "bg-[#0D0D0D] text-white",
      Icon: Pipette,
    };
  }, [verdict.verdictTier, isUnclear]);

  const VerdictIcon = verdictStyle.Icon;

  const tryTargetProduct: MatchedProduct | null = useMemo(() => {
    if (verdict.checkedMatchedProduct) return verdict.checkedMatchedProduct;
    const closest = verdict.closestCatalogMatches[0];
    if (!closest) return null;
    return catalogToMatchedProduct(closest.product, verdict.score, closest.deltaE, verdict.renderedHex);
  }, [verdict]);

  return (
    <section
      data-testid="shade-checker-view"
      aria-label="Kiểm tra màu mỹ phẩm trước khi mua"
      className="space-y-4 w-full"
    >
      {/* Editorial Intro Header */}
      <div className="bg-white border border-[#0D0D0D] px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#0D0D0D] tracking-tight leading-snug text-balance">
            Kiểm tra màu trước khi mua
          </h1>
          <p className="text-xs text-[#52524E] mt-0.5 leading-relaxed">
            Gõ tên son/màu bạn định chốt trên Shopee, Hasaki hoặc chấm màu trực tiếp từ ảnh swatch để xem có hợp da không.
          </p>
        </div>
      </div>

      {/* Responsive 2-Column Editorial Split (440px Input | Flexible Verdict & Safer Dupes) */}
      <div className="grid grid-cols-1 lg:grid-cols-[420px_1fr] gap-4 lg:gap-5 items-start">
        {/* LEFT COLUMN: SEARCH OR PHOTO SWATCH PICKER */}
        <div className="bg-white border border-[#0D0D0D] overflow-hidden">
          {/* 2-Tab Input Mode Switcher */}
          <div
            role="tablist"
            aria-label="Cách chọn màu cần kiểm tra"
            className="grid grid-cols-2 border-b border-[#0D0D0D] divide-x divide-[#0D0D0D]"
          >
            <button
              type="button"
              role="tab"
              data-testid="checker-mode-search"
              aria-selected={inputMode === "search"}
              onClick={() => setInputMode("search")}
              className={`min-h-[44px] px-3 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                inputMode === "search"
                  ? "bg-[#0D0D0D] text-white"
                  : "bg-[#FAF9F6] text-[#52524E] hover:text-[#0D0D0D]"
              }`}
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>Tìm tên son / màu</span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="checker-mode-swatch"
              aria-selected={inputMode === "swatch"}
              onClick={() => setInputMode("swatch")}
              className={`min-h-[44px] px-3 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                inputMode === "swatch"
                  ? "bg-[#0D0D0D] text-white"
                  : "bg-[#FAF9F6] text-[#52524E] hover:text-[#0D0D0D]"
              }`}
            >
              <Pipette className="w-3.5 h-3.5 shrink-0" />
              <span>Chấm màu từ ảnh</span>
            </button>
          </div>

          {inputMode === "search" ? (
            <div className="p-3.5 sm:p-4 space-y-3">
              {/* Search Box */}
              <div className="relative">
                <Search className="w-4 h-4 text-[#6E6D68] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="checker-search-input"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSelectedProductId(null);
                  }}
                  placeholder="Tìm hãng hoặc mã màu (vd: Romand 25, A12)..."
                  aria-label="Tìm tên hãng hoặc mã màu cần kiểm tra"
                  className="w-full min-h-[44px] pl-9 pr-9 py-2 bg-[#FAF9F6] border border-[#0D0D0D]/30 focus:border-[#0D0D0D] focus:bg-white text-sm text-[#0D0D0D] placeholder:text-[#787771] outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedProductId(null);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[#52524E] hover:text-[#0D0D0D] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Category Filter Strip */}
              <div className="grid grid-cols-4 border border-[#0D0D0D]/20 divide-x divide-[#0D0D0D]/15 bg-[#FAF9F6]">
                {CATEGORY_FILTER_OPTIONS.map((opt) => {
                  const active = searchCategory === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSearchCategory(opt.id);
                        setSelectedProductId(null);
                      }}
                      className={`min-h-[36px] px-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? "bg-[#0D0D0D] text-white"
                          : "text-[#52524E] hover:text-[#0D0D0D] hover:bg-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Quick Viral Shade Shortcuts */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#6E6D68] mr-0.5">Hay hỏi:</span>
                {QUICK_SEARCH_TERMS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setSearchQuery(term);
                      setSearchCategory("all");
                      setSelectedProductId(null);
                    }}
                    className="min-h-[32px] px-2 py-1 border border-[#0D0D0D]/20 bg-white hover:border-[#0D0D0D] text-[11px] font-medium text-[#0D0D0D] whitespace-nowrap cursor-pointer transition-colors"
                  >
                    {term}
                  </button>
                ))}
              </div>

              {/* Results List */}
              <div
                data-testid="checker-search-results"
                className="border-t border-[#0D0D0D]/15 -mx-3.5 sm:-mx-4 divide-y divide-[#0D0D0D]/10 max-h-[360px] lg:max-h-[460px] overflow-y-auto"
              >
                {searchResults.length === 0 ? (
                  <div className="px-4 py-8 text-center space-y-2">
                    <p className="text-xs font-semibold text-[#0D0D0D]">
                      Chưa thấy mã màu này trong kho
                    </p>
                    <p className="text-[11px] text-[#52524E]">
                      Bạn có thể chuyển sang tab Chấm màu từ ảnh để tải ảnh swatch Shopee/TikTok lên kiểm tra ngay.
                    </p>
                    <button
                      type="button"
                      onClick={() => setInputMode("swatch")}
                      className="mt-1 min-h-[38px] px-3.5 py-1.5 border border-[#0D0D0D] bg-[#0D0D0D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pipette className="w-3.5 h-3.5" />
                      <span>Chấm màu từ ảnh swatch</span>
                    </button>
                  </div>
                ) : (
                  searchResults.map((item) => {
                    const isSelected = selectedProduct?.id === item.id;
                    const price = estimateProductPriceVn(
                      item.brand,
                      item.product_type,
                      item.product_name
                    );
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`checker-result-${item.id}`}
                        onClick={() => handleSelectProductRow(item.id)}
                        className={`w-full min-h-[54px] px-3.5 sm:px-4 py-2.5 text-left flex items-center gap-3 transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[#0D0D0D] text-white"
                            : "bg-white hover:bg-[#FAF9F6] text-[#0D0D0D]"
                        }`}
                      >
                        <span
                          className={`w-8 h-8 shrink-0 border ${
                            isSelected ? "border-white/50" : "border-[#0D0D0D]/25"
                          }`}
                          style={{ backgroundColor: item.hex_color }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold leading-snug truncate">
                            {item.brand} · {item.shade_name}
                          </div>
                          <div
                            className={`text-[11px] truncate mt-0.5 ${
                              isSelected ? "text-white/75" : "text-[#52524E]"
                            }`}
                          >
                            {item.product_name} · {price.priceRangeLabel}
                          </div>
                        </div>
                        {isSelected && (
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-white/85 shrink-0">
                            Đang xem
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            /* PHOTO SWATCH PICKER MODE */
            <div className="p-3.5 sm:p-4 space-y-3.5">
              <input
                ref={swatchFileInputRef}
                data-testid="checker-swatch-file-input"
                type="file"
                accept="image/*"
                onChange={handleUploadSwatchFile}
                className="hidden"
              />

              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[#52524E] leading-snug">
                  Chạm trực tiếp vào vệt màu trên ảnh để lấy mã màu thật (tự bỏ bóng chói).
                </p>
                <button
                  type="button"
                  data-testid="checker-upload-swatch-btn"
                  onClick={() => swatchFileInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 border border-[#0D0D0D] bg-white hover:bg-[#0D0D0D] hover:text-white text-[#0D0D0D] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{uploadedSwatchUrl ? "Đổi ảnh" : "Tải ảnh swatch"}</span>
                </button>
              </div>

              {/* Interactive Swatch Canvas with Loupe Crosshair */}
              <div className="relative border border-[#0D0D0D]/30 bg-[#ECEAE4] overflow-hidden select-none">
                <canvas
                  ref={swatchCanvasRef}
                  data-testid="checker-swatch-canvas"
                  onClick={(e) => handleSampleCanvasAtClientPoint(e.clientX, e.clientY)}
                  className="w-full h-auto block cursor-crosshair"
                />
                {/* High-contrast reticle showing sampled swatch point */}
                <div
                  aria-hidden="true"
                  style={{
                    left: `${crosshairNorm.x * 100}%`,
                    top: `${crosshairNorm.y * 100}%`,
                  }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 border-white shadow-[0_0_0_1.5px_#0D0D0D] flex items-center justify-center"
                >
                  <span
                    className="w-3 h-3 rounded-full border border-white/80"
                    style={{ backgroundColor: sampledSwatchHex }}
                  />
                </div>
              </div>

              {/* Sampled Swatch Readout + Quick Reset */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#FAF9F6] border border-[#0D0D0D]/15">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    data-testid="checker-sampled-swatch"
                    className="w-7 h-7 border border-[#0D0D0D]/30 shrink-0"
                    style={{ backgroundColor: sampledSwatchHex }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#0D0D0D]">
                      Màu đã chấm từ ảnh
                    </div>
                    <div className="font-mono text-[11px] text-[#52524E] tabular-nums">
                      {sampledSwatchHex.toUpperCase()}
                    </div>
                  </div>
                </div>
                {uploadedSwatchUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedSwatchUrl(null);
                      setSwatchReadFailed(false);
                      setSampledSwatchHex(DEMO_SWATCH_STRIPES[0].hex);
                      setCrosshairNorm({ x: 0.16, y: 0.46 });
                    }}
                    className="text-[11px] font-semibold text-[#52524E] hover:text-[#0D0D0D] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    Dùng bảng mẫu
                  </button>
                )}
              </div>

              {swatchReadFailed && (
                <p data-testid="checker-swatch-read-failed" role="alert" className="text-[11px] text-[#9A5B13]">
                  Chưa đọc được màu ở chỗ này. Bấm vào một điểm khác trên ảnh.
                </p>
              )}
              <p data-testid="checker-swatch-photo-note" className="text-[11px] text-[#52524E]">
                Ảnh của shop có thể khác màu sản phẩm thật.
              </p>

              {/* Product Type & Texture Selectors for Custom Swatch */}
              <div className="space-y-2.5 pt-1">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[#52524E]">Loại sản phẩm</div>
                  <div className="grid grid-cols-3 border border-[#0D0D0D]/25 divide-x divide-[#0D0D0D]/20 bg-white">
                    {SWATCH_CATEGORY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSwatchCategory(opt.id)}
                        className={`min-h-[38px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          swatchCategory === opt.id
                            ? "bg-[#0D0D0D] text-white"
                            : "text-[#52524E] hover:text-[#0D0D0D]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {swatchCategory === "lipstick" && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#52524E]">Chất son</div>
                    <div className="grid grid-cols-3 border border-[#0D0D0D]/25 divide-x divide-[#0D0D0D]/20 bg-white">
                      {SWATCH_TEXTURE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSwatchTexture(opt.id)}
                          className={`min-h-[38px] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            swatchTexture === opt.id
                              ? "bg-[#0D0D0D] text-white"
                              : "text-[#52524E] hover:text-[#0D0D0D]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: BUY / CONSIDER / SKIP VERDICT & SAFER ALTERNATIVES */}
        <div className="space-y-4">
          <div
            ref={verdictCardRef}
            data-testid="checker-verdict-card"
            className="bg-white border border-[#0D0D0D] overflow-hidden scroll-mt-20"
          >
            {/* Verdict Status Banner (Color + Icon + Explicit Label) */}
            <div
              className={`px-4 py-3 sm:px-5 border-b flex items-center justify-between gap-3 ${verdictStyle.bannerBg}`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  data-testid="checker-verdict-badge"
                  className={`px-2.5 py-1 text-xs font-bold uppercase tracking-[0.06em] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${verdictStyle.stampBg}`}
                >
                  <VerdictIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{verdict.unclear ? "Chưa rõ" : verdict.verdictBadgeVi}</span>
                </span>
                <span className="text-xs font-semibold truncate">{verdict.checkedTitle}</span>
              </div>
              {verdict.score !== null && !verdict.unclear && (
                <span className="font-mono text-xs font-bold tabular-nums shrink-0">
                  {verdict.score}/100
                </span>
              )}
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {/* Swatch Preview vs Real Lip Rendering */}
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-12 h-12 border border-[#0D0D0D]/30 shrink-0"
                    style={{ backgroundColor: verdict.checkedHex }}
                  />
                  <div>
                    <div className="text-[11px] font-semibold text-[#52524E]">Màu gốc</div>
                    <div className="text-xs font-bold text-[#0D0D0D] leading-snug">
                      {verdict.checkedTitle}
                    </div>
                    <div className="text-[11px] text-[#52524E]">{verdict.checkedSubtitle}</div>
                  </div>
                </div>

                {verdict.hasPortrait && verdict.category === "lipstick" && (
                  <div className="flex items-center gap-2.5 pl-4 border-l border-[#0D0D0D]/15">
                    <span
                      className="w-12 h-12 border border-[#0D0D0D]/30 shrink-0"
                      style={{ backgroundColor: verdict.renderedHex }}
                    />
                    <div>
                      <div className="text-[11px] font-semibold text-[#52524E]">
                        Lên nền môi thật của bạn
                      </div>
                      <div className="text-xs font-medium text-[#0D0D0D]">
                        Đã pha theo sắc môi tự nhiên
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Main Headline + Plain Vietnamese Reason */}
              <div className="space-y-1.5">
                {!verdict.unclear && (
                  <h2 className="font-display text-lg sm:text-[22px] font-bold text-[#0D0D0D] leading-snug text-balance">
                    {verdict.headlineVi}
                  </h2>
                )}
                <p
                  data-testid="checker-verdict-reason"
                  className="text-sm text-[#2E2D2A] leading-relaxed"
                >
                  {verdict.unclear ? verdict.unclear.reasonVi : verdict.reasonVi}
                </p>
              </div>

              {/* Practical Wear Tip or Inherent Undertone Guide */}
              {verdict.withheld ? (
                <div
                  data-testid="checker-withheld-card"
                  className="p-3.5 bg-[#FAF9F6] border border-[#0D0D0D]/25 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <p className="text-xs text-[#0D0D0D] leading-relaxed">
                    <span className="font-bold">Việc cần làm: </span>
                    {verdict.withheld.nextStepVi}
                  </p>
                  <button
                    type="button"
                    data-testid="checker-withheld-retake-btn"
                    onClick={onRequestAnalysis}
                    className="min-h-[42px] px-4 py-2 bg-[#0D0D0D] hover:bg-[#262624] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Chụp hoặc chọn ảnh khác</span>
                  </button>
                </div>
              ) : verdict.unclear ? null : verdict.hasPortrait ? (
                <div className="px-3.5 py-2.5 bg-[#FAF9F6] border border-[#0D0D0D]/15 text-xs text-[#2E2D2A] leading-relaxed">
                  <span className="font-bold text-[#0D0D0D]">Mẹo dùng: </span>
                  {verdict.tipVi}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="px-3.5 py-2.5 bg-[#FAF9F6] border border-[#0D0D0D]/15 text-xs leading-relaxed">
                      <div className="font-bold text-[#0D0D0D] mb-0.5">Hợp với ai</div>
                      <div className="text-[#52524E]">{verdict.bestForVi}</div>
                    </div>
                    <div className="px-3.5 py-2.5 bg-[#FAF9F6] border border-[#0D0D0D]/15 text-xs leading-relaxed">
                      <div className="font-bold text-[#0D0D0D] mb-0.5">Cần lưu ý</div>
                      <div className="text-[#52524E]">{verdict.avoidIfVi}</div>
                    </div>
                  </div>

                  <div className="p-3.5 bg-[#FFF1F2] border border-[#E11D2E]/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <p className="text-xs text-[#0D0D0D] leading-relaxed">
                      Thêm ảnh gương mặt để Sắc Tông mô phỏng lên đúng sắc môi thật và xem màu này{" "}
                      <strong>Hợp màu</strong> hay <strong>Lệch màu</strong> với riêng bạn.
                    </p>
                    <button
                      type="button"
                      data-testid="checker-add-portrait-cta"
                      onClick={onRequestAnalysis}
                      className="min-h-[42px] px-4 py-2 bg-[#0D0D0D] hover:bg-[#262624] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Chọn ảnh mặt ngay</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Action Row: Try On Face + Save + Shopee / Hasaki */}
              <div className="pt-1 flex flex-wrap items-center gap-2">
                {verdict.hasPortrait && tryTargetProduct && (
                  <button
                    type="button"
                    data-testid="checker-try-on-btn"
                    onClick={() => onTryProduct(tryTargetProduct)}
                    className="min-h-[44px] px-4 py-2 bg-[#0D0D0D] hover:bg-[#262624] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <ScanFace className="w-4 h-4 text-[#E11D2E]" />
                    <span>Thử lên mặt</span>
                  </button>
                )}

                {verdict.checkedProduct && (
                  <button
                    type="button"
                    onClick={() => onToggleSave(verdict.checkedProduct!.id)}
                    className="min-h-[44px] px-3.5 py-2 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white text-xs font-semibold text-[#0D0D0D] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        savedIds.has(verdict.checkedProduct.id)
                          ? "fill-[#E11D2E] text-[#E11D2E]"
                          : "text-[#0D0D0D]"
                      }`}
                    />
                    <span>{savedIds.has(verdict.checkedProduct.id) ? "Đã lưu" : "Lưu màu"}</span>
                  </button>
                )}

                {shopLinks && !verdict.unclear && verdict.verdictTier !== "skip" && (
                  <>
                    <a
                      href={shopLinks.shopeeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3.5 py-2 border border-[#0D0D0D]/25 hover:border-[#0D0D0D] bg-[#FAF9F6] text-xs font-semibold text-[#0D0D0D] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <span>Tìm Shopee</span>
                      <ExternalLink className="w-3.5 h-3.5 text-[#52524E]" />
                    </a>
                    <a
                      href={shopLinks.hasakiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3.5 py-2 border border-[#0D0D0D]/25 hover:border-[#0D0D0D] bg-[#FAF9F6] text-xs font-semibold text-[#0D0D0D] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <span>Tìm Hasaki</span>
                      <ExternalLink className="w-3.5 h-3.5 text-[#52524E]" />
                    </a>
                  </>
                )}
              </div>

              {/* Closest Catalog Matches when sampling a custom photo swatch */}
              {verdict.mode === "swatch" && verdict.closestCatalogMatches.length > 0 && (
                <div className="pt-3 border-t border-[#0D0D0D]/15 space-y-2">
                  <div className="text-xs font-bold text-[#0D0D0D]">
                    Gần giống nhất với các mã màu có sẵn
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {verdict.closestCatalogMatches.map((m) => (
                      <button
                        key={m.product.id}
                        type="button"
                        onClick={() => {
                          setSelectedProductId(m.product.id);
                          setInputMode("search");
                        }}
                        className="p-2.5 border border-[#0D0D0D]/20 hover:border-[#0D0D0D] bg-[#FAF9F6] text-left flex items-center gap-2.5 cursor-pointer transition-colors"
                      >
                        <span
                          className="w-7 h-7 border border-[#0D0D0D]/25 shrink-0"
                          style={{ backgroundColor: m.product.hex_color }}
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-[#0D0D0D] truncate">
                            {m.product.brand} · {m.product.shade_name}
                          </div>
                          <div className="text-[10.5px] text-[#52524E] tabular-nums">
                            Giống khoảng {m.similarityPct}%
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* SAFER ALTERNATIVES / DUPES CARD */}
          {verdict.hasPortrait && verdict.saferAlternatives.length > 0 && (
            <div
              data-testid="checker-safer-alternatives"
              className="bg-white border border-[#0D0D0D] overflow-hidden"
            >
              <div className="px-4 py-3 sm:px-5 bg-[#FAF9F6] border-b border-[#0D0D0D]/20 flex items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-[#0D0D0D]">
                  {verdict.unclear
                    ? "Màu gần nhất có thể thử"
                    : verdict.verdictTier === "buy"
                    ? "Gợi ý cùng tông dễ mua thêm"
                    : "Đổi sang 3 màu an toàn hơn cho da bạn"}
                </h3>
                <span className="text-[11px] text-[#52524E] whitespace-nowrap">
                  Cùng dòng · dễ tìm
                </span>
              </div>

              <div className="divide-y divide-[#0D0D0D]/12">
                {verdict.saferAlternatives.map((alt) => {
                  const links = buildVnShopLinks(
                    alt.product.brand,
                    alt.product.product_name,
                    alt.product.shade_name
                  );
                  return (
                    <div
                      key={alt.product.id}
                      data-testid={`checker-alt-${alt.product.id}`}
                      className="p-3.5 sm:px-5 sm:py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className="w-10 h-10 border border-[#0D0D0D]/25 shrink-0 mt-0.5"
                          style={{ backgroundColor: alt.matchedProduct.renderedHex ?? alt.product.hex_color }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-[#0D0D0D] leading-snug">
                            {alt.product.brand} · {alt.product.shade_name}
                          </div>
                          <div className="text-[11px] text-[#52524E] truncate">
                            {alt.product.product_name} · Hợp da {alt.score}/100
                          </div>
                          <p className="text-xs text-[#2E2D2A] mt-1 leading-relaxed">
                            {alt.whySaferVi}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onTryProduct(alt.matchedProduct)}
                          className="min-h-[40px] px-3 py-1.5 bg-[#0D0D0D] hover:bg-[#262624] text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                        >
                          Thử ngay
                        </button>

                        {onCompareProducts &&
                          verdict.checkedMatchedProduct &&
                          verdict.category === "lipstick" && (
                            <button
                              type="button"
                              onClick={() =>
                                onCompareProducts(verdict.checkedMatchedProduct!, alt.matchedProduct)
                              }
                              className="min-h-[40px] px-3 py-1.5 border border-[#0D0D0D]/30 hover:border-[#0D0D0D] bg-white text-[#0D0D0D] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                              <span>So A↔B</span>
                            </button>
                          )}

                        <a
                          href={links.shopeeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[40px] px-2.5 py-1.5 border border-[#0D0D0D]/25 hover:border-[#0D0D0D] bg-[#FAF9F6] text-[#0D0D0D] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                        >
                          <span>Shopee</span>
                          <ExternalLink className="w-3 h-3 text-[#52524E]" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
