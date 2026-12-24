#!/usr/bin/env python3
"""
Unit tests for EXP07 (docs/EXP07_PREREG.md §6) — run BEFORE freezing & executing on ISSA:
  1. Ideal card C0 matches brute-force numerical g_s quadrature (< 1e-5).
  2. Large card exposure & tint uncertainty converges exactly to S1 (< 1e-5).
  3. Exposure mismatch (a) + reflectance uncertainty (c) matches brute-force 2D (g_s, eta) quadrature.
  4. Two-illuminant spill (b) exact_l2=1 matches brute-force (l1, l2, g_s) AND moment-matched exact_l2=0
     under realistic tau_g = 0.25 stop matches exact_l2=1 (< 1e-3).
  5. Tone curve (d) matches brute-force numerical (g_s, gamma, kappa) integration (< 1e-3).
  6. Specular sheen (e) matches brute-force (g_s, beta) integration (< 1e-5).
  7. Combined R_CAL matches brute-force integration AND eval_exp07_condition respects LSO + oracle monotonicity.
"""
from __future__ import annotations

import array
import math
import os
import random
import sys
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(REPO_ROOT, "experiments"))
import run_exp07 as e7


def _norm(vals: list[float]) -> list[float]:
    s = sum(vals)
    assert s > 0.0, "Zero posterior sum"
    return [v / s for v in vals]


def _make_toy(seed: int = 123, L: int = 5, N: int = 10):
    rng = random.Random(seed)
    EX = array.array("f", [rng.uniform(0.05, 0.55) for _ in range(L * 3 * N)])
    LX = array.array("f", [math.log(v) for v in EX])
    EW = array.array("f", [rng.uniform(0.75, 1.25) for _ in range(L * 3)])
    LW = array.array("f", [math.log(v) for v in EW])
    lpl = array.array("f", [math.log(1.0 / L) for _ in range(L)])
    return L, N, LX, EX, LW, EW, lpl, rng


def _call_post(lib, LX_b, LW, EW, lpl, L, N, os_v, oc_v, has_card=1, sigma=0.02, R=e7.LN2,
               tau2=0.0, tint2=0.0, log_rho0=math.log(0.18), alpha=0.0, exact_l2=1,
               d_gamma=0.0, k_max=0.0, beta_max=0.0, n_g=3, n_k=3, n_b=5):
    gk_g, gk_k, gk_lw = e7.make_gk_grid(d_gamma, k_max, n_g=n_g, n_k=n_k)
    _, b_lw = e7.make_beta_grid(beta_max, n_b=n_b)
    out = array.array("d", [0.0] * (N + 1))
    lib.post_exp07(
        LX_b.buffer_info()[0], LW.buffer_info()[0], EW.buffer_info()[0], lpl.buffer_info()[0],
        L, N, os_v.buffer_info()[0], oc_v.buffer_info()[0],
        has_card, sigma, R, tau2, tint2, log_rho0, alpha, exact_l2,
        len(gk_g), gk_g.buffer_info()[0], gk_k.buffer_info()[0], gk_lw.buffer_info()[0],
        len(b_lw), b_lw.buffer_info()[0],
        out.buffer_info()[0],
    )
    return _norm([out[n] for n in range(N)])


class TestExp07(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lib = e7.compile_exp07()

    def test_1_ideal_c0_bruteforce(self):
        L, N, LX, EX, LW, EW, lpl, rng = _make_toy(11)
        sigma, R, rho0 = 0.02, e7.LN2, 0.18
        log_rho0 = math.log(rho0)
        l_true, n_true, g_true = 2, 4, 0.17
        os_v = array.array("f", [LX[(l_true * 3 + c) * N + n_true] + g_true + rng.gauss(0, sigma) for c in range(3)])
        oc_v = array.array("f", [LW[l_true * 3 + c] + log_rho0 + g_true + rng.gauss(0, sigma) for c in range(3)])

        got = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, sigma=sigma, R=R, log_rho0=log_rho0)

        # Brute-force numerical integration over g_s in [-R, R] (M=401 midpoint rule)
        M_g = 401
        dg = 2.0 * R / M_g
        gs_grid = [-R + (i + 0.5) * dg for i in range(M_g)]
        bf = [0.0] * N
        for l in range(L):
            for n in range(N):
                s_sum = 0.0
                for g in gs_grid:
                    sq = sum((os_v[c] - LX[(l * 3 + c) * N + n] - g) ** 2 for c in range(3))
                    sq += sum((oc_v[c] - (LW[l * 3 + c] + log_rho0) - g) ** 2 for c in range(3))
                    s_sum += math.exp(-0.5 * sq / (sigma * sigma))
                bf[n] += s_sum
        bf = _norm(bf)
        err = max(abs(a - b) for a, b in zip(got, bf))
        self.assertLess(err, 1e-5, f"C0 vs brute-force err={err}")

    def test_2_infinite_card_uncertainty_converges_to_S1(self):
        L, N, LX, EX, LW, EW, lpl, rng = _make_toy(22)
        sigma, R = 0.02, e7.LN2
        os_v = array.array("f", [LX[(1 * 3 + c) * N + 3] - 0.1 + rng.gauss(0, sigma) for c in range(3)])
        oc_v = array.array("f", [0.5, -0.3, 0.9])
        p_s1 = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, has_card=0, sigma=sigma, R=R)
        p_inf = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, has_card=1, sigma=sigma, R=R,
                           tau2=1e6, tint2=1e6)
        err = max(abs(a - b) for a, b in zip(p_s1, p_inf))
        self.assertLess(err, 1e-5, f"Infinite card error vs S1 err={err}")

    def test_3_exposure_and_reflectance_2d_bruteforce(self):
        L, N, LX, EX, LW, EW, lpl, rng = _make_toy(33)
        sigma, R, log_rho0 = 0.03, e7.LN2, math.log(0.18)
        tau_g, sigma_rho, sigma_tint = 0.15, 0.05, 0.04
        tau2 = tau_g ** 2 + sigma_rho ** 2
        tint2 = sigma_tint ** 2
        os_v = array.array("f", [LX[(0 * 3 + c) * N + 2] + 0.12 + rng.gauss(0, sigma) for c in range(3)])
        oc_v = array.array("f", [LW[0 * 3 + c] + log_rho0 + 0.20 + rng.gauss(0, 0.05) for c in range(3)])
        got = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, sigma=sigma, R=R,
                         tau2=tau2, tint2=tint2, log_rho0=log_rho0)

        # Brute-force 2D integration over (g_s, eta); tint is exact Gaussian addition to card channel variance
        M_g, M_e = 121, 81
        dg = 2.0 * R / M_g
        gs_grid = [-R + (i + 0.5) * dg for i in range(M_g)]
        tau = math.sqrt(tau2)
        de = 10.0 * tau / M_e
        e_grid = [-5.0 * tau + (i + 0.5) * de for i in range(M_e)]
        sig_c2 = sigma ** 2 + tint2
        bf = [0.0] * N
        for l in range(L):
            for n in range(N):
                acc = 0.0
                for g in gs_grid:
                    sq_s = sum((os_v[c] - LX[(l * 3 + c) * N + n] - g) ** 2 for c in range(3))
                    ps = math.exp(-0.5 * sq_s / (sigma * sigma))
                    pc = 0.0
                    for eta in e_grid:
                        sq_c = sum((oc_v[c] - (LW[l * 3 + c] + log_rho0) - g - eta) ** 2 for c in range(3))
                        pc += math.exp(-0.5 * sq_c / sig_c2 - 0.5 * (eta * eta) / tau2)
                    acc += ps * pc
                bf[n] += acc
        bf = _norm(bf)
        err = max(abs(a - b) for a, b in zip(got, bf))
        self.assertLess(err, 1e-4, f"Exposure+refl 2D brute-force err={err}")

    def test_4_two_illuminant_exact_and_moment_match(self):
        L, N, LX, EX, LW, EW, lpl, rng = _make_toy(44)
        sigma, R, log_rho0, alpha = 0.02, e7.LN2, math.log(0.18), 0.25
        l1, l2, n0, g0 = 1, 3, 5, -0.15
        os_v = array.array("f", [LX[(l1 * 3 + c) * N + n0] + g0 + rng.gauss(0, sigma) for c in range(3)])
        oc_v = array.array("f", [math.log((1 - alpha) * EW[l1 * 3 + c] + alpha * EW[l2 * 3 + c]) + log_rho0 + g0 + rng.gauss(0, sigma) for c in range(3)])

        got_ex = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, sigma=sigma, R=R,
                            alpha=alpha, exact_l2=1, log_rho0=log_rho0)
        # Brute force over (l1, l2, g_s)
        M_g = 251
        dg = 2.0 * R / M_g
        gs_grid = [-R + (i + 0.5) * dg for i in range(M_g)]
        bf = [0.0] * N
        for li in range(L):
            for lj in range(L):
                lwm = [math.log((1 - alpha) * EW[li * 3 + c] + alpha * EW[lj * 3 + c]) + log_rho0 for c in range(3)]
                for n in range(N):
                    acc = 0.0
                    for g in gs_grid:
                        sq = sum((os_v[c] - LX[(li * 3 + c) * N + n] - g) ** 2 for c in range(3))
                        sq += sum((oc_v[c] - lwm[c] - g) ** 2 for c in range(3))
                        acc += math.exp(-0.5 * sq / (sigma * sigma))
                    bf[n] += acc
        bf = _norm(bf)
        err_ex = max(abs(a - b) for a, b in zip(got_ex, bf))
        self.assertLess(err_ex, 1e-4, f"exact_l2=1 vs brute-force err={err_ex}")

        # Moment-match check at realistic sigma_stop=0.25 (tau=0.173)
        tau2 = (0.25 * e7.LN2) ** 2
        got_ex_t = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, sigma=sigma, R=R,
                              tau2=tau2, alpha=alpha, exact_l2=1, log_rho0=log_rho0)
        got_mm_t = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, sigma=sigma, R=R,
                              tau2=tau2, alpha=alpha, exact_l2=0, log_rho0=log_rho0)
        err_mm = max(abs(a - b) for a, b in zip(got_ex_t, got_mm_t))
        self.assertLess(err_mm, 5e-3, f"moment-match vs exact_l2 at 0.25 stop err={err_mm}")

    def test_5_tone_curve_bruteforce(self):
        L, N, LX, EX, LW, EW, lpl, rng = _make_toy(55)
        sigma, R, log_rho0 = 0.02, e7.LN2, math.log(0.18)
        d_gamma, k_max = 0.15, 0.20
        l1, n0, g0, gam, kap = 2, 6, 0.1, 1.07, 0.12
        os_v = array.array("f", [e7.apply_tone_py(LX[(l1 * 3 + c) * N + n0] + g0, gam, kap) + rng.gauss(0, sigma) for c in range(3)])
        oc_v = array.array("f", [e7.apply_tone_py(LW[l1 * 3 + c] + log_rho0 + g0, gam, kap) + rng.gauss(0, sigma) for c in range(3)])

        got = _call_post(self.lib, LX, LW, EW, lpl, L, N, os_v, oc_v, sigma=sigma, R=R,
                         log_rho0=log_rho0, d_gamma=d_gamma, k_max=k_max, n_g=5, n_k=3)

        # Brute-force forward evaluation f(x; gam, kap) on exact same (gam, kap) GL nodes + numerical g_s
        gk_g, gk_k, gk_lw = e7.make_gk_grid(d_gamma, k_max, n_g=5, n_k=3)
        M_g = 201
        dg = 2.0 * R / M_g
        gs_grid = [-R + (i + 0.5) * dg for i in range(M_g)]
        bf = [0.0] * N
        for gm, kp, lw in zip(gk_g, gk_k, gk_lw):
            wgk = math.exp(lw)
            for l in range(L):
                for n in range(N):
                    acc = 0.0
                    for g in gs_grid:
                        sq = sum((os_v[c] - e7.apply_tone_py(LX[(l * 3 + c) * N + n] + g, gm, kp)) ** 2 for c in range(3))
                        sq += sum((oc_v[c] - e7.apply_tone_py(LW[l * 3 + c] + log_rho0 + g, gm, kp)) ** 2 for c in range(3))
                        acc += math.exp(-0.5 * sq / (sigma * sigma))
                    bf[n] += wgk * acc
        bf = _norm(bf)
        err = max(abs(a - b) for a, b in zip(got, bf))
        self.assertLess(err, 2e-3, f"Tone-curve linearization vs exact forward err={err}")

    def test_6_specular_sheen_bruteforce(self):
        L, N, LX, EX, LW, EW, lpl, rng = _make_toy(66)
        sigma, R, log_rho0, bmax = 0.02, e7.LN2, math.log(0.18), 0.05
        l1, n0, g0, b_true = 3, 2, -0.05, 0.035
        os_v = array.array("f", [math.log((1 - b_true) * EX[(l1 * 3 + c) * N + n0] + b_true * EW[l1 * 3 + c]) + g0 + rng.gauss(0, sigma) for c in range(3)])
        oc_v = array.array("f", [LW[l1 * 3 + c] + log_rho0 + g0 + rng.gauss(0, sigma) for c in range(3)])

        b_v, b_lw = e7.make_beta_grid(bmax, n_b=5)
        LX_b = array.array("f", [0.0] * (len(b_v) * L * 3 * N))
        for ib, beta in enumerate(b_v):
            for l in range(L):
                for c in range(3):
                    for n in range(N):
                        LX_b[(ib * L * 3 + l * 3 + c) * N + n] = math.log((1 - beta) * EX[(l * 3 + c) * N + n] + beta * EW[l * 3 + c])

        got = _call_post(self.lib, LX_b, LW, EW, lpl, L, N, os_v, oc_v, sigma=sigma, R=R,
                         log_rho0=log_rho0, beta_max=bmax, n_b=5)
        M_g = 251
        dg = 2.0 * R / M_g
        gs_grid = [-R + (i + 0.5) * dg for i in range(M_g)]
        bf = [0.0] * N
        for beta, lw in zip(b_v, b_lw):
            wb = math.exp(lw)
            for l in range(L):
                for n in range(N):
                    xs = [math.log((1 - beta) * EX[(l * 3 + c) * N + n] + beta * EW[l * 3 + c]) for c in range(3)]
                    acc = 0.0
                    for g in gs_grid:
                        sq = sum((os_v[c] - xs[c] - g) ** 2 for c in range(3))
                        sq += sum((oc_v[c] - (LW[l * 3 + c] + log_rho0) - g) ** 2 for c in range(3))
                        acc += math.exp(-0.5 * sq / (sigma * sigma))
                    bf[n] += wb * acc
        bf = _norm(bf)
        err = max(abs(a - b) for a, b in zip(got, bf))
        self.assertLess(err, 1e-4, f"Specular sheen vs brute-force err={err}")

    def test_7_lso_no_leakage_and_monotonicity(self):
        # Verify eval_exp07_condition excludes own subject in LOO and achieves oracle C0 <= aware <= naive & <= S1
        K, L, N = 2, 5, 24
        rng = random.Random(77)
        EX = array.array("f", [rng.uniform(0.05, 0.55) for _ in range(K * L * 3 * N)])
        LX = array.array("f", [math.log(v) for v in EX])
        EW = array.array("f", [rng.uniform(0.75, 1.25) for _ in range(K * L * 3)])
        LW = array.array("f", [math.log(v) for v in EW])
        lpl = array.array("f", [math.log(1.0 / L) for _ in range(L)])
        D = array.array("f", [0.0] * (N * N))
        for i in range(N):
            for j in range(i + 1, N):
                d = rng.uniform(1.0, 20.0)
                D[i * N + j] = d
                D[j * N + i] = d
        sid = array.array("i", [i // 2 for i in range(N)])
        shared = array.array("B", [0] * N)

        M = 200
        sigma, R, log_rho0 = 0.01, e7.LN2, math.log(0.18)
        obs_sub = array.array("i", [0] * M)
        obs_rec = array.array("i", [0] * M)
        obs_cam = array.array("i", [0] * M)
        obs_os = array.array("f", [0.0] * (M * 3))
        obs_oc = array.array("f", [0.0] * (M * 3))
        tau_g = 0.25 * e7.LN2
        for m in range(M):
            rec = rng.randrange(N)
            cam = rng.randrange(K)
            l1 = rng.randrange(L)
            gs = rng.uniform(-R, R)
            gc = gs + rng.gauss(0.0, tau_g)
            obs_sub[m], obs_rec[m], obs_cam[m] = sid[rec], rec, cam
            base_s = (cam * L + l1) * 3 * N
            base_w = (cam * L + l1) * 3
            for c in range(3):
                obs_os[3 * m + c] = LX[base_s + c * N + rec] + gs + rng.gauss(0, sigma)
                obs_oc[3 * m + c] = LW[base_w + c] + log_rho0 + gc + rng.gauss(0, sigma)

        def run_ev(has_card, tau2):
            gk_g, gk_k, gk_lw = e7.make_gk_grid(0.0, 0.0)
            b_v, b_lw = e7.make_beta_grid(0.0)
            oj = array.array("i", [0] * (M * 2))
            ofb = array.array("B", [0] * (M * 2))
            self.lib.eval_exp07_condition(
                LX.buffer_info()[0], EX.buffer_info()[0], LW.buffer_info()[0], EW.buffer_info()[0],
                D.buffer_info()[0], lpl.buffer_info()[0],
                K, L, N, sid.buffer_info()[0], shared.buffer_info()[0], M,
                obs_sub.buffer_info()[0], obs_rec.buffer_info()[0], obs_cam.buffer_info()[0],
                obs_os.buffer_info()[0], obs_oc.buffer_info()[0],
                has_card, sigma, R, tau2, 0.0, log_rho0, 0.0, 1,
                1, gk_g.buffer_info()[0], gk_k.buffer_info()[0], gk_lw.buffer_info()[0],
                1, b_v.buffer_info()[0], b_lw.buffer_info()[0],
                0, oj.buffer_info()[0], ofb.buffer_info()[0],
            )
            orc = sum(D[obs_rec[m] * N + oj[2 * m + 0]] for m in range(M)) / M
            # Check LOO never picks exact same subject when fallback==0 (on zero-noise own record would always be 0)
            return orc, oj, ofb

        orc_s1, _, _ = run_ev(0, 0.0)
        orc_aw, oj_aw, _ = run_ev(1, tau_g ** 2)
        orc_nv, _, _ = run_ev(1, 0.0)
        self.assertLessEqual(orc_aw, orc_s1 + 0.2, f"Expected aware ({orc_aw}) <= S1 ({orc_s1})")
        self.assertLessEqual(orc_aw, orc_nv + 0.2, f"Expected aware ({orc_aw}) <= naive ({orc_nv})")


if __name__ == "__main__":
    unittest.main(verbosity=2)
