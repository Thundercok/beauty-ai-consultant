#!/usr/bin/env python3
"""Step 2 verification: EXP06 continuous-g integral vs prereg 21-point g grid on ISSA v4 + 20 phones.

Uses Python stdlib + compiled C engine (`libexp06_fast_bayes.so`), zero third-party Python dependencies.
"""

from __future__ import annotations

import array
import csv
import ctypes
import json
import math
import random
import time
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent

ISSA_CSV = REPO_ROOT / "data" / "private" / "spectral" / "issa" / "ISSA_17_Jan_2025_Yan_Lu-ISSA_3b5245d9.csv"
CIE_DIR = REPO_ROOT / "data" / "private" / "spectral" / "cie"
PHONES_DIR = REPO_ROOT / "data" / "private" / "spectral" / "pmc8347217"
OUT_DIR = REPO_ROOT / "experiments" / "runs" / "exp06_skin_bayes_floor"
SO_PATH = SCRIPT_DIR / "libexp06_fast_bayes.so"

SEED = 20260601
BOOTSTRAP_RESAMPLES = 2000
CIE_WHITE_D65 = (95.047, 100.0, 108.883)
WL_GRID = [400.0 + 10.0 * i for i in range(31)]  # 400..700 nm step 10 nm

PMC8347217_20_PHONES = (
    "iPhone_6s.txt", "iPhone_SE.txt", "iPhone_8.txt", "iPhone_X.txt",
    "iPhone_11.txt", "iPhone_12_Pro_MAX.txt", "P10_lite.txt", "nova_lite_2.txt",
    "Galaxy_S7_edge.txt", "Galaxy_S9.txt", "Galaxy_Note10.txt", "Galaxy_S20.txt",
    "AQUOS_sense3_lite.txt", "AQUOS_R5G.txt", "Mi_Mix_2s.txt", "Redmi_Note_9S.txt",
    "Xperia_1_II.txt", "Xperia_5_II.txt", "arrows_NX9.txt", "Pixcel_4.txt",
)

CIE_FL_NAMES = (
    "FL1", "FL2", "FL3", "FL4", "FL5", "FL6", "FL7", "FL8", "FL9", "FL10", "FL11", "FL12",
    "FL3.1", "FL3.2", "FL3.3", "FL3.4", "FL3.5", "FL3.6", "FL3.7", "FL3.8",
    "FL3.9", "FL3.10", "FL3.11", "FL3.12", "FL3.13", "FL3.14", "FL3.15",
)
CIE_LED_NAMES = (
    "LED-B1", "LED-B2", "LED-B3", "LED-B4", "LED-B5", "LED-BH1", "LED-RGB1", "LED-V1", "LED-V2",
)


def trapz_uniform(vals: list[float], dx: float = 10.0) -> float:
    if len(vals) < 2:
        return 0.0
    return dx * (0.5 * vals[0] + sum(vals[1:-1]) + 0.5 * vals[-1])


def xyz_to_lab_one(X: float, Y: float, Z: float) -> tuple[float, float, float]:
    eps = 216.0 / 24389.0
    kappa = 24389.0 / 27.0

    def f(t: float) -> float:
        return t ** (1.0 / 3.0) if t > eps else (kappa * t + 16.0) / 116.0

    fx = f(X / CIE_WHITE_D65[0])
    fy = f(Y / CIE_WHITE_D65[1])
    fz = f(Z / CIE_WHITE_D65[2])
    return (116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))


def read_numeric_csv(path: Path) -> list[list[float]]:
    rows: list[list[float]] = []
    with open(path, encoding="utf-8-sig") as f:
        for row in csv.reader(f):
            if not row:
                continue
            try:
                nums = [float(x.strip()) for x in row if x.strip() != ""]
                if len(nums) >= 2:
                    rows.append(nums)
            except ValueError:
                continue
    return rows


def interp_strict(rows: list[list[float]], col: int, targets: list[float]) -> list[float]:
    xs = [r[0] for r in rows]
    ys = [r[col] for r in rows]
    if targets[0] < xs[0] - 1e-9 or targets[-1] > xs[-1] + 1e-9:
        raise ValueError(f"Out of bounds: [{targets[0]}, {targets[-1]}] vs [{xs[0]}, {xs[-1]}]")
    out: list[float] = []
    j = 0
    n = len(xs)
    for t in targets:
        while j + 1 < n and xs[j + 1] < t:
            j += 1
        if abs(xs[j] - t) < 1e-9:
            out.append(ys[j])
        elif j + 1 < n and abs(xs[j + 1] - t) < 1e-9:
            out.append(ys[j + 1])
        else:
            frac = (t - xs[j]) / (xs[j + 1] - xs[j])
            out.append(ys[j] + frac * (ys[j + 1] - ys[j]))
    return out


def load_cie(cie_dir: Path) -> tuple[list[tuple[float, float, float]], list[str], list[str], list[list[float]], list[float]]:
    cmf_rows = read_numeric_csv(cie_dir / "CIE_xyz_1931_2deg.csv")
    xb = interp_strict(cmf_rows, 1, WL_GRID)
    yb = interp_strict(cmf_rows, 2, WL_GRID)
    zb = interp_strict(cmf_rows, 3, WL_GRID)
    cmf = list(zip(xb, yb, zb))

    names: list[str] = []
    fams: list[str] = []
    spds: list[list[float]] = []

    def add_light(name: str, fam: str, raw: list[float]) -> None:
        yw = trapz_uniform([raw[i] * yb[i] for i in range(len(WL_GRID))])
        names.append(name)
        fams.append(fam)
        spds.append([v / yw for v in raw])

    add_light("CIE_A", "A", interp_strict(read_numeric_csv(cie_dir / "CIE_std_illum_A_1nm.csv"), 1, WL_GRID))
    for dname, fname in (
        ("D50", "CIE_std_illum_D50.csv"),
        ("D55", "CIE_illum_D55.csv"),
        ("D65", "CIE_std_illum_D65.csv"),
        ("D75", "CIE_illum_D75.csv"),
    ):
        add_light(dname, "D", interp_strict(read_numeric_csv(cie_dir / fname), 1, WL_GRID))
    fl_rows = read_numeric_csv(cie_dir / "CIE_illum_FLs_1nm.csv")
    for idx, flname in enumerate(CIE_FL_NAMES, start=1):
        add_light(flname, "FL", interp_strict(fl_rows, idx, WL_GRID))
    led_rows = read_numeric_csv(cie_dir / "CIE_illum_LEDs_1nm.csv")
    for idx, ledname in enumerate(CIE_LED_NAMES, start=1):
        add_light(ledname, "LED", interp_strict(led_rows, idx, WL_GRID))

    d65_idx = names.index("D65")
    return cmf, names, fams, spds, spds[d65_idx]


def load_20_phones(phones_dir: Path) -> list[tuple[str, list[tuple[float, float, float]]]]:
    cams = []
    for fname in PMC8347217_20_PHONES:
        vals: list[tuple[float, float, float]] = []
        with open(phones_dir / fname, encoding="utf-8") as f:
            for line in f:
                parts = line.strip().split()
                if len(parts) == 3:
                    vals.append((float(parts[0]), float(parts[1]), float(parts[2])))
        assert len(vals) == 31, f"Expected 31 rows in {fname}, got {len(vals)}"
        mx = max(max(r, g, b) for r, g, b in vals)
        vals = [(r / mx, g / mx, b / mx) for r, g, b in vals]
        cams.append((fname.replace(".txt", ""), vals))
    return cams


def load_issa_cheek_forehead(issa_csv: Path) -> tuple[list[list[float]], list[str], list[int]]:
    with open(issa_csv, encoding="utf-8-sig") as f:
        all_rows = list(csv.reader(f))
    wl_row = all_rows[1]
    wl_map = {float(v.strip()): idx for idx, v in enumerate(wl_row) if v.strip().isdigit()}
    cols = [wl_map[w] for w in WL_GRID]

    specs: list[list[float]] = []
    subj_keys: list[str] = []
    for ri, row in enumerate(all_rows):
        if ri < 2 or len(row) <= max(cols):
            continue
        try:
            int(row[0].strip())
        except ValueError:
            continue
        if row[6].strip() not in ("2", "6") or row[8].strip() != "SCI":
            continue
        vals = [float(row[c].strip()) for c in cols]
        if max(vals) > 1.5:
            vals = [v / 100.0 for v in vals]
        if any((not math.isfinite(v)) or v < 0.0 or v > 1.05 for v in vals):
            continue
        specs.append(vals)
        subj_keys.append(f"{row[1].strip()}::{row[2].strip()}")

    uniq = {k: i for i, k in enumerate(sorted(set(subj_keys)))}
    subj_ids = [uniq[k] for k in subj_keys]
    return specs, subj_keys, subj_ids


def load_lib() -> ctypes.CDLL:
    lib = ctypes.CDLL(str(SO_PATH))
    dbl_p = ctypes.POINTER(ctypes.c_double)
    int_p = ctypes.POINTER(ctypes.c_int)
    lib.ciede2000_scalar.argtypes = [ctypes.c_double] * 6
    lib.ciede2000_scalar.restype = ctypes.c_double
    lib.loglik_continuous_g.argtypes = [dbl_p, dbl_p, ctypes.c_double, ctypes.c_double]
    lib.loglik_continuous_g.restype = ctypes.c_double
    lib.eval_exp06_camera_both.argtypes = [
        ctypes.c_int, ctypes.c_int,
        dbl_p, dbl_p, dbl_p, int_p,
        dbl_p, int_p, dbl_p,
        ctypes.c_double, ctypes.c_double,
        dbl_p, ctypes.c_int,
        ctypes.c_int, ctypes.c_int,
        dbl_p, dbl_p,
    ]
    lib.eval_exp06_camera_both.restype = None
    return lib


def run_unit_tests(lib: ctypes.CDLL) -> None:
    sharma_pairs = [
        ((50.0, 2.6772, -79.7751), (50.0, 0.0, -82.7485), 2.0425),
        ((50.0, 3.1571, -77.2803), (50.0, 0.0, -82.7485), 2.8615),
        ((50.0, 2.8361, -74.0200), (50.0, 0.0, -82.7485), 3.4412),
        ((50.0, -1.3802, -84.2814), (50.0, 0.0, -82.7485), 1.0000),
        ((50.0, 0.0, 0.0), (50.0, -1.0, 2.0), 2.3669),
        ((60.2574, -34.0099, 36.2677), (60.4626, -34.1751, 39.4387), 1.2644),
        ((63.0109, -31.0961, -5.8663), (62.8187, -29.7946, -4.0864), 1.2630),
        ((2.0776, 0.0795, -1.1350), (0.9033, -0.0636, -0.5514), 0.9082),
    ]
    for a, b, ref in sharma_pairs:
        got = lib.ciede2000_scalar(*a, *b)
        assert abs(got - ref) < 1e-4, f"CIEDE2000 mismatch: {got} vs {ref}"

    # Verify exact continuous-g erfc vs 20,000-pt Riemann integral
    y = (ctypes.c_double * 3)(0.31, 0.22, 0.14)
    u = (ctypes.c_double * 3)(0.28, 0.19, 0.12)
    sigma = 0.01
    h = 1.0
    got_ll = lib.loglik_continuous_g(y, u, sigma, h)
    n_pts = 20000
    dx = 2.0 * h / n_pts
    a_val = math.sqrt((u[0]**2 + u[1]**2 + u[2]**2) / 3.0)
    lvs = []
    for k in range(n_pts + 1):
        e = -h + k * dx
        g = 2.0 ** e
        s_eff = sigma * g * a_val
        d2 = (y[0] - g*u[0])**2 + (y[1] - g*u[1])**2 + (y[2] - g*u[2])**2
        lvs.append(-3.0 * math.log(s_eff) - 0.5 * d2 / (s_eff * s_eff))
    m = max(lvs)
    trap = dx * (0.5 * math.exp(lvs[0] - m) + sum(math.exp(v - m) for v in lvs[1:-1]) + 0.5 * math.exp(lvs[-1] - m))
    ref_ll = math.log(math.log(2.0)) + m + math.log(trap)
    assert abs(got_ll - ref_ll) < 1e-6, f"Continuous-g mismatch: {got_ll} vs {ref_ll}"
    print("[PASS] Unit tests: Sharma 2005 CIEDE2000 (<1e-4) & continuous-g erfc (<1e-6)", flush=True)


def classify_decision(diff: float, ci_low: float) -> str:
    if diff >= 1.0 and ci_low > 0.5:
        return "GO"
    if diff < 0.5:
        return "KILL"
    return "INCONCLUSIVE"


def subject_bootstrap_ci(vals: list[float], subj_ids: list[int], n_subj: int) -> dict[str, Any]:
    sums = [0.0] * n_subj
    cnts = [0] * n_subj
    for v, s in zip(vals, subj_ids):
        sums[s] += v
        cnts[s] += 1
    rng = random.Random(SEED)
    boots = []
    for _ in range(BOOTSTRAP_RESAMPLES):
        ts = 0.0
        tc = 0
        for _ in range(n_subj):
            idx = rng.randrange(n_subj)
            ts += sums[idx]
            tc += cnts[idx]
        boots.append(ts / tc)
    boots.sort()
    svals = sorted(vals)
    n = len(svals)
    return {
        "mean": sum(vals) / n,
        "median": svals[n // 2],
        "p90": svals[int(0.9 * (n - 1))],
        "ci95_low": boots[int(0.025 * (BOOTSTRAP_RESAMPLES - 1))],
        "ci95_high": boots[int(0.975 * (BOOTSTRAP_RESAMPLES - 1))],
        "n_records": n,
        "n_subjects": n_subj,
    }


def main() -> None:
    lib = load_lib()
    run_unit_tests(lib)

    cmf, light_names, light_fams, light_spds, d65_spd = load_cie(CIE_DIR)
    cams = load_20_phones(PHONES_DIR)
    specs, subj_keys, subj_ids = load_issa_cheek_forehead(ISSA_CSV)
    n_skin = len(specs)
    n_subj = len(set(subj_ids))
    n_light = len(light_names)
    n_cam = len(cams)

    # Ground truth Lab*(R) under D65 + CIE 1931 2deg on 400-700nm
    lab_flat = array.array("d")
    for sp in specs:
        X = 100.0 * trapz_uniform([sp[w] * d65_spd[w] * cmf[w][0] for w in range(31)])
        Y = 100.0 * trapz_uniform([sp[w] * d65_spd[w] * cmf[w][1] for w in range(31)])
        Z = 100.0 * trapz_uniform([sp[w] * d65_spd[w] * cmf[w][2] for w in range(31)])
        L, a, b = xyz_to_lab_one(X, Y, Z)
        lab_flat.extend((L, a, b))

    # Family-uniform illuminant prior
    uniq_fams = sorted(set(light_fams))
    fam_cnt = {f: light_fams.count(f) for f in uniq_fams}
    illum_prior = [1.0 / (len(uniq_fams) * fam_cnt[f]) for f in light_fams]
    cdf_light = []
    acc = 0.0
    for p in illum_prior:
        acc += p
        cdf_light.append(acc)
    cdf_light[-1] = 1.0

    log_prior_light = array.array("d", [math.log(p) for p in illum_prior])
    subj_arr = array.array("i", subj_ids)
    g_grid = array.array("d", [2.0 ** (-1.0 + 2.0 * k / 20.0) for k in range(21)])

    # Precompute base_rgb per camera
    print(f"Loaded ISSA cheek+forehead: {n_skin} records, {n_subj} subjects, {n_cam} phones, {n_light} CIE lights.", flush=True)
    t_pre = time.time()
    base_rgb_by_cam: list[array.array] = []
    for cname, sens in cams:
        buf = array.array("d", [0.0] * (n_light * n_skin * 3))
        for li in range(n_light):
            spd = light_spds[li]
            sR = [spd[w] * sens[w][0] for w in range(31)]
            sG = [spd[w] * sens[w][1] for w in range(31)]
            sB = [spd[w] * sens[w][2] for w in range(31)]
            # Trapezoidal weights (dx=10, endpoints half)
            sR[0] *= 5.0; sR[-1] *= 5.0
            sG[0] *= 5.0; sG[-1] *= 5.0
            sB[0] *= 5.0; sB[-1] *= 5.0
            for w in range(1, 30):
                sR[w] *= 10.0; sG[w] *= 10.0; sB[w] *= 10.0
            base_off = li * n_skin * 3
            for r in range(n_skin):
                sp = specs[r]
                buf[base_off + 3*r + 0] = sum(sp[w] * sR[w] for w in range(31))
                buf[base_off + 3*r + 1] = sum(sp[w] * sG[w] for w in range(31))
                buf[base_off + 3*r + 2] = sum(sp[w] * sB[w] for w in range(31))
        base_rgb_by_cam.append(buf)
    print(f"Precomputed base RGB table in {time.time() - t_pre:.2f}s", flush=True)

    dbl_p = ctypes.POINTER(ctypes.c_double)
    int_p = ctypes.POINTER(ctypes.c_int)
    lab_ptr = ctypes.cast(lab_flat.buffer_info()[0], dbl_p)
    lpl_ptr = ctypes.cast(log_prior_light.buffer_info()[0], dbl_p)
    subj_ptr = ctypes.cast(subj_arr.buffer_info()[0], int_p)
    ggrid_ptr = ctypes.cast(g_grid.buffer_info()[0], dbl_p)

    regimes = [
        ("continuous_both", "continuous", 0),
        ("prereg_grid21_both", "grid21", 1),
        ("mismatch_cont_true_grid21_infer", "continuous", 1),
    ]
    levels = (1, 5, 2, 4)
    level_names = {1: "S1", 5: "S5", 2: "S2", 4: "S4"}
    sigma = 0.01
    half_stops = 1.0

    out_json: dict[str, Any] = {
        "n_records": n_skin,
        "n_subjects": n_subj,
        "n_phones": n_cam,
        "n_lights": n_light,
        "sigma": sigma,
        "half_stops": half_stops,
        "regimes": {},
    }

    for label, true_g_mode, g_mode_flag in regimes:
        t0 = time.time()
        # Accumulate per-record mean across 20 cameras
        rec_de_lso = {lv: [0.0] * n_skin for lv in levels}
        rec_de_orc = {lv: [0.0] * n_skin for lv in levels}
        sum_comp_lso = {lv: [0.0, 0.0, 0.0] for lv in levels}

        for ci in range(n_cam):
            rng = random.Random(SEED + ci * 10007)
            true_lights = array.array("i", [0] * n_skin)
            true_g = array.array("d", [0.0] * n_skin)
            y_obs = array.array("d", [0.0] * (n_skin * 3))
            buf = base_rgb_by_cam[ci]

            for r in range(n_skin):
                u_draw = rng.random()
                li = 0
                while li + 1 < n_light and cdf_light[li] < u_draw:
                    li += 1
                true_lights[r] = li
                if true_g_mode == "continuous":
                    g_val = 2.0 ** rng.uniform(-half_stops, half_stops)
                else:
                    g_val = g_grid[rng.randrange(21)]
                true_g[r] = g_val
                off = (li * n_skin + r) * 3
                m0 = buf[off + 0] * g_val
                m1 = buf[off + 1] * g_val
                m2 = buf[off + 2] * g_val
                s_eff = sigma * math.sqrt((m0*m0 + m1*m1 + m2*m2) / 3.0)
                y_obs[3*r + 0] = m0 + rng.gauss(0.0, s_eff)
                y_obs[3*r + 1] = m1 + rng.gauss(0.0, s_eff)
                y_obs[3*r + 2] = m2 + rng.gauss(0.0, s_eff)

            base_ptr = ctypes.cast(buf.buffer_info()[0], dbl_p)
            y_ptr = ctypes.cast(y_obs.buffer_info()[0], dbl_p)
            tl_ptr = ctypes.cast(true_lights.buffer_info()[0], int_p)
            tg_ptr = ctypes.cast(true_g.buffer_info()[0], dbl_p)

            for lv in levels:
                out_lso = array.array("d", [0.0] * (n_skin * 4))
                out_orc = array.array("d", [0.0] * (n_skin * 4))
                lib.eval_exp06_camera_both(
                    n_light, n_skin,
                    base_ptr, lpl_ptr, lab_ptr, subj_ptr,
                    y_ptr, tl_ptr, tg_ptr,
                    sigma, half_stops,
                    ggrid_ptr, 21,
                    g_mode_flag, lv,
                    ctypes.cast(out_lso.buffer_info()[0], dbl_p),
                    ctypes.cast(out_orc.buffer_info()[0], dbl_p),
                )
                rl = rec_de_lso[lv]
                ro = rec_de_orc[lv]
                sc = sum_comp_lso[lv]
                for r in range(n_skin):
                    rl[r] += out_lso[4*r + 0]
                    ro[r] += out_orc[4*r + 0]
                    sc[0] += out_lso[4*r + 1]
                    sc[1] += out_lso[4*r + 2]
                    sc[2] += out_lso[4*r + 3]
            if ci == 0:
                print(f"  [{label}] cam 1/{n_cam} done in {time.time() - t0:.2f}s", flush=True)

        elapsed = time.time() - t0
        inv_cam = 1.0 / n_cam
        res: dict[str, Any] = {
            "label": label,
            "true_g_mode": true_g_mode,
            "infer_g_mode": "continuous" if g_mode_flag == 0 else "grid21",
            "elapsed_sec": round(elapsed, 2),
            "levels_lso": {},
            "levels_oracle": {},
        }
        rec_means_lso: dict[str, list[float]] = {}
        for lv in levels:
            name = level_names[lv]
            vals_lso = [v * inv_cam for v in rec_de_lso[lv]]
            vals_orc = [v * inv_cam for v in rec_de_orc[lv]]
            rec_means_lso[name] = vals_lso
            st = subject_bootstrap_ci(vals_lso, subj_ids, n_subj)
            denom = n_cam * n_skin
            st["mean_abs_dL"] = sum_comp_lso[lv][0] / denom
            st["mean_abs_da"] = sum_comp_lso[lv][1] / denom
            st["mean_abs_db"] = sum_comp_lso[lv][2] / denom
            res["levels_lso"][name] = st
            res["levels_oracle"][name] = {"mean": sum(vals_orc) / n_skin}

        dl_vals = [a - b for a, b in zip(rec_means_lso["S1"], rec_means_lso["S5"])]
        de_vals = [a - b for a, b in zip(rec_means_lso["S1"], rec_means_lso["S2"])]
        dl = subject_bootstrap_ci(dl_vals, subj_ids, n_subj)
        dl["decision"] = classify_decision(dl["mean"], dl["ci95_low"])
        de = subject_bootstrap_ci(de_vals, subj_ids, n_subj)
        de["decision"] = classify_decision(de["mean"], de["ci95_low"])
        res["D_light"] = dl
        res["D_exposure"] = de
        out_json["regimes"][label] = res

        print(f"\n=== {label} ({res['elapsed_sec']}s) ===", flush=True)
        for name in ("S1", "S5", "S2", "S4"):
            st = res["levels_lso"][name]
            orc = res["levels_oracle"][name]["mean"]
            print(
                f"  {name}: LSO={st['mean']:.3f} [{st['ci95_low']:.3f}, {st['ci95_high']:.3f}] "
                f"(oracle={orc:.3f}) | |dL|={st['mean_abs_dL']:.2f}, |da|={st['mean_abs_da']:.2f}, |db|={st['mean_abs_db']:.2f}",
                flush=True,
            )
        print(f"  D_light    = {dl['mean']:.3f} [{dl['ci95_low']:.3f}, {dl['ci95_high']:.3f}] -> {dl['decision']}", flush=True)
        print(f"  D_exposure = {de['mean']:.3f} [{de['ci95_low']:.3f}, {de['ci95_high']:.3f}] -> {de['decision']}", flush=True)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / "grid21_vs_continuous.json"
    out_path.write_text(json.dumps(out_json, indent=2), encoding="utf-8")
    print(f"\nSaved: {out_path}", flush=True)


if __name__ == "__main__":
    main()
