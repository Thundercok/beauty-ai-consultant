import { getPersonalStyleGuide } from "./personalStyleGuide";
import { describeVnSkinToneLabel, resolvePlainSeasonGuide } from "./vnBeautyGuide";
import { SHAPE_VI_LABELS } from "./viLabels";
import type { ConsultationReport, OccasionType } from "./types";

export type ShareCardAspect = "story_9_16" | "post_4_5";

export interface ShareCardSwatch {
  roleLabel: string;
  shadeLabel: string;
  hex: string;
}

export interface ShareCardSpec {
  aspect: ShareCardAspect;
  width: number;
  height: number;
  includePortrait: boolean;
  includeMakeup: boolean;
  kicker: string;
  headline: string;
  skinTag: string;
  oneLiner: string;
  swatches: ShareCardSwatch[];
  hairCue: string;
  hairHex: string;
  jewelryCue: string;
  jewelryHex: string;
  activeLookNote: string | null;
  includeRoastRecap?: boolean;
  roastTeaser?: string | null;
  fixTeaser?: string | null;
  filename: string;
}

export const SHARE_CARD_DIMENSIONS: Record<ShareCardAspect, { width: number; height: number; labelVi: string }> = {
  story_9_16: { width: 1080, height: 1920, labelVi: "Story 9:16" },
  post_4_5: { width: 1080, height: 1350, labelVi: "Bài đăng 4:5" },
};

export function buildShareCardSpec(params: {
  report: ConsultationReport;
  aspect: ShareCardAspect;
  includePortrait: boolean;
  includeMakeup: boolean;
  occasion: OccasionType;
  swatches: ShareCardSwatch[];
  activeLookNote?: string | null;
  includeRoastRecap?: boolean;
  roastTeaser?: string | null;
  fixTeaser?: string | null;
}): ShareCardSpec {
  const {
    report,
    aspect,
    includePortrait,
    includeMakeup,
    swatches,
    activeLookNote = null,
    includeRoastRecap = false,
    roastTeaser = null,
    fixTeaser = null,
  } = params;
  const dims = SHARE_CARD_DIMENSIONS[aspect];
  const plainGuide = resolvePlainSeasonGuide(report.season);
  const styleGuide = getPersonalStyleGuide(report.season.season);
  const skinLabel = describeVnSkinToneLabel(report.skinMetrics.ITA_category, report.season.undertone);
  const shapeLabel = SHAPE_VI_LABELS[report.faceShape.primary];
  const topHair = styleGuide.hair.best[0];
  const topMetal = styleGuide.jewelry.primaryMetal;

  const slug = report.season.season.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const suffix = aspect === "story_9_16" ? "story" : "post";

  return {
    aspect,
    width: dims.width,
    height: dims.height,
    includePortrait,
    includeMakeup,
    kicker: includeRoastRecap
      ? `GÓC NÓI THẲNG · NHÓM ${plainGuide.shortTag.toUpperCase()}`
      : `BẢNG MÀU CÁ NHÂN · NHÓM ${plainGuide.shortTag.toUpperCase()}`,
    headline: plainGuide.plainTitle,
    skinTag: `${skinLabel} · ${shapeLabel}`,
    oneLiner:
      includeRoastRecap && roastTeaser && fixTeaser
        ? `${roastTeaser} → ${fixTeaser}`
        : plainGuide.oneLiner,
    swatches: swatches.slice(0, 3),
    hairCue: topHair?.name ?? "Nâu tự nhiên",
    hairHex: topHair?.hex ?? "#6D462D",
    jewelryCue: topMetal.name,
    jewelryHex: topMetal.hex,
    activeLookNote,
    includeRoastRecap,
    roastTeaser,
    fixTeaser,
    filename: `beauty-ai-${slug}-${suffix}.png`,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Renders a publication-grade editorial Beauty AI result card onto a 2D HTMLCanvasElement
 * in warm alabaster (#FAF7F2), espresso ink (#1F1B18), and muted rosewood (#A64B3E).
 */
export function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  spec: ShareCardSpec,
  portraitSource?: { rgba: Uint8ClampedArray; width: number; height: number } | null
): void {
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const W = spec.width;
  const H = spec.height;
  const isStory = spec.aspect === "story_9_16";
  const pad = 76;

  // Warm alabaster editorial paper background
  ctx.fillStyle = "#FAF7F2";
  ctx.fillRect(0, 0, W, H);

  // Subtle top linen band for editorial print structure
  ctx.fillStyle = "#F3EEE6";
  ctx.fillRect(0, 0, W, isStory ? 210 : 165);

  // Hairline inner editorial border
  ctx.strokeStyle = "#E6DFD3";
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // Magazine Masthead
  ctx.fillStyle = "#A64B3E";
  ctx.font = '600 22px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(spec.kicker, pad, isStory ? 112 : 98);

  ctx.fillStyle = "#1F1B18";
  ctx.font = '600 34px "Playfair Display", Georgia, serif';
  ctx.textAlign = "right";
  ctx.fillText("Beauty AI", W - pad, isStory ? 114 : 100);
  ctx.textAlign = "left";

  ctx.fillStyle = "#746A61";
  ctx.font = '500 24px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(spec.skinTag, pad, isStory ? 158 : 138);

  let cursorY = isStory ? 260 : 210;

  // Portrait Frame OR Privacy Palette-Only Feature Header
  if (spec.includePortrait && portraitSource) {
    const frameW = W - pad * 2;
    const frameH = isStory ? 760 : 470;
    const frameX = pad;
    const frameY = cursorY;

    ctx.save();
    drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 24);
    ctx.clip();

    // Draw portrait cropped cleanly (object-fit: cover, bias slightly upward for face framing)
    const tmp = document.createElement("canvas");
    tmp.width = portraitSource.width;
    tmp.height = portraitSource.height;
    const tmpCtx = tmp.getContext("2d");
    if (tmpCtx) {
      tmpCtx.putImageData(
        new ImageData(
          new Uint8ClampedArray(portraitSource.rgba),
          portraitSource.width,
          portraitSource.height
        ),
        0,
        0
      );
      const scale = Math.max(frameW / portraitSource.width, frameH / portraitSource.height);
      const drawW = portraitSource.width * scale;
      const drawH = portraitSource.height * scale;
      const drawX = frameX + (frameW - drawW) / 2;
      const drawY = frameY + (frameH - drawH) * 0.25;
      ctx.drawImage(tmp, drawX, drawY, drawW, drawH);
    }

    // Subtle bottom scrim if active makeup note is shown
    if (spec.includeMakeup && spec.activeLookNote) {
      const grad = ctx.createLinearGradient(0, frameY + frameH - 120, 0, frameY + frameH);
      grad.addColorStop(0, "rgba(31, 27, 24, 0)");
      grad.addColorStop(1, "rgba(31, 27, 24, 0.72)");
      ctx.fillStyle = grad;
      ctx.fillRect(frameX, frameY + frameH - 120, frameW, 120);

      ctx.fillStyle = "#FAF7F2";
      ctx.font = '500 22px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(`Đang thử: ${spec.activeLookNote}`, frameX + 28, frameY + frameH - 32);
    }
    ctx.restore();

    ctx.strokeStyle = "#E6DFD3";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 24);
    ctx.stroke();

    cursorY += frameH + (isStory ? 64 : 44);
  } else {
    // Editorial Palette-Only Card (Privacy Mode): Big tactile color triptych hero
    const blockW = W - pad * 2;
    const blockH = isStory ? 440 : 280;
    const colW = blockW / Math.max(1, spec.swatches.length);

    ctx.save();
    drawRoundedRect(ctx, pad, cursorY, blockW, blockH, 24);
    ctx.clip();
    spec.swatches.forEach((swatch, idx) => {
      ctx.fillStyle = swatch.hex;
      ctx.fillRect(pad + idx * colW, cursorY, colW + 2, blockH);
    });
    ctx.restore();

    ctx.strokeStyle = "#E6DFD3";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, pad, cursorY, blockW, blockH, 24);
    ctx.stroke();

    cursorY += blockH + (isStory ? 72 : 52);
  }

  // Editorial Serif Headline
  ctx.fillStyle = "#1F1B18";
  ctx.font = isStory
    ? '600 58px "Playfair Display", Georgia, serif'
    : '600 48px "Playfair Display", Georgia, serif';
  const headlineLines = wrapTextLines(ctx, spec.headline, W - pad * 2, 2);
  const lineH = isStory ? 72 : 60;
  headlineLines.forEach((line, idx) => {
    ctx.fillText(line, pad, cursorY + idx * lineH);
  });
  cursorY += headlineLines.length * lineH + 18;

  // Editorial One-Liner Description
  ctx.fillStyle = "#5C534B";
  ctx.font = '400 26px "Plus Jakarta Sans", -apple-system, sans-serif';
  const storyLines = wrapTextLines(ctx, spec.oneLiner, W - pad * 2, 3);
  storyLines.forEach((line, idx) => {
    ctx.fillText(line, pad, cursorY + idx * 38);
  });
  cursorY += storyLines.length * 38 + (isStory ? 46 : 30);

  // 3 Makeup Swatch Cards
  const cardGap = 20;
  const swatchCount = Math.max(1, spec.swatches.length);
  const cardW = (W - pad * 2 - cardGap * (swatchCount - 1)) / swatchCount;
  const cardH = isStory ? 210 : 170;

  spec.swatches.forEach((swatch, idx) => {
    const x = pad + idx * (cardW + cardGap);
    const y = cursorY;

    ctx.fillStyle = "#FFFFFF";
    drawRoundedRect(ctx, x, y, cardW, cardH, 16);
    ctx.fill();
    ctx.strokeStyle = "#E6DFD3";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    drawRoundedRect(ctx, x + 12, y + 12, cardW - 24, cardH - 96, 10);
    ctx.clip();
    ctx.fillStyle = swatch.hex;
    ctx.fillRect(x + 12, y + 12, cardW - 24, cardH - 96);
    ctx.restore();

    ctx.fillStyle = "#746A61";
    ctx.font = '500 19px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText(swatch.roleLabel, x + 16, y + cardH - 52);

    ctx.fillStyle = "#1F1B18";
    ctx.font = '600 22px "Plus Jakarta Sans", -apple-system, sans-serif';
    const label = wrapTextLines(ctx, swatch.shadeLabel, cardW - 32, 1)[0] ?? swatch.shadeLabel;
    ctx.fillText(label, x + 16, y + cardH - 22);
  });

  cursorY += cardH + (isStory ? 34 : 24);

  // Hair & Jewelry Editorial Strip
  const cueH = isStory ? 116 : 96;
  const halfW = (W - pad * 2 - 20) / 2;

  const drawStyleCue = (x: number, title: string, value: string, hex: string) => {
    ctx.fillStyle = "#FFFFFF";
    drawRoundedRect(ctx, x, cursorY, halfW, cueH, 16);
    ctx.fill();
    ctx.strokeStyle = "#E6DFD3";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x + 44, cursorY + cueH / 2, 22, 0, Math.PI * 2);
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.strokeStyle = "rgba(31, 27, 24, 0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#746A61";
    ctx.font = '500 19px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText(title, x + 82, cursorY + cueH / 2 - 10);

    ctx.fillStyle = "#1F1B18";
    ctx.font = '600 23px "Plus Jakarta Sans", -apple-system, sans-serif';
    const trimmed = wrapTextLines(ctx, value, halfW - 100, 1)[0] ?? value;
    ctx.fillText(trimmed, x + 82, cursorY + cueH / 2 + 24);
  };

  drawStyleCue(pad, "Màu tóc hợp nhất", spec.hairCue, spec.hairHex);
  drawStyleCue(pad + halfW + 20, "Trang sức tôn da", spec.jewelryCue, spec.jewelryHex);

  // Editorial Footer
  ctx.strokeStyle = "#E6DFD3";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, H - 108);
  ctx.lineTo(W - pad, H - 108);
  ctx.stroke();

  ctx.fillStyle = "#746A61";
  ctx.font = '500 20px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText("Tư vấn bảng màu cá nhân · Riêng tư 100% trên thiết bị", pad, H - 68);

  ctx.fillStyle = "#A64B3E";
  ctx.textAlign = "right";
  ctx.font = '600 20px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText("Beauty AI Editorial", W - pad, H - 68);
  ctx.textAlign = "left";
}

export async function exportOrShareCanvasCard(
  canvas: HTMLCanvasElement,
  filename: string,
  title: string,
  mode: "download" | "share"
): Promise<"shared" | "downloaded" | "failed"> {
  try {
    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png", 0.96)
    );
    if (!blob) return "failed";

    if (mode === "share" && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      const file = new File([blob], filename, { type: "image/png" });
      const canShareFiles =
        typeof navigator.canShare !== "function" || navigator.canShare({ files: [file] });
      if (canShareFiles) {
        await navigator.share({
          title,
          text: `${title} — Bảng màu cá nhân từ Beauty AI`,
          files: [file],
        });
        return "shared";
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return "downloaded";
  } catch {
    return "failed";
  }
}
