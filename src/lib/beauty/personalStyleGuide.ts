import type { SeasonName } from "./types";

export interface HairShadeRecommendation {
  name: string;
  hex: string;
  note: string;
}

export interface HairAvoidItem {
  name: string;
  hex: string;
  reason: string;
}

export interface OutfitSwatchRecommendation {
  name: string;
  hex: string;
  role: "Nền cơ bản" | "Điểm nhấn";
}

export interface OutfitAvoidItem {
  name: string;
  hex: string;
  reason: string;
}

export interface MetalRecommendation {
  name: string;
  hex: string;
  finishNote: string;
}

export interface PersonalStyleGuide {
  season: SeasonName;
  editorialSubtitleVi: string;
  hair: {
    headlineVi: string;
    salonTipVi: string;
    best: HairShadeRecommendation[];
    avoid: HairAvoidItem[];
  };
  outfit: {
    headlineVi: string;
    stylingTipVi: string;
    best: OutfitSwatchRecommendation[];
    avoid: OutfitAvoidItem[];
  };
  jewelry: {
    headlineVi: string;
    primaryMetal: MetalRecommendation;
    secondaryMetal: MetalRecommendation;
    avoidMetal: {
      name: string;
      hex: string;
      reason: string;
    };
    pearlAndStoneVi: string;
    eyewearFrameVi: string;
  };
}

export const PERSONAL_STYLE_GUIDES: Record<SeasonName, PersonalStyleGuide> = {
  "Light Spring": {
    season: "Light Spring",
    editorialSubtitleVi: "Mềm mại, trong trẻo và tươi sáng như nắng sớm",
    hair: {
      headlineVi: "Nâu trà sữa sáng, nâu mật ong nhẹ làm da rạng rỡ",
      salonTipVi: "Giữ độ sáng mức 6–7 ánh vàng dịu, không tẩy xám khói lạnh để da luôn có sức sống.",
      best: [
        { name: "Nâu trà sữa ấm", hex: "#A58163", note: "Sáng da tự nhiên, rất hợp tóc uốn lơi" },
        { name: "Nâu mật ong nhạt", hex: "#9E734E", note: "Tạo hiệu ứng nắng nhẹ, không cần tẩy mạnh" },
        { name: "Nâu hạt dẻ sáng", hex: "#7E583E", note: "An toàn cho đi học và công sở" },
        { name: "Nâu đào ánh đồng nhẹ", hex: "#9D6551", note: "Giúp gương mặt ngọt và trẻ trung" },
      ],
      avoid: [
        { name: "Đen tuyền ánh xanh", hex: "#161922", reason: "Độ tương phản quá gắt dễ làm nét mặt cứng" },
        { name: "Xám khói lạnh", hex: "#7D8088", reason: "Dễ khiến da trông tái và thiếu sức sống" },
      ],
    },
    outfit: {
      headlineVi: "Trắng kem, be sữa và các gam pastel ấm trong veo",
      stylingTipVi: "Ưu tiên áo cổ sáng màu (kem sữa, đào nhạt, xanh bạc hà ấm) gần gương mặt thay vì đen tuyền.",
      best: [
        { name: "Trắng kem sữa", hex: "#F7F1E3", role: "Nền cơ bản" },
        { name: "Be cát ấm", hex: "#DECBB3", role: "Nền cơ bản" },
        { name: "Nâu lạc đà nhạt", hex: "#C29B74", role: "Nền cơ bản" },
        { name: "Đào sữa pastel", hex: "#F2B6A0", role: "Điểm nhấn" },
        { name: "Vàng bơ dịu", hex: "#F0DF9B", role: "Điểm nhấn" },
        { name: "Xanh ngọc sáng ấm", hex: "#8CC7B8", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Đen tuyền", hex: "#141414", reason: "Tạo bóng tối dưới cằm làm mặt mệt hơn" },
        { name: "Tím mận lạnh", hex: "#542C4A", reason: "Quá nặng so với sắc da trong sáng" },
        { name: "Xám chì lạnh", hex: "#595E66", reason: "Làm giảm độ tươi sáng tự nhiên" },
      ],
    },
    jewelry: {
      headlineVi: "Vàng nhạt champagne và vàng hồng mảnh tôn nét thanh thoát",
      primaryMetal: {
        name: "Vàng champagne 14K",
        hex: "#E2C78C",
        finishNote: "Bề mặt sáng bóng nhẹ, dây mảnh thanh lịch",
      },
      secondaryMetal: {
        name: "Vàng hồng dịu",
        hex: "#DDA79B",
        finishNote: "Tiệp sắc da đào ấm, hợp đeo hằng ngày",
      },
      avoidMetal: {
        name: "Bạc ánh xanh hoặc kim loại đen xỉn",
        hex: "#A8B2BC",
        reason: "Dễ tạo cảm giác tách biệt và làm da nhợt",
      },
      pearlAndStoneVi: "Ngọc trai ánh kem ấm, đá thạch anh hồng đào, đá citrine vàng nhạt.",
      eyewearFrameVi: "Gọng kim loại vàng nhạt mảnh hoặc gọng trong suốt màu mật ong / trà sữa.",
    },
  },

  "Warm Spring": {
    season: "Warm Spring",
    editorialSubtitleVi: "Rạng rỡ, ánh vàng mật ong và đầy sức sống",
    hair: {
      headlineVi: "Nâu mật ong, nâu caramel và nâu đồng dịu tôn da bật tông",
      salonTipVi: "Các ánh nâu vàng hoặc ánh đồng nhẹ sẽ khiến da vàng ấm trông mịn và sáng hơn thấy rõ.",
      best: [
        { name: "Nâu caramel ấm", hex: "#8E5B3A", note: "Tôn da rõ rệt dưới cả nắng lẫn đèn phòng" },
        { name: "Nâu hạt dẻ vàng", hex: "#764B30", note: "Tự nhiên, dễ chăm, hợp đi làm đi học" },
        { name: "Nâu mật ong rực nhẹ", hex: "#A56E3E", note: "Rất hợp phong cách Hàn năng động" },
        { name: "Nâu cam trà dịu", hex: "#9A5437", note: "Làm gương mặt tươi và ăn ảnh hơn" },
      ],
      avoid: [
        { name: "Tím khói lạnh", hex: "#5C526B", reason: "Ánh tím lạnh làm lộ sắc vàng xỉn trên da" },
        { name: "Bạch kim ánh xanh", hex: "#D5D9DF", reason: "Quá lạnh so với nền da mật ong ấm" },
      ],
    },
    outfit: {
      headlineVi: "Kem ấm, nâu lạc đà, xanh olive tươi và cam san hô dịu",
      stylingTipVi: "Phối nền kem ấm hoặc nâu camel cùng một điểm nhấn san hô hay xanh lá mạ để gương mặt bừng sáng.",
      best: [
        { name: "Kem ngà ấm", hex: "#F5ECD7", role: "Nền cơ bản" },
        { name: "Nâu lạc đà", hex: "#BE8E5B", role: "Nền cơ bản" },
        { name: "Nâu socola ấm", hex: "#6B4631", role: "Nền cơ bản" },
        { name: "San hô tươi", hex: "#E57A62", role: "Điểm nhấn" },
        { name: "Xanh lá mạ ấm", hex: "#87A96B", role: "Điểm nhấn" },
        { name: "Vàng hoa cúc", hex: "#E7B94E", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Hồng cánh sen lạnh", hex: "#C84B93", reason: "Dễ dìm sắc da vàng ấm" },
        { name: "Trắng tinh ánh xanh", hex: "#F2F7FF", reason: "Tương phản lạnh làm da xỉn hơn trắng kem" },
        { name: "Xám tro lạnh", hex: "#7B828A", reason: "Khiến tổng thể thiếu sức sống" },
      ],
    },
    jewelry: {
      headlineVi: "Vàng ấm cổ điển là lựa chọn sáng da số một",
      primaryMetal: {
        name: "Vàng 18K ấm",
        hex: "#D9AE57",
        finishNote: "Độ bóng ấm giúp da bật sáng ngay lập tức",
      },
      secondaryMetal: {
        name: "Vàng đồng ánh hồng",
        hex: "#CE9377",
        finishNote: "Hợp bông tai tròn nhỏ và dây chuyền layer",
      },
      avoidMetal: {
        name: "Bạc trắng sáng lạnh",
        hex: "#C5CDD4",
        reason: "Làm mất độ ấm rạng rỡ của làn da",
      },
      pearlAndStoneVi: "Ngọc trai vàng kem, đá hổ phách sáng, đá peridot xanh nắng.",
      eyewearFrameVi: "Gọng đồi mồi sáng màu hổ phách hoặc gọng kim loại vàng ấm.",
    },
  },

  "Bright Spring": {
    season: "Bright Spring",
    editorialSubtitleVi: "Trong trẻo, rõ nét và nổi bật cùng sắc màu tươi sáng",
    hair: {
      headlineVi: "Nâu socola bóng, đen ánh nâu ấm giúp đường nét sắc sảo",
      salonTipVi: "Giữ độ bóng tóc khỏe và tránh màu nhuộm quá đục pha nhiều xám khói.",
      best: [
        { name: "Nâu socola bóng ấm", hex: "#503426", note: "Tạo độ tương phản đẹp, làm da sáng bật" },
        { name: "Đen ánh nâu trà", hex: "#2E231D", note: "Tự nhiên, tôn môi đỏ san hô cực kỳ" },
        { name: "Nâu hạt dẻ sáng trong", hex: "#7A4F33", note: "Trẻ trung và bắt ánh sáng tốt" },
        { name: "Nâu đồng hổ phách", hex: "#8F5134", note: "Nổi bật nhưng vẫn giữ vẻ gọn gàng" },
      ],
      avoid: [
        { name: "Nâu khói mờ đục", hex: "#7C746D", reason: "Sắc đục làm mất vẻ tươi sáng của gương mặt" },
        { name: "Vàng rêu xỉn", hex: "#8B8158", reason: "Dễ khiến da trông mệt và thiếu nét" },
      ],
    },
    outfit: {
      headlineVi: "Trắng kem sáng, xanh navy trong và các gam tươi rõ sắc",
      stylingTipVi: "Bạn cân được các màu tươi như đỏ dưa hấu, xanh ngọc bích sáng rất đẹp — chỉ cần phối nền trắng kem gọn gàng.",
      best: [
        { name: "Trắng kem trong", hex: "#FAF5EA", role: "Nền cơ bản" },
        { name: "Xanh navy tươi", hex: "#233C6B", role: "Nền cơ bản" },
        { name: "Be sáng sạch", hex: "#DFC8AA", role: "Nền cơ bản" },
        { name: "Đỏ san hô tươi", hex: "#E24C4B", role: "Điểm nhấn" },
        { name: "Xanh ngọc sáng", hex: "#2EA89E", role: "Điểm nhấn" },
        { name: "Hồng đào rạng rỡ", hex: "#F07A86", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Nâu rêu đục", hex: "#68624D", reason: "Quá trầm đục, làm mờ sức hút tự nhiên" },
        { name: "Be xám nhạt", hex: "#B5AFA6", reason: "Khiến gương mặt nhạt nhòa kém nổi bật" },
        { name: "Tím bụi tối", hex: "#5A4756", reason: "Lệch cả độ trong lẫn độ ấm" },
      ],
    },
    jewelry: {
      headlineVi: "Vàng sáng bóng hoặc phối hai tông vàng – bạc gọn sắc",
      primaryMetal: {
        name: "Vàng bóng sáng 14K–18K",
        hex: "#E1BC60",
        finishNote: "Độ phản sáng rõ giúp gương mặt rạng rỡ hơn",
      },
      secondaryMetal: {
        name: "Vàng trắng ánh ấm",
        hex: "#DDD7CE",
        finishNote: "Dễ phối khi mặc áo xanh navy hoặc trắng kem",
      },
      avoidMetal: {
        name: "Đồng cũ mờ xỉn",
        hex: "#8A6D4B",
        reason: "Bề mặt cũ xỉn làm giảm vẻ sắc nét",
      },
      pearlAndStoneVi: "Đá CZ cắt sắc nét, ngọc trai bóng sáng, đá ngọc lam hoặc san hô tươi.",
      eyewearFrameVi: "Gọng mảnh vàng bóng, gọng trong suốt hoặc đồi mồi trong sáng.",
    },
  },

  "Light Summer": {
    season: "Light Summer",
    editorialSubtitleVi: "Thanh khiết, dịu mắt như sương sớm tông lạnh nhẹ",
    hair: {
      headlineVi: "Nâu lạnh sáng, nâu trà sữa khói và nâu tro dịu",
      salonTipVi: "Ưu tiên sắc nâu trung tính thiên lạnh nhẹ, tránh ánh cam đồng đỏ vì dễ làm mặt kém trong trẻo.",
      best: [
        { name: "Nâu trà sữa lạnh", hex: "#8A7A71", note: "Cực hợp vibe trong veo kiểu Hàn" },
        { name: "Nâu socola lạnh dịu", hex: "#5A4D49", note: "Tự nhiên, tôn da trắng hồng mà không gắt" },
        { name: "Nâu khói ánh tro nhẹ", hex: "#766D6B", note: "Khử sắc vàng cam, rất nhẹ mắt" },
        { name: "Nâu hạt dẻ trung tính", hex: "#6B584F", note: "Dễ chăm khi tóc mọc chân đen" },
      ],
      avoid: [
        { name: "Cam đồng rực", hex: "#A85630", reason: "Ánh cam gắt làm da trông đỏ hoặc xỉn" },
        { name: "Đen nhánh quá dày", hex: "#121214", reason: "Hơi nặng so với đường nét dịu nhẹ" },
      ],
    },
    outfit: {
      headlineVi: "Trắng sữa lạnh, xanh pastel, hồng phấn và xám sương",
      stylingTipVi: "Các tông pastel dịu pha ánh lạnh giúp làn da sáng mịn lên trông thấy ngay cả khi ít trang điểm.",
      best: [
        { name: "Trắng phấn dịu", hex: "#F6F7FA", role: "Nền cơ bản" },
        { name: "Xám sương nhạt", hex: "#CED3DB", role: "Nền cơ bản" },
        { name: "Xanh denim sáng", hex: "#87A4C4", role: "Nền cơ bản" },
        { name: "Hồng phấn sữa", hex: "#EBBDC9", role: "Điểm nhấn" },
        { name: "Tím oải hương nhạt", hex: "#C4B7DC", role: "Điểm nhấn" },
        { name: "Xanh bạc hà mát", hex: "#A7D3CC", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Cam cháy", hex: "#B95228", reason: "Quá ấm và đậm, dễ lấn át gương mặt" },
        { name: "Vàng mù tạt", hex: "#B88E2D", reason: "Làm da tông lạnh trông vàng mệt" },
        { name: "Nâu đất gắt", hex: "#6B4229", reason: "Gây cảm giác nặng nề gần cổ" },
      ],
    },
    jewelry: {
      headlineVi: "Bạc sáng thanh mảnh và vàng trắng dịu mắt",
      primaryMetal: {
        name: "Bạc 925 sáng dịu",
        hex: "#D2D7DE",
        finishNote: "Tôn nét da sáng hồng trong trẻo",
      },
      secondaryMetal: {
        name: "Vàng trắng / Vàng hồng lạnh",
        hex: "#DFC4C4",
        finishNote: "Rất hợp dây chuyền mặt ngọc trai nhỏ",
      },
      avoidMetal: {
        name: "Vàng 24K đậm rực",
        hex: "#D5A02A",
        reason: "Ánh vàng gắt tương phản xấu với da lạnh sáng",
      },
      pearlAndStoneVi: "Ngọc trai trắng ánh hồng, đá aquamarine xanh trong, đá mặt trăng.",
      eyewearFrameVi: "Gọng bạc mảnh, hồng phấn trong suốt hoặc xám khói trong.",
    },
  },

  "Cool Summer": {
    season: "Cool Summer",
    editorialSubtitleVi: "Thanh lịch, mát dịu với sắc hồng lạnh tinh tế",
    hair: {
      headlineVi: "Đen tự nhiên dịu, nâu đen lạnh và nâu khói trà lạnh",
      salonTipVi: "Tóc đen tự nhiên hoặc nâu lạnh pha ánh tro/tím nhẹ giúp da bật sáng hồng cực rõ.",
      best: [
        { name: "Nâu đen lạnh", hex: "#2E2A2E", note: "Sang trọng, làm da trắng hồng rõ rệt" },
        { name: "Nâu khói lạnh", hex: "#595256", note: "Hòa quyện với undertone lạnh thanh thoát" },
        { name: "Nâu trà lạnh", hex: "#675958", note: "Mềm mại hơn đen tuyền, dễ phối đồ" },
        { name: "Nâu ánh tím khói nhẹ", hex: "#574452", note: "Tôn son hồng dâu và đỏ mận nhẹ" },
      ],
      avoid: [
        { name: "Vàng mật ong ấm", hex: "#B48342", reason: "Ánh vàng làm lộ quầng mắt và xỉn da" },
        { name: "Nâu đỏ cam", hex: "#8E442A", reason: "Chọi mạnh với sắc hồng lạnh của da" },
      ],
    },
    outfit: {
      headlineVi: "Xanh navy dịu, xám ghi mát, hồng dâu sữa và xanh khói",
      stylingTipVi: "Tránh các sắc be ngả vàng — thay bằng xám ghi sáng, trắng tinh dịu hoặc xanh denim lạnh.",
      best: [
        { name: "Trắng tinh dịu", hex: "#F5F6F9", role: "Nền cơ bản" },
        { name: "Xám ghi mát", hex: "#9BA3AE", role: "Nền cơ bản" },
        { name: "Xanh navy dịu", hex: "#35496B", role: "Nền cơ bản" },
        { name: "Hồng dâu dịu", hex: "#CA7490", role: "Điểm nhấn" },
        { name: "Xanh dương khói", hex: "#668AB3", role: "Điểm nhấn" },
        { name: "Tím mận phớt", hex: "#8B698D", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Cam đất", hex: "#B85F3B", reason: "Khiến da tông lạnh trông tối và vàng" },
        { name: "Vàng nghệ", hex: "#C89B2D", reason: "Ánh vàng gắt dìm tông da rõ rệt" },
        { name: "Xanh rêu vàng", hex: "#6D743B", reason: "Làm sắc mặt kém tươi" },
      ],
    },
    jewelry: {
      headlineVi: "Bạc 925, bạch kim và vàng trắng là chân ái",
      primaryMetal: {
        name: "Bạc sáng / Bạch kim",
        hex: "#D6DCE3",
        finishNote: "Tăng độ sáng trong và thanh thoát cho da",
      },
      secondaryMetal: {
        name: "Vàng trắng phay xước",
        hex: "#C5CBD2",
        finishNote: "Hợp phong cách tối giản công sở",
      },
      avoidMetal: {
        name: "Vàng vàng đậm và đồng cam",
        hex: "#CFA042",
        reason: "Làm da lạnh bị ám vàng kém mượt",
      },
      pearlAndStoneVi: "Ngọc trai trắng ánh bạc, đá thạch anh hồng lạnh, đá amethyst dịu.",
      eyewearFrameVi: "Gọng kim loại bạc, xám khói trong hoặc xanh navy mảnh.",
    },
  },

  "Soft Summer": {
    season: "Soft Summer",
    editorialSubtitleVi: "Dịu dàng, trầm tĩnh với những gam màu pha sương tinh tế",
    hair: {
      headlineVi: "Nâu trà xám, nâu hạt dẻ lạnh và nâu nấm khói cực tôn vẻ mềm mại",
      salonTipVi: "Chọn tông nâu trung tính thiên lạnh có độ bão hòa thấp (nâu nấm, nâu trà khói) để giữ nét thanh nhã.",
      best: [
        { name: "Nâu nấm khói", hex: "#6A605B", note: "Màu chân ái của tông Hạ Dịu, siêu Tây" },
        { name: "Nâu trà lạnh tự nhiên", hex: "#5A4E4A", note: "Hợp đi học đi làm, không kén mặt mộc" },
        { name: "Nâu socola sữa lạnh", hex: "#4D4240", note: "Tự nhiên gần tóc thật, ít lộ chân tóc" },
        { name: "Nâu xám ánh be dịu", hex: "#7E726B", note: "Nhẹ nhàng, không quá sáng cũng không gắt" },
      ],
      avoid: [
        { name: "Đỏ cam rực", hex: "#A33E29", reason: "Quá chói làm lấn át đường nét dịu nhẹ" },
        { name: "Đen tuyền bóng gắt", hex: "#111214", reason: "Dễ tạo cảm giác cứng và già dặn" },
      ],
    },
    outfit: {
      headlineVi: "Xám be trung tính, hồng cánh khô, xanh xô thơm và denim mờ",
      stylingTipVi: "Các màu pha một chút xám sương (dusty/muted) sẽ khiến làn da bạn trông mịn và đều màu nhất.",
      best: [
        { name: "Trắng ngà dịu", hex: "#F3F1ED", role: "Nền cơ bản" },
        { name: "Xám be taupe", hex: "#B2A89F", role: "Nền cơ bản" },
        { name: "Xanh denim mờ", hex: "#6B8098", role: "Nền cơ bản" },
        { name: "Hồng cánh khô", hex: "#C48A92", role: "Điểm nhấn" },
        { name: "Xanh lá xô thơm", hex: "#8FA89B", role: "Điểm nhấn" },
        { name: "Tím khói dịu", hex: "#8E7F97", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Cam neon / cam tươi", hex: "#E86833", reason: "Độ chói quá cao lấn át sắc da dịu" },
        { name: "Vàng chanh rực", hex: "#E4D33C", reason: "Làm mặt trông tái và lộ khuyết điểm" },
        { name: "Đỏ thuần chói", hex: "#D92638", reason: "Quá gắt so với khí chất mềm mại" },
      ],
    },
    jewelry: {
      headlineVi: "Bạc mờ lì, vàng hồng trầm và vàng trắng dịu mắt",
      primaryMetal: {
        name: "Bạc phay xước dịu",
        hex: "#C7CCD1",
        finishNote: "Ánh lì nhẹ sang trọng, không chói gắt",
      },
      secondaryMetal: {
        name: "Vàng hồng trầm",
        hex: "#CFA69D",
        finishNote: "Tiệp đẹp với tông da trung tính dịu",
      },
      avoidMetal: {
        name: "Vàng 24K bóng lóa",
        hex: "#DCA935",
        reason: "Quá rực và ấm so với sắc da dịu",
      },
      pearlAndStoneVi: "Ngọc trai ánh hồng xám, đá rose quartz mờ, đá chalcedony xanh khói.",
      eyewearFrameVi: "Gọng xám trà trong, hồng khói mờ hoặc kim loại bạc mờ.",
    },
  },

  "Warm Autumn": {
    season: "Warm Autumn",
    editorialSubtitleVi: "Ấm áp, nền nã và quyến rũ như nắng chiều mùa thu",
    hair: {
      headlineVi: "Nâu hạt dẻ ấm, nâu quế và nâu mật ong trầm tôn da bật sắc",
      salonTipVi: "Tóc nâu ánh ấm vừa phải giúp sắc da vàng mật ong trông khỏe khoắn, sang và cực kỳ ăn ảnh.",
      best: [
        { name: "Nâu hạt dẻ ấm", hex: "#6D462D", note: "Cân bằng nhất, tôn cả mặt mộc lẫn makeup" },
        { name: "Nâu quế ánh đồng", hex: "#834B2D", note: "Đánh bật sắc da mật ong cực sang" },
        { name: "Nâu socola ấm", hex: "#4D3122", note: "Bền màu, hợp môi trường công sở" },
        { name: "Nâu caramel trầm", hex: "#8A5E3B", note: "Tạo độ bồng bềnh mềm mại cho mái tóc" },
      ],
      avoid: [
        { name: "Xám khói ánh xanh", hex: "#747C84", reason: "Làm da vàng ấm bị xỉn và thiếu sức sống" },
        { name: "Đen ánh xanh tím", hex: "#1A1C2A", reason: "Ánh lạnh đối chọi trực tiếp với nền da ấm" },
      ],
    },
    outfit: {
      headlineVi: "Kem ấm, nâu camel, xanh olive và đỏ gạch trầm sang trọng",
      stylingTipVi: "Đổi trắng tinh sang trắng kem và đổi đen sang nâu socola — gương mặt bạn sẽ ấm áp và sang hơn ngay lập tức.",
      best: [
        { name: "Kem bơ ấm", hex: "#F2E6D0", role: "Nền cơ bản" },
        { name: "Nâu camel", hex: "#B78452", role: "Nền cơ bản" },
        { name: "Nâu espresso ấm", hex: "#543828", role: "Nền cơ bản" },
        { name: "Đỏ gạch đất", hex: "#AF4B38", role: "Điểm nhấn" },
        { name: "Xanh olive thu", hex: "#6F7B43", role: "Điểm nhấn" },
        { name: "Vàng mù tạt dịu", hex: "#C8953B", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Hồng phấn lạnh", hex: "#E5B4CE", reason: "Quá lạnh và nhợt, dễ làm da trông sạm" },
        { name: "Xanh dương băng", hex: "#A8CAE6", reason: "Ánh băng lạnh làm da thiếu sức sống" },
        { name: "Tím neon lạnh", hex: "#8A46B8", reason: "Chọi mạnh với sắc tố vàng ấm" },
      ],
    },
    jewelry: {
      headlineVi: "Vàng cổ điển, vàng phay lì và ánh đồng ấm cực kỳ tôn da",
      primaryMetal: {
        name: "Vàng 18K ấm",
        hex: "#D4A449",
        finishNote: "Tôn độ mịn ấm và khí chất sang trọng",
      },
      secondaryMetal: {
        name: "Vàng phay lì / Đồng ấm",
        hex: "#BE8B53",
        finishNote: "Rất hợp phong cách editorial tối giản",
      },
      avoidMetal: {
        name: "Bạc trắng ánh xanh",
        hex: "#C8D1D9",
        reason: "Làm da trông xỉn và kém hài hòa",
      },
      pearlAndStoneVi: "Ngọc trai ánh kem vàng, đá hổ phách, mã não đỏ gạch, đá mắt hổ.",
      eyewearFrameVi: "Gọng đồi mồi nâu hổ phách, nâu trà trong hoặc vàng phay lì.",
    },
  },

  "Soft Autumn": {
    season: "Soft Autumn",
    editorialSubtitleVi: "Mềm mại, tự nhiên và tinh tế theo phong cách tối giản ấm",
    hair: {
      headlineVi: "Nâu trà sữa trầm, nâu hạt dẻ dịu và nâu gỗ tự nhiên",
      salonTipVi: "Giữ sắc nâu mềm ít ánh đỏ gắt; màu nâu trà sữa trầm hoặc nâu gỗ giúp tổng thể thanh lịch tuyệt đối.",
      best: [
        { name: "Nâu trà sữa trầm", hex: "#7E6451", note: "Nhẹ nhàng, cực hợp trang điểm tự nhiên" },
        { name: "Nâu hạt dẻ dịu", hex: "#664D3E", note: "Tự nhiên, ít kén da và dễ chăm sóc" },
        { name: "Nâu gỗ sồi", hex: "#59453A", note: "Tạo vẻ thanh lịch tinh giản" },
        { name: "Nâu mật ong khói nhẹ", hex: "#8A6D53", note: "Sáng nhẹ gương mặt mà không gắt" },
      ],
      avoid: [
        { name: "Đen tuyền nặng nề", hex: "#111111", reason: "Tạo độ tương phản quá cứng" },
        { name: "Tím lạnh ánh xanh", hex: "#5C4E78", reason: "Làm mờ nét ấm dịu của da" },
      ],
    },
    outfit: {
      headlineVi: "Be cát, trắng yến mạch, xanh rêu dịu và hồng đất ấm",
      stylingTipVi: "Những chất liệu tự nhiên như linen, cotton màu yến mạch, be cát và hồng đất ấm là chân ái của bạn.",
      best: [
        { name: "Trắng yến mạch", hex: "#F2ECE1", role: "Nền cơ bản" },
        { name: "Be cát dịu", hex: "#D2BFA9", role: "Nền cơ bản" },
        { name: "Nâu cacao dịu", hex: "#7C6254", role: "Nền cơ bản" },
        { name: "Hồng đất ấm", hex: "#C2857A", role: "Điểm nhấn" },
        { name: "Xanh rêu sương", hex: "#7F8E75", role: "Điểm nhấn" },
        { name: "Cam đào đất dịu", hex: "#C98B6B", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Hồng neon chói", hex: "#F04E98", reason: "Quá chói làm át đường nét dịu nhẹ" },
        { name: "Xanh cobalt rực", hex: "#1E4FD6", reason: "Ánh lạnh gắt khiến da trông mệt" },
        { name: "Trắng tinh ánh xanh", hex: "#F4F8FF", reason: "Cứng hơn nhiều so với trắng yến mạch" },
      ],
    },
    jewelry: {
      headlineVi: "Vàng champagne lì và vàng hồng dịu hòa quyện tự nhiên",
      primaryMetal: {
        name: "Vàng champagne lì",
        hex: "#D7BC88",
        finishNote: "Bề mặt satin nhẹ nhàng, tinh tế",
      },
      secondaryMetal: {
        name: "Vàng hồng ấm dịu",
        hex: "#D4A092",
        finishNote: "Tiệp da, dễ đeo cùng đồ công sở và đi chơi",
      },
      avoidMetal: {
        name: "Bạc sáng bóng loáng",
        hex: "#D9DFE6",
        reason: "Ánh kim lạnh gắt dễ lệch tông da ấm dịu",
      },
      pearlAndStoneVi: "Ngọc trai kem tự nhiên, đá thạch anh khói, đá mặt trăng ánh đào.",
      eyewearFrameVi: "Gọng be trong suốt, đồi mồi nhạt hoặc vàng champagne mảnh.",
    },
  },

  "Deep Autumn": {
    season: "Deep Autumn",
    editorialSubtitleVi: "Đậm nét, ấm sâu và đầy khí chất cuốn hút",
    hair: {
      headlineVi: "Nâu espresso, nâu socola đậm và đen ánh nâu hạt dẻ",
      salonTipVi: "Sắc tóc tối ấm có chiều sâu giúp da khỏe khoắn, sáng răng và làm đường nét gương mặt sắc sảo hơn.",
      best: [
        { name: "Nâu espresso đậm", hex: "#3B261C", note: "Sang trọng, tôn da ngăm ấm cực kỳ" },
        { name: "Đen ánh nâu ấm", hex: "#281D18", note: "Giữ nét tự nhiên mà vẫn mềm mại" },
        { name: "Nâu socola trầm", hex: "#4E3022", note: "Bắt sáng đẹp dưới nắng, rất dễ chăm" },
        { name: "Nâu đỏ gỗ trầm", hex: "#5C2C23", note: "Tăng khí chất và cực hợp son đỏ gạch" },
      ],
      avoid: [
        { name: "Vàng sáng tẩy bạch kim", hex: "#DFC89D", reason: "Quá sáng nhạt làm giảm chiều sâu gương mặt" },
        { name: "Xám bạc lạnh", hex: "#969CA4", reason: "Dễ khiến da trông xám và kém sắc" },
      ],
    },
    outfit: {
      headlineVi: "Kem đậm, nâu socola, xanh rừng sâu và đỏ rượu ấm",
      stylingTipVi: "Những gam trầm ấm có độ sâu (xanh rêu đậm, đỏ đất, nâu espresso) giúp gương mặt nổi bật và sang hơn hẳn đồ pastel nhạt.",
      best: [
        { name: "Kem ngà ấm", hex: "#EFE4CE", role: "Nền cơ bản" },
        { name: "Nâu espresso", hex: "#432C21", role: "Nền cơ bản" },
        { name: "Xanh rêu rừng sâu", hex: "#324938", role: "Nền cơ bản" },
        { name: "Đỏ đất trầm", hex: "#8E332B", role: "Điểm nhấn" },
        { name: "Xanh cổ vịt trầm", hex: "#25585C", role: "Điểm nhấn" },
        { name: "Vàng đồng ấm", hex: "#B57F32", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Hồng phấn bợt", hex: "#F2CAD8", reason: "Quá nhạt lạnh dễ làm da bị tối đi" },
        { name: "Xanh pastel băng", hex: "#C2DDF2", reason: "Lệch chiều sâu và sắc ấm của da" },
        { name: "Xám sáng lạnh", hex: "#C8CDD4", reason: "Làm tổng thể nhợt nhạt thiếu khí chất" },
      ],
    },
    jewelry: {
      headlineVi: "Vàng đậm ấm và vàng cổ tạo điểm sáng cực kỳ sang trọng",
      primaryMetal: {
        name: "Vàng 18K đậm ấm",
        hex: "#CE9B3E",
        finishNote: "Tạo độ tương phản quý phái trên nền da ấm sâu",
      },
      secondaryMetal: {
        name: "Vàng cổ / Đồng trầm",
        hex: "#AA7742",
        finishNote: "Rất hợp khuyên tai bản vừa hoặc dây mảnh xếp lớp",
      },
      avoidMetal: {
        name: "Bạc trắng sáng mỏng lạnh",
        hex: "#D6DCE3",
        reason: "Kém nổi bật và dễ tạo ánh lạnh lệch da",
      },
      pearlAndStoneVi: "Ngọc trai ánh vàng đồng, đá garnet đỏ sâu, mã não nâu hổ phách.",
      eyewearFrameVi: "Gọng đồi mồi đậm, nâu espresso hoặc gọng vàng đậm thanh lịch.",
    },
  },

  "Bright Winter": {
    season: "Bright Winter",
    editorialSubtitleVi: "Sắc nét, rạng rỡ với độ tương phản trong trẻo nổi bật",
    hair: {
      headlineVi: "Đen tuyền bóng khỏe, đen ánh xanh nhẹ và nâu đen lạnh",
      salonTipVi: "Mái tóc đen tự nhiên có độ bóng mượt chính là vũ khí mạnh nhất giúp da bật tông sáng rỡ.",
      best: [
        { name: "Đen tuyền bóng mượt", hex: "#16171B", note: "Đẩy độ trong sáng của da lên cao nhất" },
        { name: "Đen ánh xanh dương nhẹ", hex: "#1A2130", note: "Cực kỳ ăn ảnh và hiện đại" },
        { name: "Nâu đen lạnh", hex: "#2B272B", note: "Tự nhiên, tôn son đỏ dâu rực rỡ" },
        { name: "Nâu socola đậm lạnh", hex: "#382F33", note: "Giữ độ tương phản cao mà vẫn mềm mắt" },
      ],
      avoid: [
        { name: "Nâu vàng cam sáng", hex: "#A36B3D", reason: "Làm giảm độ sắc nét và khiến da kém trong" },
        { name: "Be khói đục", hex: "#9E9185", reason: "Thiếu tương phản làm mặt nhạt nhòa" },
      ],
    },
    outfit: {
      headlineVi: "Trắng tinh, đen tuyền và các gam lạnh trong rõ sắc",
      stylingTipVi: "Bạn cực kỳ hợp trắng tinh phối đen, xanh cobalt hoặc đỏ dâu lạnh — càng rõ sắc, da càng bật tông.",
      best: [
        { name: "Trắng tinh sáng", hex: "#FFFFFF", role: "Nền cơ bản" },
        { name: "Đen tuyền", hex: "#151518", role: "Nền cơ bản" },
        { name: "Xám than sắc nét", hex: "#3A3F47", role: "Nền cơ bản" },
        { name: "Đỏ dâu lạnh", hex: "#C82348", role: "Điểm nhấn" },
        { name: "Xanh cobalt trong", hex: "#214FC6", role: "Điểm nhấn" },
        { name: "Xanh ngọc lục bảo", hex: "#12876F", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Cam đất đục", hex: "#AE6445", reason: "Ánh đất ấm làm gương mặt trông mệt mỏi" },
        { name: "Vàng mù tạt", hex: "#BA9235", reason: "Dìm sắc da lạnh rất rõ" },
        { name: "Be vàng đậm", hex: "#C7AF8B", reason: "Làm mất độ tương phản sắc sảo" },
      ],
    },
    jewelry: {
      headlineVi: "Bạc sáng bóng, bạch kim và đá cắt lấp lánh sắc nét",
      primaryMetal: {
        name: "Bạch kim / Bạc gương",
        hex: "#DEE4EB",
        finishNote: "Độ phản sáng cao làm bật nét sắc sảo",
      },
      secondaryMetal: {
        name: "Vàng trắng sáng",
        hex: "#D5DBE2",
        finishNote: "Gọn nét, hiện đại, hợp mọi kiểu trang phục",
      },
      avoidMetal: {
        name: "Vàng cổ mờ hoặc đồng xỉn",
        hex: "#9E7847",
        reason: "Làm giảm vẻ rạng rỡ sắc nét của gương mặt",
      },
      pearlAndStoneVi: "Kim cương / đá CZ trắng sáng, ngọc trai trắng bóng, đá ruby hồng lạnh.",
      eyewearFrameVi: "Gọng đen bóng, bạc sáng hoặc trong suốt tinh khiết.",
    },
  },

  "Cool Winter": {
    season: "Cool Winter",
    editorialSubtitleVi: "Sắc sảo, mát trong và thanh lịch chuẩn khí chất mùa đông",
    hair: {
      headlineVi: "Đen tự nhiên, đen ánh khói lạnh và nâu đen tro",
      salonTipVi: "Giữ tóc ở tông đen hoặc nâu rất trầm không pha ánh cam — da sẽ trông trắng hồng và sáng răng hơn.",
      best: [
        { name: "Đen tự nhiên thanh lịch", hex: "#191A1F", note: "Tôn da sáng hồng và cực hợp son đỏ lạnh" },
        { name: "Đen ánh khói xanh", hex: "#232833", note: "Mát mắt, hiện đại và rất sang" },
        { name: "Nâu đen ánh tro", hex: "#322F35", note: "Mềm hơn đen thuần nhưng vẫn giữ sắc lạnh" },
        { name: "Nâu mận trầm lạnh", hex: "#402835", note: "Tạo điểm nhấn tinh tế dưới ánh đèn" },
      ],
      avoid: [
        { name: "Nâu caramel vàng", hex: "#96613A", reason: "Ánh vàng ấm đối lập rõ với nền da lạnh" },
        { name: "Nâu đỏ gạch sáng", hex: "#9B4631", reason: "Dễ làm lộ sắc đỏ kém đều trên da" },
      ],
    },
    outfit: {
      headlineVi: "Trắng tinh, xanh navy đậm, đỏ lạnh và hồng mâm xôi",
      stylingTipVi: "Các màu lạnh thuần như trắng tinh, đen, xanh navy đậm và hồng mâm xôi mang lại vẻ thanh lịch bật tông nhất.",
      best: [
        { name: "Trắng tinh mát", hex: "#FAFAFD", role: "Nền cơ bản" },
        { name: "Xanh navy đậm", hex: "#1C2E4F", role: "Nền cơ bản" },
        { name: "Xám than lạnh", hex: "#444B56", role: "Nền cơ bản" },
        { name: "Đỏ lạnh thuần", hex: "#B81D3A", role: "Điểm nhấn" },
        { name: "Hồng mâm xôi", hex: "#BA3F72", role: "Điểm nhấn" },
        { name: "Xanh băng nhạt", hex: "#CBE1F5", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Cam cháy", hex: "#B84C24", reason: "Gây xung đột sắc tố mạnh với da lạnh" },
        { name: "Nâu vàng đất", hex: "#8B633A", reason: "Làm da kém sáng và trông mệt" },
        { name: "Xanh olive vàng", hex: "#6F783A", reason: "Ánh vàng rêu làm xỉn gương mặt" },
      ],
    },
    jewelry: {
      headlineVi: "Bạc sáng và bạch kim giúp làn da bừng sáng thanh lịch",
      primaryMetal: {
        name: "Bạc 925 sáng bóng",
        hex: "#DCE2E9",
        finishNote: "Hòa quyện tuyệt đối với sắc da lạnh",
      },
      secondaryMetal: {
        name: "Bạch kim / Vàng trắng",
        hex: "#D0D7DF",
        finishNote: "Sang trọng, gọn nét khi đi làm và dự tiệc",
      },
      avoidMetal: {
        name: "Vàng vàng đậm và vàng đồng",
        hex: "#D2A03F",
        reason: "Ánh vàng nóng làm giảm độ trong của da",
      },
      pearlAndStoneVi: "Ngọc trai trắng ánh bạc, đá sapphire xanh đậm, đá thạch anh tím trong.",
      eyewearFrameVi: "Gọng kim loại bạc, đen mảnh hoặc xanh navy đậm.",
    },
  },

  "Deep Winter": {
    season: "Deep Winter",
    editorialSubtitleVi: "Sâu lắng, tương phản rõ nét và đầy sức hút hiện đại",
    hair: {
      headlineVi: "Đen tuyền sâu, nâu đen espresso lạnh và đỏ rượu trầm",
      salonTipVi: "Sắc tóc tối có độ sâu rõ nét giúp tôn đường nét khuôn mặt và nâng tông các màu son rượu, đỏ mận cực đẹp.",
      best: [
        { name: "Đen tuyền sâu", hex: "#141418", note: "Tạo khí chất sang và làm sáng đường nét" },
        { name: "Nâu đen espresso lạnh", hex: "#2A2326", note: "Tự nhiên, ít gắt nhưng vẫn đủ chiều sâu" },
        { name: "Nâu rượu vang trầm", hex: "#45222C", note: "Rất cuốn hút dưới ánh đèn buổi tối" },
        { name: "Đen ánh tím than nhẹ", hex: "#221E2A", note: "Khử ánh vàng và tăng độ bóng mượt" },
      ],
      avoid: [
        { name: "Vàng mật ong sáng", hex: "#B98B4C", reason: "Quá sáng và ấm làm giảm độ sắc nét" },
        { name: "Nâu be nhạt", hex: "#A89480", reason: "Thiếu chiều sâu khiến gương mặt mờ nhạt" },
      ],
    },
    outfit: {
      headlineVi: "Đen tuyền, trắng sắc nét, đỏ rượu vang và xanh thông đậm",
      stylingTipVi: "Các tông tối lạnh có chiều sâu (đen, xanh thông đậm, đỏ rượu, tím than) giúp bạn nổi bật mà không cần cầu kỳ.",
      best: [
        { name: "Đen tuyền sắc nét", hex: "#141417", role: "Nền cơ bản" },
        { name: "Trắng tinh gọn", hex: "#F7F8FA", role: "Nền cơ bản" },
        { name: "Xám than đậm", hex: "#333840", role: "Nền cơ bản" },
        { name: "Đỏ rượu vang", hex: "#7E1F32", role: "Điểm nhấn" },
        { name: "Xanh thông đậm", hex: "#1D4A43", role: "Điểm nhấn" },
        { name: "Tím mận sâu", hex: "#4D264C", role: "Điểm nhấn" },
      ],
      avoid: [
        { name: "Cam đào nhạt", hex: "#F0B69C", reason: "Quá nhạt ấm làm da bị xỉn rõ rệt" },
        { name: "Be vàng nhạt", hex: "#D7C2A0", reason: "Thiếu độ tương phản khiến tổng thể nhợt nhạt" },
        { name: "Vàng nắng nhạt", hex: "#EFE09B", reason: "Lệch cả sắc lạnh lẫn độ sâu" },
      ],
    },
    jewelry: {
      headlineVi: "Bạc sáng, bạch kim hoặc vàng trắng sắc nét cực sang",
      primaryMetal: {
        name: "Bạch kim / Bạc sáng",
        hex: "#D9DFE6",
        finishNote: "Tạo điểm sáng thanh thoát trên nền trang phục tối",
      },
      secondaryMetal: {
        name: "Vàng champagne rất nhạt",
        hex: "#DDD0B0",
        finishNote: "Có thể dùng khi muốn nhấn nhẹ kiểu cổ điển",
      },
      avoidMetal: {
        name: "Đồng cam rực hoặc vàng đậm cổ",
        hex: "#BA7B3A",
        reason: "Quá ấm so với độ trong lạnh của làn da",
      },
      pearlAndStoneVi: "Ngọc trai trắng hoặc ngọc trai đen ánh tím, đá ruby đỏ sâu, đá emerald đậm.",
      eyewearFrameVi: "Gọng đen bóng sắc nét, xám than hoặc kim loại bạc.",
    },
  },
};

export function getPersonalStyleGuide(season: SeasonName): PersonalStyleGuide {
  return PERSONAL_STYLE_GUIDES[season] ?? PERSONAL_STYLE_GUIDES["Soft Autumn"];
}
