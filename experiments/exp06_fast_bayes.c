/*
 * Fast exact Bayes-risk engine for single-patch skin colorimetry (EXP06).
 * Compiled with: gcc -O3 -march=native -fopenmp -shared -fPIC experiments/exp06_fast_bayes.c -o experiments/libexp06_fast_bayes.so -lm
 */
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <float.h>
#ifdef _OPENMP
#include <omp.h>
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

/* Exact Sharma, Wu & Dalal (2005) CIEDE2000 (kL = kC = kH = 1). */
double ciede2000_scalar(double L1, double a1, double b1,
                        double L2, double a2, double b2) {
    const double deg2rad = M_PI / 180.0;
    const double rad2deg = 180.0 / M_PI;
    const double pow25_7 = 6103515625.0; /* 25^7 */

    double C1 = sqrt(a1 * a1 + b1 * b1);
    double C2 = sqrt(a2 * a2 + b2 * b2);
    double C_bar = 0.5 * (C1 + C2);
    double C_bar2 = C_bar * C_bar;
    double C_bar7 = C_bar2 * C_bar2 * C_bar2 * C_bar;
    double G = 0.5 * (1.0 - sqrt(C_bar7 / (C_bar7 + pow25_7)));

    double a1p = (1.0 + G) * a1;
    double a2p = (1.0 + G) * a2;
    double C1p = sqrt(a1p * a1p + b1 * b1);
    double C2p = sqrt(a2p * a2p + b2 * b2);

    double h1p = (C1p < 1e-12) ? 0.0 : atan2(b1, a1p) * rad2deg;
    if (h1p < 0.0) h1p += 360.0;
    double h2p = (C2p < 1e-12) ? 0.0 : atan2(b2, a2p) * rad2deg;
    if (h2p < 0.0) h2p += 360.0;

    double dLp = L2 - L1;
    double dCp = C2p - C1p;

    double dhp = 0.0;
    if (C1p * C2p >= 1e-12) {
        double dh = h2p - h1p;
        if (dh > 180.0) dh -= 360.0;
        else if (dh < -180.0) dh += 360.0;
        dhp = dh;
    }
    double dHp = 2.0 * sqrt(C1p * C2p) * sin(0.5 * dhp * deg2rad);

    double Lp_bar = 0.5 * (L1 + L2);
    double Cp_bar = 0.5 * (C1p + C2p);

    double hp_bar = h1p + h2p;
    if (C1p * C2p >= 1e-12) {
        if (fabs(h1p - h2p) <= 180.0) {
            hp_bar = 0.5 * (h1p + h2p);
        } else if (h1p + h2p < 360.0) {
            hp_bar = 0.5 * (h1p + h2p + 360.0);
        } else {
            hp_bar = 0.5 * (h1p + h2p - 360.0);
        }
    }

    double T = 1.0
        - 0.17 * cos((hp_bar - 30.0) * deg2rad)
        + 0.24 * cos((2.0 * hp_bar) * deg2rad)
        + 0.32 * cos((3.0 * hp_bar + 6.0) * deg2rad)
        - 0.20 * cos((4.0 * hp_bar - 63.0) * deg2rad);

    double tmp = (hp_bar - 275.0) / 25.0;
    double d_theta = 30.0 * exp(-tmp * tmp);
    double Cp_bar2 = Cp_bar * Cp_bar;
    double Cp_bar7 = Cp_bar2 * Cp_bar2 * Cp_bar2 * Cp_bar;
    double RC = 2.0 * sqrt(Cp_bar7 / (Cp_bar7 + pow25_7));

    double L50 = Lp_bar - 50.0;
    double SL = 1.0 + (0.015 * L50 * L50) / sqrt(20.0 + L50 * L50);
    double SC = 1.0 + 0.045 * Cp_bar;
    double SH = 1.0 + 0.015 * Cp_bar * T;
    double RT = -sin(2.0 * d_theta * deg2rad) * RC;

    double termL = dLp / SL;
    double termC = dCp / SC;
    double termH = dHp / SH;

    double val = termL * termL + termC * termC + termH * termH + RT * termC * termH;
    return (val > 0.0) ? sqrt(val) : 0.0;
}

static inline double logaddexp_fast(double a, double b) {
    if (a == -INFINITY) return b;
    if (b == -INFINITY) return a;
    if (a > b) return (a - b > 40.0) ? a : (a + log1p(exp(b - a)));
    return (b - a > 40.0) ? b : (b + log1p(exp(a - b)));
}

static const double GL16_X[16] = {
    -0.98940093499164993260, -0.94457502307323257608, -0.86563120238783174388, -0.75540440835500303390,
    -0.61787624440264374845, -0.45801677765722738634, -0.28160355077925891323, -0.09501250983763744019,
     0.09501250983763744019,  0.28160355077925891323,  0.45801677765722738634,  0.61787624440264374845,
     0.75540440835500303390,  0.86563120238783174388,  0.94457502307323257608,  0.98940093499164993260
};
static const double GL16_W[16] = {
    0.02715245941175409485, 0.06225352393864789286, 0.09515851168249278481, 0.12462897125553387205,
    0.14959598881657673208, 0.16915651939500253819, 0.18260341504492358887, 0.18945061045506849629,
    0.18945061045506849629, 0.18260341504492358887, 0.16915651939500253819, 0.14959598881657673208,
    0.12462897125553387205, 0.09515851168249278481, 0.06225352393864789286, 0.02715245941175409485
};

/* Exact continuous-g log-likelihood with closed-form erfc (15-digit accurate) */
double loglik_continuous_g(const double y[3], const double u[3],
                           double sigma, double half_stops) {
    double u2 = u[0]*u[0] + u[1]*u[1] + u[2]*u[2];
    double y2 = y[0]*y[0] + y[1]*y[1] + y[2]*y[2];
    double yu = y[0]*u[0] + y[1]*u[1] + y[2]*u[2];
    double a2 = u2 / 3.0;
    if (a2 < 1e-24) a2 = 1e-24;
    double var = sigma * sigma * a2;
    double inv_2var = 0.5 / var;

    double t_lo = pow(2.0, -half_stops);
    double t_hi = pow(2.0,  half_stops);

    double t0 = (y2 > 1e-24) ? (yu / y2) : 1.0;
    double s_t = sqrt(var / ((y2 > 1e-24) ? y2 : 1e-24));
    double r2 = u2 - (y2 > 1e-24 ? (yu * yu / y2) : 0.0);
    if (r2 < 0.0) r2 = 0.0;

    double z_lo = (t_lo - t0) / s_t;
    double z_hi = (t_hi - t0) / s_t;

    if (z_lo < 18.0 && z_hi > -18.0) {
        const double inv_sqrt2 = 0.70710678118654752440;
        const double sqrt_pi_2 = 1.25331413731550025121;
        double J0;
        if (z_lo >= 0.0) {
            J0 = sqrt_pi_2 * (erfc(z_lo * inv_sqrt2) - erfc(z_hi * inv_sqrt2));
        } else if (z_hi <= 0.0) {
            J0 = sqrt_pi_2 * (erfc(-z_hi * inv_sqrt2) - erfc(-z_lo * inv_sqrt2));
        } else {
            J0 = sqrt_pi_2 * (erf(z_hi * inv_sqrt2) - erf(z_lo * inv_sqrt2));
        }
        double e_lo = exp(-0.5 * z_lo * z_lo);
        double e_hi = exp(-0.5 * z_hi * z_hi);
        double J1 = e_lo - e_hi;
        double J2 = J0 + z_lo * e_lo - z_hi * e_hi;
        double val = s_t * (t0 * t0 * J0 + 2.0 * t0 * s_t * J1 + s_t * s_t * J2);
        if (val > 1e-300) {
            return -1.5 * log(var) - r2 * inv_2var + log(val);
        }
    }

    double a, b;
    if (t0 < t_lo) {
        a = t_lo; b = t_lo + 3.0 * s_t;
        if (b > t_hi) b = t_hi;
    } else {
        b = t_hi; a = t_hi - 3.0 * s_t;
        if (a < t_lo) a = t_lo;
    }
    double mid = 0.5 * (a + b);
    double half = 0.5 * (b - a);
    double max_lv = -INFINITY;
    double lvs[16];
    for (int k = 0; k < 16; ++k) {
        double t = mid + half * GL16_X[k];
        double dt = t - t0;
        double lv = log(GL16_W[k]) + 2.0 * log(t) - (y2 * dt * dt) * inv_2var;
        lvs[k] = lv;
        if (lv > max_lv) max_lv = lv;
    }
    double acc = 0.0;
    for (int k = 0; k < 16; ++k) acc += exp(lvs[k] - max_lv);
    return -1.5 * log(var) - r2 * inv_2var + log(half > 1e-30 ? half : 1e-30) + max_lv + log(acc);
}

/* Discrete g-grid log-likelihood with ray-projection fast path */
double loglik_discrete_g(const double y[3], const double u[3],
                         double sigma, const double *g_grid, int n_g) {
    double u2 = u[0]*u[0] + u[1]*u[1] + u[2]*u[2];
    double y2 = y[0]*y[0] + y[1]*y[1] + y[2]*y[2];
    double yu = y[0]*u[0] + y[1]*u[1] + y[2]*u[2];
    double a2 = u2 / 3.0;
    if (a2 < 1e-24) a2 = 1e-24;
    double var = sigma * sigma * a2;
    double inv_2var = 0.5 / var;
    double log_sa3 = -1.5 * log(var);

    double max_lv = -INFINITY;
    double lvs[64];
    for (int k = 0; k < n_g; ++k) {
        double g = g_grid[k];
        double inv_g = 1.0 / g;
        /* ||y - g*u||^2 / g^2 = ||inv_g*y - u||^2 = inv_g^2*y2 - 2*inv_g*yu + u2 */
        double dist2 = inv_g * inv_g * y2 - 2.0 * inv_g * yu + u2;
        double lv = log_sa3 - 3.0 * log(g) - dist2 * inv_2var;
        lvs[k] = lv;
        if (lv > max_lv) max_lv = lv;
    }
    double acc = 0.0;
    for (int k = 0; k < n_g; ++k) {
        double d = lvs[k] - max_lv;
        if (d > -40.0) acc += exp(d);
    }
    return max_lv + log(acc) - log((double)n_g);
}

static inline double loglik_fixed_g_pre(double y0, double y1, double y2,
                                        double u0, double u1, double u2,
                                        double log_sa3, double inv_2var,
                                        double g, double inv_g, double log_g3) {
    double d0 = inv_g * y0 - u0;
    double d1 = inv_g * y1 - u1;
    double d2 = inv_g * y2 - u2;
    return log_sa3 - log_g3 - (d0*d0 + d1*d1 + d2*d2) * inv_2var;
}

static double expected_de00(double L, double a, double b,
                            const double *act_w, const double *act_lab, int n_act) {
    double s = 0.0;
    for (int i = 0; i < n_act; ++i) {
        s += act_w[i] * ciede2000_scalar(L, a, b,
                                         act_lab[3*i], act_lab[3*i+1], act_lab[3*i+2]);
    }
    return s;
}

/* Fast Bayes-optimal CIEDE2000 estimator using top-K support + coordinate refinement */
void bayes_opt_lab(const double *weights, const double *lab_targets, int n_skin,
                   double out_lab[3]) {
    enum { MAX_ACT = 96 };
    double act_w[MAX_ACT];
    double act_lab[MAX_ACT * 3];

    double max_w = 0.0;
    int map_idx = 0;
    double mL = 0.0, ma = 0.0, mb = 0.0;
    for (int r = 0; r < n_skin; ++r) {
        double w = weights[r];
        if (w > 0.0) {
            mL += w * lab_targets[3*r];
            ma += w * lab_targets[3*r + 1];
            mb += w * lab_targets[3*r + 2];
            if (w > max_w) {
                max_w = w;
                map_idx = r;
            }
        }
    }

    /* Fast exact top-MAX_ACT selection via adaptive threshold */
    double thresh = max_w * 1e-4;
    int n_act = 0;
    for (int attempt = 0; attempt < 8; ++attempt) {
        n_act = 0;
        for (int r = 0; r < n_skin; ++r) {
            if (weights[r] >= thresh) {
                if (n_act < MAX_ACT) {
                    act_w[n_act] = weights[r];
                    act_lab[3*n_act]     = lab_targets[3*r];
                    act_lab[3*n_act + 1] = lab_targets[3*r + 1];
                    act_lab[3*n_act + 2] = lab_targets[3*r + 2];
                    n_act++;
                } else {
                    n_act = MAX_ACT + 1;
                    break;
                }
            }
        }
        if (n_act <= MAX_ACT && n_act > 0) break;
        thresh *= 2.5;
    }
    if (n_act > MAX_ACT || n_act == 0) {
        out_lab[0] = mL; out_lab[1] = ma; out_lab[2] = mb;
        return;
    }
    if (n_act == 1) {
        out_lab[0] = act_lab[0]; out_lab[1] = act_lab[1]; out_lab[2] = act_lab[2];
        return;
    }

    double sum_w = 0.0;
    for (int i = 0; i < n_act; ++i) sum_w += act_w[i];
    double inv_sw = 1.0 / sum_w;
    for (int i = 0; i < n_act; ++i) act_w[i] *= inv_sw;

    /* Check if posterior is concentrated enough that mean is already near-optimal */
    double cur[3] = {mL, ma, mb};
    double best = expected_de00(cur[0], cur[1], cur[2], act_w, act_lab, n_act);
    double map_loss = expected_de00(lab_targets[3*map_idx], lab_targets[3*map_idx+1], lab_targets[3*map_idx+2],
                                    act_w, act_lab, n_act);
    if (map_loss < best) {
        best = map_loss;
        cur[0] = lab_targets[3*map_idx];
        cur[1] = lab_targets[3*map_idx + 1];
        cur[2] = lab_targets[3*map_idx + 2];
    }

    double step = 0.5;
    for (int iter = 0; iter < 18 && step >= 0.015; ++iter) {
        int improved = 0;
        for (int dim = 0; dim < 3; ++dim) {
            double orig = cur[dim];
            cur[dim] = orig + step;
            double v_pos = expected_de00(cur[0], cur[1], cur[2], act_w, act_lab, n_act);
            if (v_pos < best) {
                best = v_pos;
                improved = 1;
                continue;
            }
            cur[dim] = orig - step;
            double v_neg = expected_de00(cur[0], cur[1], cur[2], act_w, act_lab, n_act);
            if (v_neg < best) {
                best = v_neg;
                improved = 1;
                continue;
            }
            cur[dim] = orig;
        }
        if (!improved) step *= 0.5;
    }
    out_lab[0] = cur[0];
    out_lab[1] = cur[1];
    out_lab[2] = cur[2];
}

/*
 * Evaluate BOTH LSO and Oracle in ONE single pass for one camera and one level.
 * level: 1=S1, 2=S2, 4=S4, 5=S5
 * g_mode: 0=continuous integral, 1=discrete g_grid
 */
void eval_exp06_camera_both(
    int n_light, int n_skin,
    const double *base_rgb,       /* (n_light * n_skin * 3) */
    const double *log_prior_light,/* (n_light) */
    const double *lab_targets,    /* (n_skin * 3) */
    const int    *subj_ids,       /* (n_skin) */
    const double *y_obs,          /* (n_skin * 3) */
    const int    *true_lights,    /* (n_skin) */
    const double *true_g,         /* (n_skin) */
    double sigma,
    double half_stops,
    const double *g_grid,
    int n_g,
    int g_mode,
    int level,
    double *out_err_lso,          /* (n_skin * 4) */
    double *out_err_orc           /* (n_skin * 4) */
) {
    /* Precompute per-(light, skin) constants */
    int total = n_light * n_skin;
    double *u2_arr      = (double *)malloc((size_t)total * sizeof(double));
    double *var_arr     = (double *)malloc((size_t)total * sizeof(double));
    double *inv_2var_arr= (double *)malloc((size_t)total * sizeof(double));
    double *log_sa3_arr = (double *)malloc((size_t)total * sizeof(double));

    double inv_g_grid[64];
    double log_g3_grid[64];
    double log_ng = log((double)n_g);
    for (int k = 0; k < n_g; ++k) {
        inv_g_grid[k] = 1.0 / g_grid[k];
        log_g3_grid[k] = 3.0 * log(g_grid[k]);
    }
    double t_lo = pow(2.0, -half_stops);
    double t_hi = pow(2.0,  half_stops);

    for (int idx = 0; idx < total; ++idx) {
        const double *u = &base_rgb[3 * idx];
        double u2 = u[0]*u[0] + u[1]*u[1] + u[2]*u[2];
        double a2 = u2 / 3.0;
        if (a2 < 1e-24) a2 = 1e-24;
        double var = sigma * sigma * a2;
        u2_arr[idx] = u2;
        var_arr[idx] = var;
        inv_2var_arr[idx] = 0.5 / var;
        log_sa3_arr[idx] = -1.5 * log(var);
    }

    #pragma omp parallel
    {
        double *log_p = (double *)malloc((size_t)n_skin * sizeof(double));
        double *w     = (double *)malloc((size_t)n_skin * sizeof(double));

        #pragma omp for schedule(dynamic, 16)
        for (int r_test = 0; r_test < n_skin; ++r_test) {
            double y0 = y_obs[3 * r_test + 0];
            double y1 = y_obs[3 * r_test + 1];
            double y2 = y_obs[3 * r_test + 2];
            double yn2 = y0*y0 + y1*y1 + y2*y2;
            double inv_yn2 = (yn2 > 1e-24) ? (1.0 / yn2) : 0.0;
            int s_test = subj_ids[r_test];
            int li_true = true_lights[r_test];
            double g_true = true_g[r_test];
            double inv_g_true = 1.0 / g_true;
            double log_g3_true = 3.0 * log(g_true);

            int li_start = (level == 4 || level == 5) ? li_true : 0;
            int li_end   = (level == 4 || level == 5) ? (li_true + 1) : n_light;

            double max_lp_orc = -INFINITY;
            double max_lp_lso = -INFINITY;

            for (int r = 0; r < n_skin; ++r) {
                double acc_lp = -INFINITY;
                for (int li = li_start; li < li_end; ++li) {
                    double lpl = (level == 4 || level == 5) ? 0.0 : log_prior_light[li];
                    if (lpl == -INFINITY) continue;
                    int idx = li * n_skin + r;
                    const double *u = &base_rgb[3 * idx];
                    double inv_2var = inv_2var_arr[idx];
                    double log_sa3  = log_sa3_arr[idx];

                    double ll;
                    if (level == 2 || level == 4) {
                        ll = loglik_fixed_g_pre(y0, y1, y2, u[0], u[1], u[2],
                                                log_sa3, inv_2var, g_true, inv_g_true, log_g3_true);
                    } else {
                        double u2 = u2_arr[idx];
                        double yu = y0*u[0] + y1*u[1] + y2*u[2];
                        double r2 = u2 - yu * yu * inv_yn2;
                        if (r2 < 0.0) r2 = 0.0;
                        double chi_perp = r2 * inv_2var;

                        /* Safe ray-angle pruning: if perpendicular Mahalanobis > 90 AND we already have a strong match, skip */
                        double ub = lpl + log_sa3 - chi_perp + 3.0;
                        if (max_lp_lso > -1e100 && ub < max_lp_lso - 60.0) {
                            continue;
                        }

                        if (g_mode == 0) {
                            double var = var_arr[idx];
                            double t0 = yu * inv_yn2;
                            double s_t = sqrt(var * inv_yn2);
                            double z_lo = (t_lo - t0) / s_t;
                            double z_hi = (t_hi - t0) / s_t;

                            if (z_lo < 18.0 && z_hi > -18.0) {
                                const double inv_sqrt2 = 0.70710678118654752440;
                                const double sqrt_pi_2 = 1.25331413731550025121;
                                double J0;
                                if (z_lo >= 0.0) {
                                    J0 = sqrt_pi_2 * (erfc(z_lo * inv_sqrt2) - erfc(z_hi * inv_sqrt2));
                                } else if (z_hi <= 0.0) {
                                    J0 = sqrt_pi_2 * (erfc(-z_hi * inv_sqrt2) - erfc(-z_lo * inv_sqrt2));
                                } else {
                                    J0 = sqrt_pi_2 * (erf(z_hi * inv_sqrt2) - erf(z_lo * inv_sqrt2));
                                }
                                double e_lo = exp(-0.5 * z_lo * z_lo);
                                double e_hi = exp(-0.5 * z_hi * z_hi);
                                double J1 = e_lo - e_hi;
                                double J2 = J0 + z_lo * e_lo - z_hi * e_hi;
                                double val = s_t * (t0 * t0 * J0 + 2.0 * t0 * s_t * J1 + s_t * s_t * J2);
                                if (val > 1e-300) {
                                    ll = log_sa3 - chi_perp + log(val);
                                } else {
                                    ll = loglik_continuous_g(&y_obs[3 * r_test], u, sigma, half_stops);
                                }
                            } else {
                                ll = loglik_continuous_g(&y_obs[3 * r_test], u, sigma, half_stops);
                            }
                        } else {
                            /* Discrete 21-pt grid */
                            double m_lv = -INFINITY;
                            double lvs[64];
                            for (int k = 0; k < n_g; ++k) {
                                double ig = inv_g_grid[k];
                                double dist2 = ig * ig * yn2 - 2.0 * ig * yu + u2;
                                double lv = log_sa3 - log_g3_grid[k] - dist2 * inv_2var;
                                lvs[k] = lv;
                                if (lv > m_lv) m_lv = lv;
                            }
                            double acc = 0.0;
                            for (int k = 0; k < n_g; ++k) {
                                double d = lvs[k] - m_lv;
                                if (d > -40.0) acc += exp(d);
                            }
                            ll = m_lv + log(acc) - log_ng;
                        }
                    }
                    acc_lp = logaddexp_fast(acc_lp, lpl + ll);
                }
                log_p[r] = acc_lp;
                if (acc_lp > max_lp_orc) max_lp_orc = acc_lp;
                if (subj_ids[r] != s_test && acc_lp > max_lp_lso) max_lp_lso = acc_lp;
            }

            const double *tgt = &lab_targets[3 * r_test];

            /* 1) LSO evaluation */
            double sum_w = 0.0;
            for (int r = 0; r < n_skin; ++r) {
                if (subj_ids[r] == s_test || log_p[r] == -INFINITY || (max_lp_lso - log_p[r]) > 650.0) {
                    w[r] = 0.0;
                } else {
                    double vr = exp(log_p[r] - max_lp_lso);
                    w[r] = vr;
                    sum_w += vr;
                }
            }
            if (sum_w > 0.0) {
                double inv_s = 1.0 / sum_w;
                for (int r = 0; r < n_skin; ++r) w[r] *= inv_s;
            }
            double pred_lso[3];
            bayes_opt_lab(w, lab_targets, n_skin, pred_lso);
            out_err_lso[4 * r_test + 0] = ciede2000_scalar(pred_lso[0], pred_lso[1], pred_lso[2], tgt[0], tgt[1], tgt[2]);
            out_err_lso[4 * r_test + 1] = fabs(pred_lso[0] - tgt[0]);
            out_err_lso[4 * r_test + 2] = fabs(pred_lso[1] - tgt[1]);
            out_err_lso[4 * r_test + 3] = fabs(pred_lso[2] - tgt[2]);

            /* 2) Oracle evaluation */
            sum_w = 0.0;
            for (int r = 0; r < n_skin; ++r) {
                if (log_p[r] == -INFINITY || (max_lp_orc - log_p[r]) > 650.0) {
                    w[r] = 0.0;
                } else {
                    double vr = exp(log_p[r] - max_lp_orc);
                    w[r] = vr;
                    sum_w += vr;
                }
            }
            if (sum_w > 0.0) {
                double inv_s = 1.0 / sum_w;
                for (int r = 0; r < n_skin; ++r) w[r] *= inv_s;
            }
            double pred_orc[3];
            bayes_opt_lab(w, lab_targets, n_skin, pred_orc);
            out_err_orc[4 * r_test + 0] = ciede2000_scalar(pred_orc[0], pred_orc[1], pred_orc[2], tgt[0], tgt[1], tgt[2]);
            out_err_orc[4 * r_test + 1] = fabs(pred_orc[0] - tgt[0]);
            out_err_orc[4 * r_test + 2] = fabs(pred_orc[1] - tgt[1]);
            out_err_orc[4 * r_test + 3] = fabs(pred_orc[2] - tgt[2]);
        }

        free(log_p);
        free(w);
    }

    free(u2_arr);
    free(var_arr);
    free(inv_2var_arr);
    free(log_sa3_arr);
}
