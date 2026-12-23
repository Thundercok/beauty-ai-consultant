/*
 * Exact extension of user's post.c (SHA-256: 33ca445f...) adding mode=2 for the
 * preregistered 21-point discrete exposure grid g_k in [-R, +R] (0.1 stop steps).
 *
 * mode 0: continuous g ~ Uniform[-R, R] in natural log units (exact erfc integral, identical to post.c)
 * mode 1: known g = gk (identical to post.c)
 * mode 2: discrete 21-point grid g_k = -R + 2*R*k/20, k=0..20 (docs/EXP06_PREREG.md §3.1)
 */
#include <math.h>
#include <stddef.h>
#include <stdlib.h>
#ifdef _OPENMP
#include <omp.h>
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

void post_ext(const float *restrict LX, const float *restrict lpl, int L, int N,
              const float *o, float s, float R, int mode, float gk,
              double *restrict out, float *restrict tmp, float *restrict tmpm) {
    float i2 = 1.f / (2.f * s * s);
    float sm = s / sqrtf(3.f);
    float im = 1.f / (sm * 1.41421356f);
    float best = -1e30f;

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
            /* mode == 2: preregistered M_g = 21 discrete grid points on [-R, +R] */
            float step = (2.f * R) / 20.f;
            const float inv21 = 1.f / 21.f;
            for (int n = 0; n < N; n++) {
                float u = tm[n];
                float mx = -1e30f;
                float gv[21];
                for (int j = 0; j < 21; j++) {
                    float gj = -R + j * step;
                    float du = u - gj;
                    float v = -3.f * du * du * i2;
                    gv[j] = v;
                    if (v > mx) mx = v;
                }
                float ssum = 0.f;
                for (int j = 0; j < 21; j++) {
                    float diff = gv[j] - mx;
                    if (diff > -40.f) ssum += expf(diff);
                }
                t[n] += mx + logf(ssum * inv21);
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

/* Precompute symmetric N x N pairwise CIEDE2000 matrix in float32 using OpenMP */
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

/* Given posterior weights w[N] and symmetric D[N*N], return argmin_j sum_r w[r] * D[r, j] */
int argmin_expected_de00(const double *w, const float *D, int N) {
    /* Collect non-zero weights (> 1e-12) to skip zero rows */
    int *nz_idx = (int *)malloc((size_t)N * sizeof(int));
    float *nz_w = (float *)malloc((size_t)N * sizeof(float));
    int nz = 0;
    for (int r = 0; r < N; r++) {
        if (w[r] > 1e-12) {
            nz_idx[nz] = r;
            nz_w[nz] = (float)w[r];
            nz++;
        }
    }
    float *acc = (float *)calloc((size_t)N, sizeof(float));
    for (int k = 0; k < nz; k++) {
        float wk = nz_w[k];
        const float *row = D + (size_t)nz_idx[k] * N;
        #pragma GCC ivdep
        for (int j = 0; j < N; j++) {
            acc[j] += wk * row[j];
        }
    }
    int best_j = 0;
    float best_v = acc[0];
    for (int j = 1; j < N; j++) {
        if (acc[j] < best_v) {
            best_v = acc[j];
            best_j = j;
        }
    }
    free(acc);
    free(nz_w);
    free(nz_idx);
    return best_j;
}
