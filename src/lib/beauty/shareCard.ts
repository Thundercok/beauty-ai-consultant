import { labToRgb, rgbToHex } from "./bradfordCat";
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

export interface ShareCardSkinHighlight {
  labelVi: string;
  undertoneVi: string;
  seasonVi: string;
  hex: string;
}

export interface ShareCardLipHighlight {
  shadeLabel: string;
  hex: string;
  baseHex: string;
  finishVi: string;
  detailVi: string;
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
  skinTone: ShareCardSkinHighlight;
  lipHighlight: ShareCardLipHighlight;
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

function describeUndertoneVi(undertone: ConsultationReport["season"]["undertone"]): string {
  if (undertone === "Warm (Golden)") return "Nền ấm · Golden";
  if (undertone === "Cool (Pink/Blue)") return "Nền lạnh · Rose";
  return "Trung tính · Neutral";
}

function describeLipFinishVi(recommendedTexture: string): string {
  const tex = recommendedTexture.toLowerCase();
  if (tex.includes("juicy") || tex.includes("tint")) return "Tint bóng lòng môi";
  if (tex.includes("velvet")) return "Kem nhung mịn";
  if (tex.includes("matte")) return "Son lì sắc nét";
  if (tex.includes("balm") || tex.includes("dewy")) return "Son dưỡng căng mọng";
  return "Son tiệp sắc môi";
}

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
    occasion,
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

  const skinHex = rgbToHex(
    labToRgb([report.skinMetrics.L_star, report.skinMetrics.a_star, report.skinMetrics.b_star])
  );
  const undertoneVi = describeUndertoneVi(report.season.undertone);

  const lipSwatch =
    swatches.find((s) => /son/i.test(s.roleLabel)) ??
    swatches[0] ?? {
      roleLabel: "Son môi",
      shadeLabel: "Sắc son tôn da",
      hex: report.blendedTargets.lip,
    };

  const occasionLabelVi =
    occasion === "daily" ? "Đi học · Hằng ngày" : occasion === "office" ? "Đi chơi · Công sở" : "Đi tiệc · Nổi bật";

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
      : `HỒ SƠ TÔNG DA & SẮC SON · ${plainGuide.shortTag.toUpperCase()}`,
    headline: plainGuide.plainTitle,
    skinTag: `${skinLabel} · ${shapeLabel}`,
    oneLiner:
      includeRoastRecap && roastTeaser && fixTeaser
        ? `${roastTeaser} → ${fixTeaser}`
        : plainGuide.oneLiner,
    skinTone: {
      labelVi: skinLabel,
      undertoneVi,
      seasonVi: plainGuide.shortTag,
      hex: skinHex.toUpperCase(),
    },
    lipHighlight: {
      shadeLabel: lipSwatch.shadeLabel,
      hex: lipSwatch.hex.toUpperCase(),
      baseHex: report.lipMetrics.lipBaseHex.toUpperCase(),
      finishVi: describeLipFinishVi(report.lipMetrics.recommendedTexture),
      detailVi: activeLookNote ? activeLookNote : occasionLabelVi,
    },
    swatches: swatches.slice(0, 3),
    hairCue: topHair?.name ?? "Nâu tự nhiên",
    hairHex: (topHair?.hex ?? "#6D462D").toUpperCase(),
    jewelryCue: topMetal.name,
    jewelryHex: topMetal.hex.toUpperCase(),
    activeLookNote,
    includeRoastRecap,
    roastTeaser,
    fixTeaser,
    filename: `sac-tong-${slug}-${suffix}.png`,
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
 * Renders a crisp Stark Print Zine poster onto a 2D HTMLCanvasElement
 * spotlighting measured Skin Tone (Tông da) and Lipstick Shade (Sắc độ son)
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
  const pad = 70;
  const innerW = W - pad * 2;

  // Stark print zine paper ground
  ctx.fillStyle = "#F5F4F0";
  ctx.fillRect(0, 0, W, H);

  // Crisp heavy ink outer frame
  ctx.strokeStyle = "#0D0D0D";
  ctx.lineWidth = 4;
  ctx.strokeRect(frameInset, frameInset, W - frameInset * 2, H - frameInset * 2);

  // Top Masthead Strip (white paper header band ruled in ink)
  const mastheadH = isStory ? 148 : 122;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(frameInset + 2, frameInset + 2, W - (frameInset + 2) * 2, mastheadH);

  ctx.strokeStyle = "#0D0D0D";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(frameInset, frameInset + mastheadH);
  ctx.lineTo(W - frameInset, frameInset + mastheadH);
  ctx.stroke();

  // Masthead kicker (signal red mono line)
  ctx.fillStyle = "#E11D2E";
  ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(spec.kicker, pad, frameInset + (isStory ? 54 : 46));

  // Masthead wordmark right
  ctx.fillStyle = "#0D0D0D";
  ctx.font = isStory
    ? '700 38px "Playfair Display", Georgia, serif'
    : '700 34px "Playfair Display", Georgia, serif';
  ctx.textAlign = "right";
  ctx.fillText("Sắc Tông", W - pad, frameInset + (isStory ? 60 : 50));
  ctx.textAlign = "left";

  // Measured skin + shape meta line with live skin chip
  const chipSize = 22;
  const metaY = frameInset + (isStory ? 104 : 88);
  ctx.fillStyle = spec.skinTone.hex;
  ctx.fillRect(pad, metaY - chipSize + 4, chipSize, chipSize);
  ctx.strokeStyle = "#0D0D0D";
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, metaY - chipSize + 4, chipSize, chipSize);

  ctx.fillStyle = "#0D0D0D";
  ctx.font = '600 21px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(spec.skinTag, pad + chipSize + 14, metaY);

  ctx.fillStyle = "#52524E";
  ctx.font = '600 17px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = "right";
  ctx.fillText(spec.skinTone.undertoneVi.toUpperCase(), W - pad, metaY);
  ctx.textAlign = "left";

  let cursorY = frameInset + mastheadH + (isStory ? 34 : 26);

  // Hero Portrait OR Privacy Skin-to-Lip Proof Block
  if (spec.includePortrait && portraitSource) {
    const frameW = innerW;
    const frameH = isStory ? 645 : 380;
    const frameX = pad;
    const frameY = cursorY;

    // Hard offset ink shadow
    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(frameX + 8, frameY + 8, frameW, frameH);

    // Draw portrait cropped cleanly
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

    // Crisp bottom-left lipstick & look caption bar when makeup is included
    if (spec.includeMakeup && spec.activeLookNote) {
      const noteText = `SON & LAYOUT · ${spec.activeLookNote}`;
      ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
      const noteW = Math.min(frameW - 36, ctx.measureText(noteText).width + 46);
      ctx.fillStyle = "#0D0D0D";
      ctx.fillRect(frameX + 18, frameY + frameH - 60, noteW, 42);
      ctx.fillStyle = spec.lipHighlight.hex;
      ctx.fillRect(frameX + 28, frameY + frameH - 49, 20, 20);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(frameX + 28, frameY + frameH - 49, 20, 20);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(noteText, frameX + 58, frameY + frameH - 33);
    }
    ctx.restore();

    // Sharp border + signal red optical corner brackets
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 3;
    ctx.strokeRect(frameX, frameY, frameW, frameH);
    drawCornerCropMarks(ctx, frameX + 14, frameY + 14, frameW - 28, frameH - 28, 26, "#E11D2E", 3.5);

    cursorY += frameH + (isStory ? 54 : 42);
  } else {
    // Privacy Mode: Editorial Dual Hero Block (Tông da 42% | Sắc độ son 58%)
    const blockW = innerW;
    const blockH = isStory ? 390 : 240;
    const skinColW = Math.round(blockW * 0.42);
    const lipColW = blockW - skinColW;

    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(pad + 8, cursorY + 8, blockW, blockH);

    // Left: Measured Skin Tone Color Field
    ctx.fillStyle = spec.skinTone.hex;
    ctx.fillRect(pad, cursorY, skinColW, blockH);
    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(pad + 18, cursorY + 18, 134, 34);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = '700 16px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText("TÔNG DA THẬT", pad + 28, cursorY + 40);

    // Right: Hero Lipstick Shade Color Field
    ctx.fillStyle = spec.lipHighlight.hex;
    ctx.fillRect(pad + skinColW, cursorY, lipColW, blockH);
    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(pad + skinColW + 18, cursorY + 18, 178, 34);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText("SẮC SON TÔN DA", pad + skinColW + 28, cursorY + 40);

    // Center ink divider + frame
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pad + skinColW, cursorY);
    ctx.lineTo(pad + skinColW, cursorY + blockH);
    ctx.stroke();
    ctx.strokeRect(pad, cursorY, blockW, blockH);

    // Bottom hex code proof stamps inside hero block
    ctx.fillStyle = "rgba(13,13,13,0.85)";
    ctx.fillRect(pad + 18, cursorY + blockH - 52, 114, 34);
    ctx.fillRect(pad + skinColW + 18, cursorY + blockH - 52, 114, 34);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = '700 17px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(spec.skinTone.hex, pad + 28, cursorY + blockH - 29);
    ctx.fillText(spec.lipHighlight.hex, pad + skinColW + 28, cursorY + blockH - 29);

    cursorY += blockH + (isStory ? 56 : 42);
  }

  // Bold Zine Display Headline (highlight last line in signal red block)
  ctx.font = isStory
    ? '700 52px "Playfair Display", Georgia, serif'
    : '700 42px "Playfair Display", Georgia, serif';
  const headlineLines = wrapTextLines(ctx, spec.headline, innerW - 24, 2);
  const lineH = isStory ? 66 : 52;
  headlineLines.forEach((line, idx) => {
    const isHighlightLine = idx === headlineLines.length - 1;
    const baselineY = cursorY + idx * lineH;
    if (isHighlightLine) {
      const textW = Math.min(innerW, ctx.measureText(line).width + 26);
      ctx.fillStyle = "#E11D2E";
      ctx.fillRect(pad - 6, baselineY - (isStory ? 48 : 38), textW, isStory ? 60 : 48);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(line, pad + 8, baselineY);
    } else {
      ctx.fillStyle = "#0D0D0D";
      ctx.fillText(line, pad, baselineY);
    }
  });
  cursorY += headlineLines.length * lineH + (isStory ? 18 : 12);

  // Crisp Editorial One-Liner / Honest Roast Recap
  ctx.fillStyle = "#262624";
  ctx.font = isStory
    ? '500 24px "Plus Jakarta Sans", -apple-system, sans-serif'
    : '500 21px "Plus Jakarta Sans", -apple-system, sans-serif';
  const storyLineH = isStory ? 34 : 29;
  const storyLines = wrapTextLines(ctx, spec.oneLiner, innerW, 2);
  storyLines.forEach((line, idx) => {
    ctx.fillText(line, pad, cursorY + idx * storyLineH);
  });
  cursorY += storyLines.length * storyLineH + (isStory ? 34 : 22);

  // =========================================================================
  // HERO PROOF DUO: 01 · TÔNG DA  &  02 · SẮC ĐỘ SON
  // =========================================================================
  const duoGap = 20;
  const duoW = (innerW - duoGap) / 2;
  const duoH = isStory ? 256 : 204;

  // --- LEFT CARD: 01 · TÔNG DA ---
  {
    const x = pad;
    const y = cursorY;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x, y, duoW, duoH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, duoW, duoH);

    // Top mono kicker + hex
    ctx.fillStyle = "#0D0D0D";
    ctx.font = '700 16px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText("01 · TÔNG DA", x + 18, y + 32);

    ctx.fillStyle = "#52524E";
    ctx.textAlign = "right";
    ctx.fillText(spec.skinTone.hex, x + duoW - 18, y + 32);
    ctx.textAlign = "left";

    // Prominent measured skin swatch bar
    const swatchY = y + 46;
    const swatchH = isStory ? 84 : 62;
    ctx.fillStyle = spec.skinTone.hex;
    ctx.fillRect(x + 18, swatchY, duoW - 36, swatchH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 18, swatchY, duoW - 36, swatchH);

    // Undertone stamp inside bottom-left of swatch
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(x + 26, swatchY + swatchH - 32, Math.min(duoW - 56, 198), 24);
    ctx.fillStyle = "#0D0D0D";
    ctx.font = '700 14px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(spec.skinTone.undertoneVi.toUpperCase(), x + 34, swatchY + swatchH - 15);

    // Bold Vietnamese Skin Tone Title
    ctx.fillStyle = "#0D0D0D";
    ctx.font = isStory
      ? '700 26px "Playfair Display", Georgia, serif'
      : '700 22px "Playfair Display", Georgia, serif';
    const skinTitle = wrapTextLines(ctx, spec.skinTone.labelVi, duoW - 36, 1)[0] ?? spec.skinTone.labelVi;
    ctx.fillText(skinTitle, x + 18, swatchY + swatchH + (isStory ? 44 : 35));

    // Season Tag sub-line
    ctx.fillStyle = "#52524E";
    ctx.font = '600 18px "Plus Jakarta Sans", -apple-system, sans-serif';
    const seasonLine = `Nhóm màu: ${spec.skinTone.seasonVi}`;
    ctx.fillText(
      wrapTextLines(ctx, seasonLine, duoW - 36, 1)[0] ?? seasonLine,
      x + 18,
      swatchY + swatchH + (isStory ? 78 : 64)
    );
  }

  // --- RIGHT CARD: 02 · SẮC ĐỘ SON (Crimson Accent Hero Card) ---
  {
    const x = pad + duoW + duoGap;
    const y = cursorY;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x, y, duoW, duoH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, duoW, duoH);
    // Crisp top crimson accent rule instead of neo-brutalist drop shadow
    ctx.fillStyle = "#E11D2E";
    ctx.fillRect(x, y, duoW, 5);

    // Top crimson mono kicker + exact lipstick hex
    ctx.fillStyle = "#E11D2E";
    ctx.font = '700 16px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText("02 · SẮC ĐỘ SON", x + 18, y + 32);

    ctx.fillStyle = "#0D0D0D";
    ctx.textAlign = "right";
    ctx.fillText(spec.lipHighlight.hex, x + duoW - 18, y + 32);
    ctx.textAlign = "left";

    // Split Lip Transition Swatch: Bare Lip Base (26%) -> Featured Lipstick Shade (74%)
    const swatchX = x + 18;
    const swatchY = y + 46;
    const swatchW = duoW - 36;
    const swatchH = isStory ? 84 : 62;
    const baseW = Math.round(swatchW * 0.27);
    const lipW = swatchW - baseW;

    ctx.fillStyle = spec.lipHighlight.baseHex;
    ctx.fillRect(swatchX, swatchY, baseW, swatchH);

    ctx.fillStyle = spec.lipHighlight.hex;
    ctx.fillRect(swatchX + baseW, swatchY, lipW, swatchH);

    // Divider + outer border
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(swatchX + baseW, swatchY);
    ctx.lineTo(swatchX + baseW, swatchY + swatchH);
    ctx.stroke();
    ctx.strokeRect(swatchX, swatchY, swatchW, swatchH);

    // Tiny crisp labels inside split swatch ("MÔI GỐC" -> "SON HỢP")
    ctx.fillStyle = "rgba(13,13,13,0.82)";
    ctx.fillRect(swatchX + 6, swatchY + swatchH - 28, Math.min(baseW - 12, 70), 22);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = '700 12px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText("GỐC", swatchX + 14, swatchY + swatchH - 13);

    ctx.fillStyle = "rgba(13,13,13,0.85)";
    ctx.fillRect(swatchX + baseW + 10, swatchY + swatchH - 30, Math.min(lipW - 20, 186), 24);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = '700 13px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(spec.lipHighlight.finishVi.toUpperCase(), swatchX + baseW + 18, swatchY + swatchH - 14);

    // Bold Lipstick Shade Name
    ctx.fillStyle = "#0D0D0D";
    ctx.font = isStory
      ? '700 26px "Playfair Display", Georgia, serif'
      : '700 22px "Playfair Display", Georgia, serif';
    const lipTitle =
      wrapTextLines(ctx, spec.lipHighlight.shadeLabel, duoW - 36, 1)[0] ??
      spec.lipHighlight.shadeLabel;
    ctx.fillText(lipTitle, x + 18, swatchY + swatchH + (isStory ? 44 : 35));

    // Occasion / active shade detail
    ctx.fillStyle = "#C81D2E";
    ctx.font = '600 18px "Plus Jakarta Sans", -apple-system, sans-serif';
    const lipDetail =
      wrapTextLines(ctx, spec.lipHighlight.detailVi, duoW - 36, 1)[0] ??
      spec.lipHighlight.detailVi;
    ctx.fillText(lipDetail, x + 18, swatchY + swatchH + (isStory ? 78 : 64));
  }

  cursorY += duoH + (isStory ? 28 : 20);

  // =========================================================================
  // SUPPORTING HARMONY STRIP: MÁ HỒNG · PHẤN MẮT · MÀU TÓC · TRANG SỨC
  // =========================================================================
  const blushSwatch =
    spec.swatches.find((s) => /má/i.test(s.roleLabel)) ?? spec.swatches[1] ?? null;
  const eyeSwatch =
    spec.swatches.find((s) => /mắt/i.test(s.roleLabel)) ?? spec.swatches[2] ?? null;

  const supportItems = [
    {
      role: "MÁ HỒNG",
      label: blushSwatch?.shadeLabel ?? "Má tự nhiên",
      hex: blushSwatch?.hex ?? "#E09A8E",
    },
    {
      role: "PHẤN MẮT",
      label: eyeSwatch?.shadeLabel ?? "Mắt hài hòa",
      hex: eyeSwatch?.hex ?? "#A6846F",
    },
    {
      role: "MÀU TÓC",
      label: spec.hairCue,
      hex: spec.hairHex,
    },
    {
      role: "TRANG SỨC",
      label: spec.jewelryCue,
      hex: spec.jewelryHex,
    },
  ];

  const supGap = 14;
  const supW = (innerW - supGap * (supportItems.length - 1)) / supportItems.length;
  const supH = isStory ? 170 : 134;

  supportItems.forEach((item, idx) => {
    const x = pad + idx * (supW + supGap);
    const y = cursorY;

    ctx.fillStyle = "#0D0D0D";
    ctx.fillRect(x + 4, y + 4, supW, supH);

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x, y, supW, supH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, supW, supH);

    const chipH = isStory ? 72 : 52;
    ctx.fillStyle = item.hex;
    ctx.fillRect(x + 10, y + 10, supW - 20, chipH);
    ctx.strokeStyle = "#0D0D0D";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 10, y + 10, supW - 20, chipH);

    ctx.fillStyle = "#52524E";
    ctx.font = '700 14px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(item.role, x + 12, y + chipH + (isStory ? 38 : 30));

    ctx.fillStyle = "#0D0D0D";
    ctx.font = isStory
      ? '700 19px "Plus Jakarta Sans", -apple-system, sans-serif'
      : '700 17px "Plus Jakarta Sans", -apple-system, sans-serif';
    const trimmed = wrapTextLines(ctx, item.label, supW - 24, 1)[0] ?? item.label;
    ctx.fillText(trimmed, x + 12, y + chipH + (isStory ? 68 : 54));
  });

  // Stark Zine Footer Rule
  const footerRuleY = H - 96;
  ctx.strokeStyle = "#0D0D0D";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(frameInset, footerRuleY);
  ctx.lineTo(W - frameInset, footerRuleY);
  ctx.stroke();

  ctx.fillStyle = "#52524E";
  ctx.font = '600 17px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText("XỬ LÝ TRÊN THIẾT BỊ · KHÔNG GỬI ẢNH LÊN SERVER", pad, H - 56);

  ctx.fillStyle = "#0D0D0D";
  ctx.textAlign = "right";
  ctx.font = '700 17px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText("SẮC TÔNG · HUYNH NHAT HUY", W - pad, H - 56);
  ctx.textAlign = "left";
}

export async function exportOrShareCanvasCard(
  canvas: HTMLCanvasElement,
  filename: string,
  title: string,
  mode: "download" | "share"
): Promise<"shared" | "downloaded" | "cancelled" | "failed"> {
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
          text: `${title} — Bảng màu cá nhân từ Sắc Tông`,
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
    // Revoking in the same task can abort the download in Safari/Firefox before it starts.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return "downloaded";
  } catch (err) {
    // Closing the share sheet rejects with AbortError: the user cancelled, nothing failed.
    if (err instanceof Error && err.name === "AbortError") return "cancelled";
    return "failed";
  }
}
