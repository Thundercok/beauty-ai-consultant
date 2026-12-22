import { hexToLab, hexToRgb, rgbToHex } from "./bradfordCat";
import { evaluateHonestMakeupAudit, honestDeltaEToScore } from "./honestMakeupAudit";
import { DEFAULT_KS, TEXTURE_KS_MAP, kubelkaMunkLipBlend } from "./kubelkaMunk";
import { ciede2000 } from "./productMatcher";
import type { ConsultationReport, MatchedProduct } from "./types";

export type BagAuditVerdict = "keep" | "tweak" | "replace";

export interface MakeupBagItemAudit {
  productId: number;
  verdict: BagAuditVerdict;
  labelVi: string;
  reasonVi: string;
  tipVi: string;
  score: number | null;
  deltaE: number | null;
  renderedHex: string;
}

export interface MakeupBagAuditSummary {
  totalAudited: number;
  keepCount: number;
  tweakCount: number;
  replaceCount: number;
  headlineVi: string;
}

function labHueDeg(a: number, b: number): number {
  const deg = (Math.atan2(b, a) * 180) / Math.PI;
  return deg < 0 ? deg + 360 : deg;
}

/**
 * Deterministically audits a saved / owned makeup product against the user's calibrated
 * portrait profile (`ConsultationReport`). Returns honest Vietnamese "Giữ dùng / Dùng kèm mẹo / Nên đổi"
 * verdicts grounded in Kubelka-Munk lip rendering and CIEDE2000 perceptual color distance.
 */
export function auditOwnedMakeupProduct(
  product: Pick<
    MatchedProduct,
    "id" | "brand" | "name" | "shade" | "productType" | "hex" | "texture" | "undertone"
  >,
  report: Pick<
    ConsultationReport,
    | "skinMetrics"
    | "lipMetrics"
    | "season"
    | "blendedTargets"
    | "whiteBalance"
    | "landmarkSource"
    | "landmarkCount"
  >
): MakeupBagItemAudit {
  const type = product.productType.trim().toLowerCase();

  if (type === "lipstick") {
    const ks = TEXTURE_KS_MAP[product.texture] ?? DEFAULT_KS;
    const substrateRgb = hexToRgb(report.lipMetrics.lipBaseHex);
    const productRgb = hexToRgb(product.hex);
    const renderedRgb = kubelkaMunkLipBlend(substrateRgb, productRgb, {
      textureType: product.texture,
      thickness: ks.thickness,
    });
    const renderedHex = rgbToHex(renderedRgb);

    const honest = evaluateHonestMakeupAudit({
      report,
      lipstick: product,
      renderedLipHex: renderedHex,
      lipThickness: ks.thickness,
      blushEnabled: false,
    });

    const firstIssue = honest.checks.find((c) => c.status === "fail" || c.status === "warn");

    if (honest.verdictTier === "buy") {
      return {
        productId: product.id,
        verdict: "keep",
        labelVi: "Giữ dùng",
        reasonVi: `Hợp nền da & sắc môi thật (ΔE₀₀ ${honest.diagnostics.lipDeltaE.toFixed(1)}).`,
        tipVi: honest.actionableTipVi,
        score: honest.overallScore,
        deltaE: honest.diagnostics.lipDeltaE,
        renderedHex,
      };
    }

    if (honest.verdictTier === "conditional") {
      return {
        productId: product.id,
        verdict: "tweak",
        labelVi: "Dùng kèm mẹo",
        reasonVi: firstIssue
          ? `${firstIssue.verdictShort} — nên tán mỏng lòng môi hoặc pha thêm lớp nền.`
          : `Hơi lệch bảng màu tối ưu (ΔE₀₀ ${honest.diagnostics.lipDeltaE.toFixed(1)}).`,
        tipVi: honest.actionableTipVi,
        score: honest.overallScore,
        deltaE: honest.diagnostics.lipDeltaE,
        renderedHex,
      };
    }

    return {
      productId: product.id,
      verdict: "replace",
      labelVi: "Nên đổi",
      reasonVi: firstIssue
        ? `${firstIssue.verdictShort} — dễ làm xỉn da hoặc lộ viền môi.`
        : `Lệch xa tông màu hợp da (ΔE₀₀ ${honest.diagnostics.lipDeltaE.toFixed(1)}).`,
      tipVi: honest.actionableTipVi,
      score: honest.overallScore,
      deltaE: honest.diagnostics.lipDeltaE,
      renderedHex,
    };
  }

  if (type === "blush" || type === "eyeshadow") {
    const targetHex =
      type === "blush" ? report.blendedTargets.blush : report.blendedTargets.eyeshadow;
    const targetLab = hexToLab(targetHex);
    const candLab = hexToLab(product.hex);
    const deltaE = Number(ciede2000(targetLab, candLab).toFixed(2));
    const baseScore = honestDeltaEToScore(deltaE);

    const warmProb = report.season.warmProbability;
    const isCoolSkin = warmProb <= 0.42;
    const isWarmSkin = warmProb >= 0.58;
    const chroma = Math.hypot(candLab[1], candLab[2]);
    const hue = labHueDeg(candLab[1], candLab[2]);
    const isWarmPigment = hue >= 36 && hue <= 84 && chroma >= 15;
    const isCoolPigment = (hue <= 14 || hue >= 312) && chroma >= 14;
    const tempClash = (isCoolSkin && isWarmPigment) || (isWarmSkin && isCoolPigment);

    const score = Math.max(12, Math.min(98, baseScore - (tempClash ? 18 : 0)));

    if (score >= 76 && !tempClash) {
      return {
        productId: product.id,
        verdict: "keep",
        labelVi: "Giữ dùng",
        reasonVi:
          type === "blush"
            ? `Sắc má ăn khớp tông da (ΔE₀₀ ${deltaE.toFixed(1)}).`
            : `Tông phấn mắt hài hòa với sắc da (ΔE₀₀ ${deltaE.toFixed(1)}).`,
        tipVi:
          type === "blush"
            ? "Tán mỏng từng lớp từ giữa gò má hướng ra ngoài."
            : "Tán nhạt toàn bầu mắt, nhấn nhẹ 1/3 đuôi mắt.",
        score,
        deltaE,
        renderedHex: product.hex,
      };
    }

    if (score >= 52) {
      return {
        productId: product.id,
        verdict: "tweak",
        labelVi: "Dùng kèm mẹo",
        reasonVi: tempClash
          ? "Hơi lệch nhiệt màu da — chỉ nên tán rất mỏng."
          : `Độ gần màu ở mức trung bình (ΔE₀₀ ${deltaE.toFixed(1)}).`,
        tipVi:
          type === "blush"
            ? "Giũ bớt phấn trước khi tán và phối với son cùng nhiệt màu để đỡ tách mặt."
            : "Chỉ dùng làm màu chuyển mỏng ở hốc mắt, tránh đánh đậm toàn bầu.",
        score,
        deltaE,
        renderedHex: product.hex,
      };
    }

    return {
      productId: product.id,
      verdict: "replace",
      labelVi: "Nên đổi",
      reasonVi: tempClash
        ? "Ngược nhiệt màu với nền da, tán lên dễ làm mặt xỉn hoặc gắt."
        : `Lệch khá xa bảng màu hợp da (ΔE₀₀ ${deltaE.toFixed(1)}).`,
      tipVi: "Ưu tiên đổi sang màu gợi ý đầu bảng trong Kho màu.",
      score,
      deltaE,
      renderedHex: product.hex,
    };
  }

  return {
    productId: product.id,
    verdict: "tweak",
    labelVi: "Tham khảo",
    reasonVi: "Nhóm sản phẩm không đo trực tiếp theo bảng màu môi/má.",
    tipVi: "Kiểm tra trực tiếp dưới ánh sáng tự nhiên gần cửa sổ.",
    score: null,
    deltaE: null,
    renderedHex: product.hex,
  };
}

export function summarizeMakeupBagAudits(audits: MakeupBagItemAudit[]): MakeupBagAuditSummary {
  let keepCount = 0;
  let tweakCount = 0;
  let replaceCount = 0;

  for (const item of audits) {
    if (item.verdict === "keep") keepCount++;
    else if (item.verdict === "tweak") tweakCount++;
    else replaceCount++;
  }

  const totalAudited = audits.length;
  let headlineVi = "Thêm món đang có để kiểm tra độ hợp da.";
  if (totalAudited > 0) {
    if (replaceCount === 0 && tweakCount === 0) {
      headlineVi = `Cả ${keepCount} món trong tủ đều hợp sắc da thật của bạn.`;
    } else if (replaceCount > 0) {
      headlineVi = `${keepCount} món hợp da · ${replaceCount} món dễ dìm da nên cân nhắc đổi.`;
    } else {
      headlineVi = `${keepCount} món hợp da · ${tweakCount} món dùng ổn khi tán mỏng.`;
    }
  }

  return {
    totalAudited,
    keepCount,
    tweakCount,
    replaceCount,
    headlineVi,
  };
}
