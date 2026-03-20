"""Colab / Kaggle GPU training & ablation benchmark for GeoPhys-Net.

Usage (on Colab / Kaggle with GPU):
  python experiments/geophys_cc/train_colab.py \
    --data-dir /path/to/portraits \
    --models geophys_full ablation_nogeo ablation_global baseline_direct_cnn \
    --epochs 15 --batch-size 32 --img-size 224 \
    --out-dir runs/geophys_benchmark

Evaluates every model + non-learned baselines (No WB, Grey-Edge + Planckian)
on the exact same held-out test split across 4 regimes:
  1. clean_d65          (zero-overcorrection check)
  2. uniform_indoor     (single indoor light + partial phone AWB)
  3. mixed_directional  (two opposing directional lights on 3D face normals)
  4. harsh_isp          (mixed light + nonlinear phone ISP S-curve)
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image
import torch
from torch.utils.data import DataLoader, Dataset

# Allow running directly as a script from repo root or inside experiments/geophys_cc
SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from color_physics import ciede2000_np, linear_rgb_to_lab_np, srgb_to_linear_np
from geometry_and_sim import (
    FaceGeometry,
    MediaPipeGeometryExtractor,
    compute_masked_mean_lab,
    grey_edge_planckian_wb_np,
    simulate_post_isp_relight,
)
from models import build_model, compute_consistency_loss


IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def discover_images(data_dir: Path, max_images: int = 0) -> List[Path]:
    paths = sorted(p for p in data_dir.rglob("*") if p.suffix.lower() in IMAGE_EXTS)
    if max_images > 0:
        paths = paths[:max_images]
    if len(paths) < 4:
        raise ValueError(f"Found only {len(paths)} images in {data_dir}. Need at least 4.")
    return paths


class MultiLightPortraitDataset(Dataset):
    """Generates paired multi-light post-ISP views (A, B) of each portrait."""

    def __init__(
        self,
        image_paths: List[Path],
        img_size: int = 224,
        deterministic: bool = False,
        seed: int = 42,
        fixed_regime: str = "random",
    ) -> None:
        self.image_paths = image_paths
        self.img_size = img_size
        self.deterministic = deterministic
        self.seed = seed
        self.fixed_regime = fixed_regime
        self._geom_extractor = MediaPipeGeometryExtractor()
        self._geom_cache: Dict[int, FaceGeometry] = {}

    def __len__(self) -> int:
        return len(self.image_paths)

    def _load_canonical(self, idx: int) -> Tuple[np.ndarray, FaceGeometry]:
        img = Image.open(self.image_paths[idx]).convert("RGB").resize((self.img_size, self.img_size), Image.BICUBIC)
        arr_u8 = np.asarray(img, dtype=np.uint8)
        if idx not in self._geom_cache:
            self._geom_cache[idx] = self._geom_extractor.extract(arr_u8)
        return (arr_u8.astype(np.float32) / 255.0), self._geom_cache[idx]

    def __getitem__(self, idx: int) -> Dict[str, torch.Tensor]:
        canonical, geom = self._load_canonical(idx)
        rng = np.random.default_rng(self.seed + idx * 9973) if self.deterministic else np.random.default_rng()

        gt_lin = srgb_to_linear_np(canonical)
        gt_skin_lab = compute_masked_mean_lab(gt_lin, geom.skin_mask)
        gt_lip_lab = compute_masked_mean_lab(gt_lin, geom.lip_mask)

        reg_a = self.fixed_regime
        # For paired consistency, B is always a different non-trivial lighting condition
        reg_b = "mixed_directional" if self.fixed_regime == "clean_d65" else self.fixed_regime

        obs_a, meta_a = simulate_post_isp_relight(canonical, geom, rng, regime=reg_a)
        obs_b, meta_b = simulate_post_isp_relight(canonical, geom, rng, regime=reg_b)

        return {
            "img_a": torch.from_numpy(obs_a.transpose(2, 0, 1)),
            "img_b": torch.from_numpy(obs_b.transpose(2, 0, 1)),
            "normals": torch.from_numpy(geom.normals.transpose(2, 0, 1)),
            "skin_mask": torch.from_numpy(geom.skin_mask[None, ...]),
            "lip_mask": torch.from_numpy(geom.lip_mask[None, ...]),
            "gt_skin_lab": torch.from_numpy(gt_skin_lab),
            "gt_lip_lab": torch.from_numpy(gt_lip_lab),
            "is_clean_d65_a": torch.tensor(meta_a["regime_id"] == 0.0, dtype=torch.bool),
            "regime_a": torch.tensor(int(meta_a["regime_id"]), dtype=torch.long),
        }


@torch.no_grad()
def evaluate_nonlearned_baselines(val_paths: List[Path], img_size: int, seed: int) -> Dict[str, Dict[str, float]]:
    """Evaluate No-WB and Grey-Edge+Planckian baselines on the exact same test regimes."""
    regimes = ["clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp"]
    results: Dict[str, Dict[str, float]] = {}

    for method in ["baseline_no_wb", "baseline_grey_edge_planckian"]:
        skin_errs_all, lip_errs_all, cons_skin_all = [], [], []
        by_regime: Dict[str, List[float]] = {r: [] for r in regimes}

        for r_idx, reg in enumerate(regimes):
            ds = MultiLightPortraitDataset(val_paths, img_size=img_size, deterministic=True, seed=seed + 1000 * r_idx, fixed_regime=reg)
            for i in range(len(ds)):
                item = ds[i]
                img_a = item["img_a"].numpy().transpose(1, 2, 0)
                img_b = item["img_b"].numpy().transpose(1, 2, 0)
                skin_m = item["skin_mask"].numpy()[0]
                lip_m = item["lip_mask"].numpy()[0]
                face_m = np.clip(skin_m + lip_m, 0.0, 1.0)
                gt_skin = item["gt_skin_lab"].numpy()
                gt_lip = item["gt_lip_lab"].numpy()

                if method == "baseline_no_wb":
                    lin_a = srgb_to_linear_np(img_a)
                    lin_b = srgb_to_linear_np(img_b)
                else:
                    lin_a = grey_edge_planckian_wb_np(img_a, face_m)
                    lin_b = grey_edge_planckian_wb_np(img_b, face_m)

                pred_skin_a = compute_masked_mean_lab(lin_a, skin_m)
                pred_lip_a = compute_masked_mean_lab(lin_a, lip_m)
                pred_skin_b = compute_masked_mean_lab(lin_b, skin_m)

                de_skin = float(ciede2000_np(pred_skin_a, gt_skin))
                de_lip = float(ciede2000_np(pred_lip_a, gt_lip))
                de_cons = float(ciede2000_np(pred_skin_a, pred_skin_b))

                by_regime[reg].append(de_skin)
                skin_errs_all.append(de_skin)
                lip_errs_all.append(de_lip)
                cons_skin_all.append(de_cons)

        results[method] = {
            "skin_de00_mean": float(np.mean(skin_errs_all)),
            "skin_de00_p95": float(np.percentile(skin_errs_all, 95)),
            "lip_de00_mean": float(np.mean(lip_errs_all)),
            "cross_light_cons_de00": float(np.mean(cons_skin_all)),
            **{f"skin_de00_{r}": float(np.mean(by_regime[r])) for r in regimes},
        }
    return results


@torch.no_grad()
def evaluate_model(
    model: torch.nn.Module,
    val_paths: List[Path],
    img_size: int,
    batch_size: int,
    device: torch.device,
    seed: int,
) -> Dict[str, float]:
    model.eval()
    regimes = ["clean_d65", "uniform_indoor", "mixed_directional", "harsh_isp"]
    skin_errs_all, lip_errs_all, cons_skin_all = [], [], []
    by_regime: Dict[str, List[float]] = {r: [] for r in regimes}

    for r_idx, reg in enumerate(regimes):
        ds = MultiLightPortraitDataset(val_paths, img_size=img_size, deterministic=True, seed=seed + 1000 * r_idx, fixed_regime=reg)
        loader = DataLoader(ds, batch_size=batch_size, shuffle=False, num_workers=0)
        for batch in loader:
            img_a = batch["img_a"].to(device)
            img_b = batch["img_b"].to(device)
            normals = batch["normals"].to(device)
            skin_m = batch["skin_mask"].to(device)
            lip_m = batch["lip_mask"].to(device)
            gt_skin = batch["gt_skin_lab"].numpy()
            gt_lip = batch["gt_lip_lab"].numpy()

            out_a = model(img_a, normals, skin_m, lip_m)
            out_b = model(img_b, normals, skin_m, lip_m)

            pred_skin_a = out_a["skin_lab"].cpu().numpy()
            pred_lip_a = out_a["lip_lab"].cpu().numpy()
            pred_skin_b = out_b["skin_lab"].cpu().numpy()

            de_skin = ciede2000_np(pred_skin_a, gt_skin)
            de_lip = ciede2000_np(pred_lip_a, gt_lip)
            de_cons = ciede2000_np(pred_skin_a, pred_skin_b)

            by_regime[reg].extend(de_skin.tolist())
            skin_errs_all.extend(de_skin.tolist())
            lip_errs_all.extend(de_lip.tolist())
            cons_skin_all.extend(de_cons.tolist())

    return {
        "skin_de00_mean": float(np.mean(skin_errs_all)),
        "skin_de00_p95": float(np.percentile(skin_errs_all, 95)),
        "lip_de00_mean": float(np.mean(lip_errs_all)),
        "cross_light_cons_de00": float(np.mean(cons_skin_all)),
        **{f"skin_de00_{r}": float(np.mean(by_regime[r])) for r in regimes},
    }


def train_one_model(
    model_name: str,
    train_paths: List[Path],
    val_paths: List[Path],
    args: argparse.Namespace,
    device: torch.device,
) -> Dict[str, float]:
    print(f"\n=== Training {model_name} on {device} ({len(train_paths)} train / {len(val_paths)} val) ===")
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)

    model = build_model(model_name, pretrained=not args.no_pretrained).to(device)
    n_params = sum(p.numel() for p in model.parameters() if p.requires_grad)
    print(f"Trainable parameters: {n_params:,}")

    train_ds = MultiLightPortraitDataset(train_paths, img_size=args.img_size, deterministic=False, seed=args.seed)
    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, num_workers=args.num_workers, drop_last=False)

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(args.epochs, 1))

    t0 = time.time()
    for epoch in range(1, args.epochs + 1):
        model.train()
        losses = []
        for batch in train_loader:
            img_a = batch["img_a"].to(device)
            img_b = batch["img_b"].to(device)
            normals = batch["normals"].to(device)
            skin_m = batch["skin_mask"].to(device)
            lip_m = batch["lip_mask"].to(device)
            gt_skin = batch["gt_skin_lab"].to(device)
            gt_lip = batch["gt_lip_lab"].to(device)
            is_d65 = batch["is_clean_d65_a"].to(device)

            out_a = model(img_a, normals, skin_m, lip_m)
            out_b = model(img_b, normals, skin_m, lip_m)
            loss_dict = compute_consistency_loss(out_a, out_b, gt_skin, gt_lip, is_d65)

            opt.zero_grad(set_to_none=True)
            loss_dict["total"].backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            opt.step()
            losses.append(float(loss_dict["total"].item()))

        sched.step()
        if epoch == 1 or epoch == args.epochs or epoch % max(1, args.epochs // 5) == 0:
            print(f"  Epoch {epoch:02d}/{args.epochs} | loss={np.mean(losses):.3f} | elapsed={time.time()-t0:.1f}s")

    metrics = evaluate_model(model, val_paths, args.img_size, args.batch_size, device, args.seed)
    metrics["params"] = n_params

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), out_dir / f"{model_name}.pt")

    if args.export_onnx and model_name == "geophys_full":
        model.eval().cpu()
        dummy_img = torch.zeros(1, 3, args.img_size, args.img_size)
        dummy_nrm = torch.zeros(1, 3, args.img_size, args.img_size)
        dummy_sm = torch.ones(1, 1, args.img_size, args.img_size)
        dummy_lm = torch.ones(1, 1, args.img_size, args.img_size)
        onnx_path = out_dir / f"{model_name}.onnx"
        torch.onnx.export(
            model,
            (dummy_img, dummy_nrm, dummy_sm, dummy_lm),
            str(onnx_path),
            input_names=["img_srgb", "normals", "skin_mask", "lip_mask"],
            output_names=["skin_lab", "lip_lab", "corrected_lin", "illum_log_gains", "delta_gamma"],
            opset_version=17,
        )
        print(f"Exported ONNX model to {onnx_path}")

    return metrics


def print_summary_table(results: Dict[str, Dict[str, float]]) -> None:
    print("\n" + "=" * 106)
    print(f"{'Model':<28} | {'Skin dE':>7} | {'P95':>6} | {'Lip dE':>6} | {'Consist':>7} | {'D65':>6} | {'Unif':>6} | {'Mixed':>6} | {'Harsh':>6}")
    print("-" * 106)
    for name, m in results.items():
        print(
            f"{name:<28} | {m['skin_de00_mean']:>7.2f} | {m['skin_de00_p95']:>6.2f} | "
            f"{m['lip_de00_mean']:>6.2f} | {m['cross_light_cons_de00']:>7.2f} | "
            f"{m['skin_de00_clean_d65']:>6.2f} | {m['skin_de00_uniform_indoor']:>6.2f} | "
            f"{m['skin_de00_mixed_directional']:>6.2f} | {m['skin_de00_harsh_isp']:>6.2f}"
        )
    print("=" * 106)


def main() -> None:
    parser = argparse.ArgumentParser(description="Train and benchmark GeoPhys-Net vs SoTA baselines.")
    parser.add_argument("--data-dir", type=Path, required=True, help="Directory of portrait images (e.g., CelebA-HQ / FFHQ).")
    parser.add_argument("--max-images", type=int, default=2000, help="Cap total images for fast iteration (0 = all).")
    parser.add_argument("--models", nargs="+", default=["geophys_full", "ablation_nogeo", "ablation_global", "baseline_direct_cnn"])
    parser.add_argument("--epochs", type=int, default=15)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--img-size", type=int, default=224)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--num-workers", type=int, default=2)
    parser.add_argument("--no-pretrained", action="store_true")
    parser.add_argument("--export-onnx", action="store_true")
    parser.add_argument("--out-dir", type=Path, default=Path("experiments/runs/geophys_cc"))
    args = parser.parse_args()

    paths = discover_images(args.data_dir, max_images=args.max_images)
    rng = np.random.default_rng(args.seed)
    perm = rng.permutation(len(paths))
    split = max(1, int(0.8 * len(paths)))
    train_paths = [paths[i] for i in perm[:split]]
    val_paths = [paths[i] for i in perm[split:]]

    device = torch.device("cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu"))
    print(f"Device: {device} | Total images: {len(paths)} (train={len(train_paths)}, val={len(val_paths)})")

    results = evaluate_nonlearned_baselines(val_paths, args.img_size, args.seed)
    for model_name in args.models:
        results[model_name] = train_one_model(model_name, train_paths, val_paths, args, device)

    print_summary_table(results)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    out_json = args.out_dir / "summary.json"
    out_json.write_text(json.dumps(results, indent=2))
    print(f"\nSaved full results to {out_json}")


if __name__ == "__main__":
    main()
