"""GeoPhys-Net and controlled SoTA/ablation baselines (PyTorch).

Models implemented (all share identical input/output contract for fair benchmarking):
  1. geophys_full   (Ours): MobileNetV3-Small [RGB + 3D Normals] -> Spatially-Varying
                            Residual Bradford CAT + Residual ISP Gamma -> Masked D65 Lab
  2. ablation_nogeo       : Same physics head, RGB only (no 3D normals)
  3. ablation_global      : RGB + 3D Normals, Global Bradford CAT only (no spatial map)
  4. baseline_direct_cnn  : Plain MobileNetV3-Small [RGB] -> Direct (skin_Lab, lip_Lab) regression

All physics heads are zero-initialized so they begin at exact identity on D65 images.
"""

from __future__ import annotations

from typing import Dict

import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision.models import MobileNet_V3_Small_Weights, mobilenet_v3_small

from color_physics import (
    apply_residual_physics_correction_torch,
    ciede2000_torch,
    linear_rgb_to_lab_torch,
)


def _masked_mean_lab(lin_rgb: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    """Compute differentiable masked mean linear RGB -> D65 CIE L*a*b*.

    Args:
        lin_rgb: (B, 3, H, W) corrected linear RGB.
        mask: (B, 1, H, W) binary/soft mask in [0, 1].
    Returns:
        (B, 3) CIE L*a*b* per image.
    """
    # Soft-weight down clipped pixels so specular highlights don't dominate
    valid = ((lin_rgb.max(dim=1, keepdim=True).values < 0.96) & (lin_rgb.min(dim=1, keepdim=True).values > 0.02)).float()
    w = mask * valid
    # Fallback to raw mask if valid intersection is tiny
    w_sum = w.sum(dim=(2, 3), keepdim=True)
    w = torch.where(w_sum > 10.0, w, mask)
    denom = torch.clamp(w.sum(dim=(2, 3)), min=1.0)  # (B, 1)
    mean_rgb = (lin_rgb * w).sum(dim=(2, 3)) / denom  # (B, 3)
    return linear_rgb_to_lab_torch(mean_rgb)


def _build_mobilenet_encoder(in_channels: int, pretrained: bool = True) -> nn.Sequential:
    """Load MobileNetV3-Small feature extractor and adapt first conv for 3 or 6 channels."""
    weights = MobileNet_V3_Small_Weights.DEFAULT if pretrained else None
    backbone = mobilenet_v3_small(weights=weights)
    features = backbone.features  # output: (B, 576, H/32, W/32)

    if in_channels != 3:
        old_conv: nn.Conv2d = features[0][0]
        new_conv = nn.Conv2d(
            in_channels,
            old_conv.out_channels,
            kernel_size=old_conv.kernel_size,
            stride=old_conv.stride,
            padding=old_conv.padding,
            bias=old_conv.bias is not None,
        )
        with torch.no_grad():
            new_conv.weight[:, :3] = old_conv.weight
            # Zero-init extra geometry channels so pretrained RGB features are preserved at step 0
            new_conv.weight[:, 3:].zero_()
        features[0][0] = new_conv
    return features


class GeoPhysNet(nn.Module):
    """Lightweight Vision + 3D Geometry + Differentiable Residual Physics Correction."""

    def __init__(
        self,
        use_normals: bool = True,
        spatial_physics: bool = True,
        pretrained: bool = True,
    ) -> None:
        super().__init__()
        self.use_normals = use_normals
        self.spatial_physics = spatial_physics
        in_ch = 6 if use_normals else 3

        self.encoder = _build_mobilenet_encoder(in_ch, pretrained=pretrained)

        if spatial_physics:
            # Smooth low-res residual illuminant decoder (H/32 -> 16x16 -> bilinear to HxW)
            self.spatial_head = nn.Sequential(
                nn.Conv2d(576, 128, kernel_size=3, padding=1),
                nn.GroupNorm(8, 128),
                nn.SiLU(inplace=True),
                nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False),
                nn.Conv2d(128, 64, kernel_size=3, padding=1),
                nn.GroupNorm(8, 64),
                nn.SiLU(inplace=True),
                nn.Conv2d(64, 3, kernel_size=1),
            )
            # Zero-init final conv -> exact identity (zero WB shift) at initialization
            nn.init.zeros_(self.spatial_head[-1].weight)
            nn.init.zeros_(self.spatial_head[-1].bias)
        else:
            self.global_ill_head = nn.Sequential(
                nn.Linear(576, 128),
                nn.SiLU(inplace=True),
                nn.Linear(128, 3),
            )
            nn.init.zeros_(self.global_ill_head[-1].weight)
            nn.init.zeros_(self.global_ill_head[-1].bias)

        # Residual ISP tone-curve exponent delta_gamma in [-0.30, 0.30]
        self.gamma_head = nn.Sequential(
            nn.Linear(576, 64),
            nn.SiLU(inplace=True),
            nn.Linear(64, 1),
        )
        nn.init.zeros_(self.gamma_head[-1].weight)
        nn.init.zeros_(self.gamma_head[-1].bias)

    def forward(
        self,
        img_srgb: torch.Tensor,
        normals: torch.Tensor,
        skin_mask: torch.Tensor,
        lip_mask: torch.Tensor,
    ) -> Dict[str, torch.Tensor]:
        """Forward pass returning corrected linear RGB and D65 skin/lip L*a*b*."""
        # Normalize RGB for MobileNetV3 encoder
        mean = torch.tensor([0.485, 0.456, 0.406], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        x_rgb = (img_srgb - mean) / std
        x = torch.cat([x_rgb, normals], dim=1) if self.use_normals else x_rgb

        feat = self.encoder(x)  # (B, 576, h, w)
        pooled = feat.mean(dim=(2, 3))  # (B, 576)

        delta_gamma = 0.30 * torch.tanh(self.gamma_head(pooled)).view(-1, 1, 1, 1)

        if self.spatial_physics:
            raw_map = self.spatial_head(feat)  # (B, 3, 2h, 2w)
            illum_log_gains = 0.65 * torch.tanh(raw_map)
            illum_log_gains = F.interpolate(
                illum_log_gains, size=img_srgb.shape[-2:], mode="bilinear", align_corners=False
            )
        else:
            raw_vec = 0.65 * torch.tanh(self.global_ill_head(pooled)).view(-1, 3, 1, 1)
            illum_log_gains = raw_vec.expand(-1, -1, img_srgb.shape[-2], img_srgb.shape[-1])

        corrected_lin = apply_residual_physics_correction_torch(img_srgb, illum_log_gains, delta_gamma)
        skin_lab = _masked_mean_lab(corrected_lin, skin_mask)
        lip_lab = _masked_mean_lab(corrected_lin, lip_mask)

        return {
            "skin_lab": skin_lab,
            "lip_lab": lip_lab,
            "corrected_lin": corrected_lin,
            "illum_log_gains": illum_log_gains,
            "delta_gamma": delta_gamma,
        }


class BaselineDirectCNN(nn.Module):
    """Regular neural baseline: MobileNetV3-Small predicting (skin_Lab, lip_Lab) directly."""

    def __init__(self, pretrained: bool = True) -> None:
        super().__init__()
        self.encoder = _build_mobilenet_encoder(3, pretrained=pretrained)
        self.head = nn.Sequential(
            nn.Linear(576, 128),
            nn.SiLU(inplace=True),
            nn.Linear(128, 6),  # [skin_L, skin_a, skin_b, lip_L, lip_a, lip_b]
        )

    def forward(
        self,
        img_srgb: torch.Tensor,
        normals: torch.Tensor,
        skin_mask: torch.Tensor,
        lip_mask: torch.Tensor,
    ) -> Dict[str, torch.Tensor]:
        mean = torch.tensor([0.485, 0.456, 0.406], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        std = torch.tensor([0.229, 0.224, 0.225], device=img_srgb.device, dtype=img_srgb.dtype).view(1, 3, 1, 1)
        feat = self.encoder((img_srgb - mean) / std)
        pooled = feat.mean(dim=(2, 3))
        out = self.head(pooled)
        # Scale outputs to reasonable CIE L*a*b* range
        skin_lab = torch.stack(
            [torch.sigmoid(out[:, 0]) * 100.0, torch.tanh(out[:, 1]) * 60.0, torch.tanh(out[:, 2]) * 60.0], dim=-1
        )
        lip_lab = torch.stack(
            [torch.sigmoid(out[:, 3]) * 100.0, torch.tanh(out[:, 4]) * 60.0, torch.tanh(out[:, 5]) * 60.0], dim=-1
        )
        return {
            "skin_lab": skin_lab,
            "lip_lab": lip_lab,
        }


def build_model(name: str, pretrained: bool = True) -> nn.Module:
    if name == "geophys_full":
        return GeoPhysNet(use_normals=True, spatial_physics=True, pretrained=pretrained)
    if name == "ablation_nogeo":
        return GeoPhysNet(use_normals=False, spatial_physics=True, pretrained=pretrained)
    if name == "ablation_global":
        return GeoPhysNet(use_normals=True, spatial_physics=False, pretrained=pretrained)
    if name == "baseline_direct_cnn":
        return BaselineDirectCNN(pretrained=pretrained)
    raise ValueError(f"Unknown model name: {name}")


def compute_consistency_loss(
    out_a: Dict[str, torch.Tensor],
    out_b: Dict[str, torch.Tensor],
    gt_skin_lab: torch.Tensor,
    gt_lip_lab: torch.Tensor,
    is_clean_d65_a: torch.Tensor,
    lambda_cons: float = 0.5,
    lambda_d65_reg: float = 0.25,
    lambda_smooth: float = 0.05,
) -> Dict[str, torch.Tensor]:
    """Joint Fidelity + Cross-Light Consistency + Zero-Overcorrection loss."""
    fid_skin = 0.5 * (ciede2000_torch(out_a["skin_lab"], gt_skin_lab).mean() + ciede2000_torch(out_b["skin_lab"], gt_skin_lab).mean())
    fid_lip = 0.5 * (ciede2000_torch(out_a["lip_lab"], gt_lip_lab).mean() + ciede2000_torch(out_b["lip_lab"], gt_lip_lab).mean())
    loss_fid = fid_skin + 0.5 * fid_lip

    cons_skin = ciede2000_torch(out_a["skin_lab"], out_b["skin_lab"]).mean()
    cons_lip = ciede2000_torch(out_a["lip_lab"], out_b["lip_lab"]).mean()
    loss_cons = cons_skin + 0.5 * cons_lip

    loss_reg = torch.tensor(0.0, device=gt_skin_lab.device)
    if "illum_log_gains" in out_a:
        # 1. Penalize unnecessary correction on clean D65 inputs
        if is_clean_d65_a.any():
            m = is_clean_d65_a.view(-1, 1, 1, 1).float()
            d65_pen = (m * (out_a["illum_log_gains"] ** 2)).sum() / torch.clamp(m.sum() * out_a["illum_log_gains"][0].numel(), min=1.0)
            gamma_pen = (m * (out_a["delta_gamma"] ** 2)).sum() / torch.clamp(m.sum(), min=1.0)
            loss_reg = loss_reg + lambda_d65_reg * (d65_pen + gamma_pen)
        # 2. Spatial smoothness on predicted illuminant field (prevents high-freq texture distortion)
        ig = out_a["illum_log_gains"]
        tv = (ig[:, :, :, 1:] - ig[:, :, :, :-1]).abs().mean() + (ig[:, :, 1:, :] - ig[:, :, :-1, :]).abs().mean()
        loss_reg = loss_reg + lambda_smooth * tv

    total = loss_fid + lambda_cons * loss_cons + loss_reg
    return {
        "total": total,
        "fidelity": loss_fid,
        "consistency": loss_cons,
        "reg": loss_reg,
    }
