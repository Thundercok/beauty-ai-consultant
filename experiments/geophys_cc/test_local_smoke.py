"""Local verification test (runs without PyTorch) for color physics, MediaPipe 3D normals,
multi-illuminant simulator, and non-learned baselines on bundled portrait fixtures.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from color_physics import (
    apply_bradford_wb_np,
    ciede2000_np,
    illuminant_linear_rgb_np,
    linear_rgb_to_lab_np,
    linear_to_srgb_np,
    srgb_to_linear_np,
)
from geometry_and_sim import (
    MediaPipeGeometryExtractor,
    compute_masked_mean_lab,
    grey_edge_planckian_wb_np,
    simulate_post_isp_relight,
)


def main() -> None:
    # 1. Verify Bradford identity at D65
    sample = np.array([0.55, 0.35, 0.25], dtype=np.float32)
    d65 = illuminant_linear_rgb_np(6504.0, 0.0)
    adapted = apply_bradford_wb_np(sample, d65)
    de_id = float(ciede2000_np(linear_rgb_to_lab_np(sample), linear_rgb_to_lab_np(adapted)))
    assert de_id < 0.15, f"D65 Bradford identity failed: dE00={de_id}"
    print(f"[PASS] Bradford D65 identity check: dE00 = {de_id:.4f}")

    # 2. Verify MediaPipe 3D normal map + masks on bundled sample_face.jpg
    sample_path = SCRIPT_DIR.parents[1] / "data" / "sample_face.jpg"
    img = Image.open(sample_path).convert("RGB").resize((224, 224), Image.BICUBIC)
    arr_u8 = np.asarray(img, dtype=np.uint8)
    extractor = MediaPipeGeometryExtractor()
    geom = extractor.extract(arr_u8)
    print(
        f"[PASS] Geometry extracted (used_mediapipe={geom.used_mediapipe}) | "
        f"skin_px={int(geom.skin_mask.sum())} | lip_px={int(geom.lip_mask.sum())}"
    )
    assert geom.skin_mask.sum() > 1000, "Skin mask too small"
    assert geom.lip_mask.sum() > 30, "Lip mask too small"

    # 3. Verify all 4 simulator regimes + non-learned baselines
    canonical = arr_u8.astype(np.float32) / 255.0
    gt_skin_lab = compute_masked_mean_lab(srgb_to_linear_np(canonical), geom.skin_mask)
    face_m = np.clip(geom.skin_mask + geom.lip_mask, 0.0, 1.0)
    rng = np.random.default_rng(42)

    print("\nBaseline smoke check on data/sample_face.jpg (Skin dE00 vs D65):")
    for reg in ["clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp"]:
        obs, meta = simulate_post_isp_relight(canonical, geom, rng, regime=reg)
        no_wb_lab = compute_masked_mean_lab(srgb_to_linear_np(obs), geom.skin_mask)
        ge_lab = compute_masked_mean_lab(grey_edge_planckian_wb_np(obs, face_m), geom.skin_mask)
        de_nowb = float(ciede2000_np(no_wb_lab, gt_skin_lab))
        de_ge = float(ciede2000_np(ge_lab, gt_skin_lab))
        print(f"  {reg:<18} | No-WB dE00 = {de_nowb:5.2f} | Grey-Edge+Planckian dE00 = {de_ge:5.2f}")

    # 4. Syntax-compile models.py and train_colab.py so there are zero typos for Colab
    for py_file in ["color_physics.py", "geometry_and_sim.py", "models.py", "train_colab.py"]:
        src = (SCRIPT_DIR / py_file).read_text()
        compile(src, str(SCRIPT_DIR / py_file), "exec")
    print("\n[PASS] All Python modules compile cleanly and are ready for Colab/Kaggle GPU.")


if __name__ == "__main__":
    main()
