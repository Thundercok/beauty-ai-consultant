# EXP06: skin-colour Bayes risk on measured spectra (local run, 2026-12-22)

**Decision (20 phones, leave-subject-out, 1% noise): D_exposure = GO. D_light = INCONCLUSIVE (0.982, threshold 1.0).**

| Known information | mean dE00 [95% CI], leave-subject-out | oracle |
|---|---|---|
| B0 no image | 6.02 [5.82, 6.22] | 6.02 |
| S1 camera | 3.85 [3.77, 3.92] | 3.82 |
| S5 camera + light spectrum | 2.86 [2.79, 2.94] | 2.80 |
| S2 camera + exposure | 1.66 [1.62, 1.70] | 1.43 |
| S4 camera + light + exposure | 1.09 [1.06, 1.13] | 0.81 |

D_light = S1-S5 = 0.982 [0.934, 1.029]. D_exposure = S1-S2 = 2.187 [2.108, 2.261].

3 cameras per subject: S0 (camera unknown) 4.28; S3 light colour known within 1/2/3/5 deg: 3.15 / 3.45 / 3.62 / 3.76 (S1 there: 3.87).

| Sensitivity | D_light | D_exposure |
|---|---|---|
| noise 0.5% | 1.05 | 2.08 |
| noise 2% | 0.86 | 2.18 |
| exposure prior +-0.5 stop | 0.75 | 1.49 |
| exposure prior +-0.25 stop | 0.55 | 0.79 |
| lights weighted by spectrum | 1.21 | 2.29 |
| D + LED only | 1.01 | 2.30 |

Data: ISSA v4, 15,256 records, 2,107 (origin, subject) pairs (paper states 2,113); cheek + forehead: 4,603 records, 2,102 subjects.
Lab recomputed vs recorded: median 0.000, p95 0.107, max 0.15 dE00. 400-700 nm truncation: max 0.04.

## Limits
- Values are Bayes risk under this simulator's prior, not a lower bound for any method, and not accuracy on real users.
- Skin patch only: a model that sees the background can infer more about the light.
- Linear sensor. No ISP, AWB, tone curve, shading, makeup or specular reflection.
- "Exposure known" means exactly known. A real reference card gives it with error (angle, shading, card reflectance).
- D_light sits on the threshold and flips with secondary settings. It stays INCONCLUSIVE.
- Not run: Jiang 2013 cameras. Phone channel order (R,G,B; 400-700 nm) is inferred from peak wavelengths; the files have no header.
- Independent implementation; the AI Studio script was not used or compared.
- Clarifications to the prereg are in CONFIG_FROZEN.md, hashed at 09:00:06Z before results. After the freeze only the posterior tail cutoff changed (40 -> 650 log units), before the first run.
