"""Zero-Shot Real-World Evaluation on LFW (jessicali9530/lfw-dataset).

Evaluates frozen CelebA-HQ-trained models (from concacmemay/geophys-cc-ablation-v1)
zero-shot on REAL in-the-wild multi-photo identities (no synthetic relighting!):
  - Within-person cross-photo skin & chroma consistency (Delta E00 / Delta E_ab, lower is better)
  - Between-person vs within-person Intraclass Correlation (ICC, higher is better — catches collapse!)
  - Paired Wilcoxon signed-rank p-values across identities vs No-WB and Grey-Edge+Planckian
  - End-to-end Top-3 Foundation & Lipstick Jaccard Overlap + Catalog Entropy using the real app catalog
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Dict, List, Tuple

try:
    import mediapipe  # noqa: F401
except ImportError:
    print("Installing mediapipe...", flush=True)
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "mediapipe"])

import numpy as np
from PIL import Image, ImageDraw
from scipy.stats import wilcoxon
import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision.models import mobilenet_v3_small

LIPSTICK_CATALOG = [["Romand::Juicy Lasting Tint 25", [183, 91, 91]], ["Romand::Juicy Lasting Tint 06", [184, 82, 82]], ["Romand::Juicy Lasting Tint 18", [232, 142, 132]], ["Romand::Juicy Lasting Tint 24", [168, 67, 75]], ["Romand::Juicy Lasting Tint 28", [157, 78, 86]], ["Romand::Juicy Lasting Tint 33", [160, 88, 105]], ["Romand::Juicy Lasting Tint 19", [200, 107, 90]], ["Romand::Juicy Lasting Tint 22", [198, 116, 98]], ["Romand::Juicy Lasting Tint 07", [255, 127, 80]], ["Romand::Juicy Lasting Tint 09", [227, 66, 52]], ["Romand::Juicy Lasting Tint 12", [204, 78, 92]], ["Romand::Glasting Melting Balm 06", [185, 98, 101]], ["Romand::Glasting Melting Balm 02", [232, 132, 153]], ["Romand::Glasting Melting Balm 12", [175, 105, 112]], ["Romand::Glasting Melting Balm 07", [158, 89, 109]], ["Romand::Glasting Melting Balm 01", [255, 183, 178]], ["Romand::Glasting Melting Balm 03", [255, 127, 80]], ["Romand::Blur Fudge Tint 01", [199, 90, 90]], ["Romand::Blur Fudge Tint 02", [227, 66, 52]], ["Romand::Blur Fudge Tint 06", [160, 92, 102]], ["Romand::Blur Fudge Tint 07", [189, 78, 93]], ["Romand::Blur Fudge Tint 13", [201, 109, 125]], ["Romand::Dewyful Water Tint 03", [192, 92, 94]], ["Romand::Dewyful Water Tint 05", [226, 106, 141]], ["Romand::Dewyful Water Tint 06", [178, 79, 108]], ["Romand::Dewyful Water Tint 13", [157, 96, 110]], ["Romand::Zero Velvet Tint 18", [196, 107, 120]], ["Romand::Zero Velvet Tint 25", [176, 90, 112]], ["3CE::Blur Water Tint", [185, 94, 94]], ["3CE::Hazy Lip Clay", [184, 78, 91]], ["3CE::Velvet Lip Tint", [216, 124, 128]], ["Peripera::Ink Mood Glowy Tint 03", [201, 109, 116]], ["Peripera::Ink Mood Glowy Tint 04", [232, 115, 145]], ["Peripera::Ink Mood Glowy Tint 14", [185, 83, 98]], ["Peripera::Ink Mood Glowy Tint 19", [153, 88, 104]], ["Peripera::Ink Velvet 17", [189, 99, 101]], ["Peripera::Ink Velvet 26", [196, 107, 110]], ["Peripera::Ink Velvet 27", [203, 94, 119]], ["Peripera::Water Bare Tint 03", [216, 99, 119]], ["Peripera::Water Bare Tint 07", [153, 87, 101]], ["Peripera::Water Bare Tint 08", [224, 116, 143]], ["BBIA::L'eau Tint 02", [203, 91, 99]], ["BBIA::L'eau Tint 03", [168, 84, 106]], ["Clio::Crystal Glam Tint 03", [212, 96, 105]], ["Clio::Crystal Glam Tint 04", [158, 74, 92]], ["Clio::Crystal Glam Tint 06", [166, 88, 98]], ["Into You::Lip Mud EM12", [164, 82, 93]], ["Into You::Lip Mud EM20", [135, 71, 86]], ["Judydoll::Watery Lip Gloss 04", [169, 83, 97]], ["Dior::Rouge Dior 720", [150, 58, 72]], ["Dior::Lip Glow 001", [244, 151, 172]], ["Dior::Lip Glow 012", [197, 108, 114]], ["YSL::Vinyl Cream Lip Stain 407", [153, 73, 84]], ["MAC::Powder Kiss Stay Curious", [185, 77, 88]], ["MAC::Powder Kiss A Little Tamed", [196, 91, 107]], ["NARS::Afterglow Lip Balm Dolce Vita", [184, 100, 110]], ["NARS::Powermatte Lip Pigment American Woman", [160, 83, 96]], ["Lemonade::Perfect Couple Lip Love 01", [200, 109, 82]], ["Lemonade::Perfect Couple Lip Love 02", [184, 107, 111]], ["Lemonade::Perfect Couple Lip Love 03", [164, 69, 66]], ["Lemonade::Perfect Couple Lip Love 04", [217, 122, 101]], ["Lemonade::Perfect Couple Lip Love 05", [158, 47, 61]], ["OF\u00c9LIA::Lolli Glow Tint GT01", [226, 130, 114]], ["OF\u00c9LIA::Lolli Glow Tint GT04", [192, 108, 122]], ["OF\u00c9LIA::Lolli Glow Tint GT08", [140, 52, 66]], ["OF\u00c9LIA::Lolli Glow Tint GT12", [156, 76, 66]], ["OF\u00c9LIA::Unicorn Dream Velvet Matte Hermosa", [184, 84, 80]], ["OF\u00c9LIA::Unicorn Dream Velvet Matte July Rain", [199, 116, 124]], ["M.O.I Cosmetics::S-Girls Matte Lipstick SG1", [184, 90, 94]], ["M.O.I Cosmetics::S-Girls Matte Lipstick SG3", [196, 104, 80]], ["C\u1ecf M\u1ec1m Homelab::Son L\u1ee5a Di\u1ec5m 01", [214, 117, 118]], ["C\u1ecf M\u1ec1m Homelab::Son L\u1ee5a Di\u1ec5m 02", [206, 75, 63]], ["C\u1ecf M\u1ec1m Homelab::Son L\u1ee5a Di\u1ec5m 03", [164, 68, 59]], ["Gilaa::Long Wear Lip Cream 01", [142, 58, 54]], ["Gilaa::Long Wear Lip Cream 06", [168, 73, 68]], ["Gilaa::Long Wear Lip Cream 08", [188, 108, 112]], ["Black Rouge::Air Fit Velvet Tint A06", [158, 60, 53]], ["Black Rouge::Air Fit Velvet Tint A12", [142, 62, 59]], ["Black Rouge::Air Fit Velvet Tint A26", [132, 52, 64]], ["Black Rouge::Air Fit Velvet Tint A32", [198, 93, 79]], ["Merzy::The First Velvet Tint V6", [150, 54, 56]], ["Merzy::Mellow Tint M4", [138, 69, 82]], ["Merzy::Watery Dew Tint WD12", [197, 116, 114]], ["Colorkey::Airy Lip Lacquer R608", [152, 63, 60]], ["Colorkey::Airy Lip Lacquer B605", [180, 101, 108]], ["Maybelline::SuperStay Vinyl Ink 65", [181, 98, 103]], ["Maybelline::SuperStay Vinyl Ink 130", [150, 67, 62]], ["SUGARPLUM::MistyNow Blurring Tint 01 SUGARPLUM", [168, 92, 72]], ["SUGARPLUM::MistyNow Blurring Tint 02 SUGARPLUM", [204, 133, 140]], ["SUGARPLUM::MistyNow Blurring Tint 03 SUGARPLUM", [168, 92, 102]], ["SUGARPLUM::MistyNow Blurring Tint 04 SUGARPLUM", [184, 78, 93]], ["SUGARPLUM::MistyNow Blurring Tint 05 SUGARPLUM", [174, 73, 58]], ["SUGARPLUM::MistyNow Blurring Tint 06 SUGARPLUM", [200, 120, 128]], ["SUGARPLUM::MistyNow Blurring Tint 07 SUGARPLUM", [155, 51, 64]], ["SUGARPLUM::MistyNow Blurring Tint 08 SUGARPLUM", [169, 93, 63]], ["SUGARPLUM::MistyNow Blurring Tint 09 SUGARPLUM", [200, 119, 124]], ["SUGARPLUM::MistyNow Blurring Tint 10 SUGARPLUM", [156, 64, 58]], ["SUGARPLUM::MistyNow Blurring Tint 11 SUGARPLUM", [217, 111, 112]], ["SUGARPLUM::MistyNow Blurring Tint 12 SUGARPLUM", [184, 74, 91]], ["SUGARPLUM::MistyNow Blurring Tint 13 SUGARPLUM", [170, 89, 102]], ["SUGARPLUM::MistyNow Blurring Tint 14 SUGARPLUM", [169, 53, 76]], ["SUGARPLUM::MistyNow Blurring Tint 15 SUGARPLUM", [166, 65, 56]], ["OF\u00c9LIA::Lolli Glow Tint GT02", [168, 92, 102]], ["OF\u00c9LIA::Lolli Glow Tint GT03", [169, 103, 87]], ["OF\u00c9LIA::Lolli Glow Tint GT05", [165, 68, 82]], ["OF\u00c9LIA::Lolli Glow Tint GT06", [209, 141, 122]], ["OF\u00c9LIA::Lolli Glow Tint GT07", [147, 86, 67]], ["OF\u00c9LIA::Lolli Glow Tint GT09", [181, 101, 71]], ["OF\u00c9LIA::Lolli Glow Tint GT10", [191, 102, 116]], ["OF\u00c9LIA::Lolli Glow Tint GT11", [189, 125, 131]], ["OF\u00c9LIA::Lolli Glow Tint GT13", [167, 110, 93]], ["OF\u00c9LIA::Lolli Glow Tint GT14", [231, 119, 145]], ["OF\u00c9LIA::Lolli Glow Tint GT15", [216, 121, 113]], ["OF\u00c9LIA::Lolli Glow Tint GT16", [183, 69, 96]], ["OF\u00c9LIA::Lolli Glow Tint Mini GT17", [200, 129, 140]], ["OF\u00c9LIA::Lolli Glow Tint Mini GT18", [182, 50, 73]], ["Fwee::Lip & Cheek Blurry Pudding Pot ND03", [201, 133, 126]], ["Fwee::Lip & Cheek Blurry Pudding Pot PK01", [228, 151, 170]], ["Fwee::Lip & Cheek Blurry Pudding Pot PK02", [217, 120, 146]], ["Fwee::Lip & Cheek Blurry Pudding Pot CR02", [225, 121, 106]], ["Fwee::Lip & Cheek Blurry Pudding Pot RS03", [181, 99, 110]], ["Fwee::Lip & Cheek Blurry Pudding Pot RD03", [166, 56, 70]], ["Fwee::3D Voluming Gloss B02", [217, 124, 134]], ["Fwee::3D Voluming Gloss B04", [179, 88, 105]], ["Laka::Fruity Glam Tint 103", [214, 126, 134]], ["Laka::Fruity Glam Tint 108", [200, 104, 91]], ["Laka::Fruity Glam Tint 111", [216, 114, 131]], ["Laka::Fruity Glam Tint 120", [156, 74, 82]], ["Hince::Raw Glow Gel Tint R002", [196, 105, 114]], ["Hince::Raw Glow Gel Tint R003", [214, 124, 108]], ["Hince::Raw Glow Gel Tint R006", [169, 84, 106]], ["Hince::Raw Glow Gel Tint R007", [155, 59, 72]], ["Dasique::Juicy Dewy Tint 02", [228, 140, 124]], ["Dasique::Juicy Dewy Tint 11", [189, 93, 108]], ["Dasique::Souffle Color Pot 04", [204, 109, 120]], ["Dasique::Souffle Color Pot 09", [189, 91, 80]], ["Romand::Glasting Color Gloss 02", [202, 129, 118]], ["Romand::Glasting Color Gloss 04", [185, 100, 122]], ["Romand::Glasting Color Gloss 05", [166, 94, 110]], ["Romand::Glasting Color Gloss 06", [151, 68, 73]], ["Romand::Sheer Tinted Stick 03", [213, 109, 120]], ["3CE::Drop Glow Gel Weekend", [214, 118, 112]], ["3CE::Drop Glow Gel Raw Apple", [190, 61, 72]], ["3CE::Cashmere Hug Lipstick 04", [184, 94, 92]], ["3CE::Cashmere Hug Lipstick 08", [163, 61, 59]], ["Joocyee::Glazed Rouge 514", [197, 100, 107]], ["Joocyee::Glazed Rouge 528", [154, 61, 67]], ["Joocyee::Muddy Rouge M112", [181, 88, 82]], ["Judydoll::Ice Watery Lip Gloss 06", [212, 109, 116]], ["Judydoll::Ice Watery Lip Gloss 09", [166, 66, 76]], ["Into You::Air Cushion Lip Mud C1", [201, 122, 116]], ["Peripera::Ink Mood Glowy Tint 20", [180, 75, 86]]]
FOUNDATION_CATALOG = [["Laneige::Neo Cushion Glow 21C", [244, 224, 208]], ["Laneige::Neo Cushion Glow 17C", [246, 228, 214]], ["Laneige::Neo Cushion Glow 21N", [245, 227, 208]], ["Laneige::Neo Cushion Glow 23N", [232, 209, 188]], ["Laneige::Neo Cushion Matte 21C", [243, 223, 206]], ["Clio::Kill Cover Mesh Glow 02", [245, 226, 210]], ["Clio::Kill Cover Mesh Glow 03", [245, 228, 206]], ["Clio::Kill Cover Mesh Glow 04", [235, 211, 186]], ["Clio::Kill Cover The New Founwear 02", [243, 223, 206]], ["Clio::Kill Cover The New Founwear 03", [242, 225, 203]], ["Clio::Kill Cover High Glow Cushion 02", [247, 229, 214]], ["Romand::Nu Zero Cushion 01", [247, 231, 217]], ["Romand::Nu Zero Cushion 02", [245, 227, 210]], ["Romand::Nu Zero Cushion 03", [244, 222, 200]], ["Romand::Bare Water Cushion 01", [248, 233, 220]], ["Romand::Bare Water Cushion 02", [246, 229, 213]], ["Espoir::Pro Tailor Be Velvet Cushion 21", [244, 223, 206]], ["Espoir::Pro Tailor Be Glow Cushion 21", [246, 228, 212]], ["Jung Saem Mool::Essential Skin Nuder Cushion Fair-Light", [246, 229, 212]], ["Jung Saem Mool::Essential Skin Nuder Cushion Light", [244, 224, 206]], ["TirTir::Mask Fit Red Cushion 21N", [244, 222, 201]], ["TirTir::Mask Fit Red Cushion 17C", [247, 229, 214]], ["Estee Lauder::Double Wear Liquid 1C1", [242, 222, 201]], ["Estee Lauder::Double Wear Liquid 1W1", [244, 224, 196]], ["Estee Lauder::Double Wear Liquid 2C0", [237, 213, 192]], ["NARS::Light Reflecting Liquid Mont Blanc", [244, 224, 210]], ["NARS::Light Reflecting Liquid Yukon", [243, 221, 208]], ["NARS::Light Reflecting Liquid Deauville", [243, 222, 198]], ["YSL::Touche Eclat Glow-Pact B10", [247, 230, 215]], ["YSL::Touche Eclat Glow-Pact BR20", [244, 223, 210]], ["YSL::All Hours Liquid Foundation LC1", [245, 226, 210]], ["Dior::Forever Skin Glow 0N", [248, 233, 220]], ["Dior::Forever Skin Glow 1CR", [244, 223, 210]], ["Armani::Luminous Silk 3.75", [245, 224, 208]], ["Shiseido::Synchro Skin Radiant 120", [246, 228, 213]], ["Shu Uemura::Unlimited Breathable Glow 774", [245, 226, 204]], ["Maybelline::Fit Me Matte 110", [247, 229, 212]], ["Maybelline::Fit Me Matte 112", [244, 222, 201]], ["Maybelline::Super Stay Lumi Matte 110", [246, 227, 210]], ["Lemonade::Supernatural Cushion A01", [245, 226, 211]], ["Lemonade::Supernatural Cushion A02", [238, 213, 190]], ["Lemonade::Supernatural Cushion A03", [225, 193, 166]], ["M.O.I Cosmetics::Baby Skin Cushion 10", [246, 228, 212]], ["M.O.I Cosmetics::Baby Skin Cushion 20", [238, 214, 191]], ["L'Oreal::Infallible Fresh Wear Cushion 120", [243, 223, 207]], ["TirTir::Mask Fit Red Cushion 21C", [245, 225, 210]], ["TirTir::Mask Fit Red Cushion 23N", [232, 207, 182]], ["TirTir::Mask Fit All-Cover Pink Cushion 21N", [243, 222, 200]], ["Hince::Second Skin Mesh Matte Cushion 17", [247, 230, 216]], ["Hince::Second Skin Mesh Matte Cushion 21", [244, 224, 205]], ["Lemonade::Supermatte Cushion A01", [244, 225, 208]], ["Lemonade::Supermatte Cushion A02", [236, 210, 184]], ["Clio::Kill Cover Mesh Blur Cushion 21N", [243, 224, 204]], ["Maybelline::Fit Me Matte 125", [247, 196, 154]], ["Maybelline::Fit Me Matte 128", [235, 192, 153]], ["Maybelline::Fit Me Matte 130", [234, 179, 146]], ["Maybelline::Fit Me Matte 220", [234, 197, 160]], ["Maybelline::Fit Me Matte 228", [224, 176, 135]], ["Maybelline::Fit Me Matte 124", [250, 204, 165]], ["Maybelline::Fit Me Matte 230", [232, 174, 138]], ["Maybelline::Fit Me Matte 238", [219, 174, 144]], ["Maybelline::Fit Me Matte 310", [225, 172, 135]], ["Maybelline::Fit Me Matte 322", [222, 159, 117]], ["Maybelline::Fit Me Matte 330", [204, 140, 101]], ["Maybelline::Fit Me Matte 355", [174, 103, 66]], ["Maybelline::Fit Me Matte 222", [229, 179, 150]], ["Maybelline::Fit Me Matte 360", [158, 96, 51]], ["Maybelline::Fit Me Matte 338", [198, 132, 98]], ["Maybelline::Fit Me Matte 242", [225, 165, 141]], ["Maybelline::Fit Me Matte 335", [202, 139, 95]], ["Maybelline::Fit Me Matte 245", [194, 150, 121]], ["Maybelline::Fit Me Matte 332", [201, 146, 99]], ["Maybelline::Fit Me Matte 340", [200, 131, 80]], ["Maybelline::Fit Me Matte 312", [216, 152, 120]], ["Maybelline::Fit Me Matte 320", [221, 164, 130]], ["Maybelline::Fit Me Matte 334", [204, 133, 85]], ["Maybelline::Fit Me Matte 356", [170, 102, 61]], ["Maybelline::Fit Me Matte 358", [169, 114, 90]], ["Maybelline::Fit Me Matte 362", [144, 101, 62]], ["Maybelline::Fit Me Matte 365", [153, 88, 64]], ["Maybelline::Fit Me Matte 368", [146, 87, 48]], ["Maybelline::Fit Me Matte 370", [139, 85, 63]], ["Maybelline::Fit Me Matte 375", [118, 80, 60]], ["Maybelline::Fit Me Matte 380", [91, 61, 51]], ["Estee Lauder::Double Wear Liquid 1N0", [230, 186, 151]], ["Estee Lauder::Double Wear Liquid 1W0", [239, 201, 154]], ["Estee Lauder::Double Wear Liquid 1N1", [222, 192, 148]], ["Estee Lauder::Double Wear Liquid 1N2", [194, 159, 130]], ["Estee Lauder::Double Wear Liquid 2W0", [215, 164, 107]], ["Estee Lauder::Double Wear Liquid 2C1", [209, 168, 116]], ["Estee Lauder::Double Wear Liquid 2W1", [214, 171, 115]], ["Estee Lauder::Double Wear Liquid 2N2", [208, 162, 110]], ["Estee Lauder::Double Wear Liquid 2W2", [200, 162, 100]], ["Estee Lauder::Double Wear Liquid 2C3", [192, 160, 117]], ["Estee Lauder::Double Wear Liquid 2C4", [195, 149, 113]], ["Estee Lauder::Double Wear Liquid 3C1", [176, 142, 99]], ["Estee Lauder::Double Wear Liquid 3N1", [178, 139, 84]], ["Estee Lauder::Double Wear Liquid 3W1", [201, 162, 103]], ["Estee Lauder::Double Wear Liquid 3W1.5", [196, 144, 89]], ["Estee Lauder::Double Wear Liquid 3C2", [182, 146, 98]], ["Estee Lauder::Double Wear Liquid 3N2", [189, 159, 122]], ["Estee Lauder::Double Wear Liquid 3W2", [193, 155, 85]], ["Estee Lauder::Double Wear Liquid 3C3", [190, 134, 74]], ["Estee Lauder::Double Wear Liquid 4C1", [213, 162, 135]], ["Estee Lauder::Double Wear Liquid 4N1", [161, 124, 71]], ["Estee Lauder::Double Wear Liquid 4W1", [195, 150, 91]], ["Estee Lauder::Double Wear Liquid 4C2", [172, 111, 56]], ["Estee Lauder::Double Wear Liquid 4N2", [177, 138, 73]], ["Estee Lauder::Double Wear Liquid 4W2", [182, 143, 76]], ["Estee Lauder::Double Wear Liquid 4C3", [183, 138, 81]], ["Estee Lauder::Double Wear Liquid 4N3", [198, 144, 81]], ["Estee Lauder::Double Wear Liquid 4W3", [170, 125, 73]], ["Estee Lauder::Double Wear Liquid 4W4", [204, 148, 73]], ["Estee Lauder::Double Wear Liquid 5C1", [148, 103, 55]], ["Estee Lauder::Double Wear Liquid 5N1", [150, 105, 54]], ["Estee Lauder::Double Wear Liquid 5W1", [185, 140, 75]], ["Estee Lauder::Double Wear Liquid 5N1.5", [167, 104, 52]], ["Estee Lauder::Double Wear Liquid 5W1.5", [186, 127, 69]], ["Estee Lauder::Double Wear Liquid 5C2", [199, 136, 72]], ["Estee Lauder::Double Wear Liquid 5N2", [137, 99, 46]], ["Estee Lauder::Double Wear Liquid 5W2", [176, 129, 70]], ["Estee Lauder::Double Wear Liquid 6C1", [145, 104, 55]], ["Estee Lauder::Double Wear Liquid 6N1", [145, 94, 57]], ["Estee Lauder::Double Wear Liquid 6W1", [142, 102, 58]], ["Estee Lauder::Double Wear Liquid 6C2", [135, 82, 46]], ["Estee Lauder::Double Wear Liquid 6N2", [138, 94, 44]], ["Estee Lauder::Double Wear Liquid 6W2", [145, 92, 49]], ["Estee Lauder::Double Wear Liquid 7C1", [121, 72, 41]], ["Estee Lauder::Double Wear Liquid 7N1", [116, 76, 48]], ["Estee Lauder::Double Wear Liquid 7W1", [127, 85, 51]], ["Estee Lauder::Double Wear Liquid 7C2", [130, 79, 31]], ["Estee Lauder::Double Wear Liquid 8C1", [108, 66, 46]], ["Estee Lauder::Double Wear Liquid 8N1", [98, 60, 38]], ["NARS::Natural Radiant Longwear Mont Blanc", [240, 197, 162]], ["NARS::Natural Radiant Longwear Gobi", [243, 205, 166]], ["NARS::Natural Radiant Longwear Salzburg", [252, 203, 154]], ["NARS::Natural Radiant Longwear Deauville", [243, 192, 152]], ["NARS::Natural Radiant Longwear Vienna", [234, 194, 159]], ["NARS::Natural Radiant Longwear Fiji", [233, 191, 147]], ["NARS::Natural Radiant Longwear Punjab", [231, 186, 147]], ["NARS::Natural Radiant Longwear Patagonia", [229, 183, 148]], ["NARS::Natural Radiant Longwear Vallauris", [226, 175, 140]], ["NARS::Natural Radiant Longwear Santa Fe", [230, 185, 140]], ["NARS::Natural Radiant Longwear Sahel", [234, 183, 137]], ["NARS::Natural Radiant Longwear Stromboli", [226, 180, 127]], ["NARS::Natural Radiant Longwear Vanuatu", [228, 174, 124]], ["NARS::Natural Radiant Longwear Barcelona", [222, 177, 132]], ["NARS::Natural Radiant Longwear Valencia", [230, 169, 113]], ["NARS::Natural Radiant Longwear Aruba", [221, 173, 125]], ["NARS::Natural Radiant Longwear Syracuse", [213, 166, 114]], ["NARS::Natural Radiant Longwear Tahoe", [214, 157, 102]], ["NARS::Natural Radiant Longwear Moorea", [203, 151, 94]], ["NARS::Natural Radiant Longwear Huahine", [210, 152, 107]], ["NARS::Natural Radiant Longwear Cadiz", [213, 153, 104]], ["NARS::Natural Radiant Longwear Caracas", [196, 138, 85]], ["NARS::Natural Radiant Longwear Belem", [200, 130, 84]], ["NARS::Natural Radiant Longwear Macao", [184, 120, 58]], ["NARS::Natural Radiant Longwear Marquises", [182, 117, 53]], ["NARS::Natural Radiant Longwear Manaus", [159, 101, 56]], ["NARS::Natural Radiant Longwear New Caledonia", [169, 107, 49]], ["NARS::Natural Radiant Longwear Zambie", [121, 78, 47]], ["NARS::Natural Radiant Longwear Mali", [118, 68, 40]], ["Shiseido::Synchro Skin Self-Refreshing 360", [235, 193, 159]], ["Shiseido::Synchro Skin Self-Refreshing 410", [230, 174, 137]], ["Shiseido::Synchro Skin Self-Refreshing 420", [197, 155, 116]], ["Shiseido::Synchro Skin Self-Refreshing 430", [207, 148, 120]], ["Shiseido::Synchro Skin Self-Refreshing 440", [175, 130, 89]], ["Shiseido::Synchro Skin Self-Refreshing 450", [194, 140, 116]], ["Shiseido::Synchro Skin Self-Refreshing 460", [225, 171, 136]], ["Shiseido::Synchro Skin Self-Refreshing 510", [174, 130, 98]], ["Shiseido::Synchro Skin Self-Refreshing 520", [173, 116, 89]], ["Shiseido::Synchro Skin Self-Refreshing 530", [160, 117, 97]], ["Shiseido::Synchro Skin Self-Refreshing 540", [143, 91, 82]], ["Shiseido::Synchro Skin Self-Refreshing 550", [152, 94, 79]], ["Shiseido::Synchro Skin Self-Refreshing 560", [129, 93, 80]], ["L'Oreal::Infallible Fresh Wear Liquid Linen", [230, 193, 152]], ["L'Oreal::Infallible Fresh Wear Liquid Ivory Buff", [232, 194, 159]], ["L'Oreal::Infallible Fresh Wear Liquid Rose Vanilla", [231, 190, 159]], ["L'Oreal::Infallible Fresh Wear Liquid Vanilla", [223, 180, 138]], ["L'Oreal::Infallible Fresh Wear Liquid Natural Rose", [227, 182, 141]], ["L'Oreal::Infallible Fresh Wear Liquid Rose Beige", [227, 184, 148]], ["L'Oreal::Infallible Fresh Wear Liquid Natural Buff", [226, 175, 129]], ["L'Oreal::Infallible Fresh Wear Liquid Golden Beige", [223, 179, 142]], ["L'Oreal::Infallible Fresh Wear Liquid Sand", [220, 172, 132]], ["L'Oreal::Infallible Fresh Wear Liquid Radiant Honey", [213, 166, 126]], ["L'Oreal::Infallible Fresh Wear Liquid Sun Beige", [217, 164, 110]], ["L'Oreal::Infallible Fresh Wear Liquid Radiant Sand", [219, 164, 114]], ["L'Oreal::Infallible Fresh Wear Liquid Cool Sand", [235, 179, 130]], ["L'Oreal::Infallible Fresh Wear Liquid Radiant Sun", [214, 168, 120]], ["L'Oreal::Infallible Fresh Wear Liquid Golden Sun", [215, 159, 106]], ["L'Oreal::Infallible Fresh Wear Liquid Toasted Almond", [221, 166, 106]], ["L'Oreal::Infallible Fresh Wear Liquid Warm Almond", [206, 149, 96]], ["L'Oreal::Infallible Fresh Wear Liquid Caramel", [214, 151, 93]], ["L'Oreal::Infallible Fresh Wear Liquid Golden Amber", [210, 152, 107]], ["L'Oreal::Infallible Fresh Wear Liquid Amber", [201, 145, 102]], ["L'Oreal::Infallible Fresh Wear Liquid Honey Bisque", [214, 154, 92]], ["L'Oreal::Infallible Fresh Wear Liquid Toffee", [198, 137, 91]], ["L'Oreal::Infallible Fresh Wear Liquid Hazelnut", [193, 128, 77]], ["L'Oreal::Infallible Fresh Wear Liquid Maple", [175, 112, 65]], ["L'Oreal::Infallible Fresh Wear Liquid Copper", [166, 100, 57]], ["L'Oreal::Infallible Fresh Wear Liquid Sienna", [151, 85, 52]], ["L'Oreal::Infallible Fresh Wear Liquid Deep Golden", [156, 86, 47]], ["L'Oreal::Infallible Fresh Wear Liquid Deep Amber", [137, 77, 52]], ["L'Oreal::Infallible Fresh Wear Liquid Espresso", [124, 78, 52]], ["L'Oreal::Infallible Fresh Wear Liquid Mahogany", [108, 71, 58]], ["L'Oreal::Infallible Fresh Wear Liquid Ebony", [81, 61, 55]]]

D65_WHITEPOINT = np.array([0.95047, 1.0, 1.08883], dtype=np.float32)
BRADFORD_MATRIX = np.array([[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]], dtype=np.float32)
BRADFORD_INV_MATRIX = np.array([[0.9869929, -0.1470543, 0.1599627], [0.4323053, 0.5183603, 0.0492912], [-0.0085287, 0.0400428, 0.9684867]], dtype=np.float32)
SRGB_TO_XYZ_MATRIX = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]], dtype=np.float32)
XYZ_TO_SRGB_MATRIX = np.array([[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560], [0.0556434, -0.2040259, 1.0572252]], dtype=np.float32)

FACE_OVAL_IDX = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
OUTER_LIP_IDX = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LEFT_EYE_IDX = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
RIGHT_EYE_IDX = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]


def srgb_to_linear_np(srgb: np.ndarray) -> np.ndarray:
    c = np.clip(srgb.astype(np.float32), 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def linear_rgb_to_lab_np(rgb_lin: np.ndarray) -> np.ndarray:
    xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, np.clip(rgb_lin, 0.0, 2.0))
    scaled = xyz / D65_WHITEPOINT
    delta = 6.0 / 29.0
    f = np.where(scaled > delta**3, np.cbrt(np.maximum(scaled, 1e-12)), scaled / (3.0 * delta**2) + 4.0 / 29.0)
    return np.stack([116.0 * f[..., 1] - 16.0, 500.0 * (f[..., 0] - f[..., 1]), 200.0 * (f[..., 1] - f[..., 2])], axis=-1).astype(np.float32)


def ciede2000_np(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]
    C1, C2 = np.sqrt(a1**2 + b1**2 + 1e-12), np.sqrt(a2**2 + b2**2 + 1e-12)
    C_bar = 0.5 * (C1 + C2)
    G = 0.5 * (1.0 - np.sqrt((C_bar**7) / (C_bar**7 + 25.0**7)))
    a1p, a2p = (1.0 + G) * a1, (1.0 + G) * a2
    C1p, C2p = np.sqrt(a1p**2 + b1**2 + 1e-12), np.sqrt(a2p**2 + b2**2 + 1e-12)
    h1p, h2p = np.degrees(np.arctan2(b1, a1p)) % 360.0, np.degrees(np.arctan2(b2, a2p)) % 360.0
    dLp, dCp = L2 - L1, C2p - C1p
    dhp_raw = h2p - h1p
    dhp = np.where(C1p * C2p < 1e-8, 0.0, np.where(np.abs(dhp_raw) <= 180.0, dhp_raw, np.where(dhp_raw > 180.0, dhp_raw - 360.0, dhp_raw + 360.0)))
    dHp = 2.0 * np.sqrt(np.maximum(C1p * C2p, 0.0)) * np.sin(np.radians(dhp / 2.0))
    L_bar_p, C_bar_p = 0.5 * (L1 + L2), 0.5 * (C1p + C2p)
    h_sum = h1p + h2p
    h_bar_p = np.where(C1p * C2p < 1e-8, h_sum, np.where(np.abs(h1p - h2p) <= 180.0, 0.5 * h_sum, np.where(h_sum < 360.0, 0.5 * (h_sum + 360.0), 0.5 * (h_sum - 360.0))))
    T = 1.0 - 0.17 * np.cos(np.radians(h_bar_p - 30.0)) + 0.24 * np.cos(np.radians(2.0 * h_bar_p)) + 0.32 * np.cos(np.radians(3.0 * h_bar_p + 6.0)) - 0.20 * np.cos(np.radians(4.0 * h_bar_p - 63.0))
    d_theta = 30.0 * np.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    RC = 2.0 * np.sqrt((C_bar_p**7) / (C_bar_p**7 + 25.0**7))
    L_term = (L_bar_p - 50.0) ** 2
    SL, SC, SH = 1.0 + (0.015 * L_term) / np.sqrt(20.0 + L_term), 1.0 + 0.045 * C_bar_p, 1.0 + 0.015 * C_bar_p * T
    RT = -np.sin(np.radians(2.0 * d_theta)) * RC
    return np.sqrt(np.maximum((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH), 0.0))


def apply_bradford_wb_np(rgb_lin: np.ndarray, src_illum_rgb: np.ndarray) -> np.ndarray:
    src_xyz = np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, src_illum_rgb)
    src_lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, src_xyz)
    scale = (BRADFORD_MATRIX @ D65_WHITEPOINT) / np.maximum(src_lms, 1e-5)
    lms = np.einsum("ij,...j->...i", BRADFORD_MATRIX, np.einsum("ij,...j->...i", SRGB_TO_XYZ_MATRIX, rgb_lin))
    xyz_adapted = np.einsum("ij,...j->...i", BRADFORD_INV_MATRIX, lms * scale)
    return np.clip(np.einsum("ij,...j->...i", XYZ_TO_SRGB_MATRIX, xyz_adapted), 0.0, 1.5).astype(np.float32)


def planckian_xy_np(cct: float) -> Tuple[float, float]:
    t = float(np.clip(cct, 2200.0, 10000.0))
    def _p(k):
        x = (-0.2661239e9 / k**3 - 0.2343589e6 / k**2 + 0.8776956e3 / k + 0.17991) if k <= 4000 else (-3.0258469e9 / k**3 + 2.1070379e6 / k**2 + 0.2226347e3 / k + 0.24039)
        y = (-0.9549476 * x**3 - 1.37418593 * x**2 + 2.09137015 * x - 0.16748867) if k <= 4000 else (3.081758 * x**3 - 5.8733867 * x**2 + 3.75112997 * x - 0.37001483)
        return x, y
    def _d(k):
        x = (-4.607e9 / k**3 + 2.9678e6 / k**2 + 0.09911e3 / k + 0.244063) if k <= 7000 else (-2.0064e9 / k**3 + 1.9018e6 / k**2 + 0.24748e3 / k + 0.23704)
        return x, -3.0 * x**2 + 2.87 * x - 0.275
    if t <= 4000: return _p(t)
    if t >= 5000: return _d(t)
    a = (t - 4000.0) / 1000.0
    xp, yp = _p(t); xd, yd = _d(t)
    return (1 - a) * xp + a * xd, (1 - a) * yp + a * yd


def illuminant_linear_rgb_np(cct: float) -> np.ndarray:
    x, y = planckian_xy_np(cct)
    xyz = np.array([x / y, 1.0, (1.0 - x - y) / y], dtype=np.float32)
    rgb = np.maximum(XYZ_TO_SRGB_MATRIX @ xyz, 1e-4)
    return (rgb / max(float(0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.0721750 * rgb[2]), 1e-8)).astype(np.float32)


def grey_edge_planckian_wb_np(obs_srgb: np.ndarray, face_mask: np.ndarray, p: float = 3.5) -> np.ndarray:
    lin = srgb_to_linear_np(obs_srgb)
    gx = np.abs(np.diff(lin, axis=1, prepend=lin[:, :1, :]))
    gy = np.abs(np.diff(lin, axis=0, prepend=lin[:1, :, :]))
    grad = np.sqrt(gx**2 + gy**2 + 1e-10)
    nonskin = (face_mask < 0.5) & (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 50:
        nonskin = (lin.max(axis=-1) < 0.95) & (lin.min(axis=-1) > 0.03)
    if nonskin.sum() < 10:
        return lin
    raw_ill = np.power(np.mean(np.power(grad[nonskin], p), axis=0) + 1e-12, 1.0 / p)
    luma = 0.2126729 * raw_ill[0] + 0.7151522 * raw_ill[1] + 0.0721750 * raw_ill[2]
    raw_unit = raw_ill / max(float(luma), 1e-8)
    raw_unit /= np.linalg.norm(raw_unit) + 1e-12
    best_dot, best_ill = -1e9, np.ones(3, dtype=np.float32)
    for mired in np.linspace(1e6 / 9000.0, 1e6 / 2500.0, 131):
        cand = illuminant_linear_rgb_np(float(1e6 / mired))
        dot = float(np.dot(cand / (np.linalg.norm(cand) + 1e-12), raw_unit))
        if dot > best_dot:
            best_dot, best_ill = dot, cand
    return apply_bradford_wb_np(lin, best_ill)


def compute_masked_mean_lab(rgb_lin: np.ndarray, mask: np.ndarray) -> np.ndarray:
    m = mask > 0.5
    pix = rgb_lin[m] if m.sum() >= 5 else rgb_lin.reshape(-1, 3)
    valid = (pix.max(axis=-1) < 0.96) & (pix.min(axis=-1) > 0.03)
    if valid.sum() >= 10:
        pix = pix[valid]
    return linear_rgb_to_lab_np(np.median(pix, axis=0))


def _polygon_mask(pts_xy: np.ndarray, h: int, w: int) -> np.ndarray:
    img = Image.new("L", (w, h), 0)
    ImageDraw.Draw(img).polygon([(float(x), float(y)) for x, y in pts_xy], fill=255)
    return (np.asarray(img, dtype=np.float32) > 127.0).astype(np.float32)


class SpatialPhysModel(nn.Module):
    def __init__(self, use_normals: bool, spatial_physics: bool, use_gamma: bool) -> None:
        super().__init__()
        self.use_normals = use_normals
        self.spatial_physics = spatial_physics
        self.use_gamma = use_gamma
        features = mobilenet_v3_small(weights=None).features
        if use_normals:
            old = features[0][0]
            features[0][0] = nn.Conv2d(6, old.out_channels, old.kernel_size, old.stride, old.padding, bias=old.bias is not None)
        self.encoder = features
        if spatial_physics:
            self.spatial_head = nn.Sequential(
                nn.Conv2d(576, 128, 3, padding=1), nn.GroupNorm(8, 128), nn.SiLU(inplace=True),
                nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False),
                nn.Conv2d(128, 64, 3, padding=1), nn.GroupNorm(8, 64), nn.SiLU(inplace=True),
                nn.Conv2d(64, 3, 1),
            )
        else:
            self.global_ill_head = nn.Sequential(nn.Linear(576, 128), nn.SiLU(inplace=True), nn.Linear(128, 3))
        if use_gamma:
            self.gamma_head = nn.Sequential(nn.Linear(576, 64), nn.SiLU(inplace=True), nn.Linear(64, 1))

    @torch.no_grad()
    def correct_lin_np(self, img_srgb: np.ndarray, normals: np.ndarray) -> np.ndarray:
        x_rgb = torch.from_numpy(img_srgb.transpose(2, 0, 1))[None]
        mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1)
        xn = (x_rgb - mean) / std
        if self.use_normals:
            xn = torch.cat([xn, torch.from_numpy(normals.transpose(2, 0, 1))[None]], dim=1)
        feat = self.encoder(xn)
        pooled = feat.mean(dim=(2, 3))
        if self.spatial_physics:
            ig = F.interpolate(0.65 * torch.tanh(self.spatial_head(feat)), size=img_srgb.shape[:2], mode="bilinear", align_corners=False)[0].numpy().transpose(1, 2, 0)
        else:
            vec = (0.65 * torch.tanh(self.global_ill_head(pooled))[0]).numpy()
            ig = np.broadcast_to(vec[None, None, :], img_srgb.shape).copy()
        lin = srgb_to_linear_np(img_srgb)
        if self.use_gamma:
            dg = float(0.30 * torch.tanh(self.gamma_head(pooled)).item())
            lin = np.power(np.clip(lin, 1e-5, 1.0), np.clip(1.0 + dg, 0.65, 1.35))
        ill = np.exp(np.clip(ig, -0.75, 0.75))
        luma = 0.2126729 * ill[..., 0] + 0.7151522 * ill[..., 1] + 0.0721750 * ill[..., 2]
        ill = ill / np.maximum(luma[..., None], 1e-5)
        return apply_bradford_wb_np(lin, ill)


def compute_icc_1d(groups: List[np.ndarray]) -> float:
    k_vals = [len(g) for g in groups]
    n_groups = len(groups)
    grand_mean = np.mean(np.concatenate(groups))
    ss_between = sum(len(g) * (np.mean(g) - grand_mean) ** 2 for g in groups)
    ss_within = sum(np.sum((g - np.mean(g)) ** 2) for g in groups)
    ms_between = ss_between / max(n_groups - 1, 1)
    ms_within = ss_within / max(sum(k_vals) - n_groups, 1)
    k0 = (sum(k_vals) - sum(k**2 for k in k_vals) / sum(k_vals)) / max(n_groups - 1, 1)
    denom = ms_between + (k0 - 1.0) * ms_within
    return float((ms_between - ms_within) / max(denom, 1e-8))


def main() -> None:
    t0 = time.time()
    input_root = Path("/kaggle/input")

    ckpt_files = {p.name: p for p in input_root.rglob("*.pt")}
    mp_files = list(input_root.rglob("face_landmarker.task"))
    print("Found checkpoints:", list(ckpt_files.keys()), flush=True)
    assert mp_files, "face_landmarker.task not found in /kaggle/input"

    id_dirs: Dict[str, List[Path]] = {}
    for p in sorted(input_root.rglob("*.jpg")):
        if "lfw" in str(p).lower():
            id_dirs.setdefault(p.parent.name, []).append(p)
    eligible = [(k, v[:5]) for k, v in sorted(id_dirs.items()) if len(v) >= 4]
    rng = np.random.default_rng(42)
    if len(eligible) > 160:
        idx = rng.choice(len(eligible), size=160, replace=False)
        eligible = [eligible[i] for i in sorted(idx)]
    print(f"Selected {len(eligible)} real LFW identities ({sum(len(v) for _, v in eligible)} real photos)", flush=True)

    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision

    landmarker = mp_vision.FaceLandmarker.create_from_options(
        mp_vision.FaceLandmarkerOptions(base_options=mp_python.BaseOptions(model_asset_path=str(mp_files[0])), num_faces=1)
    )

    id_photos: Dict[str, List[Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]] = {}
    for person, paths in eligible:
        items = []
        for p in paths:
            arr = np.asarray(Image.open(p).convert("RGB").resize((224, 224), Image.BICUBIC), dtype=np.uint8)
            res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(arr)))
            if not res.face_landmarks:
                continue
            pts = np.array([[lm.x * 224, lm.y * 224, lm.z * 224] for lm in res.face_landmarks[0]], dtype=np.float32)
            fm = _polygon_mask(pts[FACE_OVAL_IDX, :2], 224, 224)
            lm_m = _polygon_mask(pts[OUTER_LIP_IDX, :2], 224, 224)
            el = _polygon_mask(pts[LEFT_EYE_IDX, :2], 224, 224)
            er = _polygon_mask(pts[RIGHT_EYE_IDX, :2], 224, 224)
            sm = np.clip(fm - lm_m - el - er, 0.0, 1.0)
            if sm.sum() < 200 or lm_m.sum() < 15:
                continue
            xs, ys = pts[FACE_OVAL_IDX, 0], pts[FACE_OVAL_IDX, 1]
            cx, cy = float(np.mean(xs)), float(np.mean(ys))
            rx, ry = max(float(np.max(xs) - np.min(xs)) * 0.52, 8.0), max(float(np.max(ys) - np.min(ys)) * 0.52, 8.0)
            yaw = float(np.clip((pts[454, 2] - pts[234, 2]) / (2.0 * rx), -0.45, 0.45))
            pitch = float(np.clip((pts[152, 2] - pts[10, 2]) / (2.0 * ry), -0.35, 0.35))
            yy, xx = np.mgrid[0:224, 0:224].astype(np.float32)
            nx, ny = np.clip((xx - cx) / rx + yaw, -1.0, 1.0), np.clip((yy - cy) / ry + pitch, -1.0, 1.0)
            nz = np.sqrt(1.0 - np.clip(nx**2 + ny**2, 0.0, 0.96))
            nrm = np.stack([nx, ny, nz], axis=-1)
            nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True) + 1e-6
            nrm = np.where(fm[..., None] > 0.5, nrm, np.array([0.0, 0.0, 1.0], dtype=np.float32))
            items.append((arr.astype(np.float32) / 255.0, nrm, sm, lm_m))
        if len(items) >= 3:
            id_photos[person] = items
    print(f"Valid real LFW identities (>=3 detected photos): {len(id_photos)} ({sum(len(v) for v in id_photos.values())} photos) in {time.time()-t0:.1f}s", flush=True)

    fnd_keys = [k for k, _ in FOUNDATION_CATALOG]
    fnd_labs = np.stack([linear_rgb_to_lab_np(srgb_to_linear_np(np.array(rgb, dtype=np.float32) / 255.0)) for _, rgb in FOUNDATION_CATALOG])
    lip_keys = [k for k, _ in LIPSTICK_CATALOG]
    lip_labs = np.stack([linear_rgb_to_lab_np(srgb_to_linear_np(np.array(rgb, dtype=np.float32) / 255.0)) for _, rgb in LIPSTICK_CATALOG])

    def top3_set(target_lab: np.ndarray, keys: List[str], cat_labs: np.ndarray) -> set:
        dists = ciede2000_np(cat_labs, target_lab[None, :])
        idx = np.argsort(dists)[:3]
        return {keys[int(i)] for i in idx}

    neural_specs = [
        ("v4_pure_global", "v4_pure_global.pt", True, False, False),
        ("v4_pure_nogeo", "v4_pure_nogeo.pt", False, True, False),
        ("v4_pure_geophys", "v4_pure_geophys.pt", True, True, False),
        ("v2_geophys_with_gamma", "v2_geophys_with_gamma.pt", True, True, True),
    ]
    loaded_models: Dict[str, SpatialPhysModel] = {}
    for name, fname, use_n, sp, ug in neural_specs:
        if fname in ckpt_files:
            m = SpatialPhysModel(use_n, sp, ug)
            m.load_state_dict(torch.load(str(ckpt_files[fname]), map_location="cpu", weights_only=True))
            m.eval()
            loaded_models[name] = m

    # Clone official Deep White Balance (Afifi et al., CVPR 2020) for real SoTA comparison
    dwb_dir = Path("/kaggle/working/Deep_White_Balance")
    if not dwb_dir.exists():
        print("Cloning mahmoudnafifi/Deep_White_Balance (CVPR 2020)...", flush=True)
        subprocess.check_call(["git", "clone", "--depth", "1", "https://github.com/mahmoudnafifi/Deep_White_Balance.git", str(dwb_dir)])
    dwb_py = dwb_dir / "PyTorch"
    if str(dwb_py) not in sys.path:
        sys.path.insert(0, str(dwb_py))
    from arch import deep_wb_single_task
    from utilities.deepWB import deep_wb

    net_awb = deep_wb_single_task.deepWBnet()
    net_awb.load_state_dict(torch.load(str(dwb_py / "models" / "net_awb.pth"), map_location="cpu", weights_only=False))
    net_awb.eval()
    dwb_params = sum(p.numel() for p in net_awb.parameters())
    print(f"Loaded official Deep WB (CVPR 2020) net_awb.pth ({dwb_params:,} params)", flush=True)

    methods = ["baseline_no_wb", "baseline_grey_edge_planckian", "sota_deep_wb_cvpr2020"] + list(loaded_models.keys())
    per_id_de00: Dict[str, List[float]] = {m: [] for m in methods}
    per_id_chroma: Dict[str, List[float]] = {m: [] for m in methods}
    summary: Dict[str, Dict[str, float]] = {}

    for m_name in methods:
        skin_groups_L, skin_groups_a, skin_groups_b = [], [], []
        lip_pair_de00, fnd_jacc, lip_jacc = [], [], []
        fnd_counter, lip_counter = Counter(), Counter()

        for person, items in id_photos.items():
            s_labs, l_labs, f_sets, l_sets = [], [], [], []
            for img_srgb, nrm, sm, lm_m in items:
                if m_name == "baseline_no_wb":
                    lin = srgb_to_linear_np(img_srgb)
                elif m_name == "baseline_grey_edge_planckian":
                    lin = grey_edge_planckian_wb_np(img_srgb, np.clip(sm + lm_m, 0.0, 1.0))
                elif m_name == "sota_deep_wb_cvpr2020":
                    pil_in = Image.fromarray(np.round(np.clip(img_srgb, 0.0, 1.0) * 255.0).astype(np.uint8), mode="RGB")
                    out_awb = deep_wb(pil_in, task="awb", net_awb=net_awb, device="cpu", s=256)
                    lin = srgb_to_linear_np(np.clip(out_awb.astype(np.float32), 0.0, 1.0))
                else:
                    lin = loaded_models[m_name].correct_lin_np(img_srgb, nrm)
                sl = compute_masked_mean_lab(lin, sm)
                ll = compute_masked_mean_lab(lin, lm_m)
                s_labs.append(sl); l_labs.append(ll)
                fs = top3_set(sl, fnd_keys, fnd_labs)
                ls = top3_set(ll, lip_keys, lip_labs)
                f_sets.append(fs); l_sets.append(ls)
                fnd_counter.update(fs); lip_counter.update(ls)

            arr_s = np.stack(s_labs)
            skin_groups_L.append(arr_s[:, 0]); skin_groups_a.append(arr_s[:, 1]); skin_groups_b.append(arr_s[:, 2])

            p_de, p_ch, p_ld, p_fj, p_lj = [], [], [], [], []
            for i in range(len(items)):
                for j in range(i + 1, len(items)):
                    p_de.append(float(ciede2000_np(s_labs[i], s_labs[j])))
                    p_ch.append(float(math.hypot(s_labs[i][1] - s_labs[j][1], s_labs[i][2] - s_labs[j][2])))
                    p_ld.append(float(ciede2000_np(l_labs[i], l_labs[j])))
                    p_fj.append(len(f_sets[i] & f_sets[j]) / max(len(f_sets[i] | f_sets[j]), 1))
                    p_lj.append(len(l_sets[i] & l_sets[j]) / max(len(l_sets[i] | l_sets[j]), 1))
            per_id_de00[m_name].append(float(np.mean(p_de)))
            per_id_chroma[m_name].append(float(np.mean(p_ch)))
            lip_pair_de00.append(float(np.mean(p_ld)))
            fnd_jacc.append(float(np.mean(p_fj)))
            lip_jacc.append(float(np.mean(p_lj)))

        icc_L = compute_icc_1d(skin_groups_L)
        icc_a = compute_icc_1d(skin_groups_a)
        icc_b = compute_icc_1d(skin_groups_b)
        tot_f = sum(fnd_counter.values())
        fnd_ent = float(-sum((c / tot_f) * math.log2(c / tot_f) for c in fnd_counter.values()))
        tot_l = sum(lip_counter.values())
        lip_ent = float(-sum((c / tot_l) * math.log2(c / tot_l) for c in lip_counter.values()))

        summary[m_name] = {
            "n_identities": len(id_photos),
            "within_id_skin_de00": float(np.mean(per_id_de00[m_name])),
            "within_id_chroma_ab": float(np.mean(per_id_chroma[m_name])),
            "within_id_lip_de00": float(np.mean(lip_pair_de00)),
            "icc_L": icc_L,
            "icc_a": icc_a,
            "icc_b": icc_b,
            "icc_chroma_mean": 0.5 * (icc_a + icc_b),
            "foundation_top3_jaccard": float(np.mean(fnd_jacc)),
            "foundation_entropy_bits": fnd_ent,
            "lipstick_top3_jaccard": float(np.mean(lip_jacc)),
            "lipstick_entropy_bits": lip_ent,
        }

    for m_name in methods:
        if m_name != "baseline_no_wb":
            summary[m_name]["wilcoxon_p_chroma_vs_nowb"] = float(wilcoxon(per_id_chroma[m_name], per_id_chroma["baseline_no_wb"]).pvalue)
        if m_name != "baseline_grey_edge_planckian":
            summary[m_name]["wilcoxon_p_chroma_vs_ge"] = float(wilcoxon(per_id_chroma[m_name], per_id_chroma["baseline_grey_edge_planckian"]).pvalue)

    print("\n" + "=" * 116)
    print(f"{'Model':<26} | {'Skin dE':>7} | {'Chroma':>6} | {'Lip dE':>6} | {'ICC_L':>5} | {'ICC_ab':>6} | {'FndJac':>6} | {'FndEnt':>6} | {'LipJac':>6} | {'p(vsGE)':>8}")
    print("-" * 116)
    for name, m in summary.items():
        p_ge = m.get("wilcoxon_p_chroma_vs_ge", 1.0)
        print(
            f"{name:<26} | {m['within_id_skin_de00']:>7.2f} | {m['within_id_chroma_ab']:>6.2f} | {m['within_id_lip_de00']:>6.2f} | "
            f"{m['icc_L']:>5.3f} | {m['icc_chroma_mean']:>6.3f} | {m['foundation_top3_jaccard']:>6.3f} | "
            f"{m['foundation_entropy_bits']:>6.2f} | {m['lipstick_top3_jaccard']:>6.3f} | {p_ge:>8.2e}"
        )
    print("=" * 116)
    Path("/kaggle/working/lfw_zeroshot_summary.json").write_text(json.dumps(summary, indent=2))
    print(f"Done in {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
