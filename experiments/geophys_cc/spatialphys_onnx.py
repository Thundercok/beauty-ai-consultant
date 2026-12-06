"""ONNX export and Phase-3 inference helper for SpatialPhys-Net (v4_pure_nogeo).

SpatialPhys-Net is a lightweight (~1.66M params, ~6.5 MB) 3-channel RGB
MobileNetV3-Small model that predicts a smooth, spatially-varying residual
illuminant log-gain field (no 3D normals, no exposure/gamma lightness collapse).

Commands:
  1. Export frozen PyTorch checkpoint -> ONNX (run where PyTorch is installed):
     python3 experiments/geophys_cc/spatialphys_onnx.py export \
       --ckpt experiments/runs/geophys_cc_kaggle_v4/v4_pure_nogeo.pt \
       --out experiments/geophys_cc/spatialphys_v4.onnx

  2. Apply ONNX model to a batch of Phase-3 RGBA frames (used by phase3_run_pipeline.ts):
     python3 experiments/geophys_cc/spatialphys_onnx.py apply-batch \
       --onnx experiments/geophys_cc/spatialphys_v4.onnx \
       --jobs /path/to/jobs.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from color_physics import (
    apply_bradford_wb_np,
    linear_to_srgb_np,
    srgb_to_linear_np,
)


def cmd_export(ckpt_path: Path, out_path: Path, img_size: int = 224) -> None:
    """Export v4_pure_nogeo.pt to a standalone ONNX model predicting illum_log_gains."""
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    from torchvision.models import mobilenet_v3_small

    class SpatialPhysExportWrapper(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.encoder = mobilenet_v3_small(weights=None).features
            self.spatial_head = nn.Sequential(
                nn.Conv2d(576, 128, 3, padding=1),
                nn.GroupNorm(8, 128),
                nn.SiLU(inplace=True),
                nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False),
                nn.Conv2d(128, 64, 3, padding=1),
                nn.GroupNorm(8, 64),
                nn.SiLU(inplace=True),
                nn.Conv2d(64, 3, 1),
            )

        def forward(self, img_srgb: torch.Tensor) -> torch.Tensor:
            mean = torch.tensor([0.485, 0.456, 0.406], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
            std = torch.tensor([0.229, 0.224, 0.225], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
            feat = self.encoder((img_srgb - mean) / std)
            # Return smooth low-res (14x14 for 224x224) bounded log-illuminant residual
            return 0.65 * torch.tanh(self.spatial_head(feat))

    wrapper = SpatialPhysExportWrapper()
    state = torch.load(str(ckpt_path), map_location="cpu", weights_only=True)
    wrapper.load_state_dict(state, strict=True)
    wrapper.eval()

    out_path.parent.mkdir(parents=True, exist_ok=True)
    dummy = torch.zeros(1, 3, img_size, img_size, dtype=torch.float32)
    torch.onnx.export(
        wrapper,
        (dummy,),
        str(out_path),
        input_names=["img_srgb"],
        output_names=["illum_log_gains"],
        opset_version=17,
    )
    print(f"Exported SpatialPhys-Net ONNX ({out_path.stat().st_size / 1e6:.2f} MB) -> {out_path}")


def apply_illum_log_gains_rgba(rgba_u8: np.ndarray, illum_log_gains_chw: np.ndarray) -> np.ndarray:
    """Upsample predicted smooth illum_log_gains (3, h, w) to full RGBA frame and apply Bradford CAT."""
    h, w = rgba_u8.shape[:2]
    # Bilinearly upsample each channel of the smooth illuminant log-gain field to (h, w)
    up = np.empty((h, w, 3), dtype=np.float32)
    for c in range(3):
        ch_img = Image.fromarray(illum_log_gains_chw[c].astype(np.float32), mode="F")
        up[..., c] = np.asarray(ch_img.resize((w, h), Image.BILINEAR), dtype=np.float32)

    illum_rgb = np.exp(np.clip(up, -0.75, 0.75))
    luma = 0.2126729 * illum_rgb[..., 0] + 0.7151522 * illum_rgb[..., 1] + 0.0721750 * illum_rgb[..., 2]
    illum_rgb = illum_rgb / np.maximum(luma[..., None], 1e-5)

    rgb_srgb = rgba_u8[..., :3].astype(np.float32) / 255.0
    lin = srgb_to_linear_np(rgb_srgb)
    adapted_lin = apply_bradford_wb_np(lin, illum_rgb)
    adapted_srgb = np.round(np.clip(linear_to_srgb_np(adapted_lin), 0.0, 1.0) * 255.0).astype(np.uint8)

    out = rgba_u8.copy()
    out[..., :3] = adapted_srgb
    return out


def cmd_apply_batch(onnx_path: Path, jobs_path: Path, img_size: int = 224) -> None:
    import onnxruntime as ort

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    in_name = sess.get_inputs()[0].name
    jobs = json.loads(jobs_path.read_text())
    results = []

    for job in jobs:
        w, h = int(job["width"]), int(job["height"])
        raw_bytes = Path(job["raw"]).read_bytes()
        rgba = np.frombuffer(raw_bytes, dtype=np.uint8).reshape((h, w, 4))

        resized = np.asarray(
            Image.fromarray(rgba[..., :3], mode="RGB").resize((img_size, img_size), Image.BICUBIC),
            dtype=np.float32,
        ) / 255.0
        inp = resized.transpose(2, 0, 1)[None, ...]  # (1, 3, 224, 224)
        illum_log_gains = sess.run(None, {in_name: inp})[0][0]  # (3, h_low, w_low)

        corrected_rgba = apply_illum_log_gains_rgba(rgba, illum_log_gains)
        Path(job["out"]).write_bytes(corrected_rgba.tobytes())
        results.append({"out": job["out"], "width": w, "height": h})

    print(json.dumps(results))


def main() -> None:
    parser = argparse.ArgumentParser(description="SpatialPhys-Net ONNX export & Phase-3 inference.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_exp = sub.add_parser("export", help="Export PyTorch checkpoint to ONNX.")
    p_exp.add_argument("--ckpt", type=Path, required=True)
    p_exp.add_argument("--out", type=Path, required=True)
    p_exp.add_argument("--img-size", type=int, default=224)

    p_app = sub.add_parser("apply-batch", help="Apply ONNX model to Phase-3 RGBA frames.")
    p_app.add_argument("--onnx", type=Path, required=True)
    p_app.add_argument("--jobs", type=Path, required=True)
    p_app.add_argument("--img-size", type=int, default=224)

    args = parser.parse_args()
    if args.cmd == "export":
        cmd_export(args.ckpt, args.out, args.img_size)
    elif args.cmd == "apply-batch":
        cmd_apply_batch(args.onnx, args.jobs, args.img_size)


if __name__ == "__main__":
    main()
