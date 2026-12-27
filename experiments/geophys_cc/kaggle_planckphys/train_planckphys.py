"""PlanckPhys-Net: Planckian-Basis Spatial Bradford + Real-Identity Co-Training.

Trains & ablates 3 models on Kaggle GPU and evaluates zero-shot on the EXACT
160 held-out LFW test identities (strictly identity-disjoint from LFW train!)
for direct apples-to-apples comparison against official Deep WB (CVPR 2020):
  1. planckphys_synth_only          (CelebA-HQ relit only)
  2. planckphys_cotrain_no_varfloor (Co-trained on disjoint real LFW pairs, no variance floor)
  3. planckphys_cotrain_full        (Ours: Co-trained + Anti-Collapse Variance Preservation)
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import time
import urllib.request
from collections import Counter
from dataclasses import dataclass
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
from torch.utils.data import DataLoader, Dataset
from torchvision.models import MobileNet_V3_Small_Weights, mobilenet_v3_small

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


def linear_to_srgb_np(lin: np.ndarray) -> np.ndarray:
    c = np.clip(lin.astype(np.float32), 0.0, 1.0)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(np.maximum(c, 1e-8), 1.0 / 2.4) - 0.055)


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


def illuminant_linear_rgb_np(cct: float, tint_duv: float = 0.0) -> np.ndarray:
    x, y = planckian_xy_np(cct)
    y = float(np.clip(y + tint_duv, 0.15, 0.55))
    xyz = np.array([x / y, 1.0, (1.0 - x - y) / y], dtype=np.float32)
    rgb = np.maximum(XYZ_TO_SRGB_MATRIX @ xyz, 1e-4)
    return (rgb / max(float(0.2126729 * rgb[0] + 0.7151522 * rgb[1] + 0.0721750 * rgb[2]), 1e-8)).astype(np.float32)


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


def srgb_to_linear_torch(srgb: torch.Tensor) -> torch.Tensor:
    c = torch.clamp(srgb, 0.0, 1.0)
    return torch.where(c <= 0.04045, c / 12.92, torch.pow(torch.clamp((c + 0.055) / 1.055, min=1e-6), 2.4))


def linear_rgb_to_lab_torch(rgb_lin: torch.Tensor) -> torch.Tensor:
    device, dtype = rgb_lin.device, rgb_lin.dtype
    M = torch.tensor(SRGB_TO_XYZ_MATRIX, device=device, dtype=dtype)
    wp = torch.tensor(D65_WHITEPOINT, device=device, dtype=dtype)
    xyz = torch.matmul(torch.clamp(rgb_lin, min=0.0), M.t())
    scaled = xyz / wp
    delta = 6.0 / 29.0
    f = torch.where(scaled > delta**3, torch.pow(torch.clamp(scaled, min=1e-6), 1.0 / 3.0), scaled / (3.0 * delta**2) + 4.0 / 29.0)
    return torch.stack([116.0 * f[..., 1] - 16.0, 500.0 * (f[..., 0] - f[..., 1]), 200.0 * (f[..., 1] - f[..., 2])], dim=-1)


def ciede2000_torch(lab1: torch.Tensor, lab2: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]
    C1, C2 = torch.sqrt(a1**2 + b1**2 + eps), torch.sqrt(a2**2 + b2**2 + eps)
    C_bar = 0.5 * (C1 + C2)
    G = 0.5 * (1.0 - torch.sqrt((C_bar**7) / (C_bar**7 + 25.0**7 + eps)))
    a1p, a2p = (1.0 + G) * a1, (1.0 + G) * a2
    C1p, C2p = torch.sqrt(a1p**2 + b1**2 + eps), torch.sqrt(a2p**2 + b2**2 + eps)
    rad2deg, deg2rad = 180.0 / math.pi, math.pi / 180.0
    h1p = torch.remainder(torch.atan2(b1, a1p + eps) * rad2deg, 360.0)
    h2p = torch.remainder(torch.atan2(b2, a2p + eps) * rad2deg, 360.0)
    dLp, dCp = L2 - L1, C2p - C1p
    dhp_raw = h2p - h1p
    dhp = torch.where(torch.abs(dhp_raw) <= 180.0, dhp_raw, torch.where(dhp_raw > 180.0, dhp_raw - 360.0, dhp_raw + 360.0))
    dHp = 2.0 * torch.sqrt(torch.clamp(C1p * C2p, min=eps)) * torch.sin(0.5 * dhp * deg2rad)
    L_bar_p, C_bar_p = 0.5 * (L1 + L2), 0.5 * (C1p + C2p)
    h_sum = h1p + h2p
    h_bar_p = torch.where(torch.abs(h1p - h2p) <= 180.0, 0.5 * h_sum, torch.where(h_sum < 360.0, 0.5 * (h_sum + 360.0), 0.5 * (h_sum - 360.0)))
    T = 1.0 - 0.17 * torch.cos((h_bar_p - 30.0) * deg2rad) + 0.24 * torch.cos((2.0 * h_bar_p) * deg2rad) + 0.32 * torch.cos((3.0 * h_bar_p + 6.0) * deg2rad) - 0.20 * torch.cos((4.0 * h_bar_p - 63.0) * deg2rad)
    d_theta = 30.0 * torch.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    RC = 2.0 * torch.sqrt((C_bar_p**7) / (C_bar_p**7 + 25.0**7 + eps))
    L_term = (L_bar_p - 50.0) ** 2
    SL, SC, SH = 1.0 + (0.015 * L_term) / torch.sqrt(20.0 + L_term), 1.0 + 0.045 * C_bar_p, 1.0 + 0.015 * C_bar_p * T
    RT = -torch.sin((2.0 * d_theta) * deg2rad) * RC
    val = (dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH)
    return torch.sqrt(torch.clamp(val, min=eps))


def _masked_mean_lab_torch(lin_rgb: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    valid = ((lin_rgb.max(dim=1, keepdim=True).values < 0.96) & (lin_rgb.min(dim=1, keepdim=True).values > 0.02)).float()
    w = mask * valid
    w = torch.where(w.sum(dim=(2, 3), keepdim=True) > 10.0, w, mask)
    mean_rgb = (lin_rgb * w).sum(dim=(2, 3)) / torch.clamp(w.sum(dim=(2, 3)), min=1.0)
    return linear_rgb_to_lab_torch(mean_rgb)


def compute_masked_mean_lab_np(rgb_lin: np.ndarray, mask: np.ndarray) -> np.ndarray:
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


def extract_masks_mp(landmarker, mp, arr_u8: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray] | None:
    res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(arr_u8)))
    if not res.face_landmarks:
        return None
    h, w = arr_u8.shape[:2]
    pts = np.array([[lm.x * w, lm.y * h, lm.z * w] for lm in res.face_landmarks[0]], dtype=np.float32)
    fm = _polygon_mask(pts[FACE_OVAL_IDX, :2], h, w)
    lm_m = _polygon_mask(pts[OUTER_LIP_IDX, :2], h, w)
    el = _polygon_mask(pts[LEFT_EYE_IDX, :2], h, w)
    er = _polygon_mask(pts[RIGHT_EYE_IDX, :2], h, w)
    sm = np.clip(fm - lm_m - el - er, 0.0, 1.0)
    if sm.sum() < 200 or lm_m.sum() < 15:
        return None
    xs, ys = pts[FACE_OVAL_IDX, 0], pts[FACE_OVAL_IDX, 1]
    cx, cy = float(np.mean(xs)), float(np.mean(ys))
    rx, ry = max(float(np.max(xs) - np.min(xs)) * 0.52, 8.0), max(float(np.max(ys) - np.min(ys)) * 0.52, 8.0)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx, ny = np.clip((xx - cx) / rx, -1.0, 1.0), np.clip((yy - cy) / ry, -1.0, 1.0)
    nz = np.sqrt(1.0 - np.clip(nx**2 + ny**2, 0.0, 0.96))
    nrm = np.stack([nx, ny, nz], axis=-1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True) + 1e-6
    return sm.astype(np.float32), lm_m.astype(np.float32), nrm.astype(np.float32)


def simulate_relight(canonical_srgb: np.ndarray, sm: np.ndarray, lm: np.ndarray, nrm: np.ndarray, rng: np.random.Generator) -> Tuple[np.ndarray, bool, np.ndarray]:
    regime = str(rng.choice(["clean_d65", "uniform", "mixed", "harsh"], p=[0.15, 0.30, 0.35, 0.20]))
    lin = srgb_to_linear_np(canonical_srgb)
    h, w = lin.shape[:2]
    if regime == "clean_d65":
        obs = np.clip(linear_to_srgb_np(lin + rng.normal(0.0, 0.004, size=lin.shape).astype(np.float32)), 0.0, 1.0)
        return obs.astype(np.float32), True, np.ones((h, w, 3), dtype=np.float32)

    cct1 = float(rng.uniform(2500.0, 8500.0))
    ill1 = illuminant_linear_rgb_np(cct1, float(rng.uniform(-0.018, 0.022)))
    if regime == "uniform":
        ill_field = np.broadcast_to(ill1[None, None, :], (h, w, 3)).copy()
    else:
        cct2 = float(rng.uniform(2500.0, 8500.0))
        while abs(cct2 - cct1) < 1200.0:
            cct2 = float(rng.uniform(2500.0, 8500.0))
        ill2 = illuminant_linear_rgb_np(cct2, float(rng.uniform(-0.018, 0.022)))
        side = 1.0 if rng.random() > 0.5 else -1.0
        l1 = np.array([side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32)
        l2 = np.array([-side * rng.uniform(0.55, 0.90), rng.uniform(-0.4, 0.2), rng.uniform(0.35, 0.75)], dtype=np.float32)
        l1 /= np.linalg.norm(l1); l2 /= np.linalg.norm(l2)
        w1 = np.clip(np.sum(nrm * l1[None, None, :], axis=-1), 0.08, 1.0)
        w2 = np.clip(np.sum(nrm * l2[None, None, :], axis=-1), 0.08, 1.0)
        grad = np.clip(0.5 + 0.45 * side * np.linspace(-1.0, 1.0, w, dtype=np.float32)[None, :], 0.1, 0.9)
        fw = np.clip(sm + lm, 0.0, 1.0)
        mix = fw * (w1 / (w1 + w2 + 1e-6)) + (1.0 - fw) * grad
        ill_field = mix[..., None] * ill1[None, None, :] + (1.0 - mix[..., None]) * ill2[None, None, :]

    relit = lin * ill_field * float(rng.uniform(0.75, 1.25))
    # Track effective residual illuminant after partial phone Auto-WB
    eff_ill = ill_field.copy()
    awb = float(rng.uniform(0.0, 0.70))
    if awb > 0.01:
        m_ill = ill_field.reshape(-1, 3).mean(axis=0)
        est = ((1.0 - awb) * np.ones(3, dtype=np.float32) + awb * m_ill) * rng.uniform(0.95, 1.05, size=3).astype(np.float32)
        relit = apply_bradford_wb_np(relit, est)
        eff_ill = apply_bradford_wb_np(eff_ill, est)
    luma_e = 0.2126729 * eff_ill[..., 0] + 0.7151522 * eff_ill[..., 1] + 0.0721750 * eff_ill[..., 2]
    eff_ill = np.clip(eff_ill / np.maximum(luma_e[..., None], 1e-5), 0.35, 2.5).astype(np.float32)

    gd = float(rng.uniform(-0.14, 0.14) if regime != "harsh" else rng.uniform(-0.22, 0.22))
    obs = linear_to_srgb_np(np.power(np.clip(relit, 1e-5, 1.0), 1.0 + gd))
    obs = np.round(np.clip(obs + rng.normal(0.0, float(rng.uniform(0.003, 0.012)), size=obs.shape), 0.0, 1.0) * 255.0) / 255.0
    return obs.astype(np.float32), False, eff_ill


# ---------------------------------------------------------------------------
# PlanckPhys-Net: K=5 Physical CIE Illuminant Basis + Duv Tint in Bradford Space
# ---------------------------------------------------------------------------


class PlanckPhysNet(nn.Module):
    """Lightweight (~1.66M params) Planckian-Basis Spatially-Varying Bradford Network."""

    def __init__(self) -> None:
        super().__init__()
        self.encoder = mobilenet_v3_small(weights=MobileNet_V3_Small_Weights.DEFAULT).features
        # Output 6 channels: 5 logits over CIE illuminant bases [2700K, 3500K, 4500K, 6500K, 8500K] + 1 Duv green/magenta tint
        self.spatial_head = nn.Sequential(
            nn.Conv2d(576, 128, 3, padding=1), nn.GroupNorm(8, 128), nn.SiLU(inplace=True),
            nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False),
            nn.Conv2d(128, 64, 3, padding=1), nn.GroupNorm(8, 64), nn.SiLU(inplace=True),
            nn.Conv2d(64, 6, 1),
        )
        # Initialize close to D65 basis (index 3) and zero tint -> exact D65 identity at step 0
        nn.init.zeros_(self.spatial_head[-1].weight)
        with torch.no_grad():
            self.spatial_head[-1].bias.copy_(torch.tensor([-2.0, -2.0, -2.0, 4.0, -2.0, 0.0]))

        basis = np.stack([illuminant_linear_rgb_np(k) for k in [2700.0, 3500.0, 4500.0, 6500.0, 8500.0]], axis=0)  # (5, 3)
        self.register_buffer("basis_rgb", torch.from_numpy(basis))  # (5, 3)
        self.register_buffer("M_s2x", torch.from_numpy(SRGB_TO_XYZ_MATRIX))
        self.register_buffer("M_x2s", torch.from_numpy(XYZ_TO_SRGB_MATRIX))
        self.register_buffer("M_b", torch.from_numpy(BRADFORD_MATRIX))
        self.register_buffer("M_bi", torch.from_numpy(BRADFORD_INV_MATRIX))
        self.register_buffer("wp_d65", torch.from_numpy(D65_WHITEPOINT))

    def predict_illuminant(self, img_srgb: torch.Tensor) -> Tuple[torch.Tensor, torch.Tensor]:
        mean = torch.tensor([0.485, 0.456, 0.406], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        feat = self.encoder((img_srgb - mean) / std)
        raw = F.interpolate(self.spatial_head(feat), size=img_srgb.shape[-2:], mode="bilinear", align_corners=False)

        weights = F.softmax(raw[:, :5], dim=1)  # (B, 5, H, W)
        tint_g = 0.22 * torch.tanh(raw[:, 5:6])  # (B, 1, H, W) green/magenta Duv shift

        # Convex combination of physical CIE illuminants: (B, 3, H, W)
        illum = torch.einsum("bkhw,kc->bchw", weights, self.basis_rgb)
        # Apply orthogonal green/magenta Duv residual on G channel and re-normalize luma
        tint_mul = torch.cat([torch.ones_like(tint_g), torch.exp(tint_g), torch.ones_like(tint_g)], dim=1)
        illum = illum * tint_mul
        luma = 0.2126729 * illum[:, 0:1] + 0.7151522 * illum[:, 1:2] + 0.0721750 * illum[:, 2:3]
        illum = illum / torch.clamp(luma, min=1e-5)
        return illum, weights

    def forward(self, img_srgb: torch.Tensor, skin_mask: torch.Tensor, lip_mask: torch.Tensor) -> Dict[str, torch.Tensor]:
        illum, weights = self.predict_illuminant(img_srgb)
        lin = srgb_to_linear_torch(img_srgb)

        lin_hwc = lin.permute(0, 2, 3, 1)
        ill_hwc = illum.permute(0, 2, 3, 1)
        src_lms = torch.matmul(torch.matmul(ill_hwc, self.M_s2x.t()), self.M_b.t())
        dst_lms = torch.matmul(self.wp_d65, self.M_b.t())
        scale = dst_lms / torch.clamp(src_lms, min=1e-4)

        lms = torch.matmul(torch.matmul(lin_hwc, self.M_s2x.t()), self.M_b.t())
        out_lin = torch.clamp(torch.matmul(torch.matmul(lms * scale, self.M_bi.t()), self.M_x2s.t()), 0.0, 1.5).permute(0, 3, 1, 2)

        return {
            "skin_lab": _masked_mean_lab_torch(out_lin, skin_mask),
            "lip_lab": _masked_mean_lab_torch(out_lin, lip_mask),
            "corrected_lin": out_lin,
            "illum": illum,
            "weights": weights,
        }


def compute_icc_1d(groups: List[np.ndarray]) -> float:
    k_vals = [len(g) for g in groups]
    n_groups = len(groups)
    grand_mean = np.mean(np.concatenate(groups))
    ss_between = sum(len(g) * (np.mean(g) - grand_mean) ** 2 for g in groups)
    ss_within = sum(np.sum((g - np.mean(g)) ** 2) for g in groups)
    ms_between = ss_between / max(n_groups - 1, 1)
    ms_within = ss_within / max(sum(k_vals) - n_groups, 1)
    k0 = (sum(k_vals) - sum(k**2 for k in k_vals) / sum(k_vals)) / max(n_groups - 1, 1)
    return float((ms_between - ms_within) / max(ms_between + (k0 - 1.0) * ms_within, 1e-8))


@dataclass
class SynthItem:
    img_u8: np.ndarray
    sm: np.ndarray
    lm: np.ndarray
    nrm: np.ndarray
    gt_skin: np.ndarray
    gt_lip: np.ndarray


@dataclass
class RealItem:
    img_u8: np.ndarray
    sm: np.ndarray
    lm: np.ndarray


class SynthDataset(Dataset):
    def __init__(self, items: List[SynthItem], seed: int = 0) -> None:
        self.items = items
        self.seed = seed
        self.epoch = 0

    def set_epoch(self, epoch: int) -> None:
        # Workers are re-created each epoch (persistent_workers=False), so they see the new value.
        self.epoch = epoch

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, idx: int):
        s = self.items[idx]
        can = s.img_u8.astype(np.float32) / 255.0
        rng = np.random.default_rng((self.seed, self.epoch, idx))
        oa, is_d65, eff_ill_a = simulate_relight(can, s.sm, s.lm, s.nrm, rng)
        ob, _, eff_ill_b = simulate_relight(can, s.sm, s.lm, s.nrm, rng)
        return {
            "img_a": torch.from_numpy(oa.transpose(2, 0, 1)),
            "img_b": torch.from_numpy(ob.transpose(2, 0, 1)),
            "gt_ill_a": torch.from_numpy(eff_ill_a.transpose(2, 0, 1)),
            "gt_ill_b": torch.from_numpy(eff_ill_b.transpose(2, 0, 1)),
            "sm": torch.from_numpy(s.sm[None]),
            "lm": torch.from_numpy(s.lm[None]),
            "gt_skin": torch.from_numpy(s.gt_skin),
            "gt_lip": torch.from_numpy(s.gt_lip),
            "is_d65": torch.tensor(is_d65, dtype=torch.bool),
        }


class RealPairDataset(Dataset):
    """Samples two DIFFERENT real photos of the SAME identity (strictly disjoint from LFW test)."""

    def __init__(self, id_to_items: Dict[str, List[RealItem]], seed: int = 0) -> None:
        self.ids = list(id_to_items.keys())
        self.id_to_items = id_to_items
        self.seed = seed
        self.epoch = 0

    def set_epoch(self, epoch: int) -> None:
        self.epoch = epoch

    def __len__(self) -> int:
        return len(self.ids)

    def __getitem__(self, idx: int):
        items = self.id_to_items[self.ids[idx]]
        rng = np.random.default_rng((self.seed, self.epoch, idx))
        i, j = rng.choice(len(items), size=2, replace=False)
        a, b = items[int(i)], items[int(j)]
        return {
            "img_a": torch.from_numpy((a.img_u8.astype(np.float32) / 255.0).transpose(2, 0, 1)),
            "sm_a": torch.from_numpy(a.sm[None]),
            "lm_a": torch.from_numpy(a.lm[None]),
            "img_b": torch.from_numpy((b.img_u8.astype(np.float32) / 255.0).transpose(2, 0, 1)),
            "sm_b": torch.from_numpy(b.sm[None]),
            "lm_b": torch.from_numpy(b.lm[None]),
        }


def main() -> None:
    t0 = time.time()
    SEED = 42
    IMG_SIZE = 224
    EPOCHS = 18
    BATCH_SIZE = 32
    LR = 3e-4

    mp_path = Path("/kaggle/working/face_landmarker.task")
    if not mp_path.exists():
        urllib.request.urlretrieve(
            "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
            str(mp_path),
        )
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision

    landmarker = mp_vision.FaceLandmarker.create_from_options(
        mp_vision.FaceLandmarkerOptions(base_options=mp_python.BaseOptions(model_asset_path=str(mp_path)), num_faces=1)
    )

    input_root = Path("/kaggle/input")

    # 1. Exact same 160 held-out LFW test identities as our Deep WB benchmark (seed=42)
    lfw_dirs: Dict[str, List[Path]] = {}
    celeba_paths: List[Path] = []
    for p in sorted(input_root.rglob("*.jpg")):
        s = str(p).lower()
        if "lfw" in s:
            lfw_dirs.setdefault(p.parent.name, []).append(p)
        elif "celeba" in s:
            celeba_paths.append(p)
    print(f"Found {len(celeba_paths)} CelebA-HQ images, {len(lfw_dirs)} LFW identities", flush=True)

    eligible_test = [(k, v[:5]) for k, v in sorted(lfw_dirs.items()) if len(v) >= 4]
    rng_split = np.random.default_rng(SEED)
    test_idx = set(rng_split.choice(len(eligible_test), size=min(160, len(eligible_test)), replace=False).tolist())
    test_id_names = {eligible_test[i][0] for i in sorted(test_idx)}

    # Strictly disjoint real-identity LFW training set (all other identities with >= 2 photos!)
    train_lfw_candidates = [(k, v[:6]) for k, v in sorted(lfw_dirs.items()) if len(v) >= 2 and k not in test_id_names]
    assert test_id_names.isdisjoint({k for k, _ in train_lfw_candidates}), "DATA LEAKAGE DETECTED!"

    # Extract masks for held-out LFW test set
    lfw_test_data: Dict[str, List[RealItem]] = {}
    for person, paths in [eligible_test[i] for i in sorted(test_idx)]:
        items = []
        for p in paths:
            arr = np.asarray(Image.open(p).convert("RGB").resize((IMG_SIZE, IMG_SIZE), Image.BICUBIC), dtype=np.uint8)
            m = extract_masks_mp(landmarker, mp, arr)
            if m is not None:
                items.append(RealItem(arr, m[0], m[1]))
        if len(items) >= 3:
            lfw_test_data[person] = items
    print(f"Held-out LFW test set: {len(lfw_test_data)} identities ({sum(len(v) for v in lfw_test_data.values())} photos)", flush=True)

    # Extract masks for disjoint real LFW train set (up to 900 identities for fast GPU training)
    rng_tr = np.random.default_rng(SEED + 7)
    if len(train_lfw_candidates) > 900:
        pick = rng_tr.choice(len(train_lfw_candidates), size=900, replace=False)
        train_lfw_candidates = [train_lfw_candidates[i] for i in sorted(pick)]
    lfw_train_data: Dict[str, List[RealItem]] = {}
    for person, paths in train_lfw_candidates:
        items = []
        for p in paths:
            arr = np.asarray(Image.open(p).convert("RGB").resize((IMG_SIZE, IMG_SIZE), Image.BICUBIC), dtype=np.uint8)
            m = extract_masks_mp(landmarker, mp, arr)
            if m is not None:
                items.append(RealItem(arr, m[0], m[1]))
        if len(items) >= 2:
            lfw_train_data[person] = items
    print(f"Disjoint LFW train set: {len(lfw_train_data)} identities ({sum(len(v) for v in lfw_train_data.values())} photos)", flush=True)

    # Extract masks for 1,600 CelebA-HQ D65 anchor portraits
    rng_c = np.random.default_rng(SEED)
    sel_celeba = [celeba_paths[i] for i in rng_c.permutation(len(celeba_paths))[:1600]]
    # Persist the exact split so later kernels can assert disjointness instead of
    # re-deriving it from a seed over a directory listing that may differ.
    Path("/kaggle/working/split_manifest.json").write_text(json.dumps({
        "celeba_train": sorted(p.name for p in sel_celeba),
        "celeba_listing_count": len(celeba_paths),
        "lfw_test_ids": sorted(test_id_names),
        "lfw_train_ids": sorted(k for k, _ in train_lfw_candidates),
    }, indent=1))
    synth_items: List[SynthItem] = []
    for p in sel_celeba:
        arr = np.asarray(Image.open(p).convert("RGB").resize((IMG_SIZE, IMG_SIZE), Image.BICUBIC), dtype=np.uint8)
        m = extract_masks_mp(landmarker, mp, arr)
        if m is None:
            continue
        lin = srgb_to_linear_np(arr.astype(np.float32) / 255.0)
        synth_items.append(SynthItem(arr, m[0], m[1], m[2], compute_masked_mean_lab_np(lin, m[0]), compute_masked_mean_lab_np(lin, m[1])))
    print(f"CelebA-HQ anchor set: {len(synth_items)} portraits (prep elapsed {time.time()-t0:.1f}s)", flush=True)

    # Precompute catalog Lab tables
    fnd_keys = [k for k, _ in FOUNDATION_CATALOG]
    fnd_labs = np.stack([linear_rgb_to_lab_np(srgb_to_linear_np(np.array(rgb, dtype=np.float32) / 255.0)) for _, rgb in FOUNDATION_CATALOG])
    lip_keys = [k for k, _ in LIPSTICK_CATALOG]
    lip_labs = np.stack([linear_rgb_to_lab_np(srgb_to_linear_np(np.array(rgb, dtype=np.float32) / 255.0)) for _, rgb in LIPSTICK_CATALOG])

    def top3_set(target_lab: np.ndarray, keys: List[str], cat_labs: np.ndarray) -> set:
        idx = np.argsort(ciede2000_np(cat_labs, target_lab[None, :]))[:3]
        return {keys[int(i)] for i in idx}

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training PlanckPhys-Net ablations on {device}...", flush=True)

    # Compute raw No-WB LFW test baseline per-id chroma for Wilcoxon p-values
    nowb_per_id_chroma = []
    for person, items in lfw_test_data.items():
        labs = [compute_masked_mean_lab_np(srgb_to_linear_np(it.img_u8.astype(np.float32) / 255.0), it.sm) for it in items]
        nowb_per_id_chroma.append(float(np.mean([math.hypot(labs[i][1] - labs[j][1], labs[i][2] - labs[j][2]) for i in range(len(labs)) for j in range(i + 1, len(labs))])))

    configs = [
        ("planckphys_v2_fullframe", True, True),
    ]
    results: Dict[str, Dict[str, float]] = {}

    for name, use_real, use_varfloor in configs:
        torch.manual_seed(SEED); np.random.seed(SEED)
        model = PlanckPhysNet().to(device)
        n_params = sum(p.numel() for p in model.parameters() if p.requires_grad)

        # Per-item RNG seeded by (SEED, epoch, index): the relighting and pair draws no longer use OS entropy.
        # The committed planckphys_* results were produced before this change, by unseeded runs.
        synth_ds = SynthDataset(synth_items, seed=SEED)
        real_ds = RealPairDataset(lfw_train_data, seed=SEED + 1)
        synth_loader = DataLoader(synth_ds, batch_size=BATCH_SIZE, shuffle=True, num_workers=2, drop_last=True)
        real_loader = DataLoader(real_ds, batch_size=BATCH_SIZE, shuffle=True, num_workers=2, drop_last=True)
        opt = torch.optim.AdamW(model.parameters(), lr=LR, weight_decay=1e-4)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=EPOCHS)

        tm = time.time()
        for ep in range(1, EPOCHS + 1):
            model.train()
            synth_ds.set_epoch(ep)
            real_ds.set_epoch(ep)
            real_iter = iter(real_loader)
            ep_losses = []
            for sb in synth_loader:
                oa = model(sb["img_a"].to(device), sb["sm"].to(device), sb["lm"].to(device))
                ob = model(sb["img_b"].to(device), sb["sm"].to(device), sb["lm"].to(device))
                gt_s, gt_l = sb["gt_skin"].to(device), sb["gt_lip"].to(device)

                # 1. D65 Fidelity + Full-Frame Physical Illuminant Map Supervision (eliminates cheek-blob artifact!)
                loss_fid = 0.5 * (ciede2000_torch(oa["skin_lab"], gt_s).mean() + ciede2000_torch(ob["skin_lab"], gt_s).mean()) + 0.25 * (ciede2000_torch(oa["lip_lab"], gt_l).mean() + ciede2000_torch(ob["lip_lab"], gt_l).mean())
                loss_scons = ciede2000_torch(oa["skin_lab"], ob["skin_lab"]).mean() + 0.5 * ciede2000_torch(oa["lip_lab"], ob["lip_lab"]).mean()
                gt_ill_a, gt_ill_b = sb["gt_ill_a"].to(device), sb["gt_ill_b"].to(device)
                loss_ill_map = 0.5 * (F.l1_loss(oa["illum"], gt_ill_a) + F.l1_loss(ob["illum"], gt_ill_b))
                ig = oa["illum"]
                loss_tv = 0.15 * ((ig[:, :, :, 1:] - ig[:, :, :, :-1]).abs().mean() + (ig[:, :, 1:, :] - ig[:, :, :-1, :]).abs().mean())
                loss = loss_fid + 0.4 * loss_scons + 8.0 * loss_ill_map + loss_tv

                # 2. Real-Identity Co-Training + Anti-Collapse Variance Preservation
                if use_real:
                    try:
                        rb = next(real_iter)
                    except StopIteration:
                        real_iter = iter(real_loader)
                        rb = next(real_iter)
                    ra_img, rb_img = rb["img_a"].to(device), rb["img_b"].to(device)
                    ra_sm, ra_lm = rb["sm_a"].to(device), rb["lm_a"].to(device)
                    rb_sm, rb_lm = rb["sm_b"].to(device), rb["lm_b"].to(device)

                    roa = model(ra_img, ra_sm, ra_lm)
                    rob = model(rb_img, rb_sm, rb_lm)

                    # Within-person real chromaticity & lip consistency
                    real_chroma_diff = torch.sqrt((roa["skin_lab"][:, 1] - rob["skin_lab"][:, 1]) ** 2 + (roa["skin_lab"][:, 2] - rob["skin_lab"][:, 2]) ** 2 + 1e-6).mean()
                    real_lip_diff = ciede2000_torch(roa["lip_lab"], rob["lip_lab"]).mean()
                    loss_real = 0.70 * real_chroma_diff + 0.30 * real_lip_diff

                    if use_varfloor:
                        # Protect between-person chroma & lip variance from collapsing (directly maximizes ICC!)
                        with torch.no_grad():
                            in_lab_a = _masked_mean_lab_torch(srgb_to_linear_torch(ra_img), ra_sm)
                            target_std_ab = 0.92 * torch.std(in_lab_a[:, 1:3], dim=0)
                        pred_std_ab = torch.std(roa["skin_lab"][:, 1:3], dim=0)
                        var_hinge = F.relu(target_std_ab - pred_std_ab).sum()
                        loss_real = loss_real + 2.5 * var_hinge

                    loss = loss + 0.85 * loss_real

                opt.zero_grad(set_to_none=True)
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                opt.step()
                ep_losses.append(float(loss.item()))
            sched.step()
            if ep in {1, 6, 12, EPOCHS}:
                print(f"  [{name}] ep {ep:02d}/{EPOCHS} | loss={np.mean(ep_losses):.3f} | {time.time()-tm:.1f}s", flush=True)

        # Evaluate zero-shot on the EXACT 160 held-out LFW test identities
        model.eval()
        skin_groups_L, skin_groups_a, skin_groups_b = [], [], []
        per_id_de, per_id_ch, lip_de, fnd_j, lip_j = [], [], [], [], []
        fnd_cnt, lip_cnt = Counter(), Counter()
        with torch.no_grad():
            for person, items in lfw_test_data.items():
                s_labs, l_labs, f_sets, l_sets = [], [], [], []
                for it in items:
                    inp = torch.from_numpy((it.img_u8.astype(np.float32) / 255.0).transpose(2, 0, 1))[None].to(device)
                    sm_t = torch.from_numpy(it.sm[None, None]).to(device)
                    lm_t = torch.from_numpy(it.lm[None, None]).to(device)
                    out = model(inp, sm_t, lm_t)
                    lin = out["corrected_lin"][0].cpu().numpy().transpose(1, 2, 0)
                    sl = compute_masked_mean_lab_np(lin, it.sm)
                    ll = compute_masked_mean_lab_np(lin, it.lm)
                    s_labs.append(sl); l_labs.append(ll)
                    fs, ls = top3_set(sl, fnd_keys, fnd_labs), top3_set(ll, lip_keys, lip_labs)
                    f_sets.append(fs); l_sets.append(ls)
                    fnd_cnt.update(fs); lip_cnt.update(ls)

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
                per_id_de.append(float(np.mean(p_de)))
                per_id_ch.append(float(np.mean(p_ch)))
                lip_de.append(float(np.mean(p_ld)))
                fnd_j.append(float(np.mean(p_fj)))
                lip_j.append(float(np.mean(p_lj)))

        icc_L = compute_icc_1d(skin_groups_L)
        icc_ab = 0.5 * (compute_icc_1d(skin_groups_a) + compute_icc_1d(skin_groups_b))
        tot_f, tot_l = sum(fnd_cnt.values()), sum(lip_cnt.values())
        results[name] = {
            "params": n_params,
            "n_identities": len(lfw_test_data),
            "within_id_skin_de00": float(np.mean(per_id_de)),
            "within_id_chroma_ab": float(np.mean(per_id_ch)),
            "within_id_lip_de00": float(np.mean(lip_de)),
            "icc_L": icc_L,
            "icc_chroma_mean": icc_ab,
            "foundation_top3_jaccard": float(np.mean(fnd_j)),
            "foundation_entropy_bits": float(-sum((c / tot_f) * math.log2(c / tot_f) for c in fnd_cnt.values())),
            "lipstick_top3_jaccard": float(np.mean(lip_j)),
            "lipstick_entropy_bits": float(-sum((c / tot_l) * math.log2(c / tot_l) for c in lip_cnt.values())),
            "wilcoxon_p_chroma_vs_nowb": float(wilcoxon(per_id_ch, nowb_per_id_chroma).pvalue),
        }
        torch.save(model.state_dict(), f"/kaggle/working/{name}.pt")
        m = results[name]
        print(f"  => {name:<30} | Skin={m['within_id_skin_de00']:.2f} | Chroma={m['within_id_chroma_ab']:.2f} | Lip={m['within_id_lip_de00']:.2f} | ICC_ab={m['icc_chroma_mean']:.3f} | FndJac={m['foundation_top3_jaccard']:.3f} | LipJac={m['lipstick_top3_jaccard']:.3f} | LipEnt={m['lipstick_entropy_bits']:.2f}", flush=True)

    Path("/kaggle/working/planckphys_lfw_results.json").write_text(json.dumps(results, indent=2))
    print(f"\nSaved planckphys_lfw_results.json | Total elapsed: {time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
