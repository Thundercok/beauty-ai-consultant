#!/usr/bin/env python3
"""
EXP07: Reference-Card Error Budget for Single-Patch Skin Colorimetry.

Reuses the exp06 spectral-Bayes framework (ISSA v4 cheek+forehead N=4,603 / 2,102 subjects,
20 OHLAB smartphones, 41 CIE 15 5nm illuminants, 1% sensor noise, continuous g ~ U[-1, +1] stop,
leave-subject-out + oracle, B=2,000 subject-level bootstrap CI).

Evaluates card + skin jointly under individual and cumulative physical errors (a)-(e)
defined in docs/EXP07_PREREG.md, for both:
  - aware: Bayes-optimal posterior marginalizing the declared error model (primary decision metric)
  - naive: misspecified ideal-card C0 posterior ignoring errors (practical-pipeline diagnostic)

Supports staged execution (--stage 1|2|3|all) with per-stage JSON checkpoints.
"""
from __future__ import annotations

import argparse
import array
import ctypes
import hashlib
import json
import math
import os
import random
import subprocess
import sys
import time
from collections import defaultdict
from datetime import datetime, timezone

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(REPO_ROOT, "experiments"))
import run_exp06_grid21 as exp06_io

SEED = 20260701
LN2 = math.log(2.0)
X0_MIDGRAY = math.log(0.18)
OUT_DIR = os.path.join(REPO_ROOT, "experiments/runs/exp07_card_error_budget")
SO_PATH = "/tmp/exp07.so"

# Exact Gauss-Legendre quadrature nodes & weights on [-1, 1]
GL2 = (
    [-1.0 / math.sqrt(3.0), 1.0 / math.sqrt(3.0)],
    [1.0, 1.0],
)
GL3 = (
    [-math.sqrt(3.0 / 5.0), 0.0, math.sqrt(3.0 / 5.0)],
    [5.0 / 9.0, 8.0 / 9.0, 5.0 / 9.0],
)
GL5 = (
    [
        -0.9061798459386640,
        -0.5384693101056831,
        0.0,
        0.5384693101056831,
        0.9061798459386640,
    ],
    [
        0.2369268850561891,
        0.4786286704993665,
        0.5688888888888889,
        0.4786286704993665,
        0.2369268850561891,
    ],
)


def compile_exp07() -> ctypes.CDLL:
    c1 = os.path.join(REPO_ROOT, "experiments/post_exp07.c")
    c2 = os.path.join(REPO_ROOT, "experiments/post_grid21.c")
    cmd = ["gcc", "-O3", "-march=native", "-fopenmp", "-shared", "-fPIC", c1, c2, "-lm", "-o", SO_PATH]
    subprocess.run(cmd, check=True)
    lib = ctypes.CDLL(SO_PATH)

    lib.build_tables_exp07.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
    ]
    lib.build_tables_exp07.restype = None

    lib.post_exp07.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_float, ctypes.c_float,
        ctypes.c_float, ctypes.c_float, ctypes.c_float, ctypes.c_float, ctypes.c_int,
        ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_void_p,
        ctypes.c_void_p,
    ]
    lib.post_exp07.restype = None

    lib.eval_exp07_condition.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_int, ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_float, ctypes.c_float,
        ctypes.c_float, ctypes.c_float, ctypes.c_float, ctypes.c_float, ctypes.c_int,
        ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p,
    ]
    lib.eval_exp07_condition.restype = None

    lib.build_de00_matrix.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
    lib.build_de00_matrix.restype = None

    lib.compute_b0_indices.argtypes = [
        ctypes.c_void_p, ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_void_p,
        ctypes.c_void_p, ctypes.c_void_p,
    ]
    lib.compute_b0_indices.restype = None
    return lib


def apply_tone_py(x: float, gamma: float, kappa: float) -> float:
    u = x - X0_MIDGRAY
    if kappa < 1e-6:
        return X0_MIDGRAY + gamma * u
    return X0_MIDGRAY + (gamma / kappa) * math.tanh(kappa * u)


def make_gk_grid(d_gamma: float, k_max: float, n_g: int = 3, n_k: int = 3):
    if d_gamma <= 0.0 and k_max <= 0.0:
        return array.array("f", [1.0]), array.array("f", [0.0]), array.array("f", [0.0])
    gx, gw = GL5 if n_g == 5 else (GL2 if n_g == 2 else GL3)
    kx, kw = GL5 if n_k == 5 else (GL2 if n_k == 2 else GL3)
    gammas, kappas, logws = [], [], []
    if d_gamma <= 0.0:
        gx, gw = [0.0], [2.0]
    if k_max <= 0.0:
        kx, kw = [0.0], [2.0]
    for xi, wi in zip(gx, gw):
        g = 1.0 + d_gamma * xi
        for xj, wj in zip(kx, kw):
            k = 0.5 * k_max * (xj + 1.0)
            w = (wi * 0.5) * (wj * 0.5)
            gammas.append(g)
            kappas.append(k)
            logws.append(math.log(w))
    return array.array("f", gammas), array.array("f", kappas), array.array("f", logws)


def make_beta_grid(beta_max: float, n_b: int = 5):
    if beta_max <= 0.0:
        return array.array("f", [0.0]), array.array("f", [0.0])
    bx, bw = GL5 if n_b == 5 else GL3
    vals = [0.5 * beta_max * (x + 1.0) for x in bx]
    logws = [math.log(w * 0.5) for w in bw]
    return array.array("f", vals), array.array("f", logws)


class Exp07Context:
    def __init__(self, lib: ctypes.CDLL):
        self.lib = lib
        self.E, self.grp, self.nm = exp06_io.load_cie_lights()
        self.cam_names, self.C = exp06_io.load_phones()
        self.S, self.sid, self.shared, self.Lab, self.eth, self.n_sub = exp06_io.load_issa()
        self.N, self.K, self.L = len(self.S), len(self.C), len(self.E)
        self.noise = 0.01
        self.R = LN2

        grp_counts = defaultdict(int)
        for g in self.grp:
            grp_counts[g] += 1
        w_raw = [1.0 / grp_counts[g] for g in self.grp]
        w_sum = sum(w_raw)
        self.w_light = [w / w_sum for w in w_raw]
        self.lpl_all = array.array("f", [math.log(w) for w in self.w_light])
        self.cdf_light = []
        acc = 0.0
        for w in self.w_light:
            acc += w
            self.cdf_light.append(acc)

        t1 = time.time()
        W = len(exp06_io.WL)
        S_arr = array.array("d", [v for row in self.S for v in row])
        E_arr = array.array("d", [v for row in self.E for v in row])
        C_arr = array.array("d", [v for cam in self.C for row in cam for v in row])
        self.LX = array.array("f", [0.0] * (self.K * self.L * 3 * self.N))
        self.EX = array.array("f", [0.0] * (self.K * self.L * 3 * self.N))
        self.LW = array.array("f", [0.0] * (self.K * self.L * 3))
        self.EW = array.array("f", [0.0] * (self.K * self.L * 3))
        lib.build_tables_exp07(
            S_arr.buffer_info()[0], E_arr.buffer_info()[0], C_arr.buffer_info()[0],
            self.N, self.L, self.K, W, self.nm.index("D65"),
            self.LX.buffer_info()[0], self.EX.buffer_info()[0],
            self.LW.buffer_info()[0], self.EW.buffer_info()[0],
        )
        print(f"[TABLES] built LX/EX/LW/EW in {time.time()-t1:.2f}s", flush=True)

        t2 = time.time()
        lab_flat = array.array("d", [v for trip in self.Lab for v in trip])
        self.D = array.array("f", [0.0] * (self.N * self.N))
        lib.build_de00_matrix(lab_flat.buffer_info()[0], self.N, self.D.buffer_info()[0])
        print(f"[D] built {self.N}x{self.N} CIEDE2000 in {time.time()-t2:.2f}s", flush=True)

        self.sid_arr = array.array("i", self.sid)
        self.shared_arr = array.array("B", self.shared)

        sub_to_recs = [[] for _ in range(self.n_sub)]
        for idx, s in enumerate(self.sid):
            sub_to_recs[s].append(idx)

        self.M = self.n_sub * self.K
        self.sub_rec = array.array("i", [0] * self.n_sub)
        self.obs_sub = array.array("i", [0] * self.M)
        self.obs_rec = array.array("i", [0] * self.M)
        self.obs_cam = array.array("i", [0] * self.M)
        self.obs_l1 = array.array("i", [0] * self.M)
        self.obs_l2 = array.array("i", [0] * self.M)
        self.obs_gs = array.array("f", [0.0] * self.M)
        self.obs_es = array.array("f", [0.0] * (self.M * 3))
        self.obs_ec = array.array("f", [0.0] * (self.M * 3))
        self.obs_zdg = array.array("f", [0.0] * self.M)
        self.obs_zrho = array.array("f", [0.0] * self.M)
        self.obs_ztint = array.array("f", [0.0] * (self.M * 3))
        self.obs_ug = array.array("f", [0.0] * self.M)  # U[-1, 1]
        self.obs_uk = array.array("f", [0.0] * self.M)  # U[0, 1]
        self.obs_ub = array.array("f", [0.0] * self.M)  # U[0, 1]

        def sample_light(rng: random.Random) -> int:
            u = rng.random()
            for idx, cp in enumerate(self.cdf_light):
                if u <= cp:
                    return idx
            return len(self.cdf_light) - 1

        m = 0
        for si in range(self.n_sub):
            sub_seed = int.from_bytes(hashlib.sha256(f"{SEED}:{si}".encode()).digest()[:8], "little")
            rng = random.Random(sub_seed)
            rec = rng.choice(sub_to_recs[si])
            self.sub_rec[si] = rec
            cams_perm = list(range(self.K))
            rng.shuffle(cams_perm)
            for k in cams_perm:
                self.obs_sub[m] = si
                self.obs_rec[m] = rec
                self.obs_cam[m] = k
                self.obs_l1[m] = sample_light(rng)
                self.obs_l2[m] = sample_light(rng)
                self.obs_gs[m] = rng.uniform(-self.R, self.R)
                for c in range(3):
                    self.obs_es[3 * m + c] = rng.gauss(0.0, self.noise)
                    self.obs_ec[3 * m + c] = rng.gauss(0.0, self.noise)
                    self.obs_ztint[3 * m + c] = rng.gauss(0.0, 1.0)
                self.obs_zdg[m] = rng.gauss(0.0, 1.0)
                self.obs_zrho[m] = rng.gauss(0.0, 1.0)
                self.obs_ug[m] = rng.uniform(-1.0, 1.0)
                self.obs_uk[m] = rng.random()
                self.obs_ub[m] = rng.random()
                m += 1

        b0_o = ctypes.c_int32(0)
        b0_l = array.array("i", [0] * self.n_sub)
        lib.compute_b0_indices(
            self.D.buffer_info()[0], self.N,
            self.sid_arr.buffer_info()[0], self.shared_arr.buffer_info()[0],
            self.n_sub, self.sub_rec.buffer_info()[0],
            ctypes.byref(b0_o), b0_l.buffer_info()[0],
        )
        self.b0_oracle_j = b0_o.value
        self.sub_ita = [exp06_io.ita_band(self.Lab[self.sub_rec[si]][0], self.Lab[self.sub_rec[si]][2]) for si in range(self.n_sub)]

    def generate_obs(
        self,
        sigma_stop: float = 0.0,
        alpha: float = 0.0,
        rho0: float = 0.18,
        sigma_rho: float = 0.0,
        sigma_tint: float = 0.0,
        d_gamma: float = 0.0,
        k_max: float = 0.0,
        beta_max: float = 0.0,
    ) -> tuple[array.array, array.array]:
        M, L, N = self.M, self.L, self.N
        log_rho0 = math.log(rho0)
        tau_g = sigma_stop * LN2
        obs_os = array.array("f", [0.0] * (M * 3))
        obs_oc = array.array("f", [0.0] * (M * 3))

        LX, EX, LW, EW = self.LX, self.EX, self.LW, self.EW
        has_tone = (d_gamma > 0.0) or (k_max > 0.0)
        has_beta = beta_max > 0.0
        has_mix = alpha > 0.0

        for m in range(M):
            k = self.obs_cam[m]
            l1 = self.obs_l1[m]
            rec = self.obs_rec[m]
            gs = self.obs_gs[m]
            gc = gs + tau_g * self.obs_zdg[m]
            drho = sigma_rho * self.obs_zrho[m]

            base_s = (k * L + l1) * 3 * N
            base_w1 = (k * L + l1) * 3

            # Skin linear log-signal
            if has_beta:
                beta = beta_max * self.obs_ub[m]
                omb = 1.0 - beta
                xs0 = math.log(omb * EX[base_s + rec] + beta * EW[base_w1 + 0]) + gs
                xs1 = math.log(omb * EX[base_s + N + rec] + beta * EW[base_w1 + 1]) + gs
                xs2 = math.log(omb * EX[base_s + 2 * N + rec] + beta * EW[base_w1 + 2]) + gs
            else:
                xs0 = LX[base_s + rec] + gs
                xs1 = LX[base_s + N + rec] + gs
                xs2 = LX[base_s + 2 * N + rec] + gs

            # Card linear log-signal
            if has_mix:
                l2 = self.obs_l2[m]
                base_w2 = (k * L + l2) * 3
                oma = 1.0 - alpha
                xc0 = math.log(oma * EW[base_w1 + 0] + alpha * EW[base_w2 + 0]) + log_rho0 + drho + sigma_tint * self.obs_ztint[3 * m + 0] + gc
                xc1 = math.log(oma * EW[base_w1 + 1] + alpha * EW[base_w2 + 1]) + log_rho0 + drho + sigma_tint * self.obs_ztint[3 * m + 1] + gc
                xc2 = math.log(oma * EW[base_w1 + 2] + alpha * EW[base_w2 + 2]) + log_rho0 + drho + sigma_tint * self.obs_ztint[3 * m + 2] + gc
            else:
                xc0 = LW[base_w1 + 0] + log_rho0 + drho + sigma_tint * self.obs_ztint[3 * m + 0] + gc
                xc1 = LW[base_w1 + 1] + log_rho0 + drho + sigma_tint * self.obs_ztint[3 * m + 1] + gc
                xc2 = LW[base_w1 + 2] + log_rho0 + drho + sigma_tint * self.obs_ztint[3 * m + 2] + gc

            if has_tone:
                gam = 1.0 + d_gamma * self.obs_ug[m]
                kap = k_max * self.obs_uk[m]
                xs0 = apply_tone_py(xs0, gam, kap)
                xs1 = apply_tone_py(xs1, gam, kap)
                xs2 = apply_tone_py(xs2, gam, kap)
                xc0 = apply_tone_py(xc0, gam, kap)
                xc1 = apply_tone_py(xc1, gam, kap)
                xc2 = apply_tone_py(xc2, gam, kap)

            obs_os[3 * m + 0] = xs0 + self.obs_es[3 * m + 0]
            obs_os[3 * m + 1] = xs1 + self.obs_es[3 * m + 1]
            obs_os[3 * m + 2] = xs2 + self.obs_es[3 * m + 2]
            obs_oc[3 * m + 0] = xc0 + self.obs_ec[3 * m + 0]
            obs_oc[3 * m + 1] = xc1 + self.obs_ec[3 * m + 1]
            obs_oc[3 * m + 2] = xc2 + self.obs_ec[3 * m + 2]

        return obs_os, obs_oc

    def eval_estimator(
        self,
        obs_os: array.array,
        obs_oc: array.array,
        has_card: int = 1,
        sigma_stop: float = 0.0,
        alpha: float = 0.0,
        rho0: float = 0.18,
        sigma_rho: float = 0.0,
        sigma_tint: float = 0.0,
        d_gamma: float = 0.0,
        k_max: float = 0.0,
        beta_max: float = 0.0,
        exact_l2: int = 1,
        n_g: int = 3,
        n_k: int = 3,
        n_b: int = 5,
    ) -> dict:
        t0 = time.time()
        tau2 = (sigma_stop * LN2) ** 2 + sigma_rho ** 2
        tint2 = sigma_tint ** 2
        log_rho0 = math.log(rho0)
        gk_g, gk_k, gk_lw = make_gk_grid(d_gamma, k_max, n_g=n_g, n_k=n_k)
        b_v, b_lw = make_beta_grid(beta_max, n_b=n_b)

        out_j = array.array("i", [0] * (self.M * 2))
        out_fb = array.array("B", [0] * (self.M * 2))

        self.lib.eval_exp07_condition(
            self.LX.buffer_info()[0], self.EX.buffer_info()[0],
            self.LW.buffer_info()[0], self.EW.buffer_info()[0],
            self.D.buffer_info()[0], self.lpl_all.buffer_info()[0],
            self.K, self.L, self.N,
            self.sid_arr.buffer_info()[0], self.shared_arr.buffer_info()[0],
            self.M,
            self.obs_sub.buffer_info()[0], self.obs_rec.buffer_info()[0], self.obs_cam.buffer_info()[0],
            obs_os.buffer_info()[0], obs_oc.buffer_info()[0],
            has_card, self.noise, self.R,
            tau2, tint2, log_rho0, alpha, exact_l2,
            len(gk_g), gk_g.buffer_info()[0], gk_k.buffer_info()[0], gk_lw.buffer_info()[0],
            len(b_v), b_v.buffer_info()[0], b_lw.buffer_info()[0],
            self.b0_oracle_j,
            out_j.buffer_info()[0], out_fb.buffer_info()[0],
        )
        elapsed = time.time() - t0

        res = {"elapsed_sec": round(elapsed, 2)}
        for is_loo, mname in [(1, "loo"), (0, "oracle")]:
            sub_means = [0.0] * self.n_sub
            all_dE = []
            fb_cnt = 0
            for m in range(self.M):
                si = self.obs_sub[m]
                rec = self.obs_rec[m]
                idx = m * 2 + is_loo
                j = out_j[idx]
                fb_cnt += out_fb[idx]
                de = float(self.D[rec * self.N + j])
                sub_means[si] += de / self.K
                all_dE.append(de)
            mean_v = sum(sub_means) / self.n_sub
            ci = exp06_io.subject_bootstrap_ci(sub_means, seed=SEED, B=2000)
            res[mname] = {
                "mean": round(mean_v, 4),
                "ci95": [round(ci[0], 4), round(ci[1], 4)],
                "median": round(exp06_io.quantile(all_dE, 0.5), 4),
                "p90": round(exp06_io.quantile(all_dE, 0.9), 4),
                "fallback_rate": round(fb_cnt / self.M, 5),
                "sub_means": sub_means,
            }
            if is_loo == 1:
                ita_d = {}
                for band in ["Dark", "Brown", "Tan", "Inter", "Light", "VLight"]:
                    sids_b = [si for si in range(self.n_sub) if self.sub_ita[si] == band]
                    ita_d[band] = {
                        "n": len(sids_b),
                        "mean": round(sum(sub_means[si] for si in sids_b) / len(sids_b), 3),
                    }
                res["ita_loo"] = ita_d
        return res


def compute_gain(s1_sub: list[float], cond_sub: list[float]) -> dict:
    diffs = [a - b for a, b in zip(s1_sub, cond_sub)]
    dm = sum(diffs) / len(diffs)
    ci = exp06_io.subject_bootstrap_ci(diffs, seed=SEED, B=2000)
    verdict = "GO" if (dm >= 1.0 and ci[0] > 0.5) else ("KILL" if dm < 0.5 else "INCONCLUSIVE")
    return {
        "gain_vs_S1": round(dm, 4),
        "ci95": [round(ci[0], 4), round(ci[1], 4)],
        "verdict": verdict,
    }


def strip_sub_means(d: dict) -> dict:
    out = {}
    for k, v in d.items():
        if k == "sub_means":
            continue
        elif isinstance(v, dict):
            out[k] = strip_sub_means(v)
        else:
            out[k] = v
    return out


def interpolate_breakeven(xs: list[float], gains: list[float], target: float) -> float | None:
    for i in range(len(xs) - 1):
        g0, g1 = gains[i], gains[i + 1]
        if g0 >= target >= g1:
            if abs(g0 - g1) < 1e-12:
                return xs[i]
            return xs[i] + (g0 - target) / (g0 - g1) * (xs[i + 1] - xs[i])
    return None


def run_condition(ctx: Exp07Context, name: str, s1_sub_loo: list[float], params: dict, run_naive: bool = True) -> dict:
    obs_os, obs_oc = ctx.generate_obs(
        sigma_stop=params.get("sigma_stop", 0.0),
        alpha=params.get("alpha", 0.0),
        rho0=params.get("rho0", 0.18),
        sigma_rho=params.get("sigma_rho", 0.0),
        sigma_tint=params.get("sigma_tint", 0.0),
        d_gamma=params.get("d_gamma", 0.0),
        k_max=params.get("k_max", 0.0),
        beta_max=params.get("beta_max", 0.0),
    )
    aware = ctx.eval_estimator(
        obs_os, obs_oc,
        has_card=1,
        sigma_stop=params.get("sigma_stop", 0.0),
        alpha=params.get("alpha", 0.0),
        rho0=params.get("rho0", 0.18),
        sigma_rho=params.get("sigma_rho", 0.0),
        sigma_tint=params.get("sigma_tint", 0.0),
        d_gamma=params.get("d_gamma", 0.0),
        k_max=params.get("k_max", 0.0),
        beta_max=params.get("beta_max", 0.0),
        exact_l2=params.get("exact_l2", 1),
        n_g=params.get("n_g", 3),
        n_k=params.get("n_k", 3),
        n_b=params.get("n_b", 5),
    )
    aware["gain_loo"] = compute_gain(s1_sub_loo, aware["loo"]["sub_means"])

    out = {"params": params, "aware": strip_sub_means(aware)}
    line = (
        f"  {name:24s} aware_loo={aware['loo']['mean']:.3f} [{aware['loo']['ci95'][0]:.3f},{aware['loo']['ci95'][1]:.3f}] "
        f"gain={aware['gain_loo']['gain_vs_S1']:+.3f} [{aware['gain_loo']['ci95'][0]:+.3f},{aware['gain_loo']['ci95'][1]:+.3f}] "
        f"{aware['gain_loo']['verdict']:12s} ({aware['elapsed_sec']:.1f}s)"
    )

    if run_naive:
        naive = ctx.eval_estimator(
            obs_os, obs_oc,
            has_card=1,
            sigma_stop=0.0, alpha=0.0, rho0=params.get("rho0", 0.18),
            sigma_rho=0.0, sigma_tint=0.0, d_gamma=0.0, k_max=0.0, beta_max=0.0,
        )
        naive["gain_loo"] = compute_gain(s1_sub_loo, naive["loo"]["sub_means"])
        out["naive"] = strip_sub_means(naive)
        line += (
            f" | naive_loo={naive['loo']['mean']:.3f} gain={naive['gain_loo']['gain_vs_S1']:+.3f} "
            f"(fb={naive['loo']['fallback_rate']:.4f}, {naive['elapsed_sec']:.1f}s)"
        )

    print(line, flush=True)
    return out


def load_or_init_json(path: str, default: dict) -> dict:
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return default


def save_json(path: str, data: dict) -> None:
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=["1a", "1b", "2", "3a", "3b", "all"], default="all")
    args = parser.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    lib = compile_exp07()
    ctx = Exp07Context(lib)

    # Load or compute S1 baseline
    s1_cache = os.path.join(OUT_DIR, "_s1_sub_means.json")
    if not os.path.exists(s1_cache):
        obs_os_0, obs_oc_0 = ctx.generate_obs()
        s1_res = ctx.eval_estimator(obs_os_0, obs_oc_0, has_card=0)
        s1_sub_loo = s1_res["loo"]["sub_means"]
        save_json(s1_cache, {"s1_res": strip_sub_means(s1_res), "s1_sub_loo": s1_sub_loo})
        print(
            f"[BASELINE] S1_loo={s1_res['loo']['mean']:.3f} [{s1_res['loo']['ci95'][0]:.3f},{s1_res['loo']['ci95'][1]:.3f}] "
            f"oracle={s1_res['oracle']['mean']:.3f} ({s1_res['elapsed_sec']:.1f}s)",
            flush=True,
        )
    else:
        with open(s1_cache, "r", encoding="utf-8") as f:
            d = json.load(f)
            s1_res = d["s1_res"]
            s1_sub_loo = d["s1_sub_loo"]
        print(f"[BASELINE LOADED] S1_loo={s1_res['loo']['mean']:.3f}", flush=True)

    p1 = os.path.join(OUT_DIR, "stage1.json")
    p2 = os.path.join(OUT_DIR, "stage2.json")
    p3 = os.path.join(OUT_DIR, "stage3.json")

    # STAGE 1a: C0 + (a) Exposure sweep
    if args.stage in ("1a", "all"):
        st1 = load_or_init_json(p1, {"S1": strip_sub_means(s1_res), "C0": None, "sweep_a": {}, "sweep_b": {}, "sweep_c": {}})
        st1["S1"] = strip_sub_means(s1_res)
        print("\n=== STAGE 1a: C0 + (a) Exposure Mismatch Sweep ===", flush=True)
        if st1["C0"] is None:
            st1["C0"] = run_condition(ctx, "C0_ideal_gray18", s1_sub_loo, {"rho0": 0.18}, run_naive=False)
            save_json(p1, st1)
        for sig in [0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50, 0.75, 1.00]:
            key = f"{sig:.2f}"
            if key not in st1["sweep_a"]:
                st1["sweep_a"][key] = run_condition(
                    ctx, f"a_stop_{key}", s1_sub_loo, {"sigma_stop": sig, "rho0": 0.18}, run_naive=True
                )
                save_json(p1, st1)
        print("[STAGE 1a COMPLETE]", flush=True)

    # STAGE 1b: (b) Two-Illuminant sweep + (c) Card Reflectance sweep
    if args.stage in ("1b", "all"):
        st1 = load_or_init_json(p1, {"S1": strip_sub_means(s1_res), "C0": None, "sweep_a": {}, "sweep_b": {}, "sweep_c": {}})
        print("\n=== STAGE 1b: (b) Two-Illuminant Spill + (c) Card Reflectance ===", flush=True)
        for alp in [0.10, 0.20, 0.25, 0.35, 0.50, 0.75, 1.00]:
            key = f"{alp:.2f}"
            if key not in st1["sweep_b"]:
                st1["sweep_b"][key] = run_condition(
                    ctx, f"b_alpha_{key}", s1_sub_loo, {"alpha": alp, "rho0": 0.18, "exact_l2": 1}, run_naive=True
                )
                save_json(p1, st1)
        c_configs = [
            ("c_cal_gray18", {"rho0": 0.18, "sigma_rho": 0.02, "sigma_tint": 0.005}),
            ("c_aged_card", {"rho0": 0.18, "sigma_rho": 0.05, "sigma_tint": 0.015}),
            ("c_paper_cons", {"rho0": 0.85, "sigma_rho": 0.10, "sigma_tint": 0.04}),
            ("c_paper_wide", {"rho0": 0.85, "sigma_rho": 0.15, "sigma_tint": 0.08}),
        ]
        for cname, cpar in c_configs:
            if cname not in st1["sweep_c"]:
                st1["sweep_c"][cname] = run_condition(ctx, cname, s1_sub_loo, cpar, run_naive=True)
                save_json(p1, st1)
        print("[STAGE 1b COMPLETE]", flush=True)

    # STAGE 2: (d) Tone curve/ISP sweep + (e) Specular sheen sweep
    if args.stage in ("2", "all"):
        st2 = load_or_init_json(p2, {"sweep_d": {}, "sweep_e": {}})
        print("\n=== STAGE 2: (d) Tone Curve / ISP + (e) Specular Sheen ===", flush=True)
        d_configs = [
            ("d_mild_gray18", {"rho0": 0.18, "d_gamma": 0.05, "k_max": 0.10, "n_g": 5, "n_k": 3}),
            ("d_mod_gray18", {"rho0": 0.18, "d_gamma": 0.15, "k_max": 0.20, "n_g": 5, "n_k": 3}),
            ("d_strong_gray18", {"rho0": 0.18, "d_gamma": 0.25, "k_max": 0.35, "n_g": 5, "n_k": 3}),
            ("d_mild_white85", {"rho0": 0.85, "d_gamma": 0.05, "k_max": 0.10, "n_g": 5, "n_k": 3}),
            ("d_mod_white85", {"rho0": 0.85, "d_gamma": 0.15, "k_max": 0.20, "n_g": 5, "n_k": 3}),
            ("d_strong_white85", {"rho0": 0.85, "d_gamma": 0.25, "k_max": 0.35, "n_g": 5, "n_k": 3}),
        ]
        for dname, dpar in d_configs:
            if dname not in st2["sweep_d"]:
                st2["sweep_d"][dname] = run_condition(ctx, dname, s1_sub_loo, dpar, run_naive=True)
                save_json(p2, st2)
        for bmax in [0.02, 0.04, 0.05, 0.08, 0.12, 0.15]:
            key = f"{bmax:.2f}"
            if key not in st2["sweep_e"]:
                st2["sweep_e"][key] = run_condition(
                    ctx, f"e_beta_{key}", s1_sub_loo, {"rho0": 0.18, "beta_max": bmax, "n_b": 5}, run_naive=True
                )
                save_json(p2, st2)
        print("[STAGE 2 COMPLETE]", flush=True)

    # STAGE 3a: Cumulative stack + Primary & Secondary Decisions (R_CAL / R_PAPER)
    if args.stage in ("3a", "all"):
        st3 = load_or_init_json(p3, {"cumulative": {}, "decisions": {}, "sensitivity": {}, "breakeven_with_bg": {}})
        print("\n=== STAGE 3a: Cumulative Stack + Primary Decisions (R_CAL / R_PAPER) ===", flush=True)
        cum_configs = [
            ("cum_1_a", {"rho0": 0.18, "sigma_stop": 0.25}),
            ("cum_2_ab", {"rho0": 0.18, "sigma_stop": 0.25, "alpha": 0.25, "exact_l2": 0}),
            ("cum_3_abc", {"rho0": 0.18, "sigma_stop": 0.25, "alpha": 0.25, "sigma_rho": 0.02, "sigma_tint": 0.005, "exact_l2": 0}),
            ("cum_4_abcd", {"rho0": 0.18, "sigma_stop": 0.25, "alpha": 0.25, "sigma_rho": 0.02, "sigma_tint": 0.005, "d_gamma": 0.15, "k_max": 0.20, "exact_l2": 0, "n_g": 3, "n_k": 3}),
            ("R_CAL", {"rho0": 0.18, "sigma_stop": 0.25, "alpha": 0.25, "sigma_rho": 0.02, "sigma_tint": 0.005, "d_gamma": 0.15, "k_max": 0.20, "beta_max": 0.05, "exact_l2": 0, "n_g": 3, "n_k": 3, "n_b": 5}),
            ("R_PAPER", {"rho0": 0.85, "sigma_stop": 0.25, "alpha": 0.25, "sigma_rho": 0.10, "sigma_tint": 0.04, "d_gamma": 0.15, "k_max": 0.20, "beta_max": 0.05, "exact_l2": 0, "n_g": 3, "n_k": 3, "n_b": 5}),
        ]
        for cname, cpar in cum_configs:
            bucket = st3["decisions"] if cname in ("R_CAL", "R_PAPER") else st3["cumulative"]
            if cname not in bucket:
                bucket[cname] = run_condition(ctx, cname, s1_sub_loo, cpar, run_naive=True)
                save_json(p3, st3)
        print("[STAGE 3a COMPLETE]", flush=True)

    # STAGE 3b: Sensitivity (R_CAL_OPT / R_CAL_HARSH) + Background-error Break-even + Final Report
    if args.stage in ("3b", "all"):
        st3 = load_or_init_json(p3, {"cumulative": {}, "decisions": {}, "sensitivity": {}, "breakeven_with_bg": {}})
        print("\n=== STAGE 3b: Sensitivity + Combined Break-Even + Final Aggregation ===", flush=True)
        sens_configs = [
            ("R_CAL_OPT", {"rho0": 0.18, "sigma_stop": 0.15, "alpha": 0.10, "sigma_rho": 0.02, "sigma_tint": 0.005, "d_gamma": 0.05, "k_max": 0.10, "beta_max": 0.02, "exact_l2": 0, "n_g": 3, "n_k": 2, "n_b": 3}),
            ("R_CAL_HARSH", {"rho0": 0.18, "sigma_stop": 0.40, "alpha": 0.50, "sigma_rho": 0.02, "sigma_tint": 0.005, "d_gamma": 0.25, "k_max": 0.35, "beta_max": 0.10, "exact_l2": 0, "n_g": 3, "n_k": 2, "n_b": 3}),
        ]
        for sname, spar in sens_configs:
            if sname not in st3["sensitivity"]:
                st3["sensitivity"][sname] = run_condition(ctx, sname, s1_sub_loo, spar, run_naive=True)
                save_json(p3, st3)

        for sig in [0.00, 0.05, 0.10, 0.15, 0.25, 0.40, 0.60]:
            key = f"{sig:.2f}"
            if key in st3["breakeven_with_bg"]:
                continue
            if abs(sig - 0.25) < 1e-6 and "R_CAL" in st3["decisions"]:
                st3["breakeven_with_bg"][key] = st3["decisions"]["R_CAL"]
                save_json(p3, st3)
                continue
            par = {
                "rho0": 0.18, "sigma_stop": sig, "alpha": 0.25,
                "sigma_rho": 0.02, "sigma_tint": 0.005,
                "d_gamma": 0.15, "k_max": 0.20, "beta_max": 0.05,
                "exact_l2": 0, "n_g": 3, "n_k": 2, "n_b": 3,
            }
            st3["breakeven_with_bg"][key] = run_condition(ctx, f"bg_stop_{key}", s1_sub_loo, par, run_naive=True)
            save_json(p3, st3)

        if os.path.exists(p1) and os.path.exists(p2):
            with open(p1) as f:
                st1 = json.load(f)
            with open(p2) as f:
                st2 = json.load(f)

            xs_a = [0.0] + [float(k) for k in sorted(st1["sweep_a"].keys(), key=float)]
            g_a_aware = [st1["C0"]["aware"]["gain_loo"]["gain_vs_S1"]] + [
                st1["sweep_a"][k]["aware"]["gain_loo"]["gain_vs_S1"] for k in sorted(st1["sweep_a"].keys(), key=float)
            ]
            g_a_naive = [st1["C0"]["aware"]["gain_loo"]["gain_vs_S1"]] + [
                st1["sweep_a"][k]["naive"]["gain_loo"]["gain_vs_S1"] for k in sorted(st1["sweep_a"].keys(), key=float)
            ]

            xs_bg = [float(k) for k in sorted(st3["breakeven_with_bg"].keys(), key=float)]
            g_bg_aware = [st3["breakeven_with_bg"][k]["aware"]["gain_loo"]["gain_vs_S1"] for k in sorted(st3["breakeven_with_bg"].keys(), key=float)]
            g_bg_naive = [st3["breakeven_with_bg"][k]["naive"]["gain_loo"]["gain_vs_S1"] for k in sorted(st3["breakeven_with_bg"].keys(), key=float)]

            breakeven = {
                "exposure_only_aware_lt_1.0": interpolate_breakeven(xs_a, g_a_aware, 1.0),
                "exposure_only_aware_lt_0.5": interpolate_breakeven(xs_a, g_a_aware, 0.5),
                "exposure_only_naive_lt_1.0": interpolate_breakeven(xs_a, g_a_naive, 1.0),
                "exposure_only_naive_lt_0.5": interpolate_breakeven(xs_a, g_a_naive, 0.5),
                "with_bcde_aware_lt_1.0": interpolate_breakeven(xs_bg, g_bg_aware, 1.0),
                "with_bcde_aware_lt_0.5": interpolate_breakeven(xs_bg, g_bg_aware, 0.5),
                "with_bcde_naive_lt_1.0": interpolate_breakeven(xs_bg, g_bg_naive, 1.0),
                "with_bcde_naive_lt_0.5": interpolate_breakeven(xs_bg, g_bg_naive, 0.5),
            }

            final = {
                "utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "seed": SEED,
                "N_records": ctx.N,
                "n_subjects": ctx.n_sub,
                "n_phones": ctx.K,
                "n_lights": ctx.L,
                "noise": ctx.noise,
                "stage1": st1,
                "stage2": st2,
                "stage3": st3,
                "breakeven_stop": breakeven,
            }
            save_json(os.path.join(OUT_DIR, "exp07_results.json"), final)
            write_raw_summary(final, os.path.join(OUT_DIR, "exp07_raw.txt"))
            print(f"[FINAL SAVED] -> {OUT_DIR}/exp07_raw.txt", flush=True)


def write_raw_summary(final: dict, path: str) -> None:
    st1, st2, st3 = final["stage1"], final["stage2"], final["stage3"]
    s1 = st1["S1"]
    lines = [
        "# EXP07 Reference-Card Error Budget — Raw Output Summary",
        f"UTC: {final['utc']} | SEED={final['seed']} | N={final['N_records']} recs, {final['n_subjects']} subjects, {final['n_phones']} phones, {final['n_lights']} CIE lights, noise=1%, LSO + B=2000 subject bootstrap",
        f"S1 (no card): loo={s1['loo']['mean']:.3f} [{s1['loo']['ci95'][0]:.3f},{s1['loo']['ci95'][1]:.3f}] | oracle={s1['oracle']['mean']:.3f}",
        "",
        "## 1. Ideal Card & Individual Error Sweeps (LOO mean dE00 and gain vs S1)",
        f"  C0_ideal_gray18: aware={st1['C0']['aware']['loo']['mean']:.3f} [{st1['C0']['aware']['loo']['ci95'][0]:.3f},{st1['C0']['aware']['loo']['ci95'][1]:.3f}] gain={st1['C0']['aware']['gain_loo']['gain_vs_S1']:+.3f} [{st1['C0']['aware']['gain_loo']['ci95'][0]:+.3f},{st1['C0']['aware']['gain_loo']['ci95'][1]:+.3f}]",
        "",
        "### (a) Exposure mismatch sigma_stop (stops)",
    ]
    for k in sorted(st1["sweep_a"].keys(), key=float):
        r = st1["sweep_a"][k]
        a, n = r["aware"], r["naive"]
        lines.append(
            f"  stop={k:4s} | aware={a['loo']['mean']:.3f} [{a['loo']['ci95'][0]:.3f},{a['loo']['ci95'][1]:.3f}] gain={a['gain_loo']['gain_vs_S1']:+.3f} [{a['gain_loo']['ci95'][0]:+.3f},{a['gain_loo']['ci95'][1]:+.3f}] {a['gain_loo']['verdict']:12s} | "
            f"naive={n['loo']['mean']:.3f} gain={n['gain_loo']['gain_vs_S1']:+.3f} fb={n['loo']['fallback_rate']:.4f}"
        )
    lines.append("\n### (b) Two-illuminant spill alpha")
    for k in sorted(st1["sweep_b"].keys(), key=float):
        r = st1["sweep_b"][k]
        a, n = r["aware"], r["naive"]
        lines.append(
            f"  alpha={k:4s} | aware={a['loo']['mean']:.3f} [{a['loo']['ci95'][0]:.3f},{a['loo']['ci95'][1]:.3f}] gain={a['gain_loo']['gain_vs_S1']:+.3f} [{a['gain_loo']['ci95'][0]:+.3f},{a['gain_loo']['ci95'][1]:+.3f}] | "
            f"naive={n['loo']['mean']:.3f} gain={n['gain_loo']['gain_vs_S1']:+.3f} fb={n['loo']['fallback_rate']:.4f}"
        )
    lines.append("\n### (c) Card reflectance uncertainty")
    for k, r in st1["sweep_c"].items():
        a, n = r["aware"], r["naive"]
        lines.append(
            f"  {k:15s} | aware={a['loo']['mean']:.3f} [{a['loo']['ci95'][0]:.3f},{a['loo']['ci95'][1]:.3f}] gain={a['gain_loo']['gain_vs_S1']:+.3f} [{a['gain_loo']['ci95'][0]:+.3f},{a['gain_loo']['ci95'][1]:+.3f}] | "
            f"naive={n['loo']['mean']:.3f} gain={n['gain_loo']['gain_vs_S1']:+.3f} fb={n['loo']['fallback_rate']:.4f}"
        )
    lines.append("\n### (d) Unknown ISP tone curve")
    for k, r in st2["sweep_d"].items():
        a, n = r["aware"], r["naive"]
        lines.append(
            f"  {k:17s} | aware={a['loo']['mean']:.3f} [{a['loo']['ci95'][0]:.3f},{a['loo']['ci95'][1]:.3f}] gain={a['gain_loo']['gain_vs_S1']:+.3f} [{a['gain_loo']['ci95'][0]:+.3f},{a['gain_loo']['ci95'][1]:+.3f}] | "
            f"naive={n['loo']['mean']:.3f} gain={n['gain_loo']['gain_vs_S1']:+.3f} fb={n['loo']['fallback_rate']:.4f}"
        )
    lines.append("\n### (e) Skin specular sheen beta_max")
    for k in sorted(st2["sweep_e"].keys(), key=float):
        r = st2["sweep_e"][k]
        a, n = r["aware"], r["naive"]
        lines.append(
            f"  beta_max={k:4s} | aware={a['loo']['mean']:.3f} [{a['loo']['ci95'][0]:.3f},{a['loo']['ci95'][1]:.3f}] gain={a['gain_loo']['gain_vs_S1']:+.3f} [{a['gain_loo']['ci95'][0]:+.3f},{a['gain_loo']['ci95'][1]:+.3f}] | "
            f"naive={n['loo']['mean']:.3f} gain={n['gain_loo']['gain_vs_S1']:+.3f} fb={n['loo']['fallback_rate']:.4f}"
        )
    lines.append("\n## 2. Cumulative Stack, Primary Decisions (R_CAL / R_PAPER) & Sensitivity")
    for k, r in list(st3["cumulative"].items()) + list(st3["decisions"].items()) + list(st3["sensitivity"].items()):
        a, n = r["aware"], r["naive"]
        lines.append(
            f"  {k:12s} | aware={a['loo']['mean']:.3f} [{a['loo']['ci95'][0]:.3f},{a['loo']['ci95'][1]:.3f}] (orc={a['oracle']['mean']:.3f}) "
            f"gain={a['gain_loo']['gain_vs_S1']:+.3f} [{a['gain_loo']['ci95'][0]:+.3f},{a['gain_loo']['ci95'][1]:+.3f}] {a['gain_loo']['verdict']:12s} | "
            f"naive={n['loo']['mean']:.3f} gain={n['gain_loo']['gain_vs_S1']:+.3f} fb={n['loo']['fallback_rate']:.4f}"
        )
    lines.append("\n## 3. Break-Even Exposure Error (sigma_stop* in stops)")
    for k, v in final["breakeven_stop"].items():
        lines.append(f"  {k:32s}: {v:.4f} stop" if v is not None else f"  {k:32s}: NOT REACHED in sweep")
    lines.append("\n## 4. ITA-Band Stratification (LOO mean dE00)")
    bands = ["Dark", "Brown", "Tan", "Inter", "Light", "VLight"]
    header = "  Band    n     S1     C0   (a)0.25 (b)0.25 (d)mod (e)0.05  R_CAL_aw R_CAL_nv  R_PAP_aw R_PAP_nv"
    lines.append(header)
    for b in bands:
        n_b = s1["ita_loo"][b]["n"]
        lines.append(
            f"  {b:6s} {n_b:4d}  {s1['ita_loo'][b]['mean']:5.2f}  {st1['C0']['aware']['ita_loo'][b]['mean']:5.2f}   "
            f"{st1['sweep_a']['0.25']['aware']['ita_loo'][b]['mean']:5.2f}   "
            f"{st1['sweep_b']['0.25']['aware']['ita_loo'][b]['mean']:5.2f}  "
            f"{st2['sweep_d']['d_mod_gray18']['aware']['ita_loo'][b]['mean']:5.2f}  "
            f"{st2['sweep_e']['0.05']['aware']['ita_loo'][b]['mean']:5.2f}     "
            f"{st3['decisions']['R_CAL']['aware']['ita_loo'][b]['mean']:5.2f}    "
            f"{st3['decisions']['R_CAL']['naive']['ita_loo'][b]['mean']:5.2f}     "
            f"{st3['decisions']['R_PAPER']['aware']['ita_loo'][b]['mean']:5.2f}    "
            f"{st3['decisions']['R_PAPER']['naive']['ita_loo'][b]['mean']:5.2f}"
        )
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
