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

function drawCornerCropMarks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  arm: number,
  color: string,
  lineWidth = 4
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "square";

  // Top-left
  ctx.beginPath();
  ctx.moveTo(x, y + arm);
  ctx.lineTo(x, y);
  ctx.lineTo(x + arm, y);
  ctx.stroke();

  // Top-right
  ctx.beginPath();
  ctx.moveTo(x + w - arm, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + arm);
  ctx.stroke();

  // Bottom-left
  ctx.beginPath();
  ctx.moveTo(x, y + h - arm);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x + arm, y + h);
  ctx.stroke();

  // Bottom-right
  ctx.beginPath();
  ctx.moveTo(x + w - arm, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w, y + h - arm);
  ctx.stroke();

  ctx.restore();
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
 * Renders a bold Stark Print Zine poster onto a 2D HTMLCanvasElement
 * in archival paper (#F5F4F0), carbon ink (#0D0D0D), and signal red (#E11D2E).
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
  const frameInset = 32;
  const pad = 74;
  const innerW = W - pad * 2;

  // Stark print zine paper ground
  ctx.fillStyle = "#F5F4F0";
  ctx.fillRect(0, 0, W, H);

  // Crisp heavy ink outer frame
  ctx.strokeStyle = "#0D0D0D";
  ctx.lineWidth = 4;
  ctx.strokeRect(frameInset, frameInset, W - frameInset * 2, H - frameInset * 2);

  // Top Masthead Strip (white paper header band ruled in ink)
  const mastheadH = isStory ? 178 : 148;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(frameInset + 2, frameInset + 2, W - (frameInset + 2) * 2, mastheadH);

  ctx.strokeStyle = "#0D0D0D";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(frameInset, frameInset + mastheadH);
  ctx.lineTo(W - frameInset, frameInset + mastheadH);
  ctx.stroke();

  // Masthead kicker (signal red badge bar)
  ctx.fillStyle = "#E11D2E";
  ctx.font = '700 20px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(spec.kicker, pad, frameInset + (isStory ? 66 : 54));

  // Masthead wordmark right
  ctx.fillStyle = "#0D0D0D";
  ctx.font = '700 38px "Playfair Display", Georgia, serif';
  ctx.textAlign = "right";
  ctx.fillText("Beauty AI", W - pad, frameInset + (isStory ? 72 : 58));
  ctx.textAlign = "left";

  // Skin + Face Shape meta line
  ctx.fillStyle = "#0D0D0D";
  ctx.font = '600 22px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(spec.skinTag, pad, frameInset + (isStory ? 118 : 98));

  ctx.fillStyle = "#52524E";
  ctx.font = '600 18px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = "right";
  ctx.fillText("PROOF SHEET / 01", W - pad, frameInset + (isStory ? 118 : 98));
  ctx.textAlign = "left";

  let cursorY = frameInset + mastheadH + (isStory ? 44 : 32);

  // Portrait Frame OR Privacy Palette-Only Triptych (sharp edges + hard ink offset shadow)
  if (spec.includePortrait && portraitSource) {
    const frameW = innerW;
    const frameH = isStory ? 730 : 450;
    const frameX = pad;
    const frameY = cursorY;

    // Hard offset ink shadow
    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(frameX + 10, frameY + 10, frameW, frameH);

    // Draw portrait cropped cleanly (object-fit: cover, bias slightly upward for face framing)
    ctx.save();
    ctx.beginPath();
    ctx.rect(frameX, frameY, frameW, frameH);
    ctx.clip();

    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(frameX, frameY, frameW, frameH);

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

    // Crisp black ink label bar when active makeup note is shown
    if (spec.includeMakeup && spec.activeLookNote) {
      const noteText = `THỬ MÀU · ${spec.activeLookNote}`;
      ctx.font = '700 20px "JetBrains Mono", ui-monospace, monospace';
      const noteW = Math.min(frameW - 36, ctx.measureText(noteText).width + 32);
      ctx.fillStyle = "#0D0D0D";
      ctx.fillRect(frameX + 18, frameY + frameH - 64, noteW, 44);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(noteText, frameX + 34, frameY + frameH - 35);
    }
    ctx.restore();

    // Sharp border + signal red optical corner brackets
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 3;
    ctx.strokeRect(frameX, frameY, frameW, frameH);
    drawCornerCropMarks(ctx, frameX + 14, frameY + 14, frameW - 28, frameH - 28, 28, "#E11D2E", 4);

    cursorY += frameH + (isStory ? 62 : 42);
  } else {
    // Privacy Mode: Bold Stark Color Triptych Hero
    const blockW = innerW;
    const blockH = isStory ? 420 : 265;
    const colW = blockW / Math.max(1, spec.swatches.length);

    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(pad + 10, cursorY + 10, blockW, blockH);

    spec.swatches.forEach((swatch, idx) => {
      const sx = pad + idx * colW;
      ctx.fillStyle = swatch.hex;
      ctx.fillRect(sx, cursorY, colW + 1, blockH);
      if (idx > 0) {
        ctx.strokeStyle = "#0D0D0D";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx, cursorY);
        ctx.lineTo(sx, cursorY + blockH);
        ctx.stroke();
      }
      // Corner mono swatch index stamp
      ctx.fillStyle = "#0D0D0D";
      ctx.fillRect(sx + 16, cursorY + 16, 48, 34);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(`0${idx + 1}`, sx + 28, cursorY + 39);
    });

    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 3;
    ctx.strokeRect(pad, cursorY, blockW, blockH);

    cursorY += blockH + (isStory ? 66 : 46);
  }

  // Bold Zine Display Headline (highlight last line in signal red block)
  ctx.font = isStory
    ? '700 58px "Playfair Display", Georgia, serif'
    : '700 48px "Playfair Display", Georgia, serif';
  const headlineLines = wrapTextLines(ctx, spec.headline, innerW - 24, 2);
  const lineH = isStory ? 74 : 62;
  headlineLines.forEach((line, idx) => {
    const isHighlightLine = idx === headlineLines.length - 1;
    const baselineY = cursorY + idx * lineH;
    if (isHighlightLine) {
      const textW = Math.min(innerW, ctx.measureText(line).width + 28);
      ctx.fillStyle = "#E11D2E";
      ctx.fillRect(pad - 6, baselineY - (isStory ? 54 : 44), textW, isStory ? 68 : 56);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(line, pad + 8, baselineY);
    } else {
      ctx.fillStyle = "#0D0D0D";
      ctx.fillText(line, pad, baselineY);
    }
  });
  cursorY += headlineLines.length * lineH + 22;

  // Deadpan One-Liner / Honest Roast Recap
  ctx.fillStyle = "#0D0D0D";
  ctx.font = '500 26px "Plus Jakarta Sans", -apple-system, sans-serif';
  const storyLines = wrapTextLines(ctx, spec.oneLiner, innerW, 3);
  storyLines.forEach((line, idx) => {
    ctx.fillText(line, pad, cursorY + idx * 38);
  });
  cursorY += storyLines.length * 38 + (isStory ? 44 : 28);

  // 3 Sharp Zine Swatch Proof Cards
  const cardGap = 20;
  const swatchCount = Math.max(1, spec.swatches.length);
  const cardW = (innerW - cardGap * (swatchCount - 1)) / swatchCount;
  const cardH = isStory ? 214 : 172;

  spec.swatches.forEach((swatch, idx) => {
    const x = pad + idx * (cardW + cardGap);
    const y = cursorY;

    // Flat hard offset shadow
    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(x + 6, y + 6, cardW, cardH);

    // Card surface
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x, y, cardW, cardH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, cardW, cardH);

    // Color chip block
    const chipH = cardH - 94;
    ctx.fillStyle = swatch.hex;
    ctx.fillRect(x + 12, y + 12, cardW - 24, chipH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 12, y + 12, cardW - 24, chipH);

    // Role + Hex mono line
    ctx.fillStyle = "#52524E";
    ctx.font = '700 17px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(swatch.roleLabel.toUpperCase(), x + 14, y + cardH - 52);

    ctx.fillStyle = "#0D0D0D";
    ctx.font = '700 22px "Plus Jakarta Sans", -apple-system, sans-serif';
    const label = wrapTextLines(ctx, swatch.shadeLabel, cardW - 28, 1)[0] ?? swatch.shadeLabel;
    ctx.fillText(label, x + 14, y + cardH - 20);
  });

  cursorY += cardH + (isStory ? 34 : 24);

  // Hair & Jewelry Proof Strip (sharp cards with square swatches)
  const cueH = isStory ? 114 : 94;
  const halfW = (innerW - 20) / 2;

  const drawStyleCue = (x: number, title: string, value: string, hex: string) => {
    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(x + 5, cursorY + 5, halfW, cueH);

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x, cursorY, halfW, cueH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, cursorY, halfW, cueH);

    const swSize = 46;
    const swX = x + 20;
    const swY = cursorY + (cueH - swSize) / 2;
    ctx.fillStyle = hex;
    ctx.fillRect(swX, swY, swSize, swSize);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2;
    ctx.strokeRect(swX, swY, swSize, swSize);

    ctx.fillStyle = "#52524E";
    ctx.font = '700 17px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(title.toUpperCase(), x + 82, cursorY + cueH / 2 - 10);

    ctx.fillStyle = "#0D0D0D";
    ctx.font = '700 23px "Plus Jakarta Sans", -apple-system, sans-serif';
    const trimmed = wrapTextLines(ctx, value, halfW - 100, 1)[0] ?? value;
    ctx.fillText(trimmed, x + 82, cursorY + cueH / 2 + 24);
  };

  drawStyleCue(pad, "Màu tóc hợp nhất", spec.hairCue, spec.hairHex);
  drawStyleCue(pad + halfW + 20, "Trang sức tôn da", spec.jewelryCue, spec.jewelryHex);

  // Stark Zine Footer Rule
  const footerRuleY = H - 104;
  ctx.strokeStyle = "#0D0D0D";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(frameInset, footerRuleY);
  ctx.lineTo(W - frameInset, footerRuleY);
  ctx.stroke();

  ctx.fillStyle = "#52524E";
  ctx.font = '600 18px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText("XỬ LÝ 100% TRÊN THIẾT BỊ · KHÔNG GỬI ẢNH LÊN SERVER", pad, H - 62);

  ctx.fillStyle = "#E11D2E";
  ctx.textAlign = "right";
  ctx.font = '700 19px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText("BEAUTY AI / ZINE", W - pad, H - 62);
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
