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
        calloutLeadVi: "Màu son hồng sen & tím lạnh",
        calloutHighlightVi: "làm da bị xỉn rõ.",
        roastTitleVi: "Hồng cánh sen và tím lạnh không hợp da",
        whyItHurtsVi: "Nền da có sắc ấm sâu nên màu pha xanh tím làm da xám lại và răng kém sáng.",
        detectedCueVi: "Nền da ấm trầm · dễ lệch với sắc tím lạnh",
        avoidSwatches: [
          { name: "Hồng sen", hex: "#E04F9E", crossedOut: true },
          { name: "Tím lạnh", hex: "#7E3A7A", crossedOut: true },
          { name: "Hồng bợt", hex: "#F0A8C8", crossedOut: true },
        ],
      };
    }
    return {
      calloutLeadVi: "Son hồng pha lạnh",
      calloutHighlightVi: isSallowRisk ? "làm da ngả vàng." : "lệch với nền da ấm.",
      roastTitleVi: isSallowRisk
        ? "Son hồng pha lạnh dễ làm da ngả vàng"
        : "Hồng phấn lạnh hơi lệch với nền da ấm",
      whyItHurtsVi: "Nền da thiên ấm gặp sắc hồng tím lạnh sẽ khiến tổng thể mặt trông kém tươi.",
      detectedCueVi: isSallowRisk ? "Da ánh vàng ấm rõ" : "Da thiên ấm tự nhiên",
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
      calloutHighlightVi: "làm mặt bị tối đi.",
      roastTitleVi: "Cam cháy và nâu cam hơi lệch tông da",
      whyItHurtsVi: "Da tông lạnh đánh màu nhiều sắc vàng cam dễ tạo cảm giác nặng mặt và lệch cổ.",
      detectedCueVi: "Nền da tông lạnh · kỵ sắc vàng cam đậm",
      avoidSwatches: [
        { name: "Cam cháy", hex: "#C85A28", crossedOut: true },
        { name: "Nâu cam", hex: "#A85632", crossedOut: true },
        { name: "Cam neon", hex: "#F2794A", crossedOut: true },
      ],
    };
  }

  return {
    calloutLeadVi: "Màu nude quá nhạt",
    calloutHighlightVi: "làm mặt thiếu sức sống.",
    roastTitleVi: "Nude quá nhạt dễ làm mặt thiếu sức sống",
    whyItHurtsVi: "Da trung tính hợp màu có độ đậm vừa phải, tránh quá bợt hoặc quá chói.",
    detectedCueVi: "Da trung tính · hợp màu vừa độ",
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
        detectedCueVi: `${shapeLabel} · trán rộng hơn phần cằm`,
        calloutLeadVi: "Hai bên thái dương",
        calloutHighlightVi: "hơi rộng so với cằm.",
        severityScore: 76,
        roastTitleVi: "Phần trán và thái dương rộng hơn cằm",
        whyItHurtsVi: "Đánh má quá cao lên thái dương sẽ làm phần trên mặt trông rộng thêm.",
        avoidSwatches: [],
        fixTitleVi: `Tán má giữa bầu má và phớt ${contourTone} ở thái dương`,
        howToFixVi: "Giữ phấn má mềm ngang giữa má rồi chấm sáng nhẹ đầu cằm để cân tỉ lệ.",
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
        detectedCueVi: `${shapeLabel} · trục dọc khuôn mặt dài`,
        calloutLeadVi: "Đánh má xéo cao",
        calloutHighlightVi: "sẽ làm mặt dài thêm.",
        severityScore: 76,
        roastTitleVi: "Mặt dáng dài không nên tán má xéo quá cao",
        whyItHurtsVi: "Đường má kéo dọc lên thái dương khiến chiều dài gương mặt lộ rõ hơn.",
        avoidSwatches: [],
        fixTitleVi: "Tán má ngang nhẹ qua giữa gò má",
        howToFixVi: `Kết hợp phớt thật mỏng ${contourTone} ở chân tóc giữa trán và đầu cằm.`,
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
      calloutLeadVi: "Phần góc hàm dưới",
      calloutHighlightVi: "hơi vuông khi nhìn thẳng.",
      severityScore: fullnessItem.severity === "notable" ? 86 : 75,
      roastTitleVi: "Đường góc hàm khá rõ nên cần tán má nâng nhẹ",
      whyItHurtsVi: "Đặt má thấp ngang cánh mũi sẽ dồn sự chú ý xuống phần xương hàm vuông.",
      avoidSwatches: [],
      fixTitleVi: `Tán má xéo hướng thái dương + phớt ${contourTone} góc hàm`,
      howToFixVi: "Dùng cọ bông làm mềm nhẹ hai góc hàm dưới thay vì đánh khối hõm má.",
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
    calloutLeadVi: "Vùng má dưới và viền hàm",
    calloutHighlightVi: "dễ tròn nếu đánh má thấp.",
    severityScore: fullnessItem.severity === "notable" ? 85 : 72,
    roastTitleVi: "Đánh má quá thấp dễ làm mặt trông đầy hơn",
    whyItHurtsVi: "Vùng má đầy gặp phấn má tròn ngang cánh mũi sẽ kéo trọng tâm mặt xuống dưới.",
    avoidSwatches: [],
    fixTitleVi: `Tán má xéo lên thái dương + gọn hàm bằng ${contourTone}`,
    howToFixVi: "Quét má lì mỏng hướng lên trên, phớt khối dọc rìa dưới xương hàm vào cằm.",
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
      detectedCueVi: "Viền môi ngoài đậm hơn lòng môi",
      calloutLeadVi: "Viền môi của bạn",
      calloutHighlightVi: "đậm hơn phần lòng môi.",
      severityScore: 89,
      roastTitleVi: "Viền môi sậm nên son tint lỏng khó đều màu",
      whyItHurtsVi: "Son bóng hoặc tint quá trong chỉ bám lòng môi, để lộ đường viền ngoài xỉn màu.",
      avoidSwatches: [
        { name: "Tint quá trong", hex: "#E88A96", crossedOut: true },
        { name: "Bóng không màu", hex: "#F3D3D8", crossedOut: true },
      ],
      fixTitleVi: "Làm mờ viền môi trước khi tô son kem lì",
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
      calloutLeadVi: isDownturned ? "Đuôi mắt của bạn" : "Nếp mí mắt này",
      calloutHighlightVi: isDownturned
        ? "hơi rủ xuống ở góc ngoài."
        : isTightFold
          ? "dễ bị nuốt khi mở mắt."
          : "dễ nặng nếu đánh nhũ dày.",
      severityScore: eyesItem.severity === "notable" ? 88 : 75,
      roastTitleVi: isDownturned
        ? "Đuôi mắt hơi xuôi, kẻ mắt rủ sẽ làm mắt buồn"
        : "Mắt mí lót đánh nhũ hạt to dễ bị nặng mí",
      whyItHurtsVi: isDownturned
        ? "Kéo eyeliner đi xuống theo nếp đuôi mắt sẽ làm ánh nhìn thiếu độ mở và hơi mệt."
        : "Eyeliner đen dày và phấn nhũ hạt to sẽ che mất phần nếp mí mảnh khi mở mắt thẳng.",
      avoidSwatches: [],
      fixTitleVi: isDownturned
        ? `Kẻ đuôi chếch nhẹ + tán ${eyeBaseTone} ở 1/3 ngoài`
        : `Tán lì ${eyeBaseTone} cao hơn mí 2mm + kẻ mí trong`,
      howToFixVi: isDownturned
        ? "Kẻ chỉ từ 1/3 đuôi mắt hơi hướng lên, bấm mi cong gốc để nâng ánh nhìn tự nhiên."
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
      calloutHighlightVi: isWideAlar ? "hơi tròn khi nhìn thẳng." : "hơi phẳng dưới ánh sáng đều.",
      severityScore: noseItem.severity === "notable" ? 86 : 73,
      roastTitleVi: isWideAlar
        ? "Cánh mũi hơi tròn, sống mũi cần tạo khối gọn"
        : "Sống mũi hơi thấp nên dễ phẳng khi chụp thẳng",
      whyItHurtsVi: isWideAlar
        ? "Tỉ lệ cánh mũi hơi rộng so với mặt nên không thu gọn đầu mũi sẽ dễ lộ bề ngang."
        : "Đánh nền đều một sắc độ khiến vùng trung tâm khuôn mặt thiếu chiều sâu.",
      avoidSwatches: [],
      fixTitleVi: `Khối chữ C ${contourTone} ở hốc mắt + chữ V đầu mũi`,
      howToFixVi: "Chấm bắt sáng tách 2 điểm ở giữa sống mũi và chóp mũi, không kẻ vạch thẳng.",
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
      calloutLeadVi: "Vùng dưới mắt bạn",
      calloutHighlightVi: isNotable ? "tối hơn hẳn vùng gò má." : "hơi tối nhẹ ở rãnh lệ.",
      severityScore: isNotable ? 87 : 76,
      roastTitleVi: "Vùng dưới mắt hơi tối nên mặt dễ trông mệt",
      whyItHurtsVi: "Đắp che khuyết điểm quá sáng trực tiếp lên rãnh mắt tối thường bị ánh xám.",
      avoidSwatches: [],
      fixTitleVi: isNotable
        ? "Triệt sắc cam đào mỏng trước khi che khuyết điểm"
        : "Chấm sáng tông đào nhẹ đúng phần rãnh lệ",
      howToFixVi: "Tán gọn vào rãnh tối (cách mi dưới ~3mm) rồi khóa phấn mỏng để không đọng nếp.",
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
      calloutLeadVi: isRedDominant ? "Vùng da hai bên má" : "Bề mặt nền da",
      calloutHighlightVi: isRedDominant
        ? "có sắc ửng đỏ cục bộ."
        : isOilyShine
          ? "hơi bóng dầu vùng chữ T."
          : "chưa thật đều màu ở vài điểm.",
      severityScore: blemishItem.severity === "notable" ? 85 : 74,
      roastTitleVi: isRedDominant
        ? "Da có vùng ửng đỏ nên tránh đánh má quá đậm"
        : "Bề mặt da cần che cục bộ thay vì phủ nền dày",
      whyItHurtsVi: isRedDominant
        ? "Phấn má quá gắt hoặc nền dày chồng lên vùng ửng đỏ sẽ khiến lớp trang điểm kém mịn."
        : "Đánh nền dày toàn mặt dễ bị cộm và xuống tông nhanh ở vùng mũi – trán.",
      avoidSwatches: [],
      fixTitleVi: isRedDominant
        ? "Triệt sắc xanh lá đúng điểm đỏ + chọn má tông dịu"
        : texture === "dry"
          ? "Dưỡng ẩm kỹ rồi dặm nền lỏng mỏng, che đúng điểm thâm"
          : "Dặm cushion bán lì mỏng + phủ phấn kiềm dầu chữ T",
      howToFixVi:
        texture === "dry"
          ? "Dặm mút ẩm nhẹ từng điểm thay vì phủ nhiều lớp phấn lì dễ gây mốc nền."
          : "Che cục bộ bằng cọ đầu nhỏ rồi khóa phấn bột mịn riêng ở vùng mũi và trán.",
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
    let roastTitleVi = "Ánh đèn trong ảnh đang làm lệch sắc da thật";
    let whyItHurtsVi = "Ánh sáng lệch màu dễ khiến bạn chọn nhầm tông nền và màu son.";
    let calloutLeadVi = "Ánh đèn trong ảnh";
    let calloutHighlightVi = "đang làm lệch màu da thật.";
    let detectedCueVi = "Ánh sáng phòng làm lệch cân bằng trắng";

    if (lightingCond === "warm_indoor" || (cct !== null && cct < 4700)) {
      roastTitleVi = "Đèn vàng làm da trong ảnh trông tối hơn thực tế";
      whyItHurtsVi = "Trang điểm dưới đèn vàng khi ra ngoài trời dễ bị lệch tông với cổ.";
      calloutLeadVi = "Ánh đèn vàng này";
      calloutHighlightVi = "làm da tối hơn thực tế.";
      detectedCueVi = "Ánh sáng vàng trong nhà · da bị ám ấm";
    } else if (lightingCond === "cool_fluorescent" || (cct !== null && cct > 7200)) {
      roastTitleVi = "Đèn trắng lạnh làm mặt trông hơi nhợt";
      whyItHurtsVi = "Ánh sáng quá lạnh làm giảm độ hồng hào tự nhiên và lộ rõ quầng mắt.";
      calloutLeadVi = "Đèn trắng lạnh này";
      calloutHighlightVi = "làm mặt trông hơi nhợt.";
      detectedCueVi = "Đèn huỳnh quang lạnh · giảm sắc hồng da";
    } else if (lightingCond === "side_lit") {
      roastTitleVi = "Ánh sáng chiếu lệch một bên tạo bóng trên má";
      whyItHurtsVi = "Một bên mặt bị tối khiến ảnh khó phản ánh đúng sắc da đều nhau.";
      calloutLeadVi = "Nguồn sáng chiếu lệch";
      calloutHighlightVi = "tạo bóng tối một bên má.";
      detectedCueVi = "Ánh sáng hắt lệch một bên mặt";
    } else if (lightingCond === "dim") {
      roastTitleVi = "Ảnh hơi thiếu sáng nên khó nhìn rõ sắc da thật";
      whyItHurtsVi = "Chụp gần cửa sổ có ánh sáng tự nhiên sẽ cho màu da chính xác hơn.";
      calloutLeadVi = "Ảnh đang thiếu sáng";
      calloutHighlightVi = "làm chìm sắc da thật.";
      detectedCueVi = "Môi trường thiếu sáng · độ tương phản thấp";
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

  // 5. HAIR / OUTFIT / JEWELRY DOMAIN
  const hairAvoid = styleGuide.hair.avoid[0];
  const outfitAvoid = styleGuide.outfit.avoid[0];
  const jewelryAvoid = styleGuide.jewelry.avoidMetal;
  const bestHair = styleGuide.hair.best[0];
  const bestOutfit = styleGuide.outfit.best[0];
  const bestMetal = styleGuide.jewelry.primaryMetal;

  candidates.push({
    id: "style_hair_outfit_clash",
    rank: 0,
    domain: "style",
    domainLabelVi: DOMAIN_LABELS_VI.style,
    spotLabelVi: "Tóc & đồ",
    spotlightZone: "hair_frame",
    guideZone: "hair",
    detectedCueVi: `Nhóm ${plainGuide.shortTag} · nhạy với màu sát mặt`,
    calloutLeadVi: `Tóc ${hairAvoid.name.toLowerCase()} & áo ${outfitAvoid.name.toLowerCase()}`,
    calloutHighlightVi: "làm da kém tươi hơn.",
    severityScore: 81,
    roastTitleVi: `Nên tránh tóc ${hairAvoid.name.toLowerCase()} và áo ${outfitAvoid.name.toLowerCase()}`,
    whyItHurtsVi: "Những màu này đặt sát khuôn mặt dễ hắt sắc làm da trông tối đi.",
    avoidSwatches: [
      { name: hairAvoid.name, hex: hairAvoid.hex, crossedOut: true },
      { name: outfitAvoid.name, hex: outfitAvoid.hex, crossedOut: true },
      { name: jewelryAvoid.name, hex: jewelryAvoid.hex, crossedOut: true },
    ],
    fixTitleVi: `Hợp tóc ${bestHair.name.toLowerCase()} và áo ${bestOutfit.name.toLowerCase()}`,
    howToFixVi: `Kết hợp cùng trang sức ${bestMetal.name.toLowerCase()} giúp tổng thể hài hòa hơn.`,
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
  let headlineVi = "Vài điểm cần lưu ý với tông da của bạn";
  if (lead?.id === "feature_dark_lip_border") {
    headlineVi = "Lưu ý khi chọn son và phối màu";
  } else if (lead?.domain === "skin_light") {
    headlineVi = "Ánh sáng và nền da cần chú ý";
  } else if (lead?.domain === "feature") {
    headlineVi = "Vài điểm cần cân lại khi trang điểm";
  }

  const fixHeadlineVi = `Gợi ý theo nhóm ${plainGuide.shortTag.toLowerCase()}`;

  const shareTeaserVi = lead ? `Lưu ý: ${lead.roastTitleVi}` : "Lưu ý: tránh màu lệch tông da";
  const shareFixTeaserVi = lead
    ? `Gợi ý: ${lead.fixTitleVi}`
    : `Ưu tiên nhóm ${plainGuide.shortTag.toLowerCase()}`;

  return {
    headlineVi,
    fixHeadlineVi,
    topIssues,
    extraNotes,
    shareTeaserVi,
    shareFixTeaserVi,
  };
}
