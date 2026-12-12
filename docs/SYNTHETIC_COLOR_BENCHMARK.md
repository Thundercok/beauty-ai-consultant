# Synthetic Color-Constancy Benchmark

**Status:** Implemented deterministic synthetic regression and stress harness. No human or camera validation is claimed.

## Purpose

Compare the repository's existing color-constancy methods under controlled, reproducible conditions without recruiting participants, using personal devices, or collecting face photographs.

The benchmark creates a synthetic 128×128 scene containing:
- A constant-color central face-like patch with a small deterministic spatial variation.
- Neutral stepped background patches that provide gradients for illuminant estimation.
- A known simulated illuminant generated from the repository's Planckian/daylight locus utilities.

The known source color is the ground truth. The benchmark compares four paths:

| Method | Meaning |
|---|---|
| Uncorrected | Measure the simulated image without white balance |
| Oracle | Apply Bradford correction using the exact simulated illuminant |
| Shades of Gray | Estimate the illuminant from the synthetic neutral background, then apply Bradford |
| Grey Edge | Estimate the illuminant from background gradients, then apply Bradford |

Default CCT values are 3000K, 4000K, 5000K, 6504K and 7500K. Each illuminant is tested under five deterministic conditions: clean, underexposed (0.65× encoded RGB), overexposed (1.35×), noisy (deterministic encoded-RGB read-noise approximation), and highlight-clipped (2.4× with 8-bit saturation). The seed is fixed at 42. The full default matrix contains 100 rows (5 illuminants × 5 conditions × 4 methods).

## Run

```bash
npm run benchmark:synthetic
```

The command writes a JSON result to stdout. Save it reproducibly with:

```bash
npm run benchmark:synthetic > synthetic-color-benchmark.json
```

Generate a Markdown evaluation report from that saved result:

```bash
npm run evaluate:synthetic -- synthetic-color-benchmark.json > synthetic-color-evaluation.md
```

The evaluator reports mean, median and nearest-rank P90 ΔE00, plus paired win/tie/worse counts against the uncorrected result for the same CCT and stress condition. It prints overall method summaries and per-condition summaries. It rejects duplicate rows and cases without a matching uncorrected baseline. It does not rerun the benchmark.

The result records benchmark version 2, seed, dimensions, scope, CCT, stress condition, method, recovered CIELAB value, estimated illuminant and ΔE00 against the known source color.

## Interpretation

- **Oracle** is a diagnostic upper bound for this simplified scene, not a deployable algorithm.
- **Uncorrected** measures the simulated illuminant's color shift.
- **Shades of Gray** and **Grey Edge** are evaluated using the existing production implementations.
- Report each CCT and stress condition separately. Do not hide difficult conditions in one average.
- Exposure/noise transformations are intentionally simple encoded-RGB stressors, not a physically accurate camera sensor or ISP simulation.
- The benchmark is deterministic and suitable for regression checks and algorithm comparisons on this synthetic scene.

## Explicit limitations

This is not evidence of real-world skin-tone accuracy. The synthetic scene does not reproduce camera image-signal processors, auto white balance, sensor spectral sensitivities, nonlinear tone mapping, skin subsurface scattering, makeup, specular skin, real facial geometry, or the spectral power distributions of actual lamps. A successful result establishes behavior only under the benchmark's stated assumptions.

No accuracy claim about people, devices, or cosmetic suitability should be derived from this benchmark. Human/device validation remains a separate optional future project, not a release prerequisite for this engineering benchmark.
