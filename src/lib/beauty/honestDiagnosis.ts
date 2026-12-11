import {
  assessHairColorHarmony,
  detectHairColorFromReport,
} from "./hairColorAnalysis";
import { getPersonalStyleGuide } from "./personalStyleGuide";
import { resolvePlainSeasonGuide } from "./vnBeautyGuide";
import { SHAPE_VI_LABELS } from "./viLabels";
import type { FaceGuideZoneId } from "./faceGuideMap";
import type { SpotlightZoneId } from "./faceSpotlight";
import type { VnFeatureAnalysisResult } from "./vnFeatureAnalysis";
import type {
  ConsultationReport,
  FaceShapeName,
  SeasonClassification,
  SeasonName,
  SkinTextureType,
} from "./types";

export type DiagnosisDomain = "color" | "feature" | "skin_light" | "style";

export type FixActionTarget =
  | { type: "try_makeover"; labelVi: string }
  | { type: "open_face_map"; labelVi: string; faceZone: FaceGuideZoneId }
  | { type: "open_style_tab"; labelVi: string; styleTab: "hair" | "outfit" | "jewelry" }
  | { type: "open_products_tab"; labelVi: string };

export interface DiagnosisVisualSwatch {
  name: string;
  hex: string;
  crossedOut?: boolean;
}

export interface DiagnosisIssueCard {
  id: string;
  rank: number;
  domain: DiagnosisDomain;
  domainLabelVi: string;
  /** Short anatomical label shown on pins and spot switcher (e.g. "Mắt", "Mũi", "Viền môi"). */
  spotLabelVi: string;
  /** Exact neural-landmark region to highlight directly on the portrait. */
  spotlightZone: SpotlightZoneId;
  /** Corresponding makeup blueprint layer when the user switches to "Khắc phục". */
  guideZone: FaceGuideZoneId;
  /** Concrete detected observation derived from facial landmarks, chromophores, or lighting. */
  detectedCueVi: string;
  /** Bold two-part editorial callout: plain setup line + punchy highlighted phrase. */
  calloutLeadVi: string;
  calloutHighlightVi: string;
  /** Internal deterministic ranking score (never displayed as a raw score to users). */
  severityScore: number;
  /** Concise title summary. */
  roastTitleVi: string;
  /** Landmark-grounded explanation line. */
  whyItHurtsVi: string;
  /** Tactile avoid color swatches. */
  avoidSwatches: DiagnosisVisualSwatch[];
  /** Paired concrete fix headline. */
  fixTitleVi: string;
  /** Landmark-personalized action line. */
  howToFixVi: string;
  /** Tactile replacement color swatches. */
  fixSwatches: DiagnosisVisualSwatch[];
  /** One-tap jump to apply or inspect this exact fix. */
  fixAction: FixActionTarget;
}

export interface HonestDiagnosisBundle {
  headlineVi: string;
  fixHeadlineVi: string;
  /** Strictly 3 highest-impact, spatially distinct observations shown one by one on the face. */
  topIssues: DiagnosisIssueCard[];
  /** Optional 0–2 secondary observations. */
  extraNotes: DiagnosisIssueCard[];
  /** Concise note used when the user enables the summary block on their Share Card. */
  shareTeaserVi: string;
  shareFixTeaserVi: string;
}

const DOMAIN_LABELS_VI: Record<DiagnosisDomain, string> = {
  color: "Màu sắc",
  feature: "Nét mặt",
  skin_light: "Da & sáng",
  style: "Tóc & đồ",
};

function getUndertoneContourCue(undertone: SeasonClassification["undertone"]): string {
  if (undertone === "Warm (Golden)") return "nâu be xám";
  if (undertone === "Cool (Pink/Blue)") return "nâu xám tro lạnh";
  return "nâu xám trung tính";
}

function getUndertoneEyeCue(undertone: SeasonClassification["undertone"]): string {
  if (undertone === "Warm (Golden)") return "nâu trà sữa hoặc đào nhạt";
  if (undertone === "Cool (Pink/Blue)") return "hồng đất lạnh hoặc nâu khói nhạt";
  return "nâu hạt dẻ hoặc hồng trà sữa";
}

interface AvoidColorPreset {
  calloutLeadVi: string;
  calloutHighlightVi: string;
  roastTitleVi: string;
  whyItHurtsVi: string;
  detectedCueVi: string;
  avoidSwatches: DiagnosisVisualSwatch[];
}

function resolveColorTrap(report: ConsultationReport): AvoidColorPreset {
  const undertone = report.season.undertone;
  const season: SeasonName = report.season.season;
  const isSallowRisk = report.skinMetrics.b_star >= 19.2;

  if (undertone === "Warm (Golden)") {
    if (season === "Soft Autumn" || season === "Deep Autumn") {
      return {
        calloutLeadVi: "Son hồng sen & tím lạnh",
        calloutHighlightVi: "kéo da xám xịt ngay.",
        roastTitleVi: "Hồng sen và tím lạnh dìm da thấy rõ",
        whyItHurtsVi: "Da nền ấm sâu mà đánh màu pha xanh tím là mặt xám lại, răng cũng xỉn theo.",
        detectedCueVi: "Nền da ấm trầm · kỵ sắc tím lạnh",
        avoidSwatches: [
          { name: "Hồng sen", hex: "#E04F9E", crossedOut: true },
          { name: "Tím lạnh", hex: "#7E3A7A", crossedOut: true },
          { name: "Hồng bợt", hex: "#F0A8C8", crossedOut: true },
        ],
      };
    }
    return {
      calloutLeadVi: "Son hồng pha lạnh",
      calloutHighlightVi: isSallowRisk ? "làm da bệt vàng ngay." : "chọi thẳng nền da ấm.",
      roastTitleVi: isSallowRisk
        ? "Son hồng lạnh kéo da ngả vàng ngay"
        : "Hồng phấn lạnh chọi thẳng nền da ấm",
      whyItHurtsVi: "Nền da ấm gặp hồng tím lạnh là nhìn mặt mệt liền, đánh kỹ vẫn thấy lệch.",
      detectedCueVi: isSallowRisk ? "Da ánh vàng ấm rõ" : "Da thiên ấm rõ",
      avoidSwatches: [
        { name: "Hồng lạnh", hex: "#D966A3", crossedOut: true },
        { name: "Hồng baby", hex: "#F2B6CF", crossedOut: true },
        { name: "Cam chói", hex: "#FF6B35", crossedOut: true },
      ],
    };
  }

  if (undertone === "Cool (Pink/Blue)") {
    return {
      calloutLeadVi: "Tông cam cháy & nâu cam",
      calloutHighlightVi: "làm mặt tối sầm lại.",
      roastTitleVi: "Cam cháy và nâu cam kéo mặt tối hẳn",
      whyItHurtsVi: "Da tông lạnh đánh nhiều sắc vàng cam nhìn nặng mặt và lệch tông cổ rõ rệt.",
      detectedCueVi: "Nền da lạnh · kỵ vàng cam đậm",
      avoidSwatches: [
        { name: "Cam cháy", hex: "#C85A28", crossedOut: true },
        { name: "Nâu cam", hex: "#A85632", crossedOut: true },
        { name: "Cam neon", hex: "#F2794A", crossedOut: true },
      ],
    };
  }

  return {
    calloutLeadVi: "Son nude quá bợt",
    calloutHighlightVi: "làm mặt trôi sạch nét.",
    roastTitleVi: "Nude quá nhạt làm mặt nhợt hẳn đi",
    whyItHurtsVi: "Da trung tính cần màu có độ đậm rõ; đánh nude bợt hay neon chói đều dìm mặt.",
    detectedCueVi: "Da trung tính · kỵ bợt hoặc chói",
    avoidSwatches: [
      { name: "Nude bợt", hex: "#D6B29E", crossedOut: true },
      { name: "Hồng neon", hex: "#F03E8E", crossedOut: true },
      { name: "Cam chói", hex: "#F76E36", crossedOut: true },
    ],
  };
}

function buildFaceShapeCheekCandidate(
  report: ConsultationReport,
  featureAnalysis: VnFeatureAnalysisResult
): DiagnosisIssueCard | null {
  const fullnessItem = featureAnalysis.items.find((i) => i.id === "face_fullness");
  const shape: FaceShapeName = report.faceShape.primary;
  const shapeLabel = SHAPE_VI_LABELS[shape] ?? "Trái xoan";
  const contourTone = getUndertoneContourCue(report.season.undertone);

  if (!fullnessItem || fullnessItem.severity === "balanced") {
    if (shape === "Heart") {
      return {
        id: "feature_fullness",
        rank: 0,
        domain: "feature",
        domainLabelVi: DOMAIN_LABELS_VI.feature,
        spotLabelVi: "Thái dương",
        spotlightZone: "cheek_jaw",
        guideZone: "cheek_jaw",
        detectedCueVi: `${shapeLabel} · trán rộng hơn cằm`,
        calloutLeadVi: "Hai bên thái dương",
        calloutHighlightVi: "rộng hơn cằm thấy rõ.",
        severityScore: 76,
        roastTitleVi: "Trán và thái dương rộng hơn cằm rõ",
        whyItHurtsVi: "Đánh má cao lên thái dương chỉ làm phần đầu càng bè ra so với cằm.",
        avoidSwatches: [],
        fixTitleVi: `Tán má giữa bầu má + phớt ${contourTone} thái dương`,
        howToFixVi: "Đặt má ngang giữa bầu má rồi chấm sáng nhẹ đầu cằm để cân lại trục mặt.",
        fixSwatches: [{ name: "Má cân tỉ lệ", hex: report.blendedTargets.blush }],
        fixAction: {
          type: "open_face_map",
          labelVi: "Xem vị trí",
          faceZone: "cheek_jaw",
        },
      };
    }
    if (shape === "Oblong") {
      return {
        id: "feature_fullness",
        rank: 0,
        domain: "feature",
        domainLabelVi: DOMAIN_LABELS_VI.feature,
        spotLabelVi: "Gò má",
        spotlightZone: "cheek_jaw",
        guideZone: "cheek_jaw",
        detectedCueVi: `${shapeLabel} · trục dọc mặt dài`,
        calloutLeadVi: "Tán má xéo cao",
        calloutHighlightVi: "kéo mặt dài thêm nữa.",
        severityScore: 76,
        roastTitleVi: "Mặt dáng dài mà tán má xéo là càng dài",
        whyItHurtsVi: "Kéo đường má lên thái dương chỉ nhấn mạnh thêm chiều dài gương mặt.",
        avoidSwatches: [],
        fixTitleVi: "Tán má ngang qua giữa gò má",
        howToFixVi: `Phớt thật mỏng ${contourTone} sát chân tóc giữa trán và đầu cằm để cắt trục dọc.`,
        fixSwatches: [{ name: "Má tán ngang", hex: report.blendedTargets.blush }],
        fixAction: {
          type: "open_face_map",
          labelVi: "Xem vị trí",
          faceZone: "cheek_jaw",
        },
      };
    }
    return null;
  }

  if (shape === "Square") {
    return {
      id: "feature_fullness",
      rank: 0,
      domain: "feature",
      domainLabelVi: DOMAIN_LABELS_VI.feature,
      spotLabelVi: "Góc hàm",
      spotlightZone: "cheek_jaw",
      guideZone: "cheek_jaw",
      detectedCueVi: `${shapeLabel} · góc hàm dưới rõ nét`,
      calloutLeadVi: "Góc hàm dưới",
      calloutHighlightVi: "vuông rõ khi nhìn thẳng.",
      severityScore: fullnessItem.severity === "notable" ? 86 : 75,
      roastTitleVi: "Góc hàm vuông, đặt má thấp là nặng mặt",
      whyItHurtsVi: "Đánh má ngang cánh mũi dồn hết trọng tâm xuống phần xương hàm vuông.",
      avoidSwatches: [],
      fixTitleVi: `Tán má xéo hướng thái dương + bo ${contourTone} góc hàm`,
      howToFixVi: "Dùng cọ bông làm mềm hai góc hàm dưới, bỏ qua bước đánh khối hõm má.",
      fixSwatches: [{ name: "Má nâng mặt", hex: report.blendedTargets.blush }],
      fixAction: {
        type: "open_face_map",
        labelVi: "Xem vị trí",
        faceZone: "cheek_jaw",
      },
    };
  }

  return {
    id: "feature_fullness",
    rank: 0,
    domain: "feature",
    domainLabelVi: DOMAIN_LABELS_VI.feature,
    spotLabelVi: "Má & hàm",
    spotlightZone: "cheek_jaw",
    guideZone: "cheek_jaw",
    detectedCueVi: `${shapeLabel} · ${fullnessItem.detectedLabel.toLowerCase()}`,
    calloutLeadVi: "Má dưới & viền hàm",
    calloutHighlightVi: "tròn hẳn nếu đặt má thấp.",
    severityScore: fullnessItem.severity === "notable" ? 85 : 72,
    roastTitleVi: "Đặt má thấp kéo mặt tròn và chảy xuống",
    whyItHurtsVi: "Má đầy mà dặm phấn tròn ngang mũi sẽ kéo trọng tâm mặt nặng xuống dưới.",
    avoidSwatches: [],
    fixTitleVi: `Quét má xéo lên thái dương + gọn hàm bằng ${contourTone}`,
    howToFixVi: "Quét má lì mỏng hướng chéo lên, phớt khối dọc rìa dưới xương hàm vào cằm.",
    fixSwatches: [{ name: "Má nâng mặt", hex: report.blendedTargets.blush }],
    fixAction: {
      type: "open_face_map",
      labelVi: "Xem vị trí",
      faceZone: "cheek_jaw",
    },
  };
}

function buildCandidates(
  report: ConsultationReport,
  featureAnalysis: VnFeatureAnalysisResult,
  texture: SkinTextureType
): DiagnosisIssueCard[] {
  const plainGuide = resolvePlainSeasonGuide(report.season);
  const styleGuide = getPersonalStyleGuide(report.season.season);
  const contourTone = getUndertoneContourCue(report.season.undertone);
  const eyeBaseTone = getUndertoneEyeCue(report.season.undertone);
  const candidates: DiagnosisIssueCard[] = [];

  // 1. LIP BORDER (HIGH-IMPACT NEURAL LANDMARK SPOT)
  if (report.lipMetrics.hasDarkLipBorder) {
    candidates.push({
      id: "feature_dark_lip_border",
      rank: 0,
      domain: "feature",
      domainLabelVi: DOMAIN_LABELS_VI.feature,
      spotLabelVi: "Viền môi",
      spotlightZone: "lips",
      guideZone: "lips",
      detectedCueVi: "Viền môi ngoài sậm hơn lòng môi",
      calloutLeadVi: "Viền môi ngoài",
      calloutHighlightVi: "sậm hơn lòng môi rõ.",
      severityScore: 89,
      roastTitleVi: "Viền môi sậm, đánh tint lỏng là loang ngay",
      whyItHurtsVi: "Son tint trong chỉ bám lòng môi, để trơ đường viền ngoài xỉn màu rất rõ.",
      avoidSwatches: [
        { name: "Tint quá trong", hex: "#E88A96", crossedOut: true },
        { name: "Bóng không màu", hex: "#F3D3D8", crossedOut: true },
      ],
      fixTitleVi: "Xóa viền môi trước khi lên son kem lì",
      howToFixVi: "Dặm mỏng cushion thừa quanh viền rồi tán son có độ che phủ từ lòng ra ngoài.",
      fixSwatches: [{ name: "Màu phủ chuẩn", hex: report.blendedTargets.lip }],
      fixAction: {
        type: "try_makeover",
        labelVi: "Thử màu son",
      },
    });
  }

  // 2. COLOR UNDERTONE DOMAIN (anchored to lips if free, else skin_cheek)
  const colorTrap = resolveColorTrap(report);
  const colorSeverity =
    report.skinMetrics.b_star >= 19.5 || report.season.confidence >= 0.65 ? 92 : 84;
  candidates.push({
    id: "color_undertone_trap",
    rank: 0,
    domain: "color",
    domainLabelVi: DOMAIN_LABELS_VI.color,
    spotLabelVi: report.lipMetrics.hasDarkLipBorder ? "Tông da" : "Màu son",
    spotlightZone: report.lipMetrics.hasDarkLipBorder ? "skin_cheek" : "lips",
    guideZone: "lips",
    detectedCueVi: colorTrap.detectedCueVi,
    calloutLeadVi: colorTrap.calloutLeadVi,
    calloutHighlightVi: colorTrap.calloutHighlightVi,
    severityScore: colorSeverity,
    roastTitleVi: colorTrap.roastTitleVi,
    whyItHurtsVi: colorTrap.whyItHurtsVi,
    avoidSwatches: colorTrap.avoidSwatches,
    fixTitleVi: `Ưu tiên nhóm màu ${plainGuide.shortTag.toLowerCase()}`,
    howToFixVi: "Chọn đúng nhóm màu giúp da trông đều và sáng hơn mà không cần đánh nền dày.",
    fixSwatches: [
      { name: "Son hợp da", hex: report.blendedTargets.lip },
      { name: "Má tiệp da", hex: report.blendedTargets.blush },
      { name: "Mắt nhẹ", hex: report.blendedTargets.eyeshadow },
    ],
    fixAction: {
      type: "try_makeover",
      labelVi: "Thử lên mặt",
    },
  });

  // 3. FACIAL FEATURES DOMAIN (strictly linked to neural landmark metrics)
  const featureById = new Map(featureAnalysis.items.map((item) => [item.id, item]));
  const { canthusTiltDeg, eyeAspectRatio, alarToFaceRatio, redSpotPercent, tZoneShinePercent } =
    featureAnalysis.metrics;

  const eyesItem = featureById.get("eyes");
  if (eyesItem && eyesItem.severity !== "balanced") {
    const isDownturned = canthusTiltDeg < -1.5;
    const isTightFold = eyeAspectRatio < 0.255;

    candidates.push({
      id: "feature_eyes",
      rank: 0,
      domain: "feature",
      domainLabelVi: DOMAIN_LABELS_VI.feature,
      spotLabelVi: "Vùng mắt",
      spotlightZone: "eyes",
      guideZone: "eyes",
      detectedCueVi: eyesItem.detectedLabel,
      calloutLeadVi: isDownturned ? "Đuôi mắt ngoài" : "Nếp mí mắt này",
      calloutHighlightVi: isDownturned
        ? "hơi rủ xuống ở góc ngoài."
        : isTightFold
          ? "bị nuốt mất khi mở mắt."
          : "sưng nặng nếu đánh nhũ dày.",
      severityScore: eyesItem.severity === "notable" ? 88 : 75,
      roastTitleVi: isDownturned
        ? "Đuôi mắt xuôi, kẻ mắt rủ là nhìn buồn ngay"
        : "Mí lót đánh nhũ to là nặng mí thấy rõ",
      whyItHurtsVi: isDownturned
        ? "Kéo eyeliner đi xuống theo nếp đuôi mắt sẽ làm ánh nhìn cụp và mệt."
        : "Eyeliner đen dày và nhũ hạt to nuốt sạch nếp mí mảnh khi mở mắt thẳng.",
      avoidSwatches: [],
      fixTitleVi: isDownturned
        ? `Kẻ đuôi chếch lên + tán ${eyeBaseTone} ở 1/3 ngoài`
        : `Tán lì ${eyeBaseTone} cao hơn mí 2mm + kẻ mí trong`,
      howToFixVi: isDownturned
        ? "Chỉ kẻ từ 1/3 đuôi mắt hướng nhẹ lên, bấm mi cong gốc để nâng ánh nhìn."
        : "Mở mắt thẳng khi tán phấn lì để giữ màu thấy rõ, kẻ chì nâu mảnh sát chân mi.",
      fixSwatches: [{ name: "Mắt lì tiệp da", hex: report.blendedTargets.eyeshadow }],
      fixAction: {
        type: "open_face_map",
        labelVi: "Xem vị trí",
        faceZone: "eyes",
      },
    });
  }

  const noseItem = featureById.get("nose");
  if (noseItem && noseItem.severity !== "balanced") {
    const isWideAlar = alarToFaceRatio >= 0.258;
    candidates.push({
      id: "feature_nose",
      rank: 0,
      domain: "feature",
      domainLabelVi: DOMAIN_LABELS_VI.feature,
      spotLabelVi: "Dáng mũi",
      spotlightZone: "nose",
      guideZone: "nose",
      detectedCueVi: noseItem.detectedLabel,
      calloutLeadVi: isWideAlar ? "Cánh mũi & đầu mũi" : "Phần sống mũi",
      calloutHighlightVi: isWideAlar ? "bè tròn khi nhìn thẳng." : "phẳng hẳn dưới đèn đều.",
      severityScore: noseItem.severity === "notable" ? 86 : 73,
      roastTitleVi: isWideAlar
        ? "Cánh mũi tròn bè, cần thu gọn đầu mũi"
        : "Sống mũi thấp, chụp thẳng dễ bị phẳng",
      whyItHurtsVi: isWideAlar
        ? "Cánh mũi rộng so với khung mặt nên bỏ qua bước thu gọn là lộ bề ngang ngay."
        : "Nền phẳng một sắc độ làm giữa mặt thiếu khối, chụp trực diện bị bẹt.",
      avoidSwatches: [],
      fixTitleVi: `Khối chữ C ${contourTone} ở hốc mắt + chữ V đầu mũi`,
      howToFixVi: "Chấm bắt sáng tách 2 điểm ở giữa sống mũi và chóp mũi, cấm kẻ vạch thẳng.",
      fixSwatches: [],
      fixAction: {
        type: "open_face_map",
        labelVi: "Xem vị trí",
        faceZone: "nose",
      },
    });
  }

  const cheekCandidate = buildFaceShapeCheekCandidate(report, featureAnalysis);
  if (cheekCandidate) {
    candidates.push(cheekCandidate);
  }

  if (!candidates.some((c) => c.domain === "feature")) {
    candidates.push({
      id: "feature_balance_polish",
      rank: 0,
      domain: "feature",
      domainLabelVi: DOMAIN_LABELS_VI.feature,
      spotLabelVi: "Gò má",
      spotlightZone: "cheek_jaw",
      guideZone: "cheek_jaw",
      detectedCueVi: `${SHAPE_VI_LABELS[report.faceShape.primary]} · đường nét cân đối`,
      calloutLeadVi: "Nét mặt cân đối nhưng",
      calloutHighlightVi: "thiếu má sẽ hơi nhạt.",
      severityScore: 68,
      roastTitleVi: "Chỉ tô son dễ khiến tổng thể mặt hơi nhạt",
      whyItHurtsVi: "Tỉ lệ mặt hài hòa sẵn nhưng nếu bỏ qua má hồng và mi mắt sẽ thiếu điểm nhấn.",
      avoidSwatches: [],
      fixTitleVi: "Thêm phấn má nhẹ cùng tông son và chuốt mi",
      howToFixVi: "Phớt nhẹ má cùng tông với son để khuôn mặt có sự liên kết tự nhiên.",
      fixSwatches: [{ name: "Má tiệp son", hex: report.blendedTargets.blush }],
      fixAction: {
        type: "open_face_map",
        labelVi: "Xem vị trí",
        faceZone: "cheek_jaw",
      },
    });
  }

  // 4. SKIN & LIGHTING DOMAIN
  const undereyeItem = featureById.get("undereye");
  if (undereyeItem && undereyeItem.severity !== "balanced") {
    const isNotable = undereyeItem.severity === "notable";
    candidates.push({
      id: "skin_undereye",
      rank: 0,
      domain: "skin_light",
      domainLabelVi: DOMAIN_LABELS_VI.skin_light,
      spotLabelVi: "Dưới mắt",
      spotlightZone: "undereye",
      guideZone: "eyes",
      detectedCueVi: undereyeItem.detectedLabel,
      calloutLeadVi: "Rãnh dưới mắt",
      calloutHighlightVi: isNotable ? "tối hơn gò má rõ rệt." : "sậm nhẹ ngay rãnh lệ.",
      severityScore: isNotable ? 87 : 76,
      roastTitleVi: "Dưới mắt tối kéo cả gương mặt trông mệt",
      whyItHurtsVi: "Đắp che khuyết điểm quá sáng thẳng lên rãnh tối chỉ làm vùng mắt xám ngoét.",
      avoidSwatches: [],
      fixTitleVi: isNotable
        ? "Triệt sắc cam đào mỏng trước khi che khuyết điểm"
        : "Chấm tông đào nhẹ đúng rãnh lệ",
      howToFixVi: "Tán gọn vào rãnh tối (cách mi dưới ~3mm) rồi khóa phấn mỏng kẻo đọng nếp.",
      fixSwatches: [{ name: "Triệt sắc đào", hex: "#E59F7E" }],
      fixAction: {
        type: "open_face_map",
        labelVi: "Xem vị trí",
        faceZone: "eyes",
      },
    });
  }

  const blemishItem = featureById.get("skin_blemish");
  if (blemishItem && blemishItem.severity !== "balanced") {
    const isRedDominant = redSpotPercent >= 3.2;
    const isOilyShine = tZoneShinePercent >= 8.0 || texture === "oily";
    candidates.push({
      id: "skin_redness",
      rank: 0,
      domain: "skin_light",
      domainLabelVi: DOMAIN_LABELS_VI.skin_light,
      spotLabelVi: "Bề mặt da",
      spotlightZone: "skin_cheek",
      guideZone: "cheek_jaw",
      detectedCueVi: blemishItem.detectedLabel,
      calloutLeadVi: isRedDominant ? "Vùng da hai má" : "Bề mặt nền da",
      calloutHighlightVi: isRedDominant
        ? "ửng đỏ cục bộ rõ."
        : isOilyShine
          ? "bóng dầu vùng chữ T."
          : "lệch sắc ở vài điểm.",
      severityScore: blemishItem.severity === "notable" ? 85 : 74,
      roastTitleVi: isRedDominant
        ? "Má có sắc ửng đỏ, đánh má gắt là loang ngay"
        : "Che đúng điểm, phủ nền dày cả mặt chỉ cộm",
      whyItHurtsVi: isRedDominant
        ? "Chồng má hồng đậm lên vùng đỏ sẵn làm bề mặt da kém sạch và sần."
        : "Đánh nền dày toàn mặt vừa cộm vừa xuống tông rất nhanh ở mũi – trán.",
      avoidSwatches: [],
      fixTitleVi: isRedDominant
        ? "Triệt sắc xanh lá đúng điểm đỏ + chọn má tông dịu"
        : texture === "dry"
          ? "Dưỡng ẩm kỹ, dặm nền lỏng mỏng đúng chỗ cần che"
          : "Dặm cushion bán lì mỏng + kiềm dầu chữ T",
      howToFixVi:
        texture === "dry"
          ? "Dặm mút ẩm nhẹ từng điểm, bỏ kiểu phủ nhiều lớp phấn lì gây mốc nền."
          : "Che cục bộ bằng cọ đầu nhỏ rồi khóa phấn bột mịn riêng ở mũi và trán.",
      fixSwatches: [{ name: "Má tông dịu", hex: report.blendedTargets.blush }],
      fixAction: {
        type: "open_face_map",
        labelVi: "Xem vị trí",
        faceZone: "cheek_jaw",
      },
    });
  }

  const wb = report.whiteBalance;
  const lightingCond = wb.lightingCondition;
  const cct = wb.estimatedCctK;
  if (
    lightingCond === "warm_indoor" ||
    lightingCond === "cool_fluorescent" ||
    lightingCond === "side_lit" ||
    lightingCond === "dim" ||
    (cct !== null && (cct < 4700 || cct > 7200))
  ) {
    let roastTitleVi = "Ánh đèn trong ảnh làm sai lệch sắc da thật";
    let whyItHurtsVi = "Tin màu da dưới ánh đèn lệch là chọn nhầm tông nền và son ngay.";
    let calloutLeadVi = "Ánh đèn trong ảnh";
    let calloutHighlightVi: string = "làm lệch màu da thật.";
    let detectedCueVi = "Đèn phòng kéo lệch cân bằng trắng";

    if (lightingCond === "warm_indoor" || (cct !== null && cct < 4700)) {
      roastTitleVi = "Đèn vàng dìm da tối hơn thực tế";
      whyItHurtsVi = "Makeup dưới đèn vàng ra nắng rất dễ trắng bệch và lệch cổ.";
      calloutLeadVi = "Ánh đèn vàng này";
      calloutHighlightVi = "dìm da tối hơn thật.";
      detectedCueVi = "Đèn vàng trong nhà · da bị ám ấm";
    } else if (lightingCond === "cool_fluorescent" || (cct !== null && cct > 7200)) {
      roastTitleVi = "Đèn trắng lạnh rút hết sắc hồng trên mặt";
      whyItHurtsVi = "Ánh sáng lạnh quá gắt làm mặt nhợt và lộ rõ quầng mắt hơn bình thường.";
      calloutLeadVi = "Đèn trắng lạnh này";
      calloutHighlightVi = "làm mặt nhợt hẳn đi.";
      detectedCueVi = "Đèn huỳnh quang lạnh · giảm sắc hồng";
    } else if (lightingCond === "side_lit") {
      roastTitleVi = "Ánh sáng hắt lệch đổ bóng tối một bên má";
      whyItHurtsVi = "Một bên mặt chìm bóng làm khó đo đúng độ đều màu da hai bên.";
      calloutLeadVi = "Nguồn sáng chiếu lệch";
      calloutHighlightVi = "đổ bóng một bên má.";
      detectedCueVi = "Ánh sáng hắt lệch một bên mặt";
    } else if (lightingCond === "dim") {
      roastTitleVi = "Ảnh thiếu sáng làm chìm sắc da thật";
      whyItHurtsVi = "Đứng sát cửa sổ ban ngày sẽ đo chuẩn tông da hơn hẳn chụp trong góc tối.";
      calloutLeadVi = "Ảnh đang thiếu sáng";
      calloutHighlightVi = "làm chìm sắc da thật.";
      detectedCueVi = "Thiếu sáng · tương phản da thấp";
    }

    candidates.push({
      id: "skin_lighting_cast",
      rank: 0,
      domain: "skin_light",
      domainLabelVi: DOMAIN_LABELS_VI.skin_light,
      spotLabelVi: "Ánh sáng",
      spotlightZone: "skin_cheek",
      guideZone: "cheek_jaw",
      detectedCueVi,
      calloutLeadVi,
      calloutHighlightVi,
      severityScore: lightingCond === "dim" || lightingCond === "warm_indoor" ? 83 : 78,
      roastTitleVi,
      whyItHurtsVi,
      avoidSwatches: [],
      fixTitleVi: "Ảnh đã được cân sáng để thử màu chính xác hơn",
      howToFixVi: "Khi trang điểm thực tế, nên ngồi đối diện cửa sổ ban ngày cách 1 mét.",
      fixSwatches: [],
      fixAction: {
        type: "try_makeover",
        labelVi: "Thử màu ngay",
      },
    });
  } else if (!candidates.some((c) => c.domain === "skin_light")) {
    candidates.push({
      id: "skin_finish_polish",
      rank: 0,
      domain: "skin_light",
      domainLabelVi: DOMAIN_LABELS_VI.skin_light,
      spotLabelVi: "Nền da",
      spotlightZone: "skin_cheek",
      guideZone: "cheek_jaw",
      detectedCueVi:
        texture === "oily"
          ? "Da đều màu · vùng chữ T dễ tiết dầu"
          : texture === "dry"
            ? "Da đều màu · cần giữ độ ẩm mịn"
            : "Da đều màu · bắt sáng tự nhiên tốt",
      calloutLeadVi: "Nền da vốn đều màu,",
      calloutHighlightVi: "đánh nền dày sẽ bị cộm.",
      severityScore: 66,
      roastTitleVi: "Lớp nền quá dày sẽ che mất độ tự nhiên của da",
      whyItHurtsVi: "Da bắt sáng ổn sẵn nên phủ kem nền đặc cả mặt dễ làm mất độ trong trẻo.",
      avoidSwatches: [],
      fixTitleVi:
        texture === "dry"
          ? "Giữ lớp nền mỏng ẩm, hạn chế phủ phấn dày"
          : "Giữ lớp nền bán lì mỏng, chỉ che vùng cần thiết",
      howToFixVi: "Phủ phấn nhẹ vùng chữ T và giữ hai bên má thoáng tự nhiên.",
      fixSwatches: [],
      fixAction: {
        type: "open_products_tab",
        labelVi: "Xem sản phẩm",
      },
    });
  }

  // 5. HAIR / OUTFIT / JEWELRY DOMAIN — grounded in the user's ACTUAL measured hair color
  const detectedHair = detectHairColorFromReport(report);
  const hairHarmony = assessHairColorHarmony(detectedHair, report.season);
  const hairAvoid = styleGuide.hair.avoid[0];
  const outfitAvoid = styleGuide.outfit.avoid[0];
  const jewelryAvoid = styleGuide.jewelry.avoidMetal;
  const bestHair = styleGuide.hair.best[0];
  const bestOutfit = styleGuide.outfit.best[0];
  const bestMetal = styleGuide.jewelry.primaryMetal;

  const isActualHairClashing = detectedHair.detected && hairHarmony.status === "clashing";
  const detectedHairLower = detectedHair.labelVi.toLowerCase();
  const hairAvoidLower = hairAvoid.name.toLowerCase();
  const outfitAvoidLower = outfitAvoid.name.toLowerCase();
  const bestHairLower = bestHair.name.toLowerCase();
  const bestOutfitLower = bestOutfit.name.toLowerCase();
  const bestMetalLower = bestMetal.name.toLowerCase();

  const clampStr = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trim()}…`);

  if (isActualHairClashing) {
    candidates.push({
      id: "style_hair_outfit_clash",
      rank: 0,
      domain: "style",
      domainLabelVi: DOMAIN_LABELS_VI.style,
      spotLabelVi: "Tóc & đồ",
      spotlightZone: "hair_frame",
      guideZone: "hair",
      detectedCueVi: `Tóc hiện tại: ${detectedHair.labelVi} · lệch tông da`,
      calloutLeadVi: `Tóc ${detectedHairLower} hiện tại`,
      calloutHighlightVi: "đang kéo xỉn nền da.",
      severityScore: 84,
      roastTitleVi: clampStr(`Tóc ${detectedHairLower} đang dìm tông da thật`, 66),
      whyItHurtsVi: clampStr(
        `Tóc ${detectedHairLower} sát mặt đang chọi tông da; đi cùng áo ${outfitAvoidLower} càng xỉn.`,
        98
      ),
      avoidSwatches: [
        { name: `Tóc ${detectedHairLower}`, hex: detectedHair.hex, crossedOut: true },
        { name: outfitAvoid.name, hex: outfitAvoid.hex, crossedOut: true },
        { name: jewelryAvoid.name, hex: jewelryAvoid.hex, crossedOut: true },
      ],
      fixTitleVi: clampStr(`Hạ sang ${bestHairLower} + áo ${bestOutfitLower}`, 66),
      howToFixVi: clampStr(
        `Chuyển tóc về ${bestHairLower} và phối trang sức ${bestMetalLower} giúp da sáng rõ.`,
        102
      ),
      fixSwatches: [
        { name: bestHair.name, hex: bestHair.hex },
        { name: bestOutfit.name, hex: bestOutfit.hex },
        { name: bestMetal.name, hex: bestMetal.hex },
      ],
      fixAction: {
        type: "open_style_tab",
        labelVi: "Thử màu tóc",
        styleTab: "hair",
      },
    });
  } else {
    const hairStatusCue = detectedHair.detected
      ? `Tóc hiện tại: ${detectedHair.labelVi} · hợp giữ tông này`
      : `Nhóm ${plainGuide.shortTag} · chọn màu sát mặt chuẩn tông`;

    candidates.push({
      id: "style_hair_outfit_clash",
      rank: 0,
      domain: "style",
      domainLabelVi: DOMAIN_LABELS_VI.style,
      spotLabelVi: "Tóc & đồ",
      spotlightZone: "hair_frame",
      guideZone: "hair",
      detectedCueVi: hairStatusCue,
      calloutLeadVi: `Đừng nhuộm ${hairAvoidLower}`,
      calloutHighlightVi: `& tránh áo ${outfitAvoidLower}.`,
      severityScore: 81,
      roastTitleVi: clampStr(`Tránh nhuộm ${hairAvoidLower} và mặc ${outfitAvoidLower}`, 66),
      whyItHurtsVi: clampStr(
        detectedHair.detected
          ? `Tóc ${detectedHairLower} hiện tại ổn; nhưng nhuộm ${hairAvoidLower} hay mặc ${outfitAvoidLower} sẽ dìm da.`
          : `Màu nhuộm ${hairAvoidLower} hoặc áo ${outfitAvoidLower} sát mặt rất dễ hắt bóng làm da xỉn.`,
        98
      ),
      avoidSwatches: [
        { name: `Nhuộm ${hairAvoidLower}`, hex: hairAvoid.hex, crossedOut: true },
        { name: `Áo ${outfitAvoidLower}`, hex: outfitAvoid.hex, crossedOut: true },
        { name: jewelryAvoid.name, hex: jewelryAvoid.hex, crossedOut: true },
      ],
      fixTitleVi: clampStr(`Giữ tối hoặc nâng ${bestHairLower} + áo ${bestOutfitLower}`, 66),
      howToFixVi: clampStr(
        `Phối cùng trang sức ${bestMetalLower} giúp khung mặt sáng gọn mà không cần tẩy tóc.`,
        102
      ),
      fixSwatches: [
        { name: bestHair.name, hex: bestHair.hex },
        { name: bestOutfit.name, hex: bestOutfit.hex },
        { name: bestMetal.name, hex: bestMetal.hex },
      ],
      fixAction: {
        type: "open_style_tab",
        labelVi: "Xem tóc & đồ",
        styleTab: "hair",
      },
    });
  }

  return candidates;
}

/**
 * Deterministic, landmark-grounded portrait diagnosis synthesizer.
 * Evaluates color, neural facial features, skin/lighting, and hair/outfit,
 * picking the top 3 diverse observations with distinct face spotlight regions.
 */
export function buildHonestDiagnosis(
  report: ConsultationReport,
  featureAnalysis: VnFeatureAnalysisResult,
  texture: SkinTextureType = "combination"
): HonestDiagnosisBundle {
  const plainGuide = resolvePlainSeasonGuide(report.season);
  const candidates = buildCandidates(report, featureAnalysis, texture).sort(
    (a, b) => b.severityScore - a.severityScore || a.id.localeCompare(b.id)
  );

  const topIssues: DiagnosisIssueCard[] = [];
  const usedDomains = new Set<DiagnosisDomain>();
  const usedSpotZones = new Set<SpotlightZoneId>();
  const usedIds = new Set<string>();

  // Pass 1: maximize both domain diversity AND spatial separation on the face
  for (const item of candidates) {
    if (topIssues.length >= 3) break;
    if (!usedDomains.has(item.domain) && !usedSpotZones.has(item.spotlightZone)) {
      usedDomains.add(item.domain);
      usedSpotZones.add(item.spotlightZone);
      usedIds.add(item.id);
      topIssues.push({ ...item, rank: topIssues.length + 1 });
    }
  }

  // Pass 2: fill any remaining domain diversity slot
  for (const item of candidates) {
    if (topIssues.length >= 3) break;
    if (!usedDomains.has(item.domain) && !usedIds.has(item.id)) {
      usedDomains.add(item.domain);
      usedSpotZones.add(item.spotlightZone);
      usedIds.add(item.id);
      topIssues.push({ ...item, rank: topIssues.length + 1 });
    }
  }

  // Pass 3: fill up to 3 total spots
  for (const item of candidates) {
    if (topIssues.length >= 3) break;
    if (!usedIds.has(item.id)) {
      usedIds.add(item.id);
      topIssues.push({ ...item, rank: topIssues.length + 1 });
    }
  }

  const extraNotes: DiagnosisIssueCard[] = [];
  for (const item of candidates) {
    if (extraNotes.length >= 2) break;
    if (!usedIds.has(item.id)) {
      usedIds.add(item.id);
      extraNotes.push({ ...item, rank: topIssues.length + extraNotes.length + 1 });
    }
  }

  const lead = topIssues[0];
  let headlineVi = "3 điểm đang dìm tông da của bạn";
  if (lead?.id === "feature_dark_lip_border") {
    headlineVi = "Viền môi & màu son đang kéo lệch tông";
  } else if (lead?.domain === "skin_light") {
    headlineVi = "Ánh sáng & bề mặt da đang kéo mặt tối";
  } else if (lead?.domain === "feature") {
    headlineVi = "3 chỗ cần chỉnh lại trên gương mặt";
  }

  const fixHeadlineVi = `Đổi thẳng sang nhóm ${plainGuide.shortTag.toLowerCase()}`;

  const shareTeaserVi = lead ? `Điểm dìm: ${lead.roastTitleVi}` : "Điểm dìm: màu lệch tông da";
  const shareFixTeaserVi = lead
    ? `Sửa ngay: ${lead.fixTitleVi}`
    : `Đổi sang nhóm ${plainGuide.shortTag.toLowerCase()}`;

  return {
    headlineVi,
    fixHeadlineVi,
    topIssues,
    extraNotes,
    shareTeaserVi,
    shareFixTeaserVi,
  };
}
