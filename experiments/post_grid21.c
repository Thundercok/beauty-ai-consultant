/*
 * High-performance exact extension of user's post.c (SHA-256: 33ca445f...) adding:
 *  - mode 0: continuous g ~ Uniform[-R, R] in natural log units (exact erff integral)
 *  - mode 1: known g = gk
 *  - mode 2: preregistered 21-point discrete exposure grid g_k = -R + 2*R*k/20, k=0..20
 *  - build_logpred_c, OpenMP build_de00_matrix, compute_b0_indices
 *  - Cache-tiled batched OpenMP eval_exp06_batch (normalizes p_raw in float64 BEFORE
 *    casting to float32, preventing float32 underflow on LOO; streams D once per
 *    multi-subject batch for ~25x speedup).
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

void build_logpred_c(
    const double *S,  /* [N][W] */
    const double *E,  /* [L][W] */
    const double *C,  /* [K][W][3] */
    int N, int L, int K, int W, int iD65,
    float *LX         /* [K][L][3][N] */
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
        double Cn[3 * 64]; /* W <= 64 */
        for (int w = 0; w < W; w++) {
            Cn[0 * W + w] = Ck[w * 3 + 0] / wb[0];
            Cn[1 * W + w] = Ck[w * 3 + 1] / wb[1];
            Cn[2 * W + w] = Ck[w * 3 + 2] / wb[2];
        }
        for (int l = 0; l < L; l++) {
            const double *El = E + (size_t)l * W;
            double ec0[64], ec1[64], ec2[64];
            for (int w = 0; w < W; w++) {
                ec0[w] = El[w] * Cn[0 * W + w];
                ec1[w] = El[w] * Cn[1 * W + w];
                ec2[w] = El[w] * Cn[2 * W + w];
            }
            float *out0 = LX + ((size_t)k * L + l) * 3 * N;
            float *out1 = out0 + N;
            float *out2 = out1 + N;
            for (int n = 0; n < N; n++) {
                const double *Sn = S + (size_t)n * W;
                double v0 = 0.0, v1 = 0.0, v2 = 0.0;
                for (int w = 0; w < W; w++) {
                    double sw = Sn[w];
                    v0 += sw * ec0[w];
                    v1 += sw * ec1[w];
                    v2 += sw * ec2[w];
                }
                out0[n] = (float)log(v0);
                out1[n] = (float)log(v1);
                out2[n] = (float)log(v2);
            }
        }
    }
}

void post_ext(const float *restrict LX, const float *restrict lpl, int L, int N,
              const float *o, float s, float R, int mode, float gk,
              double *restrict out, float *restrict tmp, float *restrict tmpm) {
    float i2 = 1.f / (2.f * s * s);
    float sm = s / sqrtf(3.f);
    float im = 1.f / (sm * 1.41421356f);
    float best = -1e30f;

    memset(out, 0, (size_t)(N + 1) * sizeof(double));

    for (int l = 0; l < L; l++) {
        if (lpl[l] < -1e20f) continue;
        const float *x0 = LX + (size_t)l * 3 * N;
        const float *x1 = x0 + N;
        const float *x2 = x1 + N;
        float *t = tmp + (size_t)l * N;
        float *tm = tmpm + (size_t)l * N;
        float b = -1e30f;

        #pragma GCC ivdep
        for (int n = 0; n < N; n++) {
            float a = o[0] - x0[n];
            float c = o[1] - x1[n];
            float d = o[2] - x2[n];
            float m = (a + c + d) * (1.f / 3.f);
            float q = (a - m) * (a - m) + (c - m) * (c - m) + (d - m) * (d - m);
            t[n] = lpl[l] - q * i2;
            tm[n] = m;
        }

        if (mode == 1) {
            for (int n = 0; n < N; n++) {
                float u = tm[n] - gk;
                t[n] -= 3.f * u * u * i2;
            }
        } else if (mode == 0) {
            for (int n = 0; n < N; n++) {
                float u = tm[n];
                if (fabsf(u) > R + 8.f * sm) {
                    t[n] = -1e30f;
                } else if (fabsf(u) > R - 8.f * sm) {
                    float h = 0.5f * (erff((R - u) * im) + erff((R + u) * im));
                    t[n] = (h > 1e-30f) ? (t[n] + logf(h)) : -1e30f;
                }
            }
        } else {
            float step = (2.f * R) / 20.f;
            float inv_step = 20.f / (2.f * R);
            const float log_inv21 = -3.0445224377f;
            int half_span = (int)ceilf(12.f * sm * inv_step) + 1;
            if (half_span > 20) half_span = 20;
            for (int n = 0; n < N; n++) {
                float u = tm[n];
                int j0 = (int)lroundf((u + R) * inv_step);
                if (j0 < 0) j0 = 0;
                else if (j0 > 20) j0 = 20;
                int j_lo = j0 - half_span;
                int j_hi = j0 + half_span;
                if (j_lo < 0) j_lo = 0;
                if (j_hi > 20) j_hi = 20;

                float mx = -1e30f;
                float gv[21];
                for (int j = j_lo; j <= j_hi; j++) {
                    float gj = -R + j * step;
                    float du = u - gj;
                    float v = -3.f * du * du * i2;
                    gv[j] = v;
                    if (v > mx) mx = v;
                }
                float ssum = 0.f;
                for (int j = j_lo; j <= j_hi; j++) {
                    float diff = gv[j] - mx;
                    if (diff > -40.f) ssum += expf(diff);
                }
                t[n] += mx + logf(ssum) + log_inv21;
            }
        }

        for (int n = 0; n < N; n++) {
            if (t[n] > b) b = t[n];
        }
        if (b > best) best = b;
    }

    for (int l = 0; l < L; l++) {
        if (lpl[l] < -1e20f) continue;
        float *t = tmp + (size_t)l * N;
        for (int n = 0; n < N; n++) {
            if (t[n] > best - 650.f) out[n] += exp((double)(t[n] - best));
        }
    }
    out[N] = (double)best;
}

double ciede2000_d(double L1, double a1, double b1, double L2, double a2, double b2) {
    const double d2r = M_PI / 180.0;
    const double r2d = 180.0 / M_PI;
    const double p25_7 = 6103515625.0;
    double C1 = sqrt(a1*a1 + b1*b1), C2 = sqrt(a2*a2 + b2*b2);
    double Cbar = 0.5 * (C1 + C2);
    double Cbar2 = Cbar * Cbar;
    double Cbar7 = Cbar2 * Cbar2 * Cbar2 * Cbar;
    double G = 0.5 * (1.0 - sqrt(Cbar7 / (Cbar7 + p25_7)));
    double a1p = (1.0 + G) * a1, a2p = (1.0 + G) * a2;
    double C1p = sqrt(a1p*a1p + b1*b1), C2p = sqrt(a2p*a2p + b2*b2);
    double h1p = (C1p < 1e-12) ? 0.0 : atan2(b1, a1p) * r2d;
    if (h1p < 0.0) h1p += 360.0;
    double h2p = (C2p < 1e-12) ? 0.0 : atan2(b2, a2p) * r2d;
    if (h2p < 0.0) h2p += 360.0;
    double dL = L2 - L1, dC = C2p - C1p, dhp = 0.0;
    if (C1p * C2p >= 1e-12) {
        double dh = h2p - h1p;
        if (dh > 180.0) dh -= 360.0; else if (dh < -180.0) dh += 360.0;
        dhp = dh;
    }
    double dH = 2.0 * sqrt(C1p * C2p) * sin(0.5 * dhp * d2r);
    double Lbar = 0.5 * (L1 + L2), Cpbar = 0.5 * (C1p + C2p);
    double hpbar = h1p + h2p;
    if (C1p * C2p >= 1e-12) {
        if (fabs(h1p - h2p) <= 180.0) hpbar = 0.5 * (h1p + h2p);
        else if (h1p + h2p < 360.0) hpbar = 0.5 * (h1p + h2p + 360.0);
        else hpbar = 0.5 * (h1p + h2p - 360.0);
    }
    double T = 1.0 - 0.17*cos((hpbar - 30.0)*d2r) + 0.24*cos((2.0*hpbar)*d2r)
             + 0.32*cos((3.0*hpbar + 6.0)*d2r) - 0.20*cos((4.0*hpbar - 63.0)*d2r);
    double tmp = (hpbar - 275.0) / 25.0;
    double dtheta = 30.0 * exp(-tmp * tmp);
    double Cp2 = Cpbar * Cpbar, Cp7 = Cp2 * Cp2 * Cp2 * Cpbar;
    double RC = 2.0 * sqrt(Cp7 / (Cp7 + p25_7));
    double L50 = Lbar - 50.0;
    double SL = 1.0 + (0.015 * L50 * L50) / sqrt(20.0 + L50 * L50);
    double SC = 1.0 + 0.045 * Cpbar;
    double SH = 1.0 + 0.015 * Cpbar * T;
    double RT = -sin(2.0 * dtheta * d2r) * RC;
    double x = dL / SL, y = dC / SC, z = dH / SH;
    double v = x*x + y*y + z*z + RT*y*z;
    return v > 0.0 ? sqrt(v) : 0.0;
}

void build_de00_matrix(const double *lab, int N, float *D) {
    #pragma omp parallel for schedule(dynamic, 16)
    for (int i = 0; i < N; i++) {
        D[(size_t)i * N + i] = 0.0f;
        double L1 = lab[3*i], a1 = lab[3*i+1], b1 = lab[3*i+2];
        for (int j = i + 1; j < N; j++) {
            float d = (float)ciede2000_d(L1, a1, b1, lab[3*j], lab[3*j+1], lab[3*j+2]);
            D[(size_t)i * N + j] = d;
            D[(size_t)j * N + i] = d;
        }
    }
}

typedef struct {
    int b;
    float w;
} RowEntry;

typedef struct {
    int r;
    float w;
} OwnEntry;

/*
 * Fast, exact, cache-tiled batched evaluator for exp06 gate levels:
 *   q=0: S1 (all lights, unknown g via infer_mode)
 *   q=1: S2 (all lights, known g)
 *   q=2: S4 (known light, known g)
 *   q=3: S5 (known light, unknown g via infer_mode)
 *
 * Processes OBS_BATCH observations (4*OBS_BATCH posterior vectors) per task,
 * builds a row-indexed sparse list of LOO weights (normalized in float64 BEFORE
 * casting to float32), and streams each row of D[r, j0..j0+JB-1] once into
 * L2-resident accumulators.
 */
void eval_exp06_batch(
    const float *LX,          /* [K][L][3][N] */
    const float *D,           /* [N][N] */
    const float *lpl_all,     /* [L] */
    int K, int L, int N,
    const int32_t *sid,       /* [N] */
    const uint8_t *shared,    /* [N] */
    int M,
    const int32_t *obs_sub,   /* [M] */
    const int32_t *obs_rec,   /* [M] */
    const int32_t *obs_cam,   /* [M] */
    const int32_t *obs_light, /* [M] */
    const float *obs_g,       /* [M] */
    const float *obs_o,       /* [M*3] */
    float s, float R, int infer_mode,
    int b0_oracle_j,
    int32_t *out_j,           /* [M * 4 * 2] */
    uint8_t *out_fb           /* [M * 4 * 2] */
) {
    const int OBS_BATCH = 64;   /* 64 obs * 4 levels = 256 posterior vectors per batch */
    const int JB = 256;         /* 256 * 256 * 4 = 256 KB L2 tile */
    int n_batches = (M + OBS_BATCH - 1) / OBS_BATCH;

    #pragma omp parallel
    {
        const int BMAX = OBS_BATCH * 4;
        float *tmp = (float *)malloc((size_t)L * N * sizeof(float));
        float *tmpm = (float *)malloc((size_t)L * N * sizeof(float));
        double *p_raw = (double *)malloc((size_t)(N + 1) * sizeof(double));
        float *lpl_one = (float *)malloc((size_t)L * sizeof(float));
        uint8_t *own = (uint8_t *)malloc((size_t)N * sizeof(uint8_t));
        int *own_idx = (int *)malloc((size_t)N * sizeof(int));

        int *row_cnt = (int *)malloc((size_t)N * sizeof(int));
        int *row_off = (int *)malloc((size_t)(N + 1) * sizeof(int));
        int *row_cur = (int *)malloc((size_t)N * sizeof(int));

        /* Dynamic flat buffer of (r, b, w) pairs before CSR scatter */
        size_t pair_cap = (size_t)BMAX * 256;
        int *pair_r = (int *)malloc(pair_cap * sizeof(int));
        int *pair_b = (int *)malloc(pair_cap * sizeof(int));
        float *pair_w = (float *)malloc(pair_cap * sizeof(float));
        RowEntry *csr = (RowEntry *)malloc(pair_cap * sizeof(RowEntry));

        /* Per-vector own entries */
        size_t own_cap = (size_t)BMAX * 8;
        OwnEntry *own_buf = (OwnEntry *)malloc(own_cap * sizeof(OwnEntry));
        int *own_start = (int *)malloc((size_t)(BMAX + 1) * sizeof(int));

        float *scale_loo = (float *)malloc((size_t)BMAX * sizeof(float));
        uint8_t *fb_loo = (uint8_t *)malloc((size_t)BMAX * sizeof(uint8_t));
        uint8_t *fb_orc = (uint8_t *)malloc((size_t)BMAX * sizeof(uint8_t));

        float *acc_tile = (float *)malloc((size_t)BMAX * JB * sizeof(float));
        float *best_loo_v = (float *)malloc((size_t)BMAX * sizeof(float));
        int *best_loo_j = (int *)malloc((size_t)BMAX * sizeof(int));
        float *best_orc_v = (float *)malloc((size_t)BMAX * sizeof(float));
        int *best_orc_j = (int *)malloc((size_t)BMAX * sizeof(int));

        #pragma omp for schedule(dynamic, 1)
        for (int bi = 0; bi < n_batches; bi++) {
            int m0 = bi * OBS_BATCH;
            int m1 = m0 + OBS_BATCH;
            if (m1 > M) m1 = M;
            int B = (m1 - m0) * 4;

            memset(row_cnt, 0, (size_t)N * sizeof(int));
            size_t n_pairs = 0;
            size_t n_own_tot = 0;

            for (int m = m0; m < m1; m++) {
                int si = obs_sub[m];
                int rec = obs_rec[m];
                int cam = obs_cam[m];
                int ltrue = obs_light[m];
                float gtrue = obs_g[m];
                const float *o = obs_o + (size_t)m * 3;
                const float *LX_k = LX + (size_t)cam * L * 3 * N;

                uint8_t is_shared = shared[rec];
                int n_own = 0;
                for (int r = 0; r < N; r++) {
                    uint8_t o_flag = (sid[r] == si) || (is_shared && shared[r]);
                    own[r] = o_flag;
                    if (o_flag) own_idx[n_own++] = r;
                }

                for (int l = 0; l < L; l++) lpl_one[l] = -1e30f;
                lpl_one[ltrue] = 0.0f;

                for (int q = 0; q < 4; q++) {
                    int b = (m - m0) * 4 + q;
                    const float *lpl_q = (q == 0 || q == 1) ? lpl_all : lpl_one;
                    int mode_q = (q == 1 || q == 2) ? 1 : infer_mode;
                    float gk_q = (q == 1 || q == 2) ? gtrue : 0.0f;

                    post_ext(LX_k, lpl_q, L, N, o, s, R, mode_q, gk_q, p_raw, tmp, tmpm);

                    double sum_loo = 0.0;
                    double sum_own = 0.0;
                    for (int r = 0; r < N; r++) {
                        if (own[r]) sum_own += p_raw[r];
                        else sum_loo += p_raw[r];
                    }
                    double sum_all = sum_loo + sum_own;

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
                        own_buf = (OwnEntry *)realloc(own_buf, own_cap * sizeof(OwnEntry));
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

                    /* Cutoff 1e-7 * sum_loo after normalizing in float64 */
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
                                    csr = (RowEntry *)realloc(csr, pair_cap * sizeof(RowEntry));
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
                        /* All non-own mass was spread across >1e7 equal entries (impossible for N=4603),
                           or numerical tie: include all positive non-own normalized in float64 */
                        for (int r = 0; r < N; r++) {
                            if (!own[r] && p_raw[r] > 0.0) {
                                float w = (float)(p_raw[r] * inv_loo);
                                if (w > 0.0f) {
                                    if (n_pairs >= pair_cap) {
                                        pair_cap *= 2;
                                        pair_r = (int *)realloc(pair_r, pair_cap * sizeof(int));
                                        pair_b = (int *)realloc(pair_b, pair_cap * sizeof(int));
                                        pair_w = (float *)realloc(pair_w, pair_cap * sizeof(float));
                                        csr = (RowEntry *)realloc(csr, pair_cap * sizeof(RowEntry));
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
            }
            own_start[B] = (int)n_own_tot;

            /* Build CSR by row r */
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

            /* Initialize argmin trackers */
            for (int b = 0; b < B; b++) {
                best_loo_v[b] = 1e30f;
                best_loo_j[b] = b0_oracle_j;
                best_orc_v[b] = 1e30f;
                best_orc_j[b] = b0_oracle_j;
            }

            /* Tiled sparse-dense multiply: stream D[r, j0..j0+jlen-1] once per tile */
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
                        for (int jj = 0; jj < jlen; jj++) {
                            ab[jj] += w * dr[jj];
                        }
                    }
                }

                for (int b = 0; b < B; b++) {
                    float *ab = acc_tile + (size_t)b * JB;
                    if (!fb_loo[b]) {
                        float bv = best_loo_v[b];
                        int bj = best_loo_j[b];
                        for (int jj = 0; jj < jlen; jj++) {
                            if (ab[jj] < bv) {
                                bv = ab[jj];
                                bj = j0 + jj;
                            }
                        }
                        best_loo_v[b] = bv;
                        best_loo_j[b] = bj;
                    }
                    if (!fb_orc[b]) {
                        float sc = scale_loo[b];
                        if (sc == 0.0f) {
                            memset(ab, 0, (size_t)jlen * sizeof(float));
                        } else {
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
                            if (ab[jj] < bv) {
                                bv = ab[jj];
                                bj = j0 + jj;
                            }
                        }
                        best_orc_v[b] = bv;
                        best_orc_j[b] = bj;
                    }
                }
            }

            /* Write outputs */
            for (int m = m0; m < m1; m++) {
                for (int q = 0; q < 4; q++) {
                    int b = (m - m0) * 4 + q;
                    size_t idx_orc = ((size_t)m * 4 + q) * 2 + 0;
                    size_t idx_loo = ((size_t)m * 4 + q) * 2 + 1;
                    out_fb[idx_orc] = fb_orc[b];
                    out_j[idx_orc] = fb_orc[b] ? b0_oracle_j : best_orc_j[b];
                    out_fb[idx_loo] = fb_loo[b];
                    out_j[idx_loo] = fb_loo[b] ? b0_oracle_j : best_loo_j[b];
                }
            }
        }

        free(best_orc_j);
        free(best_orc_v);
        free(best_loo_j);
        free(best_loo_v);
        free(acc_tile);
        free(fb_orc);
        free(fb_loo);
        free(scale_loo);
        free(own_start);
        free(own_buf);
        free(csr);
        free(pair_w);
        free(pair_b);
        free(pair_r);
        free(row_cur);
        free(row_off);
        free(row_cnt);
        free(own_idx);
        free(own);
        free(lpl_one);
        free(p_raw);
        free(tmpm);
        free(tmp);
    }
}

void compute_b0_indices(
    const float *D, int N,
    const int32_t *sid, const uint8_t *shared,
    int n_sub, const int32_t *sub_rec,
    int32_t *out_b0_oracle,
    int32_t *out_b0_loo
) {
    double *col_sum = (double *)calloc((size_t)N, sizeof(double));
    for (int r = 0; r < N; r++) {
        const float *row = D + (size_t)r * N;
        for (int j = 0; j < N; j++) col_sum[j] += (double)row[j];
    }
    int best_o = 0;
    double best_ov = col_sum[0];
    for (int j = 1; j < N; j++) {
        if (col_sum[j] < best_ov) {
            best_ov = col_sum[j];
            best_o = j;
        }
    }
    *out_b0_oracle = best_o;

    double *shared_sum = (double *)calloc((size_t)N, sizeof(double));
    for (int r = 0; r < N; r++) {
        if (!shared[r]) continue;
        const float *row = D + (size_t)r * N;
        for (int j = 0; j < N; j++) shared_sum[j] += (double)row[j];
    }

    #pragma omp parallel for schedule(dynamic, 16)
    for (int s = 0; s < n_sub; s++) {
        int rec = sub_rec[s];
        uint8_t is_sh = shared[rec];
        double *cs = (double *)malloc((size_t)N * sizeof(double));
        if (is_sh) {
            for (int j = 0; j < N; j++) cs[j] = col_sum[j] - shared_sum[j];
        } else {
            memcpy(cs, col_sum, (size_t)N * sizeof(double));
        }
        for (int r = 0; r < N; r++) {
            if (sid[r] == s && !(is_sh && shared[r])) {
                const float *row = D + (size_t)r * N;
                for (int j = 0; j < N; j++) cs[j] -= (double)row[j];
            }
        }
        int best_j = 0;
        double best_v = cs[0];
        for (int j = 1; j < N; j++) {
            if (cs[j] < best_v) {
                best_v = cs[j];
                best_j = j;
            }
        }
        out_b0_loo[s] = best_j;
        free(cs);
    }

    free(shared_sum);
    free(col_sum);
}
