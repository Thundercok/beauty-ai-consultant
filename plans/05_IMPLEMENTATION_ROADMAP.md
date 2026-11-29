# 05 – Implementation Roadmap

## 1. Repository strategy
Planning branch: research/saew-color-plan.

Keep the product pipeline operational. Build SAEW-Color first as an isolated research implementation with reproducible I/O contracts. Integrate into the product only after benchmark and parity checks.

- Python/PyTorch: research, training, evaluation.
- TypeScript: existing app and eventual inference adapter.
- ONNX/portable runtime: optional after export and parity tests.

## 2. Planned research layout
research/saew_color/
- configs/
- data/ (manifests only; private images excluded)
- preprocessing/
- baselines/
- features/
- models/
- training/
- evaluation/
- ablations/
- checkpoints/ (ignored by Git)
- results/
- figures/

Application modules may later live under src/lib/beauty/saewColor/.

## 3. Milestones

### M0 – Specification and literature review
Review classical and spatial color constancy, facial skin color measurement, skin-tone estimation, uncertainty calibration, and camera adaptation. Build novelty matrix. Finalize measurement/acquisition protocol. Audit current code and reusable components.
**Exit:** specific evidence-backed gap; defined metrics and references; no unsupported novelty claims.

### M1 – Data and benchmark foundation
Create manifest schema, participant-level split generator, color conversion/measurement utilities, quality-control reports, and pilot dataset with consent/instrument references.
**Exit:** reproducible loader; split-leakage tests; documented measurement convention.

### M2 – Classical baselines
Implement Gray-World, White-Patch, Shades-of-Gray, Gray-Edge in global/local modes; Bradford/CAT16 comparisons; current product pipeline benchmark.
**Exit:** reproducible and fair baseline results.

### M3 – SAEW v1: local candidates/features
Implement facial partition, candidate estimators, feature extraction/normalization, diagnostics.
**Exit:** deterministic maps and tests for empty masks, clipped images, tiny patches, invalid inputs.

### M4 – SAEW v2: reliability fusion
Generate targets from training references; train compact MLP; compare with uniform/fixed fusion; record seeds/configs/checkpoints.
**Exit:** diagnostics and no leakage; retain learned fusion only if it improves a predeclared metric.

### M5 – Regularization and uncertainty
Implement edge-aware regularization; test boundary preservation; add uncertainty only with valid supervision; calibrate on validation.
**Exit:** ablation supports value; calibration reported; abstention threshold frozen before test.

### M6 – Final evaluation
Run untouched test, held-out camera/illumination, robustness, statistical analysis, failure cases.
**Exit:** scripts generate all tables/figures; runs traceable; no test tuning.

### M7 – Application integration
Export model; implement TypeScript adapter; compare Python/TypeScript outputs on golden fixtures; benchmark latency/memory; add fallback.
**Exit:** numerical parity within predefined tolerance; app behavior preserved; color-space and model metadata explicit.

### M8 – Manuscript
Write method, experiments, reproducibility, ethics and limitations. Verify journal scope and current indexing before submission.

## 4. Coding order
1. Color-space normalization and tests.
2. Skin mask/region partition interface.
3. Reference measurement loader.
4. Evaluation metrics.
5. Global classical baselines.
6. Local candidates.
7. Feature extraction.
8. Uniform/fixed fusion.
9. Reliability MLP.
10. Edge-aware regularization.
11. Uncertainty calibration.
12. Application integration.

Do not start with the MLP.

## 5. Reproducibility
Each run records code commit, config, dataset version/split hash, random seed, library versions, modality/color profile, checkpoint hash, and evaluation-script version. Save results as machine-readable CSV/JSON and generate paper tables from scripts.

## 6. Definition of done
Every component needs an explicit I/O contract, unit tests, invalid-input behavior, deterministic test where feasible, assumptions documentation, benchmark result, and comparison with the previous baseline.

## 7. Initial issue checklist
- [ ] Audit current colorConstancy.ts and document existing estimators/heuristics.
- [ ] Audit Bradford CAT color-space contract.
- [ ] Audit skin mask/landmark confidence outputs.
- [ ] Define RAW/linear RGB contract.
- [ ] Define participant/capture manifest.
- [ ] Implement Lab and ΔE00 evaluation.
- [ ] Implement global baselines.
- [ ] Implement local candidates.
- [ ] Define patch feature schema.
- [ ] Implement uniform/fixed fusion.
- [ ] Implement reliability MLP.
- [ ] Implement edge-aware regularization.
- [ ] Implement uncertainty calibration and abstention.
- [ ] Implement held-out camera/illumination evaluation.
- [ ] Export and parity-test inference model.