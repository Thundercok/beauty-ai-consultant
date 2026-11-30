"""End-to-end test of phase3_run_pipeline.ts on synthetic captures with a planted answer.

Each capture is a bundled portrait with a 24-patch chart drawn into it (rotated 6 degrees), then
the whole frame is multiplied in linear RGB by a per-light channel gain. A diagonal gain is
exactly what a 3x3 chart matrix can undo, so the chart-corrected reference must give nearly the
same skin colour under every light while the uncorrected `none` arm must not.

The chart colours are synthetic (an even spread of hues plus six greys), not a real chart's data.

Needs node/npx, numpy, Pillow and mediapipe; skipped otherwise.
Run: python3 -I -m unittest discover -s experiments -p "test_phase3_*.py"
"""

from __future__ import annotations

import csv
import importlib.util
import math
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import phase3_analysis as pa  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
PORTRAITS = {
    "P001": REPO / "src/assets/images/selfie_office_cool_1795755934169.jpg",
    "P002": REPO / "src/assets/images/sample_beauty_portrait_1795710529500.jpg",
}
# Linear-RGB channel gains per light, scaled below 1 so nothing clips.
LIGHT_GAINS = {"2700K": (1.0, 0.70, 0.40), "4000K": (1.0, 0.85, 0.68), "6500K": (0.90, 0.94, 1.0)}
EXPOSURE = 0.92
PITCH = 40  # pixels between patch centres
CHART_ORIGIN = (600.0, 990.0)  # image position of patch 1's centre
CHART_ANGLE_DEG = 6.0
FRAME_MARGIN = 0.35  # chart frame beyond the patch grid, in pitches (the runner masks 0.6)
FRAME_LAB = (25.0, 0.0, 0.0)
CHART_CHROMA = 20.0  # kept inside sRGB at every lightness used, so no patch renders clipped

HAVE_DEPS = all(importlib.util.find_spec(m) for m in ("numpy", "PIL", "mediapipe")) and shutil.which("npx")


def chart_labs() -> list[tuple[float, float, float]]:
    """18 chromatic patches (3 lightness levels x 6 hues) and 6 greys, rows of 6."""
    labs = []
    for lightness in (45.0, 60.0, 72.0):
        for k in range(6):
            h = math.radians(30 + 60 * k)
            labs.append((lightness, CHART_CHROMA * math.cos(h), CHART_CHROMA * math.sin(h)))
    labs += [(95.0, 0.0, 0.0), (81.0, 0.0, 0.0), (66.0, 0.0, 0.0), (51.0, 0.0, 0.0), (36.0, 0.0, 0.0), (21.0, 0.0, 0.0)]
    return labs


def lab_d65_to_linear_srgb(lab):
    import numpy as np

    l, a, b = lab
    fy = (l + 16) / 116
    fx, fz = fy + a / 500, fy - b / 200
    d = 6 / 29
    finv = lambda t: t**3 if t > d else 3 * d * d * (t - 4 / 29)  # noqa: E731
    xyz = np.array([finv(fx) * 0.95047, finv(fy), finv(fz) * 1.08883])
    m = np.array([[3.2404542, -1.5371385, -0.4985314], [-0.969266, 1.8760108, 0.041556], [0.0556434, -0.2040259, 1.0572252]])
    return m @ xyz


def to_linear(srgb8):
    c = srgb8 / 255.0
    return (c <= 0.04045) * (c / 12.92) + (c > 0.04045) * (((c + 0.055) / 1.055) ** 2.4)


def to_srgb8(lin):
    import numpy as np

    c = np.clip(lin, 0, 1)
    s = (c <= 0.0031308) * (12.92 * c) + (c > 0.0031308) * (1.055 * np.power(c, 1 / 2.4) - 0.055)
    return np.round(s * 255).astype(np.uint8)


def grid_to_image(u: float, v: float) -> tuple[float, float]:
    t = math.radians(CHART_ANGLE_DEG)
    x = CHART_ORIGIN[0] + PITCH * (u * math.cos(t) - v * math.sin(t))
    y = CHART_ORIGIN[1] + PITCH * (u * math.sin(t) + v * math.cos(t))
    return x, y


def render_capture(portrait: Path, light: str, out: Path) -> None:
    import numpy as np
    from PIL import Image

    lin = to_linear(np.asarray(Image.open(portrait).convert("RGB"), dtype=np.float64))
    h, w, _ = lin.shape
    patch_lin = [lab_d65_to_linear_srgb(lab) for lab in chart_labs()]
    if any((c < 0).any() or (c > 1).any() for c in patch_lin):
        raise ValueError("synthetic chart colour outside sRGB; lower CHART_CHROMA")
    frame_lin = lab_d65_to_linear_srgb(FRAME_LAB)
    ys, xs = np.mgrid[0:h, 0:w]
    t = math.radians(CHART_ANGLE_DEG)
    dx, dy = xs - CHART_ORIGIN[0], ys - CHART_ORIGIN[1]
    u = (dx * math.cos(t) + dy * math.sin(t)) / PITCH
    v = (-dx * math.sin(t) + dy * math.cos(t)) / PITCH
    in_frame = (u >= -0.5 - FRAME_MARGIN) & (u <= 5.5 + FRAME_MARGIN) & (v >= -0.5 - FRAME_MARGIN) & (v <= 3.5 + FRAME_MARGIN)
    lin[in_frame] = frame_lin
    col, row = np.rint(u), np.rint(v)
    in_patch = in_frame & (np.abs(u - col) <= 0.45) & (np.abs(v - row) <= 0.45) & (col >= 0) & (col <= 5) & (row >= 0) & (row <= 3)
    for k, colour in enumerate(patch_lin):
        lin[in_patch & (row == k // 6) & (col == k % 6)] = colour
    lin = lin * np.array(LIGHT_GAINS[light]) * EXPOSURE
    Image.fromarray(to_srgb8(lin)).save(out)


def delta_e76(a, b) -> float:
    return math.dist(a, b)


@unittest.skipUnless(HAVE_DEPS, "needs numpy, Pillow, mediapipe and npx")
class RunnerEndToEnd(unittest.TestCase):
    rows: list[dict[str, str]] = []

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        manifest = [["session_id", "capture_id", "participant_id", "submitted_image_path", "illuminant_condition", "white_balance_locked"]]
        charts = [["capture_id", "p1_x", "p1_y", "p6_x", "p6_y", "p24_x", "p24_y", "p19_x", "p19_y"]]
        corners = [grid_to_image(*g) for g in ((0, 0), (5, 0), (5, 3), (0, 3))]
        for pid, portrait in PORTRAITS.items():
            for light in LIGHT_GAINS:
                cid = f"p3_{pid}_{light}_auto_rep01"
                render_capture(portrait, light, d / f"{cid}.png")
                manifest.append([pid, cid, pid, f"{cid}.png", light, "false"])
                charts.append([cid] + [f"{c:.2f}" for xy in corners for c in xy])
        reference = [["patch", "name", "L", "a", "b", "illuminant", "source"]]
        reference += [[str(i + 1), f"synthetic{i + 1}", *(f"{x:.4f}" for x in lab), "D65", "test"] for i, lab in enumerate(chart_labs())]
        for name, rows in (("manifest.csv", manifest), ("charts.csv", charts), ("reference.csv", reference)):
            with (d / name).open("w", newline="") as f:
                csv.writer(f).writerows(rows)
        cls.out = d / "outputs.csv"
        cls.proc = subprocess.run(
            ["npx", "tsx", "experiments/phase3_run_pipeline.ts",
             "--manifest", str(d / "manifest.csv"), "--charts", str(d / "charts.csv"),
             "--chart-reference", str(d / "reference.csv"), "--out", str(cls.out), "--work-dir", str(d / "work"),
             "--python", sys.executable],
            cwd=REPO, capture_output=True, text=True, timeout=600,
        )
        if cls.proc.returncode == 0:
            with cls.out.open(newline="") as f:
                cls.rows = list(csv.DictReader(f))

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def notes(self, row: dict[str, str]) -> dict[str, str]:
        return dict(item.split("=", 1) for item in row["notes"].split(";") if "=" in item)

    def test_runs_and_writes_template_columns(self) -> None:
        self.assertEqual(self.proc.returncode, 0, self.proc.stderr)
        template = (REPO / "data/templates/phase3_pipeline_outputs.csv").read_text().splitlines()[0].split(",")
        self.assertEqual(list(self.rows[0].keys()), template)
        self.assertEqual(len(self.rows), len(PORTRAITS) * len(LIGHT_GAINS) * 3)

    def test_chart_fit_is_near_exact_for_a_diagonal_cast(self) -> None:
        for row in self.rows:
            n = self.notes(row)
            self.assertEqual(n["ccm_patches"], "24/24", row["capture_id"])
            self.assertLess(float(n["ccm_mean_de00"]), 1.0, row["capture_id"])

    def test_chart_is_masked(self) -> None:
        expected = (6 + 2 * 0.6) * (4 + 2 * 0.6) * PITCH**2
        for row in self.rows:
            self.assertAlmostEqual(int(self.notes(row)["chart_masked_px"]) / expected, 1.0, delta=0.02)
            self.assertNotIn("chart_mask_covers_landmarks", self.notes(row))

    def test_faces_found_and_not_rejected(self) -> None:
        for row in self.rows:
            self.assertEqual(self.notes(row)["face"], "found", row["capture_id"])
            self.assertEqual(row["rejected_by_validity_gate"], "0", row["capture_id"])

    def test_reference_removes_the_light_cast(self) -> None:
        for pid in PORTRAITS:
            ref = [tuple(float(r[k]) for k in ("ref_skin_L", "ref_skin_a", "ref_skin_b"))
                   for r in self.rows if r["participant_id"] == pid and r["pipeline_arm"] == "none"]
            raw = [tuple(float(r[k]) for k in ("skin_L", "skin_a", "skin_b"))
                   for r in self.rows if r["participant_id"] == pid and r["pipeline_arm"] == "none"]
            ref_spread = max(delta_e76(a, b) for a in ref for b in ref)
            raw_spread = max(delta_e76(a, b) for a in raw for b in raw)
            self.assertLess(ref_spread, 3.0, f"{pid}: reference skin moves {ref_spread:.2f} across lights")
            self.assertGreater(raw_spread, 4 * ref_spread, f"{pid}: none {raw_spread:.2f} vs ref {ref_spread:.2f}")

    def test_reference_top3_shared_by_all_arms_of_a_capture(self) -> None:
        by_capture: dict[str, set[str]] = {}
        for row in self.rows:
            self.assertEqual(len(row["lipstick_ref_top3"].split("|")), 3)
            self.assertEqual(len(row["lipstick_top3"].split("|")), 3)
            by_capture.setdefault(row["capture_id"], set()).add(row["lipstick_ref_top3"])
        self.assertTrue(all(len(v) == 1 for v in by_capture.values()))

    def test_analysis_script_accepts_the_output(self) -> None:
        result = pa.analyse(pa.load_captures(self.out), resamples=200)
        self.assertIn(result["verdict"], {"GO", "KILL", "INCOMPLETE"})
        self.assertEqual(result["captures_used"], len(PORTRAITS) * len(LIGHT_GAINS))


if __name__ == "__main__":
    unittest.main()
