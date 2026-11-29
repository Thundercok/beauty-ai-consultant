#!/usr/bin/env python3
"""Synthetic paired-relighting audit for centered log-RGB feature stability.

This is an engineering experiment, not a skin segmentation or chromophore
validation study. It applies simple transforms to existing processed JPEGs.
Requires Pillow and NumPy (tested with Pillow 12.3.0 and NumPy 2.5.1).
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "src" / "assets" / "images"
OUT = ROOT / "experiments" / "runs" / "exp03_diagonal_relight" / "summary.json"

MELANIN = np.array([0.488, 0.751, 1.32], dtype=np.float64)
HEMOGLOBIN = np.array([0.1, 0.82, 0.563], dtype=np.float64)
SHADING = np.ones(3, dtype=np.float64) / np.sqrt(3.0)
BASIS = np.column_stack(
    [MELANIN / np.linalg.norm(MELANIN), HEMOGLOBIN / np.linalg.norm(HEMOGLOBIN), SHADING]
)
DECOMPOSITION = np.linalg.inv(BASIS)

TRANSFORMS: dict[str, np.ndarray | str] = {
    "reference": np.ones(3),
    "scalar_dim_0.65": np.full(3, 0.65),
    "scalar_bright_1.25": np.full(3, 1.25),
    "scalar_bright_1.60": np.full(3, 1.60),
    "warm_diagonal": np.array([1.35, 1.0, 0.65]),
    "cool_diagonal": np.array([0.72, 1.0, 1.32]),
    "green_cast_diagonal": np.array([0.88, 1.12, 0.88]),
    "spatial_scalar_gradient": "spatial_scalar_gradient",
    "spatial_warm_to_cool_gradient": "spatial_warm_to_cool_gradient",
    "mixed_warm_cool_regions": "mixed_warm_cool_regions",
    "warm_diagonal_extreme": np.array([1.65, 1.0, 0.48]),
}


def srgb_to_linear(rgb: np.ndarray) -> np.ndarray:
    return np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(rgb: np.ndarray) -> np.ndarray:
    rgb = np.clip(rgb, 0.0, 1.0)
    return np.where(rgb <= 0.0031308, 12.92 * rgb, 1.055 * rgb ** (1.0 / 2.4) - 0.055)


def centered_log_features(rgb: np.ndarray, linearize: bool) -> np.ndarray:
    signal = srgb_to_linear(rgb) if linearize else rgb
    return -np.log(np.maximum(signal, 1.0 / 65535.0)) - np.mean(
        -np.log(np.maximum(signal, 1.0 / 65535.0)), axis=0, keepdims=True
    )


def scores(reference: np.ndarray, candidate: np.ndarray) -> dict[str, float]:
    a = reference.reshape(-1, reference.shape[-1]).astype(np.float64)
    b = candidate.reshape(-1, candidate.shape[-1]).astype(np.float64)
    result: dict[str, float] = {}
    for channel in range(a.shape[1]):
        x, y = a[:, channel], b[:, channel]
        if np.std(x) < 1e-12 or np.std(y) < 1e-12:
            corr = float("nan")
        else:
            corr = float(np.corrcoef(x, y)[0, 1])
        label = ("melanin", "hemoglobin", "shading")[channel]
        result[f"{label}_r"] = corr
        result[f"{label}_rmse"] = float(np.sqrt(np.mean((y - x) ** 2)))
        result[f"{label}_bias"] = float(np.mean(y - x))
    return result


def gain_map(spec: np.ndarray | str, height: int, width: int) -> np.ndarray:
    if not isinstance(spec, str):
        return spec
    x = np.linspace(0.0, 1.0, width, dtype=np.float64)[None, :]
    if spec == "spatial_scalar_gradient":
        scalar = np.broadcast_to(0.55 + 0.60 * x, (height, width))
        return np.stack([scalar, scalar, scalar], axis=-1)
    if spec == "spatial_warm_to_cool_gradient":
        red = np.broadcast_to(1.30 - 0.50 * x, (height, width))
        blue = np.broadcast_to(0.70 + 0.50 * x, (height, width))
        green = np.ones((height, width), dtype=np.float64)
        return np.stack([red, green, blue], axis=-1)
    if spec == "mixed_warm_cool_regions":
        warm = np.broadcast_to(x < 0.5, (height, width))
        red = np.where(warm, 1.35, 0.72)
        blue = np.where(warm, 0.65, 1.32)
        green = np.ones((height, width), dtype=np.float64)
        return np.stack([red, green, blue], axis=-1)
    raise ValueError(f"Unknown spatial transform: {spec}")


def run_image(path: Path) -> dict[str, object]:
    image = Image.open(path).convert("RGB")
    image.thumbnail((480, 480))
    rgb8 = np.asarray(image, dtype=np.float64) / 255.0
    h, w, _ = rgb8.shape
    # Fixed centered crop for paired comparisons. This is explicitly NOT a skin mask.
    x0, x1 = int(w * 0.2), int(w * 0.8)
    y0, y1 = int(h * 0.12), int(h * 0.88)
    ref_srgb = rgb8[y0:y1, x0:x1]
    ref_linear = srgb_to_linear(ref_srgb)

    paired: dict[str, np.ndarray] = {}
    clipped_fraction: dict[str, float] = {}
    valid_by_transform: dict[str, np.ndarray] = {}
    current_maps_by_transform: dict[str, np.ndarray] = {}
    for name, spec in TRANSFORMS.items():
        gains = gain_map(spec, *ref_srgb.shape[:2])
        transformed_linear = np.clip(ref_linear * gains, 0.0, 1.0)
        clipped_fraction[name] = float(np.mean(np.any(ref_linear * gains >= 1.0, axis=-1)))
        # The app receives 8-bit RGBA buffers; emulate quantization after capture.
        paired[name] = np.round(linear_to_srgb(transformed_linear) * 255.0) / 255.0
        image_srgb = paired[name]
        valid = (np.min(image_srgb, axis=-1) > 12.0 / 255.0) & (
            np.max(image_srgb, axis=-1) < 245.0 / 255.0
        )
        valid_by_transform[name] = valid
        lin_od = -np.log(np.maximum(srgb_to_linear(image_srgb), 1e-6))
        centered_own = lin_od - np.mean(lin_od[valid], axis=0, keepdims=True)
        current_maps_by_transform[name] = centered_own @ DECOMPOSITION.T

    # Restrict all methods/conditions to identical pixels that remain away from
    # both near-black and clipping limits in every condition.
    common = np.ones(ref_srgb.shape[:2], dtype=bool)
    for image_srgb in paired.values():
        common &= (np.min(image_srgb, axis=-1) > 12.0 / 255.0)
        common &= (np.max(image_srgb, axis=-1) < 245.0 / 255.0)
    if int(common.sum()) < 100:
        raise ValueError(f"Insufficient common valid pixels in {path.name}: {int(common.sum())}")

    linear_maps: dict[str, np.ndarray] = {}
    srgb_maps: dict[str, np.ndarray] = {}
    current_maps: dict[str, np.ndarray] = {}
    for name, image_srgb in paired.items():
        lin_od = -np.log(np.maximum(srgb_to_linear(image_srgb), 1e-6))
        centered_lin_od = lin_od - np.mean(lin_od[common], axis=0, keepdims=True)
        linear_maps[name] = centered_lin_od[common]
        enc_od = -np.log(np.maximum(image_srgb, 1e-6))
        centered_enc_od = enc_od - np.mean(enc_od[common], axis=0, keepdims=True)
        srgb_maps[name] = centered_enc_od[common]
        # Fixed-common-mask result separates transform invariance from mask effects.
        current_maps[name] = centered_lin_od[common] @ DECOMPOSITION.T

    baseline = "reference"
    comparisons: dict[str, dict[str, dict[str, float]]] = {}
    for name in TRANSFORMS:
        if name == baseline:
            continue
        comparisons[name] = {
            "linear_log_rgb": scores(linear_maps[baseline], linear_maps[name]),
            "raw_srgb_log": scores(srgb_maps[baseline], srgb_maps[name]),
            "current_basis_decomposition": scores(current_maps[baseline], current_maps[name]),
        }

    own_mask_comparisons: dict[str, dict[str, float]] = {}
    for name in TRANSFORMS:
        if name == baseline:
            continue
        pair_valid = valid_by_transform[baseline] & valid_by_transform[name]
        own_mask_comparisons[name] = scores(
            current_maps_by_transform[baseline][pair_valid],
            current_maps_by_transform[name][pair_valid],
        )

    return {
        "image": path.name,
        "dimensions": [w, h],
        "fixed_center_crop_dimensions": [x1 - x0, y1 - y0],
        "common_valid_pixels": int(common.sum()),
        "common_valid_fraction_of_crop": float(common.mean()),
        "clipped_pixel_fraction_by_transform": clipped_fraction,
        "valid_fraction_by_transform": {name: float(mask.mean()) for name, mask in valid_by_transform.items()},
        "comparisons_to_reference": comparisons,
        "current_basis_using_per_transform_masks": own_mask_comparisons,
    }


def finite_mean(values: list[float]) -> float:
    finite = [x for x in values if np.isfinite(x)]
    return float(np.mean(finite)) if finite else float("nan")


def main() -> None:
    files = sorted(FIXTURES.glob("*.jpg"))
    if not files:
        raise SystemExit(f"No JPEG fixtures found under {FIXTURES}")
    image_results = [run_image(path) for path in files]
    aggregate: dict[str, dict[str, dict[str, float]]] = {}
    names = image_results[0]["comparisons_to_reference"].keys()
    methods = ("linear_log_rgb", "raw_srgb_log", "current_basis_decomposition")
    channels = ("melanin", "hemoglobin", "shading")
    for transform in names:
        aggregate[transform] = {}
        for method in methods:
            aggregate[transform][method] = {}
            for channel in channels:
                for metric in ("r", "rmse", "bias"):
                    key = f"{channel}_{metric}"
                    vals = [
                        item["comparisons_to_reference"][transform][method][key]
                        for item in image_results
                    ]
                    aggregate[transform][method][f"mean_{key}"] = finite_mean(vals)

    own_mask_aggregate: dict[str, dict[str, float]] = {}
    for transform in names:
        own_mask_aggregate[transform] = {}
        for channel in ("melanin", "hemoglobin", "shading"):
            for metric in ("r", "rmse", "bias"):
                key = f"{channel}_{metric}"
                vals = [item["current_basis_using_per_transform_masks"][transform][key] for item in image_results]
                own_mask_aggregate[transform][f"mean_{key}"] = finite_mean(vals)

    result = {
        "experiment": "exp03_synthetic_relight_stress",
        "status": "synthetic engineering audit; not physiological validation",
        "fixture_count": len(image_results),
        "transforms": {name: spec.tolist() if isinstance(spec, np.ndarray) else spec for name, spec in TRANSFORMS.items()},
        "roi_definition": "fixed centered crop; not a skin mask",
        "scoring": "fixed-common-mask per-image Pearson r, RMSE, bias; also current basis recomputed with each transform's own 12/245 mask; arithmetic mean across JPEG fixtures",
        "aggregate_mean_scores": aggregate,
        "current_basis_per_transform_mask_aggregate": own_mask_aggregate,
        "images": image_results,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(json.dumps({"output": str(OUT.relative_to(ROOT)), "fixture_count": len(files), "aggregate": aggregate}, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
