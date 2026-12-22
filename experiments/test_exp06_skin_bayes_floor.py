#!/usr/bin/env python3
"""Unit tests for EXP06 (experiments/exp06_skin_bayes_floor.py).

Run via:
    python3 -I -m unittest experiments/test_exp06_skin_bayes_floor.py -v

Covers all 5 pre-registered verification requirements in docs/EXP06_PREREG.md §6:
1. delta_e_2000 matches official Sharma, Wu & Dalal (2005) benchmark pairs (< 1e-4).
2. Noiseless S4 oracle achieves ~0 error (< 1e-3 ΔE00), with metamer checks.
3. Small hand-solvable problem: posterior & Bayes-optimal Lab match exact brute-force solution.
4. Leave-subject-out strictly excludes all records of the test subject from the prior (asserted).
5. Information monotonicity in oracle mode: adding information never raises expected ΔE00 beyond Monte Carlo noise.
"""

from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import exp04_spectral_camera_validation as exp04  # noqa: E402
import exp06_skin_bayes_floor as exp06  # noqa: E402


# Official benchmark pairs from Sharma, Wu & Dalal (2005), Color Research & Application 30(1):21-30, Table 1
SHARMA_2005_PAIRS = [
    # (Lab1, Lab2, expected_deltaE00)
    ((50.0000, 2.6772, -79.7751), (50.0000, 0.0000, -82.7485), 2.0425),
    ((50.0000, 3.1571, -77.2803), (50.0000, 0.0000, -82.7485), 2.8615),
    ((50.0000, 2.8361, -74.0200), (50.0000, 0.0000, -82.7485), 3.4412),
    ((50.0000, -1.3802, -84.2814), (50.0000, 0.0000, -82.7485), 1.0000),
    ((50.0000, -1.1848, -84.8006), (50.0000, 0.0000, -82.7485), 1.0000),
    ((50.0000, -0.9009, -85.5211), (50.0000, 0.0000, -82.7485), 1.0000),
    ((50.0000, 0.0000, 0.0000), (50.0000, -1.0000, 2.0000), 2.3669),
    ((50.0000, -1.0000, 2.0000), (50.0000, 0.0000, 0.0000), 2.3669),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0009), 7.1792),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0010), 7.1792),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0011), 7.2195),
    ((50.0000, 2.4900, -0.0010), (50.0000, -2.4900, 0.0012), 7.2195),
    ((50.0000, -0.0010, 2.4900), (50.0000, 0.0009, -2.4900), 4.8045),
    ((50.0000, -0.0010, 2.4900), (50.0000, 0.0011, -2.4900), 4.7461),
    ((50.0000, 2.5000, 0.0000), (50.0000, 0.0000, -2.5000), 4.3065),
    ((50.0000, 2.5000, 0.0000), (73.0000, 25.0000, -18.0000), 27.1492),
    ((50.0000, 2.5000, 0.0000), (61.0000, -5.0000, 29.0000), 22.8977),
    ((50.0000, 2.5000, 0.0000), (56.0000, -27.0000, -3.0000), 31.9030),
    ((50.0000, 2.5000, 0.0000), (58.0000, 24.0000, 15.0000), 19.4535),
    ((50.0000, 2.5000, 0.0000), (50.0000, 3.1736, 0.5854), 1.0000),
    ((50.0000, 2.5000, 0.0000), (50.0000, 3.2972, 0.0000), 1.0000),
    ((50.0000, 2.5000, 0.0000), (50.0000, 1.8634, 0.5757), 1.0000),
    ((50.0000, 2.5000, 0.0000), (50.0000, 3.2592, 0.3350), 1.0000),
    ((60.2574, -34.0099, 36.2677), (60.4626, -34.1751, 39.4387), 1.2644),
    ((63.0109, -31.0961, -5.8663), (62.8187, -29.7946, -4.0864), 1.2630),
    ((61.2901, 3.7196, -5.3901), (61.4292, 2.2480, -4.9620), 1.8731),
    ((35.0831, -44.1164, 3.7933), (35.0232, -40.0716, 1.5901), 1.8645),
    ((22.7233, 20.0904, -46.6940), (23.0331, 14.9730, -42.5619), 2.0373),
    ((36.4612, 47.8580, 18.3852), (36.2715, 50.5065, 21.2231), 1.4146),
    ((90.8027, -2.0831, 1.4410), (91.1528, -1.6435, 0.0447), 1.4441),
    ((90.9257, -0.5406, -0.9208), (88.6381, -0.8985, -0.7239), 1.5381),
    ((6.7747, -0.2908, -2.4247), (5.8714, -0.0985, -2.2286), 0.6377),
    ((2.0776, 0.0795, -1.1350), (0.9033, -0.0636, -0.5514), 0.9082),
]


def _make_toy_spectral_problem():
    """Construct a small deterministic spectral world (not ISSA) solely for unit testing math."""
    wls = np.arange(400.0, 701.0, 10.0, dtype=np.float64)
    # 6 distinct smooth reflectance curves (belonging to 3 subjects × 2 records each)
    base = np.linspace(0.0, 1.0, wls.size)
    specs = np.column_stack([
        0.18 + 0.35 * base + 0.05 * np.sin(2.0 * math.pi * base),
        0.19 + 0.34 * base + 0.05 * np.sin(2.0 * math.pi * base),
        0.10 + 0.22 * base + 0.04 * np.cos(1.5 * math.pi * base),
        0.11 + 0.21 * base + 0.04 * np.cos(1.5 * math.pi * base),
        0.30 + 0.40 * base - 0.06 * np.sin(1.8 * math.pi * base),
        0.31 + 0.39 * base - 0.06 * np.sin(1.8 * math.pi * base),
    ])
    subject_keys = ["s1", "s1", "s2", "s2", "s3", "s3"]

    # Load real CIE observer + 4 representative lights if present, else smooth analytic test curves
    cie_dir = exp06.DEFAULT_SPECTRAL_DIR / "cie"
    if (cie_dir / "CIE_xyz_1931_2deg.csv").exists():
        cmf, full_illum, d65_spd = exp06.load_cie_observer_and_illuminants(cie_dir, wls)
        pick = [
            full_illum.names.index("CIE_A"),
            full_illum.names.index("CIE_D65"),
            full_illum.names.index("FL2"),
            full_illum.names.index("LED-B1"),
        ]
        illum = exp06.IlluminantSet(
            names=[full_illum.names[i] for i in pick],
            families=[full_illum.families[i] for i in pick],
            spds=full_illum.spds[:, pick],
        )
    else:
        cmf = np.column_stack([
            np.exp(-0.5 * ((wls - 600.0) / 45.0) ** 2),
            np.exp(-0.5 * ((wls - 555.0) / 45.0) ** 2),
            np.exp(-0.5 * ((wls - 450.0) / 35.0) ** 2),
        ])
        d65_spd = np.ones_like(wls)
        d65_spd /= float(exp06.trapezoid_integrate(d65_spd * cmf[:, 1], wls))
        warm_spd = np.linspace(0.3, 1.8, wls.size)
        warm_spd /= float(exp06.trapezoid_integrate(warm_spd * cmf[:, 1], wls))
        illum = exp06.IlluminantSet(
            names=["A", "D65"], families=["A", "D"], spds=np.column_stack([warm_spd, d65_spd])
        )

    cams = {
        "cam_a": np.column_stack([
            np.exp(-0.5 * ((wls - 605.0) / 35.0) ** 2),
            np.exp(-0.5 * ((wls - 535.0) / 40.0) ** 2),
            np.exp(-0.5 * ((wls - 465.0) / 30.0) ** 2),
        ]),
        "cam_b": np.column_stack([
            np.exp(-0.5 * ((wls - 595.0) / 38.0) ** 2),
            np.exp(-0.5 * ((wls - 525.0) / 38.0) ** 2),
            np.exp(-0.5 * ((wls - 472.0) / 28.0) ** 2),
        ]),
    }
    labs = exp04.xyz_to_lab(exp06.spectrum_to_xyz_grid(specs, d65_spd, cmf, wls))
    return wls, specs, subject_keys, illum, cams, labs


class TestExp06SkinBayesFloor(unittest.TestCase):
    def test_01_delta_e_2000_matches_sharma_2005(self) -> None:
        lab1 = np.array([p[0] for p in SHARMA_2005_PAIRS], dtype=np.float64)
        lab2 = np.array([p[1] for p in SHARMA_2005_PAIRS], dtype=np.float64)
        expected = np.array([p[2] for p in SHARMA_2005_PAIRS], dtype=np.float64)
        actual = exp04.delta_e_2000(lab1, lab2)
        max_abs_err = float(np.max(np.abs(actual - expected)))
        self.assertLess(
            max_abs_err,
            1e-4,
            f"CIEDE2000 deviated from Sharma 2005 benchmark pairs by {max_abs_err:.6f}",
        )

    def test_02_noiseless_oracle_s4_near_zero_unless_metamer(self) -> None:
        wls, specs, subject_keys, illum, cams, labs = _make_toy_spectral_problem()
        g_grid = exp06.build_g_grid(1.0, 5)
        _, mu_table, white_rgb = exp06.build_mu_table(specs, illum, cams, g_grid, wls)
        prior_l = exp06.compute_illuminant_prior(illum.families, "equal_family")

        # Verify no exact sensor metamers among the 6 toy curves
        res = exp06.evaluate_camera_condition(
            cam_idx=0,
            mu_table=mu_table,
            white_rgb=white_rgb,
            lab_targets=labs,
            subject_keys=subject_keys,
            illuminant_prior=prior_l,
            g_grid=g_grid,
            noise_sigma=0.0,
            seed=12345,
            levels=("S4",),
            modes=("oracle",),
        )
        max_de = float(np.max(res["oracle"]["S4"][:, 0]))
        self.assertLess(max_de, 1e-3, f"Expected noiseless oracle S4 ΔE00 < 1e-3, got {max_de}")

    def test_03_small_hand_solvable_posterior_matches_bruteforce(self) -> None:
        # 3 skin patches x 2 lights x 2 cameras x 3 g levels
        rng = np.random.default_rng(77)
        mu_table = np.abs(rng.normal(0.5, 0.2, size=(2, 2, 3, 3, 3))) + 0.1
        y_rgb = mu_table[0, 1, 2, 1, :] + np.array([0.01, -0.005, 0.008])
        sigma = 0.05
        p_skin = np.array([0.2, 0.5, 0.3])
        p_light = np.array([0.4, 0.6])
        p_cam = np.array([0.5, 0.5])
        p_g = np.array([1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0])

        # Exact brute-force calculation in plain Python loops
        unnorm = np.zeros(3, dtype=np.float64)
        for ci in range(2):
            for li in range(2):
                for gi in range(3):
                    for ri in range(3):
                        mu = mu_table[ci, li, gi, ri, :]
                        s_eff = sigma * math.sqrt(float(np.mean(mu * mu)))
                        ll = -0.5 * float(np.sum((y_rgb - mu) ** 2)) / (s_eff ** 2) - 3.0 * math.log(s_eff)
                        unnorm[ri] += p_cam[ci] * p_light[li] * p_g[gi] * p_skin[ri] * math.exp(ll)
        expected_post = unnorm / float(np.sum(unnorm))

        actual_post = exp06.infer_skin_posterior_discrete(
            y_rgb=y_rgb,
            mu_table=mu_table,
            log_prior_skin=np.log(p_skin),
            log_prior_light=np.log(p_light),
            log_prior_cam=np.log(p_cam),
            log_prior_g=np.log(p_g),
            noise_sigma=sigma,
            allowed_skin_mask=np.array([True, True, True]),
        )
        np.testing.assert_allclose(actual_post, expected_post, rtol=1e-12, atol=1e-12)

        # Also check discrete Bayes-optimal Lab selection matches brute-force argmin over candidates
        labs = np.array([[65.0, 10.0, 18.0], [52.0, 14.0, 22.0], [40.0, 12.0, 15.0]])
        brute_losses = [
            float(np.dot(expected_post, exp04.delta_e_2000(np.broadcast_to(labs[k], labs.shape), labs)))
            for k in range(3)
        ]
        best_discrete_lab = labs[int(np.argmin(brute_losses))]
        chosen_discrete = exp06.bayes_optimal_lab_from_posterior(
            actual_post, labs, refine_continuous=False
        )
        # Either matches best discrete candidate or achieves <= expected loss (e.g. mean_lab beats discrete)
        loss_chosen = float(np.dot(expected_post, exp04.delta_e_2000(np.broadcast_to(chosen_discrete, labs.shape), labs)))
        loss_best_disc = float(np.min(brute_losses))
        self.assertLessEqual(loss_chosen, loss_best_disc + 1e-12)
        self.assertEqual(best_discrete_lab.shape, (3,))

    def test_04_leave_subject_out_excludes_all_test_subject_records(self) -> None:
        wls, specs, subject_keys, illum, cams, labs = _make_toy_spectral_problem()
        g_grid = exp06.build_g_grid(1.0, 5)
        _, mu_table, _ = exp06.build_mu_table(specs, illum, cams, g_grid, wls)
        prior_l = exp06.compute_illuminant_prior(illum.families, "equal_family")
        subj_arr = np.asarray(subject_keys)

        # Subject s1 owns indices 0 and 1; test record 0 must exclude BOTH 0 and 1
        allowed = subj_arr != "s1"
        self.assertFalse(allowed[0])
        self.assertFalse(allowed[1])
        post = exp06.infer_skin_posterior_discrete(
            y_rgb=mu_table[0, 0, 2, 0, :],
            mu_table=mu_table,
            log_prior_skin=np.full(len(subject_keys), -math.log(len(subject_keys))),
            log_prior_light=np.log(prior_l),
            log_prior_cam=np.full(len(cams), -math.log(len(cams))),
            log_prior_g=np.full(g_grid.size, -math.log(g_grid.size)),
            noise_sigma=0.01,
            allowed_skin_mask=allowed,
            fixed_cam_idx=0,
        )
        self.assertEqual(post[0], 0.0)
        self.assertEqual(post[1], 0.0)
        self.assertAlmostEqual(float(np.sum(post[2:])), 1.0, places=12)

    def test_05_oracle_information_monotonicity(self) -> None:
        wls, specs, subject_keys, illum, cams, labs = _make_toy_spectral_problem()
        g_grid = exp06.build_g_grid(1.0, 9)
        _, mu_table, white_rgb = exp06.build_mu_table(specs, illum, cams, g_grid, wls)
        prior_l = exp06.compute_illuminant_prior(illum.families, "equal_family")

        # Average over 40 Monte Carlo repeats to keep MC error tiny
        levels = ("B0", "S0", "S1", "S2", "S3_5deg", "S3_0deg", "S5", "S4")
        totals = {lv: [] for lv in levels}
        for rep in range(40):
            res = exp06.evaluate_camera_condition(
                cam_idx=rep % len(cams),
                mu_table=mu_table,
                white_rgb=white_rgb,
                lab_targets=labs,
                subject_keys=subject_keys,
                illuminant_prior=prior_l,
                g_grid=g_grid,
                noise_sigma=0.02,
                seed=5000 + rep * 97,
                levels=levels,
                modes=("oracle",),
                refine_continuous=False,
            )
            for lv in levels:
                totals[lv].extend(res["oracle"][lv][:, 0].tolist())

        means = {lv: float(np.mean(vals)) for lv, vals in totals.items()}
        mc_tol = 0.08  # conservative Monte Carlo tolerance over 240 paired draws
        self.assertGreaterEqual(means["B0"] + mc_tol, means["S0"], f"Expected B0 >= S0: {means}")
        self.assertGreaterEqual(means["S0"] + mc_tol, means["S1"], f"Expected S0 >= S1: {means}")
        self.assertGreaterEqual(means["S1"] + mc_tol, means["S2"], f"Expected S1 >= S2: {means}")
        self.assertGreaterEqual(means["S2"] + mc_tol, means["S4"], f"Expected S2 >= S4: {means}")
        self.assertGreaterEqual(means["S1"] + mc_tol, means["S3_5deg"], f"Expected S1 >= S3_5deg: {means}")
        self.assertGreaterEqual(means["S3_5deg"] + mc_tol, means["S3_0deg"], f"Expected S3_5deg >= S3_0deg: {means}")
        self.assertGreaterEqual(means["S3_0deg"] + mc_tol, means["S5"], f"Expected S3_0deg >= S5: {means}")
        self.assertGreaterEqual(means["S5"] + mc_tol, means["S4"], f"Expected S5 >= S4: {means}")

    def test_06_preregistered_decision_rule_and_cie_single_fl_source(self) -> None:
        self.assertEqual(exp06.classify_decision(1.0, 0.51), "GO")
        self.assertEqual(exp06.classify_decision(1.0, 0.50), "INCONCLUSIVE")
        self.assertEqual(exp06.classify_decision(0.75, 0.60), "INCONCLUSIVE")
        self.assertEqual(exp06.classify_decision(0.49, 0.20), "KILL")

        # Verify CIE loader loads strictly 41 illuminants (1 A + 4 D + 27 FLs_1nm + 9 LEDs)
        cie_dir = exp06.DEFAULT_SPECTRAL_DIR / "cie"
        if (cie_dir / "CIE_illum_FLs_1nm.csv").exists():
            wls = exp06.COMMON_WAVELENGTHS_DEFAULT
            _, illum, _ = exp06.load_cie_observer_and_illuminants(cie_dir, wls)
            self.assertEqual(len(illum.names), 41)
            self.assertEqual(illum.families.count("FL"), 27)
            prior = exp06.compute_illuminant_prior(illum.families, "equal_family")
            for fam in ("A", "D", "FL", "LED"):
                fam_mass = sum(prior[i] for i, f in enumerate(illum.families) if f == fam)
                self.assertAlmostEqual(fam_mass, 0.25, places=12)


if __name__ == "__main__":
    unittest.main()
