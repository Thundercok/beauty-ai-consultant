# exp06 local run: configuration frozen before any result was computed on ISSA
Thresholds and levels: as agreed in chat before ISSA was opened (S5 added, D_light = S1-S5, D_exposure = S1-S2).
Gate: 20 phones, leave-subject-out, 1% noise. GO if diff >= 1.0 and CI low > 0.5; KILL if diff < 0.5; else INCONCLUSIVE.
SEED 20260601. Bootstrap by subject, 2000. Sites: cheek (2) + forehead (6). Lights: equal weight over groups A, D50/55/65/75, 27 FL, 9 LED.
E normalised to equal luminance. Camera channels normalised to D65 white = 1 (matters for S0 only).
One random main-site record per subject, 20 cameras each; the same light, g and noise draw is reused across levels.
Clarifications to the prereg text, made before results:
- g is integrated analytically over continuous log-uniform +-1 stop. A 21-point grid (0.1 stop) is ~12x coarser than 1% noise and would leak information.
- Noise: 1% multiplicative, treated as Gaussian in log signal.
- S3: estimated light = true camera RGB of the light rotated in a random direction, angle Rayleigh with rms delta; posterior weight exp(-angle^2/delta^2).
  With a discrete light list S3 at 0 deg equals S5, so it is not run separately.
- S0: prior uniform over the 20 phones.
- Spectra shared by two different subjects are removed from the prior for both.
Not run here: Jiang 2013 cameras (file not available here). Secondary, not part of the gate.
