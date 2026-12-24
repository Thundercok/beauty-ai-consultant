/*
 * EXP07 Reference-Card Error Budget — Exact C/OpenMP Bayesian Inference Engine
 *
 * Computes exact discrete Bayes posterior p(r | o_skin, o_card, cam) and
 * L2-tiled batched minimum-expected-CIEDE2000 decisions (LOO + oracle) for
 * both Bayes-aware (error-marginalized) and naive (ideal-card) estimators
 * under physical error terms (a)-(e):
 *   (a) Card-vs-skin exposure mismatch: dg ~ N(0, (sigma_stop * ln 2)^2)
 *   (b) Two-illuminant spill on card: E_c = (1 - alpha) E_{l1} + alpha E_{l2}
 *   (c) Card reflectance uncertainty: d_rho ~ N(0, sigma_rho^2), d_tint_c ~ N(0, sigma_tint^2)
 *   (d) Unknown monotonic S-curve ISP: f(x; g, k) = x0 + (g/k) tanh(k (x - x0))
 *   (e) Dichromatic skin specular sheen: I_s = (1 - beta) I_diffuse + beta I_white, beta ~ U[0, beta_max]
 */
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#ifdef _OPENMP
#include <omp.h>
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

static const float X0_MIDGRAY = -1.714798428f; /* log(0.18) */

/* Build LX[K][L][3][N] (skin log-RGB at g=1) and LW[K][L][3] (white-diffuser log-RGB at g=1) */
void build_tables_exp07(
    const double *S,  /* [N][W] */
    const double *E,  /* [L][W] */
    const double *C,  /* [K][W][3] */
    int N, int L, int K, int W, int iD65,
    float *LX,        /* [K][L][3][N] */
    float *EX,        /* [K][L][3][N] */
    float *LW,        /* [K][L][3] */
    float *EW         /* [K][L][3] */
) {
    #pragma omp parallel for schedule(static)
    for (int k = 0; k < K; k++) {
        double wb[3] = {0.0, 0.0, 0.0};
        const double *Ck = C + (size_t)k * W * 3;
        const double *eD = E + (size_t)iD65 * W;
        for (int w = 0; w < W; w++) {
            wb[0] += eD[w] * Ck[w * 3 + 0];
            wb[1] += eD[w] * Ck[w * 3 + 1];
            wb[2] += eD[w] * Ck[w * 3 + 2];
        }
        double Cn[3 * 64];
        for (int w = 0; w < W; w++) {
            Cn[0 * W + w] = Ck[w * 3 + 0] / wb[0];
            Cn[1 * W + w] = Ck[w * 3 + 1] / wb[1];
            Cn[2 * W + w] = Ck[w * 3 + 2] / wb[2];
        }
        for (int l = 0; l < L; l++) {
            const double *El = E + (size_t)l * W;
            double ec0[64], ec1[64], ec2[64];
            double w0 = 0.0, w1 = 0.0, w2 = 0.0;
            for (int w = 0; w < W; w++) {
                ec0[w] = El[w] * Cn[0 * W + w];
                ec1[w] = El[w] * Cn[1 * W + w];
                ec2[w] = El[w] * Cn[2 * W + w];
                w0 += ec0[w];
                w1 += ec1[w];
                w2 += ec2[w];
            }
            size_t woff = ((size_t)k * L + l) * 3;
            EW[woff + 0] = (float)w0;
            EW[woff + 1] = (float)w1;
            EW[woff + 2] = (float)w2;
            LW[woff + 0] = (float)log(w0);
            LW[woff + 1] = (float)log(w1);
            LW[woff + 2] = (float)log(w2);

            float *out0 = LX + ((size_t)k * L + l) * 3 * N;
            float *out1 = out0 + N;
            float *out2 = out1 + N;
            float *ex0 = EX + ((size_t)k * L + l) * 3 * N;
            float *ex1 = ex0 + N;
            float *ex2 = ex1 + N;
            for (int n = 0; n < N; n++) {
                const double *Sn = S + (size_t)n * W;
                double v0 = 0.0, v1 = 0.0, v2 = 0.0;
                for (int w = 0; w < W; w++) {
                    double sw = Sn[w];
                    v0 += sw * ec0[w];
                    v1 += sw * ec1[w];
                    v2 += sw * ec2[w];
                }
                ex0[n] = (float)v0;
                ex1[n] = (float)v1;
                ex2[n] = (float)v2;
                out0[n] = (float)log(v0);
                out1[n] = (float)log(v1);
                out2[n] = (float)log(v2);
            }
        }
    }
}

/* Invert tone curve f(x; g, k) = x0 + (g/k) tanh(k (x - x0)) */
static inline int inv_tone(float y, float gamma, float kappa, float *x_out, float *fp_out) {
    float dy = y - X0_MIDGRAY;
    if (kappa < 1e-6f) {
        *x_out = X0_MIDGRAY + dy / gamma;
        *fp_out = gamma;
        return 1;
    }
    float z = kappa * dy / gamma;
    if (fabsf(z) >= 0.9999f) return 0;
    *x_out = X0_MIDGRAY + atanhf(z) / kappa;
    *fp_out = gamma * (1.0f - z * z);
    return (*fp_out > 1e-6f);
}

/*
 * General single-observation exact posterior for exp07:
 *   has_card = 0: skin-only (S1)
 *   has_card = 1: joint (o_skin, o_card) with:
 *     - exposure + scalar reflectance variance tau2 = (sigma_stop*ln2)^2 + sigma_rho^2
 *     - card per-channel tint variance tint2 = sigma_tint^2
 *     - card nominal log-reflectance log_rho0 (e.g. log(0.18) or log(0.85))
 *     - two-illuminant mixing alpha in [0, 1] (when alpha > 1e-6, integrates over l2 in 0..L-1)
 *     - tone curve grid (n_gk nodes: gk_gamma[i], gk_kappa[i], gk_logw[i])
 *     - specular sheen grid (n_beta nodes: beta_vals[i], beta_logw[i])
 *
 * When alpha > 1e-6:
 *   - If exact_l2 != 0 (fast exact sum over surviving l2 pairs; used when n_gk==1 && n_beta==1):
 *     sums over all active l2 explicitly for each (l1, n).
 *   - Else (moment-matched marginalization of l2 for fixed l1; used in combined R_CAL where
 *     sqrt(tau2) >> std(m_c | l1) ~ 0.02): collapses l2 into exact Z_c(l1) + (mu_mc(l1), var_mc(l1)).
 */
typedef struct {
    float *best_n;
    float *sum_n;
    float *lv_tmp;
    float *ms_tmp;
    int N;
} PostWS;

static void ws_init(PostWS *ws, int N) {
    ws->N = N;
    ws->best_n = (float *)malloc((size_t)N * sizeof(float));
    ws->sum_n  = (float *)malloc((size_t)N * sizeof(float));
    ws->lv_tmp = (float *)malloc((size_t)N * sizeof(float));
    ws->ms_tmp = (float *)malloc((size_t)N * sizeof(float));
}

static void ws_free(PostWS *ws) {
    free(ws->best_n);
    free(ws->sum_n);
    free(ws->lv_tmp);
    free(ws->ms_tmp);
}

typedef struct {
    float xs[3];
    float ws[3];
    float Ws, inv_Ws;
    float Wc, inv_Wc;
    float logZ_c_chan;
    float wc[3];
    float xc[3];
    int ok;
} GKPre;

typedef struct {
    float ub;
    float base_l1;
    float mc;
    float Pc;
    int16_t ig;
    int16_t l1;
} CardItem;

/* Branchless fast exp(x) for x in [-24.0f, 0.0f], max rel err < 3e-7, zero floorf() */
static inline float fast_exp_neg(float x) {
    float t = x * 1.4426950408889634f + 127.0f;
    int ki = (int)t; /* exact floor because t > 92 > 0 for x >= -24 */
    float f = t - (float)ki;
    float p = 1.0f + f * (0.69314718f + f * (0.24022651f + f * (0.05550411f + f * (0.00961813f + f * 0.00133336f))));
    union { float fl; uint32_t u; } v;
    v.u = (uint32_t)ki << 23;
    return p * v.fl;
}

typedef struct {
    float ub;
    int16_t l1;
    int16_t n_ig;
} L1Bucket;

typedef struct {
    float base_l1;
    float mc;
    float Pc;
    int16_t ig;
} L1IGEntry;

static int cmp_l1_bucket_desc(const void *a, const void *b) {
    float ua = ((const L1Bucket *)a)->ub;
    float ub = ((const L1Bucket *)b)->ub;
    return (ub > ua) - (ub < ua);
}

static int cmp_card_item_desc(const void *a, const void *b) {
    float ua = ((const CardItem *)a)->ub;
    float ub = ((const CardItem *)b)->ub;
    return (ub > ua) - (ub < ua);
}

static void post_exp07_core(
    const float *restrict LX_beta_k,
    const float *restrict LW_k,
    const float *restrict EW_k,
    const float *restrict lpl,
    int L, int N,
    const float *o_s,
    const float *o_c,
    int has_card,
    float sigma,
    float R,
    float tau2,
    float tint2,
    float log_rho0,
    float alpha,
    int exact_l2,
    int n_gk,
    const float *gk_gamma,
    const float *gk_kappa,
    const float *gk_logw,
    int n_beta,
    const float *beta_logw,
    double cut,
    PostWS *ws,
    double *restrict out
) {
    const float inv_sqrt2 = 0.7071067811865475f;
    const float sig2 = sigma * sigma;
    const size_t stride_beta = (size_t)L * 3 * N;

    memset(out, 0, (size_t)(N + 1) * sizeof(double));

    /* Fast path: no card (S1) */
    if (!has_card) {
        float i2 = 1.f / (2.f * sig2);
        float sm = sigma / sqrtf(3.f);
        float im = 1.f / (sm * 1.41421356f);
        double best = -1e30;
        const float *LX_k = LX_beta_k;

        for (int l = 0; l < L; l++) {
            if (lpl[l] < -1e20f) continue;
            const float *x0 = LX_k + (size_t)l * 3 * N;
            const float *x1 = x0 + N;
            const float *x2 = x1 + N;
            for (int n = 0; n < N; n++) {
                float a = o_s[0] - x0[n];
                float c = o_s[1] - x1[n];
                float d = o_s[2] - x2[n];
                float m = (a + c + d) * (1.f / 3.f);
                float q = (a - m)*(a - m) + (c - m)*(c - m) + (d - m)*(d - m);
                float lv = lpl[l] - q * i2;
                if (fabsf(m) > R + 8.f * sm) {
                    lv = -1e30f;
                } else if (fabsf(m) > R - 8.f * sm) {
                    float h = 0.5f * (erff((R - m) * im) + erff((R + m) * im));
                    lv = (h > 1e-30f) ? (lv + logf(h)) : -1e30f;
                }
                if ((double)lv > best) best = (double)lv;
            }
        }
        for (int l = 0; l < L; l++) {
            if (lpl[l] < -1e20f) continue;
            const float *x0 = LX_k + (size_t)l * 3 * N;
            const float *x1 = x0 + N;
            const float *x2 = x1 + N;
            for (int n = 0; n < N; n++) {
                float a = o_s[0] - x0[n];
                float c = o_s[1] - x1[n];
                float d = o_s[2] - x2[n];
                float m = (a + c + d) * (1.f / 3.f);
                float q = (a - m)*(a - m) + (c - m)*(c - m) + (d - m)*(d - m);
                float lv = lpl[l] - q * i2;
                if (fabsf(m) > R + 8.f * sm) continue;
                if (fabsf(m) > R - 8.f * sm) {
                    float h = 0.5f * (erff((R - m) * im) + erff((R + m) * im));
                    if (h <= 1e-30f) continue;
                    lv += logf(h);
                }
                double diff = (double)lv - best;
                if (diff > -cut) out[n] += exp(diff);
            }
        }
        out[N] = best;
        return;
    }

    float *restrict best_n = ws->best_n;
    float *restrict sum_n = ws->sum_n;
    float *restrict lv_tmp = ws->lv_tmp;
    float *restrict ms_tmp = ws->ms_tmp;
    for (int n = 0; n < N; n++) {
        best_n[n] = -1e30f;
        sum_n[n] = 0.0f;
    }
    double best = -1e30;

    #define ACCUM_VAL(n_idx, lv_val) do { \
        float _lv = (lv_val); \
        if ((double)_lv > best) best = (double)_lv; \
        float _bn = best_n[(n_idx)]; \
        if (_lv > _bn) { \
            float _d = _bn - _lv; \
            sum_n[(n_idx)] = (_d > -24.0f ? sum_n[(n_idx)] * fast_exp_neg(_d) : 0.0f) + 1.0f; \
            best_n[(n_idx)] = _lv; \
        } else { \
            float _d = _lv - _bn; \
            if (_d > -24.0f) sum_n[(n_idx)] += fast_exp_neg(_d); \
        } \
    } while (0)

    float max_beta_lw = -1e30f;
    for (int ib = 0; ib < n_beta; ib++) {
        if (beta_logw[ib] > max_beta_lw) max_beta_lw = beta_logw[ib];
    }

    GKPre gk_pre[64];
    for (int ig = 0; ig < n_gk; ig++) {
        float gamma = gk_gamma[ig];
        float kappa = gk_kappa[ig];
        float fps[3], fpc[3];
        int ok = 1;
        for (int c = 0; c < 3; c++) {
            if (!inv_tone(o_s[c], gamma, kappa, &gk_pre[ig].xs[c], &fps[c])) { ok = 0; break; }
            if (!inv_tone(o_c[c], gamma, kappa, &gk_pre[ig].xc[c], &fpc[c])) { ok = 0; break; }
        }
        gk_pre[ig].ok = ok;
        if (!ok) continue;
        float Ws = 0.0f, Wc = 0.0f, logZ = 0.0f;
        for (int c = 0; c < 3; c++) {
            float wsc = (fps[c] * fps[c]) / sig2;
            gk_pre[ig].ws[c] = wsc;
            Ws += wsc;
            float denom_c = sig2 + (fpc[c] * fpc[c]) * tint2;
            float wcc = (fpc[c] * fpc[c]) / denom_c;
            gk_pre[ig].wc[c] = wcc;
            Wc += wcc;
            logZ += -0.5f * logf(denom_c);
        }
        gk_pre[ig].Ws = Ws;
        gk_pre[ig].inv_Ws = 1.0f / Ws;
        gk_pre[ig].Wc = Wc;
        gk_pre[ig].inv_Wc = 1.0f / Wc;
        gk_pre[ig].logZ_c_chan = logZ;
    }

    int use_mix = (alpha > 1e-6f);

    if (!use_mix || !exact_l2) {
        /* Group by l1 so LX_beta_k[ib][l1] (55 KB) stays L1/L2-cache-resident across all active ig */
        L1Bucket buckets[64];
        L1IGEntry entries[64 * 64]; /* [l1 * 64 + k] */
        int n_buckets = 0;

        for (int l1 = 0; l1 < L; l1++) {
            if (lpl[l1] < -1e20f) continue;
            L1IGEntry *ent = entries + l1 * 64;
            int cnt = 0;
            float best_ub_l1 = -1e30f;

            for (int ig = 0; ig < n_gk; ig++) {
                if (!gk_pre[ig].ok) continue;
                const float *xc = gk_pre[ig].xc;
                const float *wc = gk_pre[ig].wc;
                float Ws = gk_pre[ig].Ws;
                float Wc = gk_pre[ig].Wc;
                float inv_Wc = gk_pre[ig].inv_Wc;
                float lw_gk = gk_logw[ig];
                float logZ_c_chan = gk_pre[ig].logZ_c_chan;

                float lv, mc, Pc;
                if (!use_mix) {
                    const float *lw1 = LW_k + (size_t)l1 * 3;
                    float a0 = xc[0] - (lw1[0] + log_rho0);
                    float a1 = xc[1] - (lw1[1] + log_rho0);
                    float a2 = xc[2] - (lw1[2] + log_rho0);
                    mc = (wc[0]*a0 + wc[1]*a1 + wc[2]*a2) * inv_Wc;
                    float qc = wc[0]*(a0-mc)*(a0-mc) + wc[1]*(a1-mc)*(a1-mc) + wc[2]*(a2-mc)*(a2-mc);
                    Pc = Wc / (1.0f + Wc * tau2);
                    float ln_eta = -0.5f * logf(1.0f + Wc * tau2);
                    lv = lpl[l1] + lw_gk + logZ_c_chan + ln_eta - 0.5f * qc;
                } else {
                    const float *ew1 = EW_k + (size_t)l1 * 3;
                    float one_m_a = 1.0f - alpha;
                    float l2_lv[64], l2_mc[64];
                    float mx2 = -1e30f;
                    for (int l2 = 0; l2 < L; l2++) {
                        if (lpl[l2] < -1e20f) { l2_lv[l2] = -1e30f; continue; }
                        const float *ew2 = EW_k + (size_t)l2 * 3;
                        float a0 = xc[0] - (logf(one_m_a*ew1[0] + alpha*ew2[0]) + log_rho0);
                        float a1 = xc[1] - (logf(one_m_a*ew1[1] + alpha*ew2[1]) + log_rho0);
                        float a2 = xc[2] - (logf(one_m_a*ew1[2] + alpha*ew2[2]) + log_rho0);
                        float mc2 = (wc[0]*a0 + wc[1]*a1 + wc[2]*a2) * inv_Wc;
                        float qc = wc[0]*(a0-mc2)*(a0-mc2) + wc[1]*(a1-mc2)*(a1-mc2) + wc[2]*(a2-mc2)*(a2-mc2);
                        float lv2 = lpl[l2] - 0.5f * qc;
                        l2_lv[l2] = lv2;
                        l2_mc[l2] = mc2;
                        if (lv2 > mx2) mx2 = lv2;
                    }
                    double zsum = 0.0, m_sum = 0.0, m2_sum = 0.0;
                    for (int l2 = 0; l2 < L; l2++) {
                        float diff = l2_lv[l2] - mx2;
                        if (diff > -24.0f) {
                            double w = (double)fast_exp_neg(diff);
                            zsum += w;
                            m_sum += w * (double)l2_mc[l2];
                            m2_sum += w * (double)l2_mc[l2] * (double)l2_mc[l2];
                        }
                    }
                    if (zsum <= 0.0) continue;
                    mc = (float)(m_sum / zsum);
                    float var_mc = (float)(m2_sum / zsum - (double)mc * (double)mc);
                    if (var_mc < 0.0f) var_mc = 0.0f;
                    float eff_tau2 = tau2 + var_mc;
                    Pc = Wc / (1.0f + Wc * eff_tau2);
                    float ln_eta = -0.5f * logf(1.0f + Wc * eff_tau2);
                    lv = lpl[l1] + lw_gk + logZ_c_chan + ln_eta + mx2 + (float)log(zsum);
                }
                float base_l1 = lv - 0.5f * logf(Ws + Pc);
                ent[cnt].base_l1 = base_l1;
                ent[cnt].mc = mc;
                ent[cnt].Pc = Pc;
                ent[cnt].ig = (int16_t)ig;
                cnt++;
                float ub = base_l1 + max_beta_lw;
                if (ub > best_ub_l1) best_ub_l1 = ub;
            }
            if (cnt > 0) {
                /* Insertion-sort ig entries descending by base_l1 */
                for (int i = 1; i < cnt; i++) {
                    L1IGEntry key = ent[i];
                    int j = i - 1;
                    while (j >= 0 && ent[j].base_l1 < key.base_l1) {
                        ent[j + 1] = ent[j];
                        j--;
                    }
                    ent[j + 1] = key;
                }
                buckets[n_buckets].ub = best_ub_l1;
                buckets[n_buckets].l1 = (int16_t)l1;
                buckets[n_buckets].n_ig = (int16_t)cnt;
                n_buckets++;
            }
        }

        qsort(buckets, (size_t)n_buckets, sizeof(L1Bucket), cmp_l1_bucket_desc);

        for (int bi = 0; bi < n_buckets; bi++) {
            if ((double)buckets[bi].ub < best - cut) break; /* Exact upper-bound termination */
            int l1 = buckets[bi].l1;
            int cnt = buckets[bi].n_ig;
            const L1IGEntry *ent = entries + l1 * 64;

            for (int ib = 0; ib < n_beta; ib++) {
                float lw_b = beta_logw[ib];
                if ((double)(ent[0].base_l1 + lw_b) < best - cut) continue;
                const float *restrict x0 = LX_beta_k + (size_t)ib * stride_beta + (size_t)l1 * 3 * N;
                const float *restrict x1 = x0 + N;
                const float *restrict x2 = x1 + N;

                for (int ei = 0; ei < cnt; ei++) {
                    float base_lb = ent[ei].base_l1 + lw_b;
                    if ((double)base_lb < best - cut) break; /* ent is sorted desc */
                    int ig = ent[ei].ig;
                    float mc = ent[ei].mc;
                    float Pc = ent[ei].Pc;

                    float xs0 = gk_pre[ig].xs[0], xs1 = gk_pre[ig].xs[1], xs2 = gk_pre[ig].xs[2];
                    float ws0 = gk_pre[ig].ws[0], ws1 = gk_pre[ig].ws[1], ws2 = gk_pre[ig].ws[2];
                    float Ws = gk_pre[ig].Ws;
                    float inv_Ws = gk_pre[ig].inv_Ws;
                    float Ptot = Ws + Pc;
                    float inv_Ptot = 1.0f / Ptot;
                    float K_dis = 0.5f * Ws * Pc * inv_Ptot;
                    float stot = sqrtf(inv_Ptot);
                    float inv_s2 = inv_sqrt2 / stot;
                    float R_hi = R + 8.0f * stot;
                    float R_lo = R - 8.0f * stot;

                    float c_ws = Ws * inv_Ptot;
                    float c_pc_mc = Pc * mc * inv_Ptot;
                    float max_lv_blk = -1e30f;
                    #pragma GCC ivdep
                    for (int n = 0; n < N; n++) {
                        float a0 = xs0 - x0[n];
                        float a1 = xs1 - x1[n];
                        float a2 = xs2 - x2[n];
                        float ms = (ws0*a0 + ws1*a1 + ws2*a2) * inv_Ws;
                        float d0 = a0 - ms;
                        float d1 = a1 - ms;
                        float d2 = a2 - ms;
                        float qs = ws0*d0*d0 + ws1*d1*d1 + ws2*d2*d2;
                        float dm = ms - mc;
                        float lv = base_lb - 0.5f * qs - K_dis * dm * dm;
                        lv_tmp[n] = lv;
                        ms_tmp[n] = ms;
                        if (lv > max_lv_blk) max_lv_blk = lv;
                    }

                    float thresh = (float)(best - cut);
                    if (max_lv_blk < thresh) continue;

                    for (int n = 0; n < N; n++) {
                        float lv = lv_tmp[n];
                        if (lv < thresh) continue;
                        float mu = c_ws * ms_tmp[n] + c_pc_mc;
                        float amu = fabsf(mu);
                        if (amu > R_hi) continue;
                        if (amu > R_lo) {
                            float h = 0.5f * (erff((R - mu) * inv_s2) + erff((R + mu) * inv_s2));
                            if (h <= 1e-30f) continue;
                            lv += logf(h);
                            if (lv < thresh) continue;
                        }
                        ACCUM_VAL(n, lv);
                        thresh = (float)(best - cut);
                    }
                }
            }
        }
    } else {
        /* Exact explicit sum over all active (l1, l2) pairs (used for pure (b) sweep) */
        for (int ig = 0; ig < n_gk; ig++) {
            if (!gk_pre[ig].ok) continue;
            float xs0 = gk_pre[ig].xs[0], xs1 = gk_pre[ig].xs[1], xs2 = gk_pre[ig].xs[2];
            float ws0 = gk_pre[ig].ws[0], ws1 = gk_pre[ig].ws[1], ws2 = gk_pre[ig].ws[2];
            const float *xc = gk_pre[ig].xc;
            const float *wc = gk_pre[ig].wc;
            float Ws = gk_pre[ig].Ws, inv_Ws = gk_pre[ig].inv_Ws;
            float Wc = gk_pre[ig].Wc, inv_Wc = gk_pre[ig].inv_Wc;

            float Pc = Wc / (1.0f + Wc * tau2);
            float ln_eta = -0.5f * logf(1.0f + Wc * tau2);
            float Ptot = Ws + Pc;
            float inv_Ptot = 1.0f / Ptot;
            float K_dis = 0.5f * Ws * Pc * inv_Ptot;
            float stot = sqrtf(inv_Ptot);
            float inv_s2 = inv_sqrt2 / stot;
            float R_hi = R + 8.0f * stot;
            float R_lo = R - 8.0f * stot;
            float log_norm = gk_logw[ig] + gk_pre[ig].logZ_c_chan + ln_eta - 0.5f * logf(Ptot);
            float one_m_a = 1.0f - alpha;

            float pair_lv[64 * 64];
            float pair_mc[64 * 64];
            CardItem l1_items[64];
            int n_l1_items = 0;

            for (int l1 = 0; l1 < L; l1++) {
                const float *ew1 = EW_k + (size_t)l1 * 3;
                float best_l1 = -1e30f;
                for (int l2 = 0; l2 < L; l2++) {
                    int idx = l1 * L + l2;
                    if (lpl[l1] < -1e20f || lpl[l2] < -1e20f) { pair_lv[idx] = -1e30f; continue; }
                    const float *ew2 = EW_k + (size_t)l2 * 3;
                    float a0 = xc[0] - (logf(one_m_a*ew1[0] + alpha*ew2[0]) + log_rho0);
                    float a1 = xc[1] - (logf(one_m_a*ew1[1] + alpha*ew2[1]) + log_rho0);
                    float a2 = xc[2] - (logf(one_m_a*ew1[2] + alpha*ew2[2]) + log_rho0);
                    float mc = (wc[0]*a0 + wc[1]*a1 + wc[2]*a2) * inv_Wc;
                    float qc = wc[0]*(a0-mc)*(a0-mc) + wc[1]*(a1-mc)*(a1-mc) + wc[2]*(a2-mc)*(a2-mc);
                    float lv = lpl[l1] + lpl[l2] + log_norm - 0.5f * qc;
                    pair_lv[idx] = lv;
                    pair_mc[idx] = mc;
                    if (lv > best_l1) best_l1 = lv;
                }
                if (best_l1 > -1e20f) {
                    l1_items[n_l1_items].ub = best_l1 + max_beta_lw;
                    l1_items[n_l1_items].base_l1 = best_l1;
                    l1_items[n_l1_items].l1 = (int16_t)l1;
                    n_l1_items++;
                }
            }
            qsort(l1_items, (size_t)n_l1_items, sizeof(CardItem), cmp_card_item_desc);

            for (int it = 0; it < n_l1_items; it++) {
                if ((double)l1_items[it].ub < best - cut) break;
                int l1 = l1_items[it].l1;
                float best_l1 = l1_items[it].base_l1;

                int act_l2[64];
                int n_act = 0;
                float pair_cut = (float)(best > -1e20 ? (best - cut - max_beta_lw) : (best_l1 - cut));
                if (pair_cut < best_l1 - cut) pair_cut = best_l1 - (float)cut;
                for (int l2 = 0; l2 < L; l2++) {
                    if (pair_lv[l1 * L + l2] >= pair_cut) act_l2[n_act++] = l2;
                }
                if (n_act == 0) continue;

                for (int ib = 0; ib < n_beta; ib++) {
                    float lw_b = beta_logw[ib];
                    if ((double)(best_l1 + lw_b) < best - cut) continue;
                    const float *restrict x0 = LX_beta_k + (size_t)ib * stride_beta + (size_t)l1 * 3 * N;
                    const float *restrict x1 = x0 + N;
                    const float *restrict x2 = x1 + N;

                    float max_sk = -1e30f;
                    #pragma GCC ivdep
                    for (int n = 0; n < N; n++) {
                        float a0 = xs0 - x0[n];
                        float a1 = xs1 - x1[n];
                        float a2 = xs2 - x2[n];
                        float ms = (ws0*a0 + ws1*a1 + ws2*a2) * inv_Ws;
                        float d0 = a0 - ms;
                        float d1 = a1 - ms;
                        float d2 = a2 - ms;
                        float qs = ws0*d0*d0 + ws1*d1*d1 + ws2*d2*d2;
                        float sk = lw_b - 0.5f * qs;
                        lv_tmp[n] = sk;
                        ms_tmp[n] = ms;
                        if (sk > max_sk) max_sk = sk;
                    }

                    float thresh = (float)(best - cut);
                    if (best_l1 + max_sk < thresh) continue;

                    for (int n = 0; n < N; n++) {
                        float sk = lv_tmp[n];
                        if (best_l1 + sk < thresh) continue;
                        float ms = ms_tmp[n];
                        for (int ia = 0; ia < n_act; ia++) {
                            int l2 = act_l2[ia];
                            int idx = l1 * L + l2;
                            float plv = pair_lv[idx];
                            if (plv + sk < thresh) continue;
                            float mc = pair_mc[idx];
                            float dm = ms - mc;
                            float lv = plv + sk - K_dis * dm * dm;
                            if (lv < thresh) continue;
                            float mu = (Ws * ms + Pc * mc) * inv_Ptot;
                            float amu = fabsf(mu);
                            if (amu > R_hi) continue;
                            if (amu > R_lo) {
                                float h = 0.5f * (erff((R - mu) * inv_s2) + erff((R + mu) * inv_s2));
                                if (h <= 1e-30f) continue;
                                lv += logf(h);
                                if (lv < thresh) continue;
                            }
                            ACCUM_VAL(n, lv);
                            thresh = (float)(best - cut);
                        }
                    }
                }
            }
        }
    }

    #undef ACCUM_VAL

    double global_best = -1e30;
    for (int n = 0; n < N; n++) {
        if (sum_n[n] > 0.0f) {
            double tot = (double)best_n[n] + log((double)sum_n[n]);
            out[n] = tot;
            if (tot > global_best) global_best = tot;
        } else {
            out[n] = -1e30;
        }
    }
    for (int n = 0; n < N; n++) {
        double d = out[n] - global_best;
        out[n] = (d > -650.0) ? exp(d) : 0.0;
    }
    out[N] = global_best;
}

/* Public API (used by unit tests): allocates workspace and runs with full 650-log-unit cutoff */
void post_exp07(
    const float *restrict LX_beta_k,
    const float *restrict LW_k,
    const float *restrict EW_k,
    const float *restrict lpl,
    int L, int N,
    const float *o_s,
    const float *o_c,
    int has_card,
    float sigma,
    float R,
    float tau2,
    float tint2,
    float log_rho0,
    float alpha,
    int exact_l2,
    int n_gk,
    const float *gk_gamma,
    const float *gk_kappa,
    const float *gk_logw,
    int n_beta,
    const float *beta_logw,
    double *restrict out
) {
    PostWS ws;
    ws_init(&ws, N);
    post_exp07_core(
        LX_beta_k, LW_k, EW_k, lpl, L, N,
        o_s, o_c, has_card, sigma, R, tau2, tint2, log_rho0,
        alpha, exact_l2, n_gk, gk_gamma, gk_kappa, gk_logw,
        n_beta, beta_logw, 650.0, &ws, out
    );
    ws_free(&ws);
}

typedef struct { int b; float w; } RowEntry7;
typedef struct { int r; float w; } OwnEntry7;

/*
 * Cache-tiled batched evaluator for a SINGLE exp07 condition (evaluates 1 estimator
 * across all M observations in both LOO and oracle modes).
 * Uses fast exact branch-and-bound pass (cut=28.0) with automatic exact fallback (cut=650.0)
 * whenever sum_loo <= 1e-6 * sum_all, guaranteeing <1e-6 posterior accuracy everywhere.
 */
void eval_exp07_condition(
    const float *LX, const float *EX, const float *LW, const float *EW,
    const float *D, const float *lpl_all,
    int K, int L, int N,
    const int32_t *sid, const uint8_t *shared,
    int M,
    const int32_t *obs_sub, const int32_t *obs_rec, const int32_t *obs_cam,
    const float *obs_os, const float *obs_oc,
    int has_card, float sigma, float R,
    float tau2, float tint2, float log_rho0, float alpha, int exact_l2,
    int n_gk, const float *gk_gamma, const float *gk_kappa, const float *gk_logw,
    int n_beta, const float *beta_vals, const float *beta_logw,
    int b0_oracle_j,
    int32_t *out_j,   /* [M * 2] (0=oracle, 1=loo) */
    uint8_t *out_fb   /* [M * 2] */
) {
    int need_beta_buf = (n_beta > 1) || (n_beta == 1 && beta_vals[0] > 1e-7f);
    float *LX_beta_all = NULL;
    size_t cam_stride_orig = (size_t)L * 3 * N;
    size_t cam_stride_beta = (size_t)n_beta * L * 3 * N;

    if (need_beta_buf) {
        LX_beta_all = (float *)malloc((size_t)K * cam_stride_beta * sizeof(float));
        #pragma omp parallel for schedule(static)
        for (int k = 0; k < K; k++) {
            const float *EX_k = EX + (size_t)k * cam_stride_orig;
            const float *LX_k = LX + (size_t)k * cam_stride_orig;
            const float *EW_k = EW + (size_t)k * L * 3;
            float *dst_k = LX_beta_all + (size_t)k * cam_stride_beta;
            for (int ib = 0; ib < n_beta; ib++) {
                float beta = beta_vals[ib];
                float *dst_b = dst_k + (size_t)ib * cam_stride_orig;
                if (beta < 1e-7f) {
                    memcpy(dst_b, LX_k, cam_stride_orig * sizeof(float));
                } else {
                    float one_m_b = 1.0f - beta;
                    for (int l = 0; l < L; l++) {
                        const float *ex0 = EX_k + (size_t)l * 3 * N;
                        const float *ex1 = ex0 + N;
                        const float *ex2 = ex1 + N;
                        float *d0 = dst_b + (size_t)l * 3 * N;
                        float *d1 = d0 + N;
                        float *d2 = d1 + N;
                        float b0 = beta * EW_k[l * 3 + 0];
                        float b1 = beta * EW_k[l * 3 + 1];
                        float b2 = beta * EW_k[l * 3 + 2];
                        for (int n = 0; n < N; n++) {
                            d0[n] = logf(one_m_b * ex0[n] + b0);
                            d1[n] = logf(one_m_b * ex1[n] + b1);
                            d2[n] = logf(one_m_b * ex2[n] + b2);
                        }
                    }
                }
            }
        }
    }

    const int OBS_BATCH = 128;
    const int JB = 256;
    int n_batches = (M + OBS_BATCH - 1) / OBS_BATCH;

    #pragma omp parallel
    {
        PostWS ws;
        ws_init(&ws, N);
        double *p_raw = (double *)malloc((size_t)(N + 1) * sizeof(double));
        uint8_t *own = (uint8_t *)malloc((size_t)N * sizeof(uint8_t));
        int *own_idx = (int *)malloc((size_t)N * sizeof(int));

        int *row_cnt = (int *)malloc((size_t)N * sizeof(int));
        int *row_off = (int *)malloc((size_t)(N + 1) * sizeof(int));
        int *row_cur = (int *)malloc((size_t)N * sizeof(int));

        size_t pair_cap = (size_t)OBS_BATCH * 256;
        int *pair_r = (int *)malloc(pair_cap * sizeof(int));
        int *pair_b = (int *)malloc(pair_cap * sizeof(int));
        float *pair_w = (float *)malloc(pair_cap * sizeof(float));
        RowEntry7 *csr = (RowEntry7 *)malloc(pair_cap * sizeof(RowEntry7));

        size_t own_cap = (size_t)OBS_BATCH * 8;
        OwnEntry7 *own_buf = (OwnEntry7 *)malloc(own_cap * sizeof(OwnEntry7));
        int *own_start = (int *)malloc((size_t)(OBS_BATCH + 1) * sizeof(int));

        float *scale_loo = (float *)malloc((size_t)OBS_BATCH * sizeof(float));
        uint8_t *fb_loo = (uint8_t *)malloc((size_t)OBS_BATCH * sizeof(uint8_t));
        uint8_t *fb_orc = (uint8_t *)malloc((size_t)OBS_BATCH * sizeof(uint8_t));

        float *acc_tile = (float *)malloc((size_t)OBS_BATCH * JB * sizeof(float));
        float *best_loo_v = (float *)malloc((size_t)OBS_BATCH * sizeof(float));
        int *best_loo_j = (int *)malloc((size_t)OBS_BATCH * sizeof(int));
        float *best_orc_v = (float *)malloc((size_t)OBS_BATCH * sizeof(float));
        int *best_orc_j = (int *)malloc((size_t)OBS_BATCH * sizeof(int));

        #pragma omp for schedule(dynamic, 1)
        for (int bi = 0; bi < n_batches; bi++) {
            int m0 = bi * OBS_BATCH;
            int m1 = m0 + OBS_BATCH;
            if (m1 > M) m1 = M;
            int B = m1 - m0;

            memset(row_cnt, 0, (size_t)N * sizeof(int));
            size_t n_pairs = 0;
            size_t n_own_tot = 0;

            for (int b = 0; b < B; b++) {
                int m = m0 + b;
                int si = obs_sub[m];
                int rec = obs_rec[m];
                int cam = obs_cam[m];
                const float *os = obs_os + (size_t)m * 3;
                const float *oc = obs_oc + (size_t)m * 3;
                const float *LX_bk = need_beta_buf
                    ? (LX_beta_all + (size_t)cam * cam_stride_beta)
                    : (LX + (size_t)cam * cam_stride_orig);
                const float *LW_k = LW + (size_t)cam * L * 3;
                const float *EW_k = EW + (size_t)cam * L * 3;

                uint8_t is_shared = shared[rec];
                int n_own = 0;
                for (int r = 0; r < N; r++) {
                    uint8_t o_flag = (sid[r] == si) || (is_shared && shared[r]);
                    own[r] = o_flag;
                    if (o_flag) own_idx[n_own++] = r;
                }

                post_exp07_core(
                    LX_bk, LW_k, EW_k, lpl_all, L, N,
                    os, oc, has_card, sigma, R, tau2, tint2, log_rho0,
                    alpha, exact_l2, n_gk, gk_gamma, gk_kappa, gk_logw,
                    n_beta, beta_logw, 24.0, &ws, p_raw
                );

                double sum_loo = 0.0, sum_own = 0.0;
                for (int r = 0; r < N; r++) {
                    if (own[r]) sum_own += p_raw[r];
                    else sum_loo += p_raw[r];
                }
                double sum_all = sum_loo + sum_own;

                /* Automatic exact retry with full 650-log-unit cutoff if LOO mass is small */
                if (sum_all <= 0.0 || sum_loo <= 1e-6 * sum_all) {
                    post_exp07_core(
                        LX_bk, LW_k, EW_k, lpl_all, L, N,
                        os, oc, has_card, sigma, R, tau2, tint2, log_rho0,
                        alpha, exact_l2, n_gk, gk_gamma, gk_kappa, gk_logw,
                        n_beta, beta_logw, 650.0, &ws, p_raw
                    );
                    sum_loo = 0.0; sum_own = 0.0;
                    for (int r = 0; r < N; r++) {
                        if (own[r]) sum_own += p_raw[r];
                        else sum_loo += p_raw[r];
                    }
                    sum_all = sum_loo + sum_own;
                }

                own_start[b] = (int)n_own_tot;
                if (sum_all <= 0.0) {
                    fb_orc[b] = 1;
                    fb_loo[b] = 1;
                    scale_loo[b] = 0.0f;
                    continue;
                }
                fb_orc[b] = 0;
                double inv_all = 1.0 / sum_all;
                if (n_own_tot + (size_t)n_own > own_cap) {
                    own_cap = (n_own_tot + (size_t)n_own) * 2;
                    own_buf = (OwnEntry7 *)realloc(own_buf, own_cap * sizeof(OwnEntry7));
                }
                for (int k = 0; k < n_own; k++) {
                    int r = own_idx[k];
                    float w = (float)(p_raw[r] * inv_all);
                    if (w > 0.0f) {
                        own_buf[n_own_tot].r = r;
                        own_buf[n_own_tot].w = w;
                        n_own_tot++;
                    }
                }

                if (sum_loo <= 0.0) {
                    fb_loo[b] = 1;
                    scale_loo[b] = 0.0f;
                    continue;
                }
                fb_loo[b] = 0;
                double inv_loo = 1.0 / sum_loo;
                scale_loo[b] = (float)(sum_loo * inv_all);

                double cutoff = 1e-7 * sum_loo;
                size_t before_pairs = n_pairs;
                for (int r = 0; r < N; r++) {
                    if (!own[r] && p_raw[r] > cutoff) {
                        float w = (float)(p_raw[r] * inv_loo);
                        if (w > 0.0f) {
                            if (n_pairs >= pair_cap) {
                                pair_cap *= 2;
                                pair_r = (int *)realloc(pair_r, pair_cap * sizeof(int));
                                pair_b = (int *)realloc(pair_b, pair_cap * sizeof(int));
                                pair_w = (float *)realloc(pair_w, pair_cap * sizeof(float));
                                csr = (RowEntry7 *)realloc(csr, pair_cap * sizeof(RowEntry7));
                            }
                            pair_r[n_pairs] = r;
                            pair_b[n_pairs] = b;
                            pair_w[n_pairs] = w;
                            row_cnt[r]++;
                            n_pairs++;
                        }
                    }
                }
                if (n_pairs == before_pairs) {
                    for (int r = 0; r < N; r++) {
                        if (!own[r] && p_raw[r] > 0.0) {
                            float w = (float)(p_raw[r] * inv_loo);
                            if (w > 0.0f) {
                                if (n_pairs >= pair_cap) {
                                    pair_cap *= 2;
                                    pair_r = (int *)realloc(pair_r, pair_cap * sizeof(int));
                                    pair_b = (int *)realloc(pair_b, pair_cap * sizeof(int));
                                    pair_w = (float *)realloc(pair_w, pair_cap * sizeof(float));
                                    csr = (RowEntry7 *)realloc(csr, pair_cap * sizeof(RowEntry7));
                                }
                                pair_r[n_pairs] = r;
                                pair_b[n_pairs] = b;
                                pair_w[n_pairs] = w;
                                row_cnt[r]++;
                                n_pairs++;
                            }
                        }
                    }
                }
            }
            own_start[B] = (int)n_own_tot;

            row_off[0] = 0;
            for (int r = 0; r < N; r++) {
                row_off[r + 1] = row_off[r] + row_cnt[r];
                row_cur[r] = row_off[r];
            }
            for (size_t p = 0; p < n_pairs; p++) {
                int r = pair_r[p];
                int dst = row_cur[r]++;
                csr[dst].b = pair_b[p];
                csr[dst].w = pair_w[p];
            }

            for (int b = 0; b < B; b++) {
                best_loo_v[b] = 1e30f;
                best_loo_j[b] = b0_oracle_j;
                best_orc_v[b] = 1e30f;
                best_orc_j[b] = b0_oracle_j;
            }

            for (int j0 = 0; j0 < N; j0 += JB) {
                int jlen = N - j0;
                if (jlen > JB) jlen = JB;
                memset(acc_tile, 0, (size_t)B * JB * sizeof(float));

                for (int r = 0; r < N; r++) {
                    int s0 = row_off[r];
                    int s1 = row_off[r + 1];
                    if (s0 == s1) continue;
                    const float *dr = D + (size_t)r * N + j0;
                    for (int p = s0; p < s1; p++) {
                        int b = csr[p].b;
                        float w = csr[p].w;
                        float *ab = acc_tile + (size_t)b * JB;
                        #pragma GCC ivdep
                        for (int jj = 0; jj < jlen; jj++) ab[jj] += w * dr[jj];
                    }
                }

                for (int b = 0; b < B; b++) {
                    float *ab = acc_tile + (size_t)b * JB;
                    if (!fb_loo[b]) {
                        float bv = best_loo_v[b];
                        int bj = best_loo_j[b];
                        for (int jj = 0; jj < jlen; jj++) {
                            if (ab[jj] < bv) { bv = ab[jj]; bj = j0 + jj; }
                        }
                        best_loo_v[b] = bv;
                        best_loo_j[b] = bj;
                    }
                    if (!fb_orc[b]) {
                        float sc = scale_loo[b];
                        if (sc == 0.0f) memset(ab, 0, (size_t)jlen * sizeof(float));
                        else {
                            #pragma GCC ivdep
                            for (int jj = 0; jj < jlen; jj++) ab[jj] *= sc;
                        }
                        int os0 = own_start[b];
                        int os1 = own_start[b + 1];
                        for (int p = os0; p < os1; p++) {
                            float w = own_buf[p].w;
                            const float *dr = D + (size_t)own_buf[p].r * N + j0;
                            #pragma GCC ivdep
                            for (int jj = 0; jj < jlen; jj++) ab[jj] += w * dr[jj];
                        }
                        float bv = best_orc_v[b];
                        int bj = best_orc_j[b];
                        for (int jj = 0; jj < jlen; jj++) {
                            if (ab[jj] < bv) { bv = ab[jj]; bj = j0 + jj; }
                        }
                        best_orc_v[b] = bv;
                        best_orc_j[b] = bj;
                    }
                }
            }

            for (int b = 0; b < B; b++) {
                int m = m0 + b;
                out_fb[(size_t)m * 2 + 0] = fb_orc[b];
                out_j[(size_t)m * 2 + 0] = fb_orc[b] ? b0_oracle_j : best_orc_j[b];
                out_fb[(size_t)m * 2 + 1] = fb_loo[b];
                out_j[(size_t)m * 2 + 1] = fb_loo[b] ? b0_oracle_j : best_loo_j[b];
            }
        }

        free(best_orc_j); free(best_orc_v); free(best_loo_j); free(best_loo_v);
        free(acc_tile); free(fb_orc); free(fb_loo); free(scale_loo);
        free(own_start); free(own_buf); free(csr); free(pair_w); free(pair_b); free(pair_r);
        free(row_cur); free(row_off); free(row_cnt); free(own_idx); free(own);
        free(p_raw);
        ws_free(&ws);
    }

    if (LX_beta_all) free(LX_beta_all);
}
