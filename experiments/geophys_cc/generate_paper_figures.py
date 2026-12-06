"""Generate publication-grade vector PDF figures for docs/planckphys_paper.tex
directly from verified machine-readable JSON benchmark outputs.
"""

from __future__ import annotations

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as patches
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
FIG_DIR = ROOT / "docs" / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)

plt.rcParams.update({
    "font.family": "serif",
    "font.size": 9,
    "axes.titlesize": 10,
    "axes.labelsize": 9,
    "xtick.labelsize": 8,
    "ytick.labelsize": 8,
    "legend.fontsize": 8,
    "axes.spines.top": False,
    "axes.spines.right": False,
    "pdf.fonttype": 42,
    "ps.fonttype": 42,
})


def load_json(rel: str) -> dict:
    return json.loads((ROOT / rel).read_text())


def make_fig1_architecture() -> None:
    """Clean schematic of PlanckPhys-Net architecture and dual-branch co-training."""
    fig, ax = plt.subplots(figsize=(7.2, 2.7))
    ax.set_xlim(0, 10)
    ax.set_ylim(0, 3.8)
    ax.axis("off")

    def box(x, y, w, h, title, sub="", fc="#F4F6FA", ec="#2B4C7E", lw=1.2, title_fs=8.2):
        r = patches.FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.06,rounding_size=0.08", facecolor=fc, edgecolor=ec, linewidth=lw)
        ax.add_patch(r)
        if sub:
            ax.text(x + w / 2, y + h * 0.65, title, ha="center", va="center", fontweight="bold", fontsize=title_fs, color="#1A1A1A")
            ax.text(x + w / 2, y + h * 0.30, sub, ha="center", va="center", fontsize=6.9, color="#3A3A3A")
        else:
            ax.text(x + w / 2, y + h / 2, title, ha="center", va="center", fontweight="bold", fontsize=title_fs, color="#1A1A1A")

    def arrow(x1, y1, x2, y2, color="#333333", ls="-"):
        ax.annotate("", xy=(x2, y2), xytext=(x1, y1), arrowprops=dict(arrowstyle="-|>", color=color, lw=1.1, linestyle=ls))

    # Main forward path
    box(0.15, 1.55, 1.30, 1.05, "Post-ISP\nsRGB Selfie", "224x224 RGB", fc="#FFF7ED", ec="#C2410C")
    box(1.80, 1.55, 1.65, 1.05, "MobileNetV3-S\nEncoder", "1.67M params\n29.2 ms CPU", fc="#EFF6FF", ec="#1D4ED8")
    box(3.80, 1.55, 1.95, 1.05, "Planckian-Basis\nSpatial Head", "Softmax(K=5 CIE)\n+ Duv Tint (14x14)", fc="#EEF2FF", ec="#4338CA")
    box(6.10, 1.55, 1.75, 1.05, "Luma-Preserving\nBradford CAT", "LMS Cone Space\n(No L* Collapse)", fc="#ECFDF5", ec="#047857")
    box(8.20, 1.55, 1.65, 1.05, "Canonical D65\nSkin & Lip Lab", "CIEDE2000 / K-M\nCosmetic Match", fc="#FDF2F8", ec="#BE185D")

    arrow(1.48, 2.08, 1.77, 2.08)
    arrow(3.48, 2.08, 3.77, 2.08)
    arrow(5.78, 2.08, 6.07, 2.08)
    arrow(7.88, 2.08, 8.17, 2.08)

    # Skip connection: raw image into Bradford CAT
    ax.plot([0.80, 0.80, 6.97, 6.97], [2.62, 3.25, 3.25, 2.66], color="#555555", lw=1.0, ls="--")
    arrow(6.97, 2.85, 6.97, 2.63, color="#555555")
    ax.text(3.85, 3.40, "sRGB -> Linear RGB (full resolution bypass)", ha="center", va="center", fontsize=7.0, style="italic", color="#444444")

    # Training supervision boxes below (generous width so text never touches borders)
    box(0.25, 0.15, 4.45, 0.92, "Branch A: D65 Fidelity Anchor (CelebA-HQ)", "Multi-illuminant / mixed relighting -> dE00(skin, lip)", fc="#F8FAFC", ec="#475569", lw=1.0, title_fs=7.3)
    box(5.05, 0.15, 4.80, 0.92, "Branch B: Real-Identity Co-Training (Disjoint LFW)", "Same-person chroma consistency + Anti-Collapse Var Floor", fc="#FEFCE8", ec="#A16207", lw=1.0, title_fs=7.3)

    arrow(9.02, 1.52, 9.02, 1.12, color="#A16207", ls=":")
    ax.plot([9.02, 2.48, 2.48], [1.28, 1.28, 1.12], color="#475569", lw=1.0, ls=":")
    arrow(2.48, 1.25, 2.48, 1.10, color="#475569", ls=":")

    fig.tight_layout(pad=0.2)
    fig.savefig(FIG_DIR / "fig1_architecture.pdf", bbox_inches="tight")
    plt.close(fig)


def make_fig2_collapse_ablation() -> None:
    """Two-panel proof of (a) Lightness Collapse (v2 vs v3 vs v4) and (b) Chroma Collapse on Real LFW."""
    v2 = load_json("experiments/runs/geophys_cc_kaggle_v2/summary.json")
    v3 = load_json("experiments/runs/geophys_cc_kaggle_v3/summary.json")
    v4 = load_json("experiments/runs/geophys_cc_kaggle_v4/summary.json")
    lfw_sota = load_json("experiments/runs/spatialphys_lfw_sota_v2/lfw_zeroshot_summary.json")
    lfw_pp = load_json("experiments/runs/planckphys_cotrain_v1/planckphys_lfw_results.json")

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(7.2, 2.85))

    # Panel (a): Lightness collapse from exposure/gamma vs pure Bradford on CelebA-HQ
    labels_a = ["Direct CNN\n(No Physics)", "Spatial +\nExposure (v3)", "Spatial +\nGamma (v2)", "Pure Spatial\nBradford (v4)"]
    skin_de = [
        v2["baseline_direct_cnn"]["skin_de00_mean"],
        v3["geophys_full"]["skin_de00_mean"],
        v2["geophys_full"]["skin_de00_mean"],
        v4["v4_pure_nogeo"]["skin_de00_mean"],
    ]
    d65_de = [
        v2["baseline_direct_cnn"]["skin_de00_clean_d65"],
        v3["geophys_full"]["skin_de00_clean_d65"],
        v2["geophys_full"]["skin_de00_clean_d65"],
        v4["v4_pure_nogeo"]["skin_de00_clean_d65"],
    ]
    x = np.arange(len(labels_a))
    w = 0.36
    b1 = ax1.bar(x - w / 2, skin_de, w, label="Mean Skin $\\Delta E_{00}$ (4 regimes)", color="#3B82F6", edgecolor="#1E3A8A", lw=0.7)
    b2 = ax1.bar(x + w / 2, d65_de, w, label="Clean D65 Drift $\\Delta E_{00}$", color="#F59E0B", edgecolor="#92400E", lw=0.7)
    for bars in (b1, b2):
        for bar in bars:
            h = bar.get_height()
            ax1.text(bar.get_x() + bar.get_width() / 2, h + 0.08, f"{h:.2f}", ha="center", va="bottom", fontsize=7.2)
    ax1.set_xticks(x)
    ax1.set_xticklabels(labels_a, fontsize=7.5)
    ax1.set_ylabel("$\\Delta E_{00}$ (lower is better)")
    ax1.set_ylim(0, 5.2)
    ax1.set_title("(a) Lightness Collapse in Controlled Ablations")
    ax1.legend(frameon=False, loc="upper right", fontsize=7.2)
    ax1.grid(axis="y", alpha=0.25, linestyle="--")

    # Panel (b): Real LFW (160 unseen people) — Within-ID Chroma vs ICC Chroma (anti-collapse!)
    pts = [
        ("No WB", lfw_sota["baseline_no_wb"]["within_id_chroma_ab"], lfw_sota["baseline_no_wb"]["icc_chroma_mean"], "#64748B", "o", (-4, -14)),
        ("Grey-Edge", lfw_sota["baseline_grey_edge_planckian"]["within_id_chroma_ab"], lfw_sota["baseline_grey_edge_planckian"]["icc_chroma_mean"], "#94A3B8", "s", (-46, 7)),
        ("Deep WB\n(CVPR'20)", lfw_sota["sota_deep_wb_cvpr2020"]["within_id_chroma_ab"], lfw_sota["sota_deep_wb_cvpr2020"]["icc_chroma_mean"], "#DC2626", "D", (-48, 7)),
        ("Synth-Only", lfw_pp["planckphys_synth_only"]["within_id_chroma_ab"], lfw_pp["planckphys_synth_only"]["icc_chroma_mean"], "#0284C7", "^", (-46, -14)),
        ("No Var-Floor\n(Collapse!)", lfw_pp["planckphys_cotrain_no_varfloor"]["within_id_chroma_ab"], lfw_pp["planckphys_cotrain_no_varfloor"]["icc_chroma_mean"], "#EA580C", "X", (7, -6)),
        ("PlanckPhys-Net\n(Ours)", lfw_pp["planckphys_cotrain_full"]["within_id_chroma_ab"], lfw_pp["planckphys_cotrain_full"]["icc_chroma_mean"], "#059669", "*", (8, -14)),
    ]
    for name, cx, cy, col, mk, (dx, dy) in pts:
        sz = 135 if mk == "*" else 55
        ax2.scatter(cx, cy, c=col, marker=mk, s=sz, edgecolors="#111111", linewidths=0.7, zorder=4)
        ax2.annotate(name, (cx, cy), xytext=(dx, dy), textcoords="offset points", fontsize=7.2, fontweight="bold" if "Ours" in name else "normal", color=col if "Collapse" in name or "Ours" in name else "#1F2937")

    # Highlight better corner cleanly away from the green star
    ax2.text(5.18, 0.412, "Better\n(Consistent + High ICC)", fontsize=6.9, color="#047857", style="italic", va="top")
    ax2.set_xlabel("Within-ID Chroma $\\Delta E_{ab}$ (lower = more consistent)")
    ax2.set_ylabel("ICC Chroma (higher = less collapse)")
    ax2.set_xlim(5.0, 11.4)
    ax2.set_ylim(0.12, 0.435)
    ax2.set_title("(b) Real-World LFW (160 Unseen People)")
    ax2.grid(alpha=0.25, linestyle="--")

    fig.tight_layout(pad=0.8, w_pad=2.2)
    fig.savefig(FIG_DIR / "fig2_collapse_ablation.pdf", bbox_inches="tight")
    plt.close(fig)


def make_fig3_sota_comparison() -> None:
    """Two-panel comparison vs CVPR 2020 Deep WB: (a) 4-regime D65 fidelity, (b) Accuracy-Speed Pareto."""
    gt = load_json("experiments/runs/planckphys_gt_verify/gt_verify_summary.json")["celeba_gt_d65"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(7.2, 2.85))

    # Panel (a): Grouped bar across regimes
    metrics = ["d65_de00", "uniform_de00", "mixed_de00", "mixlr_chroma", "harsh_de00"]
    m_labels = ["Clean D65", "Uniform", "Mixed", "Mix L/R\nChroma", "Harsh ISP"]
    x = np.arange(len(metrics))
    w = 0.25

    ge_vals = [gt["baseline_grey_edge_planckian"][k] for k in metrics]
    dwb_vals = [gt["sota_deep_wb_cvpr2020"][k] for k in metrics]
    pp_vals = [gt["planckphys_cotrain_full"][k] for k in metrics]

    ax1.bar(x - w, ge_vals, w, label="Grey-Edge+Planckian", color="#94A3B8", edgecolor="#334155", lw=0.6)
    ax1.bar(x, dwb_vals, w, label="Deep WB (CVPR'20)", color="#EF4444", edgecolor="#7F1D1D", lw=0.6)
    ax1.bar(x + w, pp_vals, w, label="PlanckPhys-Net (Ours)", color="#10B981", edgecolor="#065F46", lw=0.6)

    ax1.set_xticks(x)
    ax1.set_xticklabels(m_labels, fontsize=7.5)
    ax1.set_ylabel("Error ($\\Delta E_{00}$ / $\\Delta E_{ab}$, lower is better)")
    ax1.set_ylim(0, 12.2)
    ax1.set_title("(a) Held-Out Portrait D65 Fidelity (N=200 x 4)")
    ax1.legend(frameon=False, loc="upper left", fontsize=7.1)
    ax1.grid(axis="y", alpha=0.25, linestyle="--")

    # Panel (b): Speed vs Accuracy Pareto (log-x CPU ms/img vs Skin dE00)
    pareto = [
        ("No WB", gt["baseline_no_wb"]["ms_per_img"], gt["baseline_no_wb"]["skin_de00"], "#64748B", "o", (6, -3)),
        ("Grey-Edge", gt["baseline_grey_edge_planckian"]["ms_per_img"], gt["baseline_grey_edge_planckian"]["skin_de00"], "#94A3B8", "s", (6, -3)),
        ("Deep WB\n(CVPR'20)", gt["sota_deep_wb_cvpr2020"]["ms_per_img"], gt["sota_deep_wb_cvpr2020"]["skin_de00"], "#DC2626", "D", (-54, -14)),
        ("PlanckPhys\n(Synth)", gt["planckphys_synth_only"]["ms_per_img"], gt["planckphys_synth_only"]["skin_de00"], "#0284C7", "^", (6, -12)),
        ("PlanckPhys-Net\n(Ours, 10.2x faster)", gt["planckphys_cotrain_full"]["ms_per_img"], gt["planckphys_cotrain_full"]["skin_de00"], "#059669", "*", (7, -2)),
    ]
    for name, ms, de, col, mk, (dx, dy) in pareto:
        sz = 140 if mk == "*" else 55
        ax2.scatter(ms, de, c=col, marker=mk, s=sz, edgecolors="#111111", linewidths=0.7, zorder=4)
        ax2.annotate(name, (ms, de), xytext=(dx, dy), textcoords="offset points", fontsize=7.2, fontweight="bold" if "Ours" in name else "normal", color=col if "Ours" in name or "Deep" in name else "#1F2937")

    ax2.set_xscale("log")
    ax2.set_xlabel("CPU Inference Latency (ms / image, log scale)")
    ax2.set_ylabel("Mean Skin $\\Delta E_{00}$ (lower is better)")
    ax2.set_xlim(5, 500)
    ax2.set_ylim(3.1, 7.6)
    ax2.set_title("(b) Accuracy vs. Browser/CPU Latency")
    ax2.grid(alpha=0.25, linestyle="--")

    fig.tight_layout(pad=0.8, w_pad=2.2)
    fig.savefig(FIG_DIR / "fig3_sota_comparison.pdf", bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    make_fig1_architecture()
    make_fig2_collapse_ablation()
    make_fig3_sota_comparison()
    for f in sorted(FIG_DIR.glob("*.pdf")):
        print(f"Generated {f} ({f.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
