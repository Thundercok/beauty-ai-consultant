"""Claim-recompute and split-leakage audit for docs/planckphys_paper.tex and frozen experiments.

Every number is traced to the JSON under experiments/runs/. Tests named test_trace_* must
PASS (the paper copies the JSON faithfully). Every other test checks a claim the paper or a
freeze manifest makes; a FAILURE is evidence for the finding ID in its docstring
(notes/beauty-ai-consultant.md).

Run: python3 -m pytest -v experiments/test_paper_claims_audit.py   (numpy only)
"""

from __future__ import annotations

import csv
import hashlib
import json
import re
from pathlib import Path

import numpy as np
import pytest

REPO = Path(__file__).resolve().parents[1]
RUNS = REPO / "experiments" / "runs"
PAPER = (REPO / "docs" / "planckphys_paper.tex").read_text(encoding="utf-8")


def _j(rel: str) -> dict:
    return json.loads((RUNS / rel).read_text(encoding="utf-8"))


LFW_BASE = _j("spatialphys_lfw_sota_v2/lfw_zeroshot_summary.json")
LFW_PP = _j("planckphys_cotrain_v1/planckphys_lfw_results.json")
GT = _j("planckphys_gt_verify/gt_verify_summary.json")["celeba_gt_d65"]
V2 = _j("geophys_cc_kaggle_v2/summary.json")
V3 = _j("geophys_cc_kaggle_v3/summary.json")
V4 = _j("geophys_cc_kaggle_v4/summary.json")


# ---------------------------------------------------------------- traces (should pass)
@pytest.mark.parametrize(
    "row,key,metric,printed",
    [
        ("No WB", "baseline_no_wb", "icc_chroma_mean", 0.171),
        ("Deep WB", "sota_deep_wb_cvpr2020", "icc_chroma_mean", 0.246),
        ("Deep WB", "sota_deep_wb_cvpr2020", "within_id_chroma_ab", 7.96),
        ("Full", "planckphys_cotrain_full", "icc_chroma_mean", 0.390),
        ("Full", "planckphys_cotrain_full", "within_id_chroma_ab", 8.21),
        ("NoVar", "planckphys_cotrain_no_varfloor", "icc_chroma_mean", 0.158),
        ("Synth", "planckphys_synth_only", "icc_chroma_mean", 0.179),
    ],
)
def test_trace_lfw_table(row: str, key: str, metric: str, printed: float) -> None:
    src = LFW_PP.get(key) or LFW_BASE[key]
    ndp = len(str(printed).split(".")[1])
    assert round(src[metric], ndp) == pytest.approx(printed), row


def test_trace_headline_ratios() -> None:
    full = round(LFW_PP["planckphys_cotrain_full"]["icc_chroma_mean"], 3)
    dwb = round(LFW_BASE["sota_deep_wb_cvpr2020"]["icc_chroma_mean"], 3)
    assert round(100 * (full / dwb - 1), 1) == 58.5  # only reproducible from 3-dp rounded ICCs
    assert round(100 * (1 - GT["planckphys_cotrain_full"]["skin_de00"] / GT["sota_deep_wb_cvpr2020"]["skin_de00"])) == 35
    assert round(100 * (1 - GT["planckphys_cotrain_full"]["lip_de00"] / GT["sota_deep_wb_cvpr2020"]["lip_de00"])) == 46
    assert round(GT["sota_deep_wb_cvpr2020"]["ms_per_img"] / GT["planckphys_cotrain_full"]["ms_per_img"], 1) == 10.2


# ---------------------------------------------------------------- claims (failures = findings)
def test_headline_percentage_from_unrounded_values() -> None:
    """BA-12 (P3): +58.5% is computed from rounded ICCs; the JSON values give +58.7%."""
    full = LFW_PP["planckphys_cotrain_full"]["icc_chroma_mean"]
    dwb = LFW_BASE["sota_deep_wb_cvpr2020"]["icc_chroma_mean"]
    if "58.5" in PAPER:
        assert round(100 * (full / dwb - 1), 1) == 58.5, f"unrounded: +{100 * (full / dwb - 1):.2f}%"


def test_headline_p_value_tests_the_icc_comparison_it_is_attached_to() -> None:
    """BA-01: abstract l.32 / sec. III-B l.149 attach 'Wilcoxon p = 2.63e-24' to '+58.5% ICC over Deep WB'.
    The only matching number is wilcoxon_p_chroma_vs_nowb (within-ID chroma vs *No WB*), and on
    that metric Deep WB is better (7.96 < 8.21). No ICC test/CI exists in any result JSON."""
    p = LFW_PP["planckphys_cotrain_full"]["wilcoxon_p_chroma_vs_nowb"]
    assert f"{p:.2e}" == "2.63e-24"
    icc_tests = [k for blob in (LFW_PP, LFW_BASE) for v in blob.values() for k in v
                 if "icc" in k.lower() and ("p_" in k.lower() or "ci" in k.lower())]
    misattributed = re.findall(r"0\.246[^.]{0,40}p\s*=\s*2\.63", PAPER)
    assert icc_tests or not misattributed, (
        f"paper attaches the chroma-vs-NoWB p-value to the ICC-vs-DeepWB claim {len(misattributed)}x; "
        "no ICC significance test exists"
    )


def test_d65_claims_disclose_that_no_wb_beats_the_model() -> None:
    """BA-02: Table III's own No-WB row (4.29) beats PlanckPhys-Net Full (4.48) on skin, and
    Deep WB is worse than No WB on all 5 metrics; the abstract reports only the Deep WB ratio."""
    full, nowb = GT["planckphys_cotrain_full"]["skin_de00"], GT["baseline_no_wb"]["skin_de00"]
    abstract = PAPER[PAPER.index("\\begin{abstract}"):PAPER.index("\\end{abstract}")]
    if full >= nowb:
        assert f"{nowb:.2f}" in abstract, (
            f"abstract omits that uncorrected input ({nowb:.2f}) beats the model ({full:.2f}) on skin dE00"
        )


TABLE1_ROW_RE = re.compile(r"Spatial \+ Gamma \(v2\) & (.*?)\\\\")
KEYS = ["skin", "chroma", "lip", "d65", "mixlr", "cons"]
KEYMAP = {"skin": "skin_de00_mean", "chroma": "chroma_ab_mean", "lip": "lip_de00_mean",
          "d65": "skin_de00_clean_d65", "mixlr": "mixed_lr_chroma", "cons": "cross_light_cons_de00"}


def test_table1_v2_row_comes_from_one_run() -> None:
    """BA-03: Table I 'Spatial + Gamma (v2)' (tex l.105) must be one model from one run."""
    cells = [float(re.sub(r"[^0-9.]", "", c)) for c in TABLE1_ROW_RE.search(PAPER).group(1).split("&")]
    row = dict(zip(KEYS, cells))
    runs = (("v2", V2), ("v3", V3), ("v4", V4))
    matches = [(rn, m) for rn, run in runs for m, vals in run.items()
               if all(KEYMAP[k] in vals and round(vals[KEYMAP[k]], 2) == v for k, v in row.items())]
    per_cell = {k: [(rn, m) for rn, run in runs for m, vals in run.items()
                    if KEYMAP[k] in vals and round(vals[KEYMAP[k]], 2) == v] for k, v in row.items()}
    assert matches, f"no single run produces the row {row}; cell sources: {per_cell}"


def test_lowest_clean_d65_claim_is_true() -> None:
    """BA-03: tex l.146 'pure luma-preserving Bradford (v4) achieves ... lowest Clean D65 error (2.12)'."""
    learned = {k: v["skin_de00_clean_d65"] for k, v in V4.items() if k.startswith(("v2_", "v4_"))}
    if "lowest Clean D65 error ($2.12$)" in PAPER:
        assert min(learned, key=learned.get) == "v4_pure_nogeo", learned


def test_paper_loss_weights_match_training_code() -> None:
    """BA-04: code: loss_fid + 0.4*scons + 8.0*illum-map L1 + 0.15*TV (train_planckphys.py:551-556)."""
    code = (REPO / "experiments/geophys_cc/kaggle_planckphys/train_planckphys.py").read_text(encoding="utf-8")
    tv_code = re.search(r"loss_tv = ([0-9.]+) \*", code).group(1)
    ill_code = re.search(r"([0-9.]+) \* loss_ill_map", code).group(1)
    eq = re.search(r"\\mathcal\{L\}_\{\\text\{D65\}\} = (.*?)\.\n", PAPER).group(1)
    assert f"{tv_code}\\,\\mathcal{{L}}_{{\\text{{TV}}}}" in eq, f"Eq.(3) TV weight != code {tv_code}: {eq}"
    assert f"{ill_code}\\,\\mathcal{{L}}_{{\\text{{ill}}}}" in eq, f"Eq.(3) omits {ill_code}*illum-map term: {eq}"


def _train_select(paths: list[str], seed: int = 42) -> set[str]:
    """Verbatim logic of train_planckphys.py:443-494 (CelebA branch)."""
    celeba = []
    for p in sorted(paths):
        s = p.lower()
        if "lfw" in s:
            continue
        elif "celeba" in s:
            celeba.append(p)
    rng_c = np.random.default_rng(seed)
    return {celeba[i] for i in rng_c.permutation(len(celeba))[:1600]}


def _verify_select(paths: list[str]) -> set[str]:
    """Verbatim logic of verify_gt_and_export.py:326-330."""
    celeba = sorted(p for p in paths if "celeba" in p.lower())
    perm = np.random.default_rng(42).permutation(len(celeba))
    return {celeba[i] for i in perm[1600:1820]}


def _listing(n: int) -> list[str]:
    return [f"/kaggle/input/celebahq/{i:05d}.jpg" for i in range(n)]


def test_trace_celeba_holdout_disjoint_when_listings_identical() -> None:
    files = _listing(3000)
    assert not (_train_select(files) & _verify_select(files))


@pytest.mark.xfail(strict=True, reason="BA-05: the split is still re-derived from a seed over the directory listing; "
                   "the split_manifest.json check added to verify_gt_and_export.py needs a Kaggle re-run")
def test_celeba_holdout_disjoint_when_listing_drifts_by_one_file() -> None:
    """BA-05: disjointness depends on both Kaggle kernels seeing byte-identical file lists;
    no ID list is persisted or asserted. One extra/missing file (or a path containing both
    'lfw' and 'celeba', filtered differently by the two scripts) re-permutes everything."""
    train = _train_select(_listing(3000))
    held = _verify_select(_listing(3001))
    assert not (train & held), f"{len(train & held)}/{len(held)} 'unseen' portraits were in training"


@pytest.mark.xfail(strict=True, reason="BA-07: the EXP07 freeze was recorded locally, not committed before the run; "
                   "it cannot be repaired retroactively")
def test_exp07_freeze_manifest_matches_repository() -> None:
    """BA-07: prereg_freeze.json claims ANTIAGREE.md unchanged after freeze."""
    freeze = json.loads((RUNS / "exp07_card_error_budget/prereg_freeze.json").read_text(encoding="utf-8"))
    expected = dict(freeze["sha256"])
    expected.update(freeze.get("post_freeze_perf_patch", {}).get("sha256_updated", {}))
    bad = {f: (h[:12], hashlib.sha256((REPO / f).read_bytes()).hexdigest()[:12])
           for f, h in expected.items() if hashlib.sha256((REPO / f).read_bytes()).hexdigest() != h}
    assert not bad, f"frozen vs current sha256 prefix: {bad}"


def test_readme_catalog_count_matches_csv() -> None:
    """BA-08: README.md:12 'bundled catalog of 465 products'."""
    readme = (REPO / "README.md").read_text(encoding="utf-8")
    claimed = int(re.search(r"catalog of (\d+) products", readme).group(1))
    with (REPO / "data/product_database.csv").open(encoding="utf-8", newline="") as f:
        actual = sum(1 for _ in csv.DictReader(f))
    assert claimed == actual, f"README says {claimed}, CSV has {actual}"


def test_grey_edge_claim_matches_its_evidence() -> None:
    """The paper's own LFW test gives Grey-Edge vs No WB chroma p = 0.257 and no test for skin/lip
    ΔE00, so it may say "does not improve", not "degrades" real portraits."""
    ge, nowb = LFW_BASE["baseline_grey_edge_planckian"], LFW_BASE["baseline_no_wb"]
    assert round(ge["within_id_skin_de00"], 2) == 10.84 and round(nowb["within_id_skin_de00"], 2) == 10.46
    assert round(ge["within_id_lip_de00"], 2) == 11.55 and round(nowb["within_id_lip_de00"], 2) == 11.23
    assert round(ge["within_id_chroma_ab"], 2) == 10.39 and round(nowb["within_id_chroma_ab"], 2) == 10.43
    assert round(ge["wilcoxon_p_chroma_vs_nowb"], 3) == 0.257
    assert not re.search(r"Grey-Edge[^.]{0,80}degrades real", PAPER)
    assert "does not improve real post-ISP portraits" in PAPER


def test_trace_catalog_counts_are_the_eval_script_snapshot() -> None:
    """The 152/206 catalog sizes come from the evaluation script, not the app's CSV (C8)."""
    import ast

    src = (REPO / "experiments/geophys_cc/kaggle_lfw_eval/eval_lfw_zeroshot.py").read_text(encoding="utf-8")
    sizes = {}
    for node in ast.parse(src).body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            if node.targets[0].id in ("LIPSTICK_CATALOG", "FOUNDATION_CATALOG"):
                sizes[node.targets[0].id] = len(node.value.elts)
    assert sizes == {"LIPSTICK_CATALOG": 152, "FOUNDATION_CATALOG": 206}
    with (REPO / "data" / "product_database.csv").open(encoding="utf-8") as fh:
        app_lipsticks = sum(1 for row in csv.DictReader(fh) if row["product_type"] == "lipstick")
    assert app_lipsticks != 152  # the app catalog has grown since the evaluation
    # so the paper must not call it "our" (current) catalog
    assert "152-lipstick / 206-foundation catalog snapshot" in PAPER
