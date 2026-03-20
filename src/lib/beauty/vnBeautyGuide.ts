import { hexToLab } from "./bradfordCat";
import type { SeasonClassification, SeasonFamily, SeasonName } from "./types";

export type PriceTierId = "all" | "under_200k" | "mid_200_350k" | "luxury_350k_plus";

export interface ProductPriceEstimate {
  tier: Exclude<PriceTierId, "all">;
  tierLabel: string;
  priceRangeLabel: string;
  minK: number;
  maxK: number;
}

export interface VnStudentTraits {
  bareFaceFriendly: boolean;
  teethBrightening: boolean;
  badges: string[];
}

export interface VnShopSearchLinks {
  shopeeUrl: string;
  tiktokShopUrl: string;
  hasakiUrl: string;
  queryText: string;
}

export interface VnPlainSeasonSummary {
  plainTitle: string;
  shortTag: string;
  oneLiner: string;
  studentTip: string;
}

const UNDER_200K_BRANDS = new Set([
  "Romand",
  "Peripera",
  "Black Rouge",
  "Merzy",
  "Colorkey",
  "Judydoll",
  "The Saem",
  "BBIA",
  "Cỏ Mềm Homelab",
  "Into You",
  "Canmake",
  "Cezanne",
  "Innisfree",
  "Perfect Diary",
  "Pramy",
  "Luna",
  "Kissme",
  "L'Oreal",
  "Joocyee",
  "Etude",
]);

const MID_200_350K_BRANDS = new Set([
  "Lemonade",
  "OFÉLIA",
  "M.O.I Cosmetics",
  "Gilaa",
  "3CE",
  "Clio",
  "Too Cool For School",
  "TirTir",
  "Espoir",
  "d'Alba",
  "Maybelline",
  "Fwee",
  "Laka",
  "Hince",
  "Dasique",
  "Flower Knows",
  "Amuse",
  "Muzigae Mansion",
  "Wakemake",
]);

const LUXURY_BRANDS = new Set([
  "NARS",
  "Dior",
  "YSL",
  "Laneige",
  "MAC",
  "Rare Beauty",
  "Estee Lauder",
  "Clinique",
  "Jung Saem Mool",
  "Armani",
  "Shiseido",
  "Shu Uemura",
  "Laura Mercier",
  "Fenty Beauty",
  "Urban Decay",
  "Gentle Monster",
  "Ray-Ban",
  "Bolon",
  "Owndays",
]);

/**
 * Estimates realistic Vietnam retail pricing (Shopee Mall / Hasaki / official local stores)
 * in thousands of VND so students can filter by budget reliably.
 */
export function estimateProductPriceVn(
  brand: string,
  productType: string,
  productName = ""
): ProductPriceEstimate {
  const b = brand.trim();
  const t = productType.trim().toLowerCase();
  const nameLower = productName.toLowerCase();

  // Glasses always sit above 350k (even budget optical frames)
  if (t === "glasses") {
    if (b === "Gentle Monster" || b === "Ray-Ban") {
      return {
        tier: "luxury_350k_plus",
        tierLabel: "Trên 350k",
        priceRangeLabel: "~3.5tr – 6.5tr",
        minK: 3500,
        maxK: 6500,
      };
    }
    return {
      tier: "luxury_350k_plus",
      tierLabel: "Trên 350k",
      priceRangeLabel: "~1.2tr – 2.5tr",
      minK: 1200,
      maxK: 2500,
    };
  }

  // Current OFÉLIA Lolli Glow Tint mini shades are sold below the full-size tint price.
  if (b === "OFÉLIA" && t === "lipstick" && /lolli glow tint mini/i.test(productName)) {
    return {
      tier: "under_200k",
      tierLabel: "Dưới 200k",
      priceRangeLabel: "~134k – 159k (mini 1g)",
      minK: 134,
      maxK: 159,
    };
  }

  if (b === "SUGARPLUM" && t === "lipstick" && /mistynow/i.test(productName)) {
    return {
      tier: "mid_200_350k",
      tierLabel: "200k – 350k",
      priceRangeLabel: "~214k – 239k",
      minK: 214,
      maxK: 239,
    };
  }

  // Explicitly luxury global brands
  if (LUXURY_BRANDS.has(b)) {
    if (b === "Dior" || b === "YSL" || b === "Armani" || b === "Estee Lauder") {
      return {
        tier: "luxury_350k_plus",
        tierLabel: "Trên 350k",
        priceRangeLabel: t === "lipstick" ? "~850k – 1.1tr" : "~1.1tr – 1.6tr",
        minK: t === "lipstick" ? 850 : 1100,
        maxK: t === "lipstick" ? 1100 : 1600,
      };
    }
    if (b === "NARS" || b === "MAC" || b === "Rare Beauty" || b === "Fenty Beauty" || b === "Laura Mercier") {
      return {
        tier: "luxury_350k_plus",
        tierLabel: "Trên 350k",
        priceRangeLabel: t === "lipstick" ? "~580k – 780k" : "~720k – 1.2tr",
        minK: t === "lipstick" ? 580 : 720,
        maxK: t === "lipstick" ? 780 : 1200,
      };
    }
    return {
      tier: "luxury_350k_plus",
      tierLabel: "Trên 350k",
      priceRangeLabel: t === "lipstick" ? "~480k – 680k" : "~620k – 980k",
      minK: t === "lipstick" ? 480 : 620,
      maxK: t === "lipstick" ? 680 : 980,
    };
  }

  // Specific Maybelline / Romand / Clio product-type price differences in Vietnam
  if (b === "Maybelline") {
    if (t === "lipstick" || t === "concealer") {
      return {
        tier: "under_200k",
        tierLabel: "Dưới 200k",
        priceRangeLabel: "~155k – 195k",
        minK: 155,
        maxK: 195,
      };
    }
    return {
      tier: "mid_200_350k",
      tierLabel: "200k – 350k",
      priceRangeLabel: "~215k – 295k",
      minK: 215,
      maxK: 295,
    };
  }

  if (b === "Romand") {
    if (t === "foundation" || t === "eyeshadow" || nameLower.includes("cushion") || nameLower.includes("palette")) {
      return {
        tier: "mid_200_350k",
        tierLabel: "200k – 350k",
        priceRangeLabel: "~260k – 340k",
        minK: 260,
        maxK: 340,
      };
    }
    return {
      tier: "under_200k",
      tierLabel: "Dưới 200k",
      priceRangeLabel: "~145k – 190k",
      minK: 145,
      maxK: 190,
    };
  }

  if (b === "Clio" || b === "Espoir") {
    if (t === "foundation" || nameLower.includes("cushion")) {
      return {
        tier: "luxury_350k_plus",
        tierLabel: "Trên 350k",
        priceRangeLabel: "~390k – 490k",
        minK: 390,
        maxK: 490,
      };
    }
    return {
      tier: "mid_200_350k",
      tierLabel: "200k – 350k",
      priceRangeLabel: "~245k – 335k",
      minK: 245,
      maxK: 335,
    };
  }

  if (b === "Hince") {
    if (t === "foundation" || nameLower.includes("cushion")) {
      return {
        tier: "luxury_350k_plus",
        tierLabel: "Trên 350k",
        priceRangeLabel: "~420k – 540k",
        minK: 420,
        maxK: 540,
      };
    }
    return {
      tier: "mid_200_350k",
      tierLabel: "200k – 350k",
      priceRangeLabel: "~275k – 345k",
      minK: 275,
      maxK: 345,
    };
  }

  if (b === "Dasique" || b === "Wakemake") {
    if (t === "eyeshadow" || nameLower.includes("palette")) {
      return {
        tier: "luxury_350k_plus",
        tierLabel: "Trên 350k",
        priceRangeLabel: "~380k – 490k",
        minK: 380,
        maxK: 490,
      };
    }
    return {
      tier: "mid_200_350k",
      tierLabel: "200k – 350k",
      priceRangeLabel: "~245k – 330k",
      minK: 245,
      maxK: 330,
    };
  }

  if (b === "Fwee" || b === "Laka") {
    return {
      tier: "mid_200_350k",
      tierLabel: "200k – 350k",
      priceRangeLabel: "~225k – 320k",
      minK: 225,
      maxK: 320,
    };
  }

  if (UNDER_200K_BRANDS.has(b)) {
    if (b === "The Saem" || b === "Cỏ Mềm Homelab") {
      return {
        tier: "under_200k",
        tierLabel: "Dưới 200k",
        priceRangeLabel: "~105k – 175k",
        minK: 105,
        maxK: 175,
      };
    }
    if (b === "Black Rouge" || b === "Merzy" || b === "Colorkey" || b === "Judydoll") {
      return {
        tier: "under_200k",
        tierLabel: "Dưới 200k",
        priceRangeLabel: "~125k – 185k",
        minK: 125,
        maxK: 185,
      };
    }
    return {
      tier: "under_200k",
      tierLabel: "Dưới 200k",
      priceRangeLabel: "~135k – 195k",
      minK: 135,
      maxK: 195,
    };
  }

  if (MID_200_350K_BRANDS.has(b)) {
    if (b === "Lemonade" || b === "OFÉLIA" || b === "Gilaa" || b === "M.O.I Cosmetics") {
      return {
        tier: "mid_200_350k",
        tierLabel: "200k – 350k",
        priceRangeLabel: t === "foundation" ? "~290k – 350k" : "~210k – 295k",
        minK: t === "foundation" ? 290 : 210,
        maxK: t === "foundation" ? 350 : 295,
      };
    }
    return {
      tier: "mid_200_350k",
      tierLabel: "200k – 350k",
      priceRangeLabel: "~230k – 340k",
      minK: 230,
      maxK: 340,
    };
  }

  return {
    tier: "mid_200_350k",
    tierLabel: "200k – 350k",
    priceRangeLabel: "~220k – 320k",
    minK: 220,
    maxK: 320,
  };
}

const SHEER_BAREFACE_TEXTURES = new Set([
  "Juicy Tint",
  "Dewy Balm",
  "Blur Water Tint",
  "Water Stain",
  "Mirror Gloss",
  "Cream Blush",
  "Liquid Blush",
  "Powder Blush",
  "Baked Powder",
  "Cushion Glow",
  "Cushion Dewy",
  "Cushion Semi-Matte",
]);

/**
 * Evaluates Vietnamese college-student beauty priorities directly from colorimetry + texture:
 * 1) "Hợp mặt mộc đi học": natural wearable MLBB / sheer shades that brighten bare faces
 *    without looking heavy, ghostly pale, or garishly neon.
 * 2) "Sáng răng · Không xỉn da": lip colors with clean red/berry/brick pigment balance
 *    (avoiding yellow-heavy orange or chalky pastel tones that yellow teeth).
 */
export function evaluateVnStudentTraits(input: {
  productType: string;
  texture: string;
  hex: string;
  renderedHex?: string;
  deltaE?: number;
}): VnStudentTraits {
  const effectiveHex = input.renderedHex ?? input.hex;
  const [L, a, b] = hexToLab(effectiveHex);
  const chroma = Math.hypot(a, b);
  const t = input.productType.toLowerCase();

  let bareFaceFriendly = false;
  let teethBrightening = false;

  if (t === "lipstick") {
    const isSheerTexture = SHEER_BAREFACE_TEXTURES.has(input.texture);
    // Natural MLBB / rosy / soft brick-coral range: neither goth-dark nor chalky pale nor neon
    const isNaturalDepth = L >= 36 && L <= 68;
    const isBalancedChroma = chroma >= 14 && chroma <= 52 && b <= 32;
    const isGoodMatch = input.deltaE === undefined || input.deltaE <= 14;
    bareFaceFriendly =
      isNaturalDepth && isBalancedChroma && isGoodMatch && (isSheerTexture || (L >= 40 && L <= 60));

    // Teeth brightening: red/berry/clean-brick shades with clear redness (a* >= 24),
    // controlled yellowness relative to redness (b* <= a* * 0.62 and b* <= 24), and crisp contrast (L* <= 56)
    teethBrightening = a >= 24 && L >= 24 && L <= 56 && b <= 24 && b <= a * 0.62;
  } else if (t === "blush") {
    // Soft translucent East-Asian blush (peach milk, soft baby pink, muted rose)
    bareFaceFriendly = L >= 54 && L <= 82 && chroma >= 12 && chroma <= 42;
    teethBrightening = false;
  } else if (t === "foundation") {
    bareFaceFriendly =
      input.texture.includes("Cushion") || input.texture.includes("Glow") || input.texture.includes("Semi-Matte");
  } else if (t === "eyeshadow") {
    bareFaceFriendly = L >= 46 && L <= 78 && chroma <= 26;
  }

  const badges: string[] = [];
  if (bareFaceFriendly) badges.push("Hợp mặt mộc đi học");
  if (teethBrightening) badges.push("Sáng răng · Không xỉn da");

  return {
    bareFaceFriendly,
    teethBrightening,
    badges,
  };
}

/**
 * Generates safe external search URLs for popular Vietnamese shopping platforms.
 * Intended for standard <a target="_blank" rel="noopener noreferrer"> links (no window.open).
 */
export function buildVnShopLinks(
  brand: string,
  productName: string,
  shadeName?: string
): VnShopSearchLinks {
  const parts = [brand.trim(), productName.trim(), shadeName?.trim() ?? ""].filter(Boolean);
  const queryText = parts.join(" ");
  const encoded = encodeURIComponent(queryText);

  return {
    shopeeUrl: `https://shopee.vn/search?keyword=${encoded}`,
    tiktokShopUrl: `https://www.tiktok.com/search?q=${encoded}`,
    hasakiUrl: `https://hasaki.vn/catalogsearch/result/?q=${encoded}`,
    queryText,
  };
}

/**
 * Natural, jargon-free Vietnamese summaries written specifically for Vietnamese Gen-Z /
 * college students (no Western bronzer/heavy-contour language, no raw hex codes).
 */
export const VN_SEASON_PLAIN_GUIDE: Record<SeasonName, VnPlainSeasonSummary> = {
  "Light Spring": {
    plainTitle: "Da sáng tông ấm trong trẻo",
    shortTag: "Xuân Sáng",
    oneLiner:
      "Da bạn hợp nhất với những gam đào sữa, hồng san hô trong và son tint bóng mỏng nhẹ giúp mặt tươi tắn ngay cả khi để mặt mộc đi học.",
    studentTip: "Ưu tiên kem chống nắng nâng tông nhẹ + son tint bóng lòng môi cam đào là đủ rạng rỡ cả ngày.",
  },
  "Warm Spring": {
    plainTitle: "Da sáng ấm rạng rỡ",
    shortTag: "Xuân Ấm",
    oneLiner:
      "Làn da ánh vàng ấm rất bắt sáng với đỏ san hô, cam đào tươi và phấn mắt nâu trà sữa — tránh son hồng cánh sen lạnh dễ làm da bị tái.",
    studentTip: "Đánh lòng môi đỏ san hô hoặc hồng đào ấm kết hợp má đào phớt ngang giúp mặt tươi và trẻ hơn rõ.",
  },
  "Bright Spring": {
    plainTitle: "Da sáng tươi, hợp màu trong rõ nét",
    shortTag: "Xuân Rực",
    oneLiner:
      "Gương mặt bạn nổi bật nhất với những màu son trong, tươi như đỏ dưa hấu, hồng san hô rõ sắc — tránh các màu đất quá đục làm mặt kém tươi.",
    studentTip: "Chỉ cần son bóng kính màu đỏ dâu ấm hoặc san hô tươi là gương mặt sáng bừng mà không cần kẻ mắt cầu kỳ.",
  },
  "Light Summer": {
    plainTitle: "Da sáng tông lạnh dịu nhẹ",
    shortTag: "Hạ Sáng",
    oneLiner:
      "Da bạn hợp kiểu trang điểm trong veo Hàn Quốc với hồng phấn sữa, hồng cánh khô dịu và phấn mắt nâu xám nhạt.",
    studentTip: "Đi học để mặt mộc quẹt nhẹ son dưỡng hoặc tint bóng màu hồng sữa/hồng đào lạnh cực kỳ tự nhiên.",
  },
  "Cool Summer": {
    plainTitle: "Da tông lạnh ánh hồng thanh thoát",
    shortTag: "Hạ Mát",
    oneLiner:
      "Bạn hợp các gam hồng đất lạnh, hồng dâu dịu và đỏ mận nhẹ giúp da sáng hẳn và răng trắng hơn — nên tránh cam cháy hoặc nâu cam gắt.",
    studentTip: "Chọn má hồng phấn lạnh tán nhẹ dưới bọng mắt và son hồng đất lạnh sẽ rất trong trẻo và tôn da.",
  },
  "Soft Summer": {
    plainTitle: "Da trung tính thiên lạnh dịu mắt",
    shortTag: "Hạ Dịu",
    oneLiner:
      "Sắc da nhẹ nhàng hợp nhất với hồng cánh khô, hồng đất trầm dịu và phấn mắt nâu khói nhạt — tránh màu quá chói làm lấn át đường nét.",
    studentTip: "Son kem nhung hoặc tint mịn mờ màu hồng cánh khô tán mờ viền môi là lựa chọn an toàn nhất khi đi học.",
  },
  "Warm Autumn": {
    plainTitle: "Da ấm ánh mật ong tự nhiên",
    shortTag: "Thu Ấm",
    oneLiner:
      "Da bạn cực kỳ tôn sắc với đỏ gạch, đỏ cam đất và má hồng đào đất — tránh hồng phấn quá lạnh hoặc tím sữa dễ làm da xỉn màu.",
    studentTip: "Son đỏ gạch sữa hoặc hồng đất ấm đánh lòng môi vừa hợp mặt mộc vừa giúp gương mặt có sức sống cả ngày.",
  },
  "Soft Autumn": {
    plainTitle: "Da trung tính ấm nhẹ nhàng",
    shortTag: "Thu Dịu",
    oneLiner:
      "Gam hồng đất ấm, cam đào đất và nâu trà sữa giúp da trông mịn màng, tự nhiên hơn hẳn — tránh son màu neon hoặc quá tối.",
    studentTip: "Kiểu trang điểm tối giản với cushion bán lì kiềm dầu và son hồng trà sữa rất hợp phong cách đi học hằng ngày.",
  },
  "Deep Autumn": {
    plainTitle: "Da ngăm ấm khỏe khoắn, có chiều sâu",
    shortTag: "Thu Sâu",
    oneLiner:
      "Làn da ấm sâu cực kỳ cuốn hút với đỏ nâu đất, đỏ gạch trầm và nâu cà phê — tránh các màu hồng phấn quá nhạt làm lộ viền môi và xỉn da.",
    studentTip: "Son đỏ nâu hoặc đỏ gạch tán mờ viền vừa giúp răng trắng sáng rõ rệt vừa hợp da ngăm tự nhiên của người Việt.",
  },
  "Bright Winter": {
    plainTitle: "Da tông lạnh sắc nét, hợp màu tươi",
    shortTag: "Đông Rực",
    oneLiner:
      "Gương mặt bạn rất sáng và nổi bật với đỏ dâu lạnh, đỏ lạnh tươi và hồng mâm xôi — tránh son cam đất mờ hoặc vàng be dễ làm da trông mệt mỏi.",
    studentTip: "Chỉ cần một lớp son tint bóng đỏ dâu hoặc đỏ lạnh tán lòng môi là da bật tông và răng trắng sáng hẳn lên.",
  },
  "Cool Winter": {
    plainTitle: "Da tông lạnh rõ nét, sáng bật tông",
    shortTag: "Đông Mát",
    oneLiner:
      "Bạn cực kỳ hợp đỏ lạnh, đỏ hồng mận và má hồng lạnh phớt nhẹ giúp da trông trắng hồng tự nhiên — nên tránh cam cháy và vàng nâu.",
    studentTip: "Son đỏ lạnh hoặc hồng dâu lạnh đánh mỏng lòng môi cực hợp mặt mộc đi học và làm răng sáng rất rõ.",
  },
  "Deep Winter": {
    plainTitle: "Da lạnh có chiều sâu, đường nét rõ",
    shortTag: "Đông Sâu",
    oneLiner:
      "Sắc da tương phản rõ hợp nhất với đỏ rượu vang, đỏ mận lạnh và nâu xám lạnh — tránh các màu cam đào nhạt hoặc hồng phấn bợt.",
    studentTip: "Đi học tán thật mỏng son đỏ mận/đỏ rượu ở lòng môi sẽ ra hiệu ứng hồng dâu tự nhiên mà cực kỳ tôn da.",
  },
};

/** Verdicts for when only the family is clear, not which of its three seasons. */
export const VN_FAMILY_PLAIN_GUIDE: Record<SeasonFamily, VnPlainSeasonSummary> = {
  Spring: {
    plainTitle: "Da tông ấm, hợp màu tươi trong",
    shortTag: "Xuân",
    oneLiner:
      "Da bạn hợp những gam ấm và tươi như san hô, cam đào, hồng đào — tránh các màu xám tro hoặc hồng tím lạnh dễ làm da trông tái.",
    studentTip: "Son tint bóng màu san hô hoặc cam đào đánh lòng môi là lựa chọn an toàn nhất cho mặt mộc đi học.",
  },
  Summer: {
    plainTitle: "Da tông lạnh, hợp màu dịu nhẹ",
    shortTag: "Hạ",
    oneLiner:
      "Da bạn hợp những gam lạnh và dịu như hồng đất lạnh, hồng sen nhạt, mận phớt — tránh cam cháy và vàng đồng làm da xỉn.",
    studentTip: "Son hồng đất lạnh hoặc hồng mận tán mờ viền là đủ tươi mà vẫn nhẹ nhàng khi đi học.",
  },
  Autumn: {
    plainTitle: "Da tông ấm, hợp màu trầm ấm",
    shortTag: "Thu",
    oneLiner:
      "Da bạn hợp những gam ấm có chiều sâu như đỏ gạch, cam đất, nâu đào — tránh hồng phấn quá nhạt hoặc tím lạnh làm da kém sắc.",
    studentTip: "Son đỏ gạch hoặc cam đất tán mỏng giúp da khỏe khoắn và răng trông trắng hơn.",
  },
  Winter: {
    plainTitle: "Da tông lạnh, hợp màu rõ nét",
    shortTag: "Đông",
    oneLiner:
      "Da bạn hợp những gam lạnh và rõ sắc như đỏ dâu lạnh, đỏ mận, hồng mâm xôi — tránh cam đất và vàng be dễ làm mặt mệt mỏi.",
    studentTip: "Một lớp son tint đỏ dâu lạnh đánh lòng môi là đủ làm da bật tông khi để mặt mộc.",
  },
};

const VN_UNDERTONE_PLAIN_GUIDE: Record<"warm" | "cool", VnPlainSeasonSummary> = {
  warm: {
    plainTitle: "Da tông ấm",
    shortTag: "Tông ấm",
    oneLiner:
      "Da bạn ngả ấm nhưng ảnh chưa đủ rõ để xếp vào một mùa cụ thể. Các gam đào, san hô, đỏ gạch thường hợp — nên thử trực tiếp trước khi mua.",
    studentTip: "Chụp lại cạnh cửa sổ ban ngày để app xếp nhóm chính xác hơn.",
  },
  cool: {
    plainTitle: "Da tông lạnh",
    shortTag: "Tông lạnh",
    oneLiner:
      "Da bạn ngả lạnh nhưng ảnh chưa đủ rõ để xếp vào một mùa cụ thể. Các gam hồng đất lạnh, đỏ dâu, mận thường hợp — nên thử trực tiếp trước khi mua.",
    studentTip: "Chụp lại cạnh cửa sổ ban ngày để app xếp nhóm chính xác hơn.",
  },
};

const VN_NEUTRAL_PLAIN_GUIDE: VnPlainSeasonSummary = {
  plainTitle: "Da trung tính, không ngả hẳn ấm hay lạnh",
  shortTag: "Trung tính",
  oneLiner:
    "Da bạn nằm giữa tông ấm và lạnh, nên mặc được nhiều màu. Hồng đất, hồng đào, đỏ hồng thường an toàn nhất — các màu quá cam hoặc quá tím thì nên thử trước.",
  studentTip: "Màu son gần với màu môi tự nhiên của bạn (hồng đất, hồng nude) là lựa chọn dễ dùng nhất.",
};

/**
 * The verdict to show for a classification: the named season only when the photo clearly
 * supports it, otherwise the broadest claim that still holds (family, warm/cool, or neutral).
 */
export function resolvePlainSeasonGuide(season: SeasonClassification): VnPlainSeasonSummary {
  const { level, family, warm } = season.resolution;
  if (level === "season") return VN_SEASON_PLAIN_GUIDE[season.season];
  if (level === "family") return VN_FAMILY_PLAIN_GUIDE[family];
  if (level === "undertone") return VN_UNDERTONE_PLAIN_GUIDE[warm ? "warm" : "cool"];
  return VN_NEUTRAL_PLAIN_GUIDE;
}

/**
 * Culturally accurate, respectful Vietnamese complexion phrasing mapped from colorimetric ITA°
 * and measured undertone. Avoids calling natural Vietnamese medium-warm skin "sun-tanned"
 * while keeping raw ITA° bands transparently accessible in technical diagnostics.
 */
export function describeVnSkinToneLabel(
  itaCategory: string,
  undertone: SeasonClassification["undertone"]
): string {
  switch (itaCategory) {
    case "Very Light":
      return undertone === "Cool (Pink/Blue)"
        ? "Da trắng hồng sáng"
        : "Da trắng sáng trong trẻo";
    case "Light":
      return undertone === "Warm (Golden)"
        ? "Da sáng ánh vàng nhẹ"
        : undertone === "Cool (Pink/Blue)"
          ? "Da sáng ánh hồng dịu"
          : "Da sáng trung tính tự nhiên";
    case "Intermediate":
      return undertone === "Warm (Golden)"
        ? "Da trung bình sáng ánh ấm"
        : undertone === "Cool (Pink/Blue)"
          ? "Da trung bình sáng dịu mát"
          : "Da trung bình sáng tự nhiên";
    case "Tan":
      return undertone === "Cool (Pink/Blue)"
        ? "Da trung bình khỏe khoắn"
        : "Da vàng ấm · mật ong tự nhiên";
    case "Brown":
      return "Da ngăm khỏe khoắn";
    case "Dark":
      return "Da ngăm sâu cuốn hút";
    default:
      return "Sắc da tự nhiên";
  }
}

export type VnBeautyStyleId = "han_viet" | "douyin_vn" | "thanh_lich";

export interface VnBeautyStyleOption {
  id: VnBeautyStyleId;
  label: string;
  shortTag: string;
  taglineVi: string;
}

export const VN_BEAUTY_STYLE_OPTIONS: readonly VnBeautyStyleOption[] = [
  {
    id: "han_viet",
    label: "Trong trẻo Hàn–Việt",
    shortTag: "Đi học · Mặt mộc",
    taglineVi: "Nền mỏng thoáng kiềm dầu, chân mày gẩy sợi nhẹ và son tint bóng lòng môi tươi tắn.",
  },
  {
    id: "douyin_vn",
    label: "Douyin Việt hóa",
    shortTag: "Đi chơi · Ăn ảnh",
    taglineVi: "Bọng mắt nhũ mịn, mi cụm tơi cong và má hồng say nắng tinh chỉnh cho sắc da Việt.",
  },
  {
    id: "thanh_lich",
    label: "Thanh lịch tôn da",
    shortTag: "Công sở · Đi tiệc",
    taglineVi: "Phối màu đơn sắc gọn nét, nền bán lì lâu trôi trời nóng ẩm và son sáng răng bật tông.",
  },
] as const;

export interface VnBeautyStyleRecipe {
  styleId: VnBeautyStyleId;
  styleLabel: string;
  shortTag: string;
  taglineVi: string;
  baseClimateVi: string;
  browsVi: string;
  eyesAndBlushVi: string;
  lipsVi: string;
  avoidVi: string;
  recommendedFinishLabel: string;
}

function getVnClimateBaseStep(
  styleId: VnBeautyStyleId,
  texture: "combination" | "oily" | "dry"
): string {
  if (styleId === "han_viet") {
    if (texture === "oily") {
      return "Kem chống nắng nâng tông dịu kiềm dầu + chấm nhẹ che khuyết điểm ở nốt đỏ/thâm, phủ phấn bột khoáng không màu vùng chữ T để mặt thoáng nhẹ suốt buổi học.";
    }
    if (texture === "dry") {
      return "Cấp ẩm mỏng trước khi thoa kem chống nắng nâng tông hoặc 1 lớp cushion căng khỏe tự nhiên, chỉ dặm phấn nhẹ quanh cánh mũi để giữ độ mướt không mốc.";
    }
    return "1 lớp kem chống nắng nâng tông nhẹ hoặc cushion bán lì mỏng tiệp da thật, khóa dầu riêng vùng chữ T bằng phấn bột mịn cho thời tiết nóng ẩm.";
  }
  if (styleId === "douyin_vn") {
    if (texture === "oily") {
      return "Cushion bán lì sáng hơn da tối đa nửa tông, tán thật mỏng bằng mút ẩm rồi khóa phấn bột kiềm dầu vùng chữ T và chấm bắt sáng mịn ở đầu mũi, khóe mắt.";
    }
    if (texture === "dry") {
      return "Lót dưỡng cấp nước + nền lỏng mỏng sáng ráo, dặm sáng nhẹ vùng tam giác dưới mắt để gương mặt trong trẻo bắt đèn mà không lộ vảy khô.";
    }
    return "Nền bán lì mỏng trong veo (chọn sáng hơn tối đa 0,5 tông để không bị bệt xám trên da vàng), tập trung sáng nhẹ giữa mặt và khóa dầu chữ T.";
  }
  // thanh_lich
  if (texture === "oily") {
    return "Lót kiềm dầu vùng chữ T + cushion hoặc kem nền bán lì chống xuống tông, dặm phấn phủ hạt siêu mịn và xịt khóa nền giúp bền màu 6–8 tiếng trời ẩm.";
  }
  if (texture === "dry") {
    return "Lót dưỡng ẩm mịn ráo + nền bán lì có dưỡng tán mỏng từng lớp, cố định bằng xịt khóa nền sương mịn để da căng khỏe tự nhiên dưới đèn phòng.";
  }
  return "Nền bán lì mịn tiệp đúng màu cổ chống oxy hóa xuống tông, phủ phấn bột mỏng vùng chữ T và xịt khóa nền giữ mặt ráo thoáng cả ngày.";
}

function getVnBrowStep(
  styleId: VnBeautyStyleId,
  faceShape: "Oval" | "Round" | "Square" | "Heart" | "Oblong" | "Diamond",
  undertone: SeasonClassification["undertone"]
): string {
  const browShade =
    undertone === "Warm (Golden)"
      ? "nâu trà hoặc nâu hạt dẻ (nhạt hơn tóc 1 tông)"
      : undertone === "Cool (Pink/Blue)"
        ? "nâu xám tro lạnh (nhạt hơn tóc 1 tông)"
        : "nâu xám tự nhiên";

  const shapeAdjustment =
    faceShape === "Round"
      ? "hơi nâng nhẹ đỉnh ở 2/3 đuôi để mặt trông thanh hơn"
      : faceShape === "Oblong"
        ? "dáng ngang mềm để rút ngắn cảm giác mặt dài"
        : faceShape === "Square"
          ? "bo cong mềm dịu góc hàm"
          : "ôm nhẹ theo đường xương mày sẵn có";

  if (styleId === "han_viet") {
    return `Chải gel dựng sợi ở đầu mày rồi phẩy vài nét sợi mảnh màu ${browShade}, dáng ${shapeAdjustment} — giữ đầu mày tơi tự nhiên, không vẽ khung đóng hộp.`;
  }
  if (styleId === "douyin_vn") {
    return `Gẩy sợi mảnh màu ${browShade} với đầu mày phớt thật nhạt, đuôi thon nhẹ ${shapeAdjustment}, kết hợp chuốt mascara mày làm dịu sắc lông mày đen đậm.`;
  }
  return `Tỉa gọn dáng ${shapeAdjustment}, tán bột và gẩy sợi màu ${browShade} rõ đuôi hơn nhẹ nhàng rồi chuốt gel cố định cho khung mặt sáng và sang.`;
}

function getVnEyesBlushStep(
  styleId: VnBeautyStyleId,
  undertone: SeasonClassification["undertone"],
  faceShape: "Oval" | "Round" | "Square" | "Heart" | "Oblong" | "Diamond"
): string {
  const blushTone =
    undertone === "Warm (Golden)"
      ? "cam đào sữa hoặc hồng san hô dịu"
      : undertone === "Cool (Pink/Blue)"
        ? "hồng phấn sữa hoặc hồng dâu lạnh nhẹ"
        : "hồng đào đất dịu";

  const eyeTone =
    undertone === "Warm (Golden)"
      ? "nâu trà sữa và đào nhạt"
      : undertone === "Cool (Pink/Blue)"
        ? "hồng đất lạnh và nâu xám nhạt"
        : "nâu hạt dẻ nhạt và hồng trà sữa";

  const blushDirection =
    faceShape === "Round" || faceShape === "Square"
      ? "tán xéo nhẹ hướng lên thái dương giúp gọn mặt"
      : "tán ngang mềm ngay dưới bọng mắt tạo nét trẻ trung";

  if (styleId === "han_viet") {
    return `Phớt phấn mắt lì ${eyeTone}, kẻ sát chân mi bằng chì nâu siêu mảnh và kẹp mi cong tơi. Đánh má hồng ${blushTone} thật mỏng, ${blushDirection}.`;
  }
  if (styleId === "douyin_vn") {
    return `Tán nền mắt ${eyeTone}, vẽ bóng bọng mắt cười thật mảnh + chấm nhũ mịn hạt nhỏ giữa bọng mắt và gắn/chuốt mi cụm tơi cong. Tán má hồng ${blushTone} ửng nhẹ dưới mắt phớt qua sống mũi kiểu say nắng (hạ độ đậm để hợp sắc da Việt).`;
  }
  return `Phối mắt đơn sắc ${eyeTone} nhấn nhẹ 1/3 đuôi mắt dưới để mắt sâu mà hiền, kẻ eyeliner nâu kéo đuôi mảnh 2–3mm. Đánh má hồng ${blushTone} đồng tông với son, ${blushDirection}.`;
}

function getVnLipStep(
  styleId: VnBeautyStyleId,
  season: SeasonName,
  undertone: SeasonClassification["undertone"]
): { lipsVi: string; recommendedFinishLabel: string } {
  const isDeep = season.startsWith("Deep");
  const shadeCue =
    undertone === "Warm (Golden)"
      ? isDeep
        ? "đỏ gạch trầm hoặc đỏ nâu đất"
        : "hồng đào ấm, san hô trong hoặc đỏ gạch sữa"
      : undertone === "Cool (Pink/Blue)"
        ? isDeep
          ? "đỏ mận lạnh hoặc đỏ rượu vang tán mỏng"
          : "hồng dâu dịu, hồng đất lạnh hoặc đỏ lạnh"
        : "hồng đất tự nhiên, hồng trà sữa hoặc đỏ hồng dịu";

  if (styleId === "han_viet") {
    return {
      lipsVi: `Dùng son tint bóng hoặc son dưỡng có màu tông ${shadeCue}, chấm tập trung lòng môi rồi bặm nhẹ mờ viền giúp mặt mộc tươi tắn và giữ môi ẩm mượt.`,
      recommendedFinishLabel: "Son tint bóng lòng môi",
    };
  }
  if (styleId === "douyin_vn") {
    return {
      lipsVi: `Lót viền môi mờ bằng son bùn/son kem nhung nhạt, nhấn đậm lòng môi tông ${shadeCue} rồi phủ một chấm son bóng kính ở giữa môi dưới cho hiệu ứng môi căng mọng.`,
      recommendedFinishLabel: "Son bùn mờ + bóng kính",
    };
  }
  return {
    lipsVi: `Tán đều son kem nhung lì mịn hoặc bán bóng sắc nét tông ${shadeCue}, nhấn nhẹ lòng môi để bật tông da và giúp răng trông trắng sáng hơn dưới đèn.`,
    recommendedFinishLabel: "Son nhung · Sáng răng",
  };
}

/**
 * Generates a contemporary Vietnamese beauty-standard makeup recipe customized to
 * the user's selected aesthetic, personal color season, undertone, skin texture, and face shape.
 */
export function buildVnBeautyStyleRecipe(params: {
  styleId: VnBeautyStyleId;
  season: SeasonName;
  undertone: SeasonClassification["undertone"];
  texture: "combination" | "oily" | "dry";
  faceShape: "Oval" | "Round" | "Square" | "Heart" | "Oblong" | "Diamond";
}): VnBeautyStyleRecipe {
  const meta =
    VN_BEAUTY_STYLE_OPTIONS.find((item) => item.id === params.styleId) ??
    VN_BEAUTY_STYLE_OPTIONS[0];
  const lip = getVnLipStep(params.styleId, params.season, params.undertone);

  const avoidByStyle: Record<VnBeautyStyleId, string> = {
    han_viet:
      "Tránh chồng nhiều lớp kem nền đặc dễ mốc trong trời nóng ẩm, tránh kẻ lông mày đóng khung đen cứng và đánh khối hóp má kiểu Tây.",
    douyin_vn:
      "Tránh đánh nền trắng bệch lệch tông cổ, tránh vẽ đường bọng mắt quá tối hoặc dán mi giả dày cứng che mất dáng mắt tự nhiên.",
    thanh_lich:
      "Tránh đánh phấn khối ánh cam gắt làm xỉn nền da Việt và tránh chọn màu son bợt nhạt làm lộ viền môi thiếu sức sống.",
  };

  return {
    styleId: meta.id,
    styleLabel: meta.label,
    shortTag: meta.shortTag,
    taglineVi: meta.taglineVi,
    baseClimateVi: getVnClimateBaseStep(meta.id, params.texture),
    browsVi: getVnBrowStep(meta.id, params.faceShape, params.undertone),
    eyesAndBlushVi: getVnEyesBlushStep(meta.id, params.undertone, params.faceShape),
    lipsVi: lip.lipsVi,
    avoidVi: avoidByStyle[meta.id],
    recommendedFinishLabel: lip.recommendedFinishLabel,
  };
}
