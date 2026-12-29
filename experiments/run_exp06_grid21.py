#!/usr/bin/env python3
"""
Step 2: Compare exp06 continuous-g integration vs preregistered 21-point g grid
(docs/EXP06_PREREG.md §3.1) on ISSA v4 + 20 OHLAB phones + 41 CIE illuminants.

Pure Python stdlib + compiled C (experiments/post_grid21.c) with OpenMP.
Mirrors user's exp06.py / post.c / ana.py data pipeline, normalization, LSO
deduplication, and B=2000 subject-level bootstrap.
"""
from __future__ import annotations

import array
import csv
import ctypes
import glob
import gzip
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

SEED = 20260601
WL = list(range(400, 701, 10))  # 31 bands: 400..700 nm
LN2 = math.log(2.0)

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# ISSA v4 (doi 10.6084/m9.figshare.28228571, CC BY 4.0), gzipped CSV kept out of git and out of the
# deployed site. Override with ISSA_CSV_GZ.
ISSA_PATH = os.environ.get("ISSA_CSV_GZ") or os.path.join(REPO_ROOT, "data/private/spectral/issa/issa.csv.gz")
CIE_DIR = os.path.join(REPO_ROOT, "data/private/spectral/cie")
PHONES_DIR = os.path.join(REPO_ROOT, "data/private/spectral/phones")
C_SRC = os.path.join(REPO_ROOT, "experiments/post_grid21.c")
SO_PATH = "/tmp/post_grid21.so"
OUT_DIR = os.path.join(REPO_ROOT, "experiments/runs/exp06_skin_bayes_floor")


def compile_c() -> ctypes.CDLL:
    cmd = ["gcc", "-O3", "-march=native", "-fopenmp", "-shared", "-fPIC", C_SRC, "-lm", "-o", SO_PATH]
    subprocess.run(cmd, check=True)
    lib = ctypes.CDLL(SO_PATH)

    lib.build_logpred_c.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
        ctypes.c_void_p,
    ]
    lib.build_logpred_c.restype = None

    lib.post_ext.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int,
        ctypes.c_void_p, ctypes.c_float, ctypes.c_float, ctypes.c_int, ctypes.c_float,
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
    ]
    lib.post_ext.restype = None

    lib.ciede2000_d.argtypes = [ctypes.c_double] * 6
    lib.ciede2000_d.restype = ctypes.c_double

    lib.build_de00_matrix.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
    lib.build_de00_matrix.restype = None

    lib.compute_b0_indices.argtypes = [
        ctypes.c_void_p, ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_void_p,
        ctypes.c_void_p, ctypes.c_void_p,
    ]
    lib.compute_b0_indices.restype = None

    lib.eval_exp06_batch.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int, ctypes.c_int, ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_void_p, ctypes.c_void_p,
        ctypes.c_float, ctypes.c_float, ctypes.c_int,
        ctypes.c_int,
        ctypes.c_void_p, ctypes.c_void_p,
    ]
    lib.eval_exp06_batch.restype = None
    return lib


def run_unit_tests(lib: ctypes.CDLL) -> None:
    # 1. Sharma 2005 CIEDE2000 pairs
    sharma = [
        ((50.0, 2.6772, -79.7751), (50.0, 0.0, -82.7485), 2.0425),
        ((50.0, 3.1571, -77.2803), (50.0, 0.0, -82.7485), 2.8615),
        ((50.0, 0.0, 0.0), (50.0, -1.0, 2.0), 2.3669),
        ((60.2574, -34.0099, 36.2677), (60.4626, -34.1751, 39.4387), 1.2644),
        ((50.0, 2.5, 0.0), (73.0, 25.0, -18.0), 27.1492),
    ]
    for (L1, a1, b1), (L2, a2, b2), exp_d in sharma:
        got = lib.ciede2000_d(L1, a1, b1, L2, a2, b2)
        assert abs(got - exp_d) < 1e-4, f"CIEDE2000 mismatch: {got} vs {exp_d}"

    # 2. Brute-force verification of post_ext mode=0, 1, 2 (including fast half_span mode=2)
    rng = random.Random(42)
    L, N = 5, 17
    LX = array.array("f", [rng.uniform(-2.0, 0.0) for _ in range(L * 3 * N)])
    lpl = array.array("f", [math.log(1.0 / L) for _ in range(L)])
    s = 0.01
    R = LN2
    o = array.array("f", [LX[0 * 3 * N + c * N + 3] + 0.13 + rng.gauss(0, s) for c in range(3)])
    gk = 0.13
    tmp = array.array("f", [0.0] * (L * N))
    tmpm = array.array("f", [0.0] * (L * N))
    out = array.array("d", [0.0] * (N + 1))

    # Brute-force mode=2 (full 21-point grid)
    grid21 = [-R + 2.0 * R * j / 20.0 for j in range(21)]
    bf = [0.0] * N
    logs = [[0.0] * N for _ in range(L)]
    mx_all = -1e30
    for l in range(L):
        for n in range(N):
            xs = [LX[(l * 3 + c) * N + n] for c in range(3)]
            vs = []
            for gj in grid21:
                sq = sum((o[c] - xs[c] - gj) ** 2 for c in range(3))
                vs.append(lpl[l] - sq / (2.0 * s * s) - math.log(21.0))
            m_v = max(vs)
            lv = m_v + math.log(sum(math.exp(v - m_v) for v in vs))
            logs[l][n] = lv
            if lv > mx_all:
                mx_all = lv
    for n in range(N):
        bf[n] = sum(math.exp(logs[l][n] - mx_all) for l in range(L) if logs[l][n] > mx_all - 650.0)
    bf_sum = sum(bf)
    bf = [v / bf_sum for v in bf]

    lib.post_ext(
        LX.buffer_info()[0], lpl.buffer_info()[0], L, N,
        o.buffer_info()[0], s, R, 2, 0.0,
        out.buffer_info()[0], tmp.buffer_info()[0], tmpm.buffer_info()[0],
    )
    c_p = [out[n] for n in range(N)]
    c_sum = sum(c_p)
    c_p = [v / c_sum for v in c_p]
    max_err_m2 = max(abs(a - b) for a, b in zip(bf, c_p))
    assert max_err_m2 < 1e-6, f"mode=2 mismatch: {max_err_m2}"

    # Verify mode=1 against brute force
    bf1 = [0.0] * N
    mx1 = -1e30
    logs1 = [[0.0] * N for _ in range(L)]
    for l in range(L):
        for n in range(N):
            xs = [LX[(l * 3 + c) * N + n] for c in range(3)]
            lv = lpl[l] - sum((o[c] - xs[c] - gk) ** 2 for c in range(3)) / (2.0 * s * s)
            logs1[l][n] = lv
            if lv > mx1:
                mx1 = lv
    for n in range(N):
        bf1[n] = sum(math.exp(logs1[l][n] - mx1) for l in range(L) if logs1[l][n] > mx1 - 650.0)
    s1 = sum(bf1)
    bf1 = [v / s1 for v in bf1]
    lib.post_ext(
        LX.buffer_info()[0], lpl.buffer_info()[0], L, N,
        o.buffer_info()[0], s, R, 1, gk,
        out.buffer_info()[0], tmp.buffer_info()[0], tmpm.buffer_info()[0],
    )
    c1 = [out[n] for n in range(N)]
    sc1 = sum(c1)
    c1 = [v / sc1 for v in c1]
    max_err_m1 = max(abs(a - b) for a, b in zip(bf1, c1))
    assert max_err_m1 < 1e-6, f"mode=1 mismatch: {max_err_m1}"

    # 3. Verify batched eval_exp06_batch matches exact float64 brute-force argmin
    N_b, L_b, K_b = 12, 4, 2
    LX_b = array.array("f", [rng.uniform(-2.0, 0.0) for _ in range(K_b * L_b * 3 * N_b)])
    lpl_b = array.array("f", [math.log(1.0 / L_b) for _ in range(L_b)])
    D_b = array.array("f", [0.0] * (N_b * N_b))
    for i in range(N_b):
        for j in range(i + 1, N_b):
            d = rng.uniform(0.5, 15.0)
            D_b[i * N_b + j] = d
            D_b[j * N_b + i] = d
    sid_b = array.array("i", [i // 2 for i in range(N_b)])
    sh_b = array.array("B", [0] * N_b)
    M_b = 6
    obs_sub_b = array.array("i", [i % (N_b // 2) for i in range(M_b)])
    obs_rec_b = array.array("i", [(i % (N_b // 2)) * 2 for i in range(M_b)])
    obs_cam_b = array.array("i", [i % K_b for i in range(M_b)])
    obs_l_b = array.array("i", [i % L_b for i in range(M_b)])
    obs_g_b = array.array("f", [rng.uniform(-R, R) for _ in range(M_b)])
    obs_o_b = array.array("f", [0.0] * (M_b * 3))
    for m_i in range(M_b):
        base = (obs_cam_b[m_i] * L_b + obs_l_b[m_i]) * 3 * N_b
        r_i = obs_rec_b[m_i]
        for c in range(3):
            obs_o_b[3 * m_i + c] = LX_b[base + c * N_b + r_i] + obs_g_b[m_i] + rng.gauss(0.0, s)
    out_j_b = array.array("i", [0] * (M_b * 4 * 2))
    out_fb_b = array.array("B", [0] * (M_b * 4 * 2))
    lib.eval_exp06_batch(
        LX_b.buffer_info()[0], D_b.buffer_info()[0], lpl_b.buffer_info()[0],
        K_b, L_b, N_b, sid_b.buffer_info()[0], sh_b.buffer_info()[0], M_b,
        obs_sub_b.buffer_info()[0], obs_rec_b.buffer_info()[0], obs_cam_b.buffer_info()[0],
        obs_l_b.buffer_info()[0], obs_g_b.buffer_info()[0], obs_o_b.buffer_info()[0],
        s, R, 0, 0, out_j_b.buffer_info()[0], out_fb_b.buffer_info()[0],
    )
    tmp_b = array.array("f", [0.0] * (L_b * N_b))
    tmpm_b = array.array("f", [0.0] * (L_b * N_b))
    out_b = array.array("d", [0.0] * (N_b + 1))
    for m_i in range(M_b):
        cam_i, l_i, si_i = obs_cam_b[m_i], obs_l_b[m_i], obs_sub_b[m_i]
        o_m = array.array("f", obs_o_b[3 * m_i : 3 * m_i + 3])
        LX_k = array.array("f", LX_b[cam_i * L_b * 3 * N_b : (cam_i + 1) * L_b * 3 * N_b])
        lpl_1 = array.array("f", [-1e30] * L_b)
        lpl_1[l_i] = 0.0
        for q in range(4):
            lpl_q = lpl_b if q in (0, 1) else lpl_1
            mode_q = 1 if q in (1, 2) else 0
            gk_q = obs_g_b[m_i] if q in (1, 2) else 0.0
            lib.post_ext(
                LX_k.buffer_info()[0], lpl_q.buffer_info()[0], L_b, N_b,
                o_m.buffer_info()[0], s, R, mode_q, gk_q,
                out_b.buffer_info()[0], tmp_b.buffer_info()[0], tmpm_b.buffer_info()[0],
            )
            for is_loo in (0, 1):
                w = [0.0 if (is_loo and sid_b[r] == si_i) else out_b[r] for r in range(N_b)]
                ws = sum(w)
                idx = (m_i * 4 + q) * 2 + is_loo
                if ws <= 0.0:
                    assert out_fb_b[idx] == 1
                else:
                    assert out_fb_b[idx] == 0
                    wn = [v / ws for v in w]
                    risks = [sum(wn[r] * D_b[r * N_b + j] for r in range(N_b)) for j in range(N_b)]
                    exp_j = min(range(N_b), key=lambda j: risks[j])
                    assert out_j_b[idx] == exp_j, f"batch argmin mismatch: {out_j_b[idx]} vs {exp_j}"

    print(f"[UNIT TESTS PASS] Sharma<1e-4, mode1_err={max_err_m1:.2e}, mode2_err={max_err_m2:.2e}, batch_exact=OK", flush=True)


def load_cie_lights():
    # CIE 1931 2-deg y_bar at 400..700 nm (10 nm)
    ybar = {}
    with open(os.path.join(CIE_DIR, "CIE_xyz_1931_2deg.csv"), "r", encoding="utf-8") as f:
        for row in csv.reader(f):
            if not row:
                continue
            wl = int(round(float(row[0])))
            if wl in WL:
                ybar[wl] = float(row[2])
    y_vec = [ybar[w] for w in WL]

    # Exact CIE 15 5nm tables matching colour.SDS_ILLUMINANTS[n].copy().align(SpectralShape(400,700,10))
    # (critical for FL1..12 & FL3.1..3.15 where 1nm CSV subsampling aliases mercury spikes)
    with open(os.path.join(CIE_DIR, "colour_sds_41.json"), "r", encoding="utf-8") as f:
        sds = json.load(f)

    E, grp, nm = [], [], []
    groups = [
        ("A", ["A"]),
        ("D", ["D50", "D55", "D65", "D75"]),
        ("FL", [f"FL{i}" for i in range(1, 13)] + [f"FL3.{i}" for i in range(1, 16)]),
        ("LED", ["LED-B1", "LED-B2", "LED-B3", "LED-B4", "LED-B5", "LED-BH1", "LED-RGB1", "LED-V1", "LED-V2"]),
    ]
    for g, names in groups:
        for name in names:
            vec = [float(sds[name][str(w)]) for w in WL]
            denom = sum(v * y for v, y in zip(vec, y_vec))
            E.append([v / denom for v in vec])
            grp.append(g)
            nm.append(name)
    assert len(E) == 41, f"Expected 41 lights, got {len(E)}"
    return E, grp, nm


def load_phones():
    files = sorted(glob.glob(os.path.join(PHONES_DIR, "*.txt")))
    assert len(files) == 20, f"Expected 20 phones, got {len(files)}"
    names, cams = [], []
    for p in files:
        names.append(os.path.basename(p)[:-4])
        mat = []
        with open(p, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if s:
                    vals = [float(x) for x in s.split()]
                    assert len(vals) == 3
                    mat.append(vals)
        assert len(mat) == 31, f"Expected 31 bands in {p}, got {len(mat)}"
        cams.append(mat)
    return names, cams


def load_issa():
    if not os.path.isfile(ISSA_PATH):
        sys.exit(f"ISSA data not found at {ISSA_PATH}. Download ISSA v4 from "
                 "https://doi.org/10.6084/m9.figshare.28228571, save it gzipped there, or set ISSA_CSV_GZ.")
    total_rows = 0
    recs = []
    with gzip.open(ISSA_PATH, "rt", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        wl_cols = [str(w) for w in WL]
        for row in reader:
            total_rows += 1
            loc = int(float(row["loc"]))
            if loc not in (2, 6):
                continue
            org = int(float(row["org"]))
            sub = int(float(row["sub"]))
            eth = row["eth"].strip()
            spec = tuple(float(row[c]) / 100.0 for c in wl_cols)
            L_val = float(row["L"])
            a_val = float(row["a"])
            b_val = float(row["b"])
            recs.append((org, sub, eth, spec, L_val, a_val, b_val))

    pairs = sorted({(r[0], r[1]) for r in recs})
    pair_to_sid = {p: idx for idx, p in enumerate(pairs)}
    sid = [pair_to_sid[(r[0], r[1])] for r in recs]

    # Exact duplicate spectrum across >1 distinct subject (matching exp06.py)
    spec_to_sids = defaultdict(set)
    for r, s in zip(recs, sid):
        spec_to_sids[r[3]].add(s)
    shared = [1 if len(spec_to_sids[r[3]]) > 1 else 0 for r in recs]

    S = [r[3] for r in recs]
    Lab = [(r[4], r[5], r[6]) for r in recs]
    eth = [r[2] for r in recs]
    print(
        f"[ISSA] total={total_rows}, cheek+forehead={len(recs)}, subjects={len(pairs)}, "
        f"shared_recs={sum(shared)}",
        flush=True,
    )
    assert total_rows == 15256 and len(recs) == 4603 and len(pairs) == 2102
    return S, sid, shared, Lab, eth, len(pairs)


def build_logpred(lib: ctypes.CDLL, S, E, C, iD65) -> array.array:
    K, L, N, W = len(C), len(E), len(S), len(WL)
    S_arr = array.array("d", [v for row in S for v in row])
    E_arr = array.array("d", [v for row in E for v in row])
    C_arr = array.array("d", [v for cam in C for row in cam for v in row])
    LX = array.array("f", [0.0] * (K * L * 3 * N))
    lib.build_logpred_c(
        S_arr.buffer_info()[0], E_arr.buffer_info()[0], C_arr.buffer_info()[0],
        N, L, K, W, iD65, LX.buffer_info()[0],
    )
    return LX


def subject_bootstrap_ci(vals: list[float], seed: int = SEED, B: int = 2000) -> tuple[float, float]:
    rng = random.Random(seed)
    n = len(vals)
    means = []
    for _ in range(B):
        s = 0.0
        for _ in range(n):
            s += vals[rng.randrange(n)]
        means.append(s / n)
    means.sort()
    # Linear interpolation percentile matching numpy.percentile([2.5, 97.5])
    def pct(p: float) -> float:
        pos = (p / 100.0) * (B - 1)
        lo = int(math.floor(pos))
        hi = int(math.ceil(pos))
        if lo == hi:
            return means[lo]
        return means[lo] + (pos - lo) * (means[hi] - means[lo])
    return pct(2.5), pct(97.5)


def quantile(vals: list[float], q: float) -> float:
    s = sorted(vals)
    pos = q * (len(s) - 1)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    return s[lo] + (pos - lo) * (s[hi] - s[lo])


def ita_band(L_val: float, b_val: float) -> str:
    ita = math.degrees(math.atan2(L_val - 50.0, b_val))
    if ita <= -30.0:
        return "Dark"
    elif ita <= 10.0:
        return "Brown"
    elif ita <= 28.0:
        return "Tan"
    elif ita <= 41.0:
        return "Inter"
    elif ita <= 55.0:
        return "Light"
    else:
        return "VLight"


def main():
    t0 = time.time()
    os.makedirs(OUT_DIR, exist_ok=True)
    lib = compile_c()
    run_unit_tests(lib)

    E, grp, nm = load_cie_lights()
    cam_names, C = load_phones()
    S, sid, shared, Lab, eth, n_sub = load_issa()
    N, K, L = len(S), len(C), len(E)

    # Group-balanced light prior (1/4 each for A, D, FL, LED)
    grp_counts = defaultdict(int)
    for g in grp:
        grp_counts[g] += 1
    w_raw = [1.0 / grp_counts[g] for g in grp]
    w_sum = sum(w_raw)
    w_light = [w / w_sum for w in w_raw]
    lpl_all = array.array("f", [math.log(w) for w in w_light])
    cdf_light = []
    acc_p = 0.0
    for w in w_light:
        acc_p += w
        cdf_light.append(acc_p)

    t1 = time.time()
    LX = build_logpred(lib, S, E, C, nm.index("D65"))
    print(f"[LX built] shape=({K},{L},3,{N}) in {time.time()-t1:.2f}s", flush=True)

    t2 = time.time()
    lab_flat = array.array("d", [v for trip in Lab for v in trip])
    D = array.array("f", [0.0] * (N * N))
    lib.build_de00_matrix(lab_flat.buffer_info()[0], N, D.buffer_info()[0])
    print(f"[D built] {N}x{N} CIEDE2000 in {time.time()-t2:.2f}s", flush=True)

    # Group record indices per subject
    sub_to_recs = [[] for _ in range(n_sub)]
    for idx, s in enumerate(sid):
        sub_to_recs[s].append(idx)

    # Deterministic per-subject observation generation (1 random record per subject x 20 cameras)
    noise = 0.01
    stop = 1.0
    R = stop * LN2
    grid21 = [-R + 2.0 * R * j / 20.0 for j in range(21)]

    sub_rec = array.array("i", [0] * n_sub)
    M = n_sub * K
    obs_sub = array.array("i", [0] * M)
    obs_rec = array.array("i", [0] * M)
    obs_cam = array.array("i", [0] * M)
    obs_light = array.array("i", [0] * M)
    obs_g_cont = array.array("f", [0.0] * M)
    obs_o_cont = array.array("f", [0.0] * (M * 3))
    obs_g_grid = array.array("f", [0.0] * M)
    obs_o_grid = array.array("f", [0.0] * (M * 3))

    def sample_light(rng: random.Random) -> int:
        u = rng.random()
        for idx, cp in enumerate(cdf_light):
            if u <= cp:
                return idx
        return len(cdf_light) - 1

    m = 0
    for si in range(n_sub):
        sub_seed = int.from_bytes(hashlib.sha256(f"{SEED}:{si}".encode()).digest()[:8], "little")
        rng = random.Random(sub_seed)
        rec = rng.choice(sub_to_recs[si])
        sub_rec[si] = rec
        cams_perm = list(range(K))
        rng.shuffle(cams_perm)
        for k in cams_perm:
            l = sample_light(rng)
            gc = rng.uniform(-R, R)
            gg = grid21[rng.randrange(21)]
            e0, e1, e2 = rng.gauss(0.0, noise), rng.gauss(0.0, noise), rng.gauss(0.0, noise)
            base = (k * L + l) * 3 * N
            x0 = LX[base + rec]
            x1 = LX[base + N + rec]
            x2 = LX[base + 2 * N + rec]

            obs_sub[m] = si
            obs_rec[m] = rec
            obs_cam[m] = k
            obs_light[m] = l
            obs_g_cont[m] = gc
            obs_o_cont[3 * m] = x0 + gc + e0
            obs_o_cont[3 * m + 1] = x1 + gc + e1
            obs_o_cont[3 * m + 2] = x2 + gc + e2

            obs_g_grid[m] = gg
            obs_o_grid[3 * m] = x0 + gg + e0
            obs_o_grid[3 * m + 1] = x1 + gg + e1
            obs_o_grid[3 * m + 2] = x2 + gg + e2
            m += 1

    sid_arr = array.array("i", sid)
    shared_arr = array.array("B", shared)

    # Compute B0 indices
    b0_oracle_c = ctypes.c_int32(0)
    b0_loo_arr = array.array("i", [0] * n_sub)
    lib.compute_b0_indices(
        D.buffer_info()[0], N,
        sid_arr.buffer_info()[0], shared_arr.buffer_info()[0],
        n_sub, sub_rec.buffer_info()[0],
        ctypes.byref(b0_oracle_c), b0_loo_arr.buffer_info()[0],
    )
    b0_oracle_j = b0_oracle_c.value

    # B0 stats (identical across all regimes)
    b0_loo_dE = [float(D[sub_rec[si] * N + b0_loo_arr[si]]) for si in range(n_sub)]
    b0_orc_dE = [float(D[sub_rec[si] * N + b0_oracle_j]) for si in range(n_sub)]
    b0_loo_ci = subject_bootstrap_ci(b0_loo_dE)
    b0_orc_ci = subject_bootstrap_ci(b0_orc_dE)

    regimes = [
        ("continuous_both", obs_g_cont, obs_o_cont, 0, "g_true ~ Uniform[-R,+R] continuous; infer = continuous erff (matches user exp06)"),
        ("prereg_grid21_both", obs_g_grid, obs_o_grid, 2, "g_true ~ Uniform(21-pt grid); infer = 21-pt discrete grid (exact prereg §3.1)"),
        ("mismatch_cont_true_grid21_infer", obs_g_cont, obs_o_cont, 2, "g_true ~ Uniform[-R,+R] continuous; infer = 21-pt discrete quadrature"),
    ]

    raw_lines = []
    def log(line: str = ""):
        print(line, flush=True)
        raw_lines.append(line)

    log(f"# EXP06 Step 2: Continuous-g vs Preregistered 21-point g-grid comparison")
    log(f"UTC: {datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}")
    log(f"ISSA: N={N} cheek+forehead records, n_sub={n_sub} subjects, shared_recs={sum(shared)}, K={K} phones, L={L} CIE lights, noise=1%, stop=+-1.0")
    log(f"B0 loo    mean {sum(b0_loo_dE)/n_sub:.3f} [{b0_loo_ci[0]:.3f},{b0_loo_ci[1]:.3f}] med {quantile(b0_loo_dE,0.5):.2f} p90 {quantile(b0_loo_dE,0.9):.2f}")
    log(f"B0 oracle mean {sum(b0_orc_dE)/n_sub:.3f} [{b0_orc_ci[0]:.3f},{b0_orc_ci[1]:.3f}]")
    log("")

    summary = {
        "utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "seed": SEED,
        "N_records": N,
        "n_subjects": n_sub,
        "shared_records": sum(shared),
        "n_phones": K,
        "n_lights": L,
        "noise": noise,
        "stop": stop,
        "B0": {
            "loo_mean": sum(b0_loo_dE) / n_sub,
            "loo_ci95": list(b0_loo_ci),
            "oracle_mean": sum(b0_orc_dE) / n_sub,
            "oracle_ci95": list(b0_orc_ci),
        },
        "regimes": {},
    }

    levels = ["S1", "S2", "S4", "S5"]
    ita_order = ["Dark", "Brown", "Tan", "Inter", "Light", "VLight"]
    sub_ita = [ita_band(Lab[sub_rec[si]][0], Lab[sub_rec[si]][2]) for si in range(n_sub)]

    for rname, obs_g, obs_o, infer_mode, desc in regimes:
        tr = time.time()
        out_j = array.array("i", [0] * (M * 4 * 2))
        out_fb = array.array("B", [0] * (M * 4 * 2))
        lib.eval_exp06_batch(
            LX.buffer_info()[0], D.buffer_info()[0], lpl_all.buffer_info()[0],
            K, L, N,
            sid_arr.buffer_info()[0], shared_arr.buffer_info()[0],
            M,
            obs_sub.buffer_info()[0], obs_rec.buffer_info()[0],
            obs_cam.buffer_info()[0], obs_light.buffer_info()[0],
            obs_g.buffer_info()[0], obs_o.buffer_info()[0],
            noise, R, infer_mode, b0_oracle_j,
            out_j.buffer_info()[0], out_fb.buffer_info()[0],
        )
        elapsed = time.time() - tr
        log(f"## {rname} ({elapsed:.1f}s) -- {desc}")

        reg_out = {"description": desc, "elapsed_sec": round(elapsed, 2), "modes": {}, "ita_loo": {}}
        for is_loo, mname in [(1, "loo"), (0, "oracle")]:
            # Per-subject means across K=20 cameras
            sub_means = {lv: [0.0] * n_sub for lv in levels}
            all_dE = {lv: [] for lv in levels}
            all_dL = {lv: [] for lv in levels}
            all_da = {lv: [] for lv in levels}
            all_db = {lv: [] for lv in levels}
            fb_cnt = {lv: 0 for lv in levels}

            for m_idx in range(M):
                si = obs_sub[m_idx]
                rec = obs_rec[m_idx]
                L0, a0, b0 = Lab[rec]
                row_off = rec * N
                for q, lv in enumerate(levels):
                    idx = (m_idx * 4 + q) * 2 + is_loo
                    j = out_j[idx]
                    fb_cnt[lv] += out_fb[idx]
                    de = float(D[row_off + j])
                    sub_means[lv][si] += de / K
                    all_dE[lv].append(de)
                    Lj, aj, bj = Lab[j]
                    all_dL[lv].append(abs(Lj - L0))
                    all_da[lv].append(abs(aj - a0))
                    all_db[lv].append(abs(bj - b0))

            fb_rates = {lv: round(fb_cnt[lv] / M, 5) for lv in levels if fb_cnt[lv] > 0}
            if is_loo == 1:
                log(f"   fallback_loo: {fb_rates}")

            mode_dict = {"fallback_rate": {lv: fb_cnt[lv] / M for lv in levels}, "levels": {}, "deltas": {}}
            for lv in levels:
                mean_v = sum(sub_means[lv]) / n_sub
                ci = subject_bootstrap_ci(sub_means[lv])
                med_v = quantile(all_dE[lv], 0.5)
                p90_v = quantile(all_dE[lv], 0.9)
                dL_v = sum(all_dL[lv]) / M
                da_v = sum(all_da[lv]) / M
                db_v = sum(all_db[lv]) / M
                log(
                    f"{mname:6s} {lv:4s} mean {mean_v:.3f} [{ci[0]:.3f},{ci[1]:.3f}] "
                    f"med {med_v:.2f} p90 {p90_v:.2f} dL {dL_v:.2f} da {da_v:.2f} db {db_v:.2f}"
                )
                mode_dict["levels"][lv] = {
                    "mean": round(mean_v, 4),
                    "ci95": [round(ci[0], 4), round(ci[1], 4)],
                    "median": round(med_v, 4),
                    "p90": round(p90_v, 4),
                    "dL": round(dL_v, 4),
                    "da": round(da_v, 4),
                    "db": round(db_v, 4),
                }

            for dname, la, lb in [("D_light", "S1", "S5"), ("D_exposure", "S1", "S2"), ("S1-S4", "S1", "S4")]:
                diffs = [sub_means[la][si] - sub_means[lb][si] for si in range(n_sub)]
                dm = sum(diffs) / n_sub
                dci = subject_bootstrap_ci(diffs)
                verdict = ""
                if dname != "S1-S4":
                    verdict = "GO" if (dm >= 1.0 and dci[0] > 0.5) else ("KILL" if dm < 0.5 else "INCONCLUSIVE")
                log(f"   {mname:6s} {dname:10s} {dm:.3f} [{dci[0]:.3f},{dci[1]:.3f}] {verdict}")
                mode_dict["deltas"][dname] = {
                    "mean": round(dm, 4),
                    "ci95": [round(dci[0], 4), round(dci[1], 4)],
                    "verdict": verdict,
                }

            if is_loo == 1:
                log("   ITA_loo: band    n     S1     S5     S2     S4   D_light  D_exp")
                for band in ita_order:
                    sids_b = [si for si in range(n_sub) if sub_ita[si] == band]
                    nb = len(sids_b)
                    m_s1 = sum(sub_means["S1"][si] for si in sids_b) / nb
                    m_s5 = sum(sub_means["S5"][si] for si in sids_b) / nb
                    m_s2 = sum(sub_means["S2"][si] for si in sids_b) / nb
                    m_s4 = sum(sub_means["S4"][si] for si in sids_b) / nb
                    log(
                        f"            {band:6s} {nb:4d}  {m_s1:5.2f}  {m_s5:5.2f}  {m_s2:5.2f}  {m_s4:5.2f}    "
                        f"{m_s1-m_s5:5.2f}  {m_s1-m_s2:5.2f}"
                    )
                    reg_out["ita_loo"][band] = {
                        "n": nb,
                        "S1": round(m_s1, 3),
                        "S5": round(m_s5, 3),
                        "S2": round(m_s2, 3),
                        "S4": round(m_s4, 3),
                        "D_light": round(m_s1 - m_s5, 3),
                        "D_exp": round(m_s1 - m_s2, 3),
                    }

            reg_out["modes"][mname] = mode_dict
        log("")
        summary["regimes"][rname] = reg_out

    with open(os.path.join(OUT_DIR, "grid21_raw.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(raw_lines) + "\n")
    with open(os.path.join(OUT_DIR, "grid21_comparison.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    if os.path.exists(SO_PATH):
        os.remove(SO_PATH)
    print(f"[DONE] total={time.time()-t0:.1f}s -> {OUT_DIR}/grid21_raw.txt", flush=True)


if __name__ == "__main__":
    main()
