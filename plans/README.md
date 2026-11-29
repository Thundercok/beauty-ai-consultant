# SAEW-Color Research Plan

**Status:** Planning only. No implementation, dataset validation, performance result, or novelty claim is established.

## Objective
Develop SAEW-Color (Spatially Adaptive Evidence-Weighted Color Constancy), a hybrid classical-CV and lightweight-learning method for robust facial skin color estimation under varying illumination.

## Document map
- [01 – Research proposal](01_RESEARCH_PROPOSAL.md): research question, hypotheses, scope and candidate contributions.
- [02 – Technical specification](02_TECHNICAL_SPEC.md): mathematical formulation, architecture, training and module contracts.
- [03 – Data collection protocol](03_DATA_COLLECTION_PROTOCOL.md): acquisition, ground truth, consent, privacy and dataset schema.
- [04 – Experiment plan](04_EXPERIMENT_PLAN.md): baselines, splits, metrics, ablations and statistics.
- [05 – Implementation roadmap](05_IMPLEMENTATION_ROADMAP.md): repository integration, milestones and acceptance criteria.
- [06 – Risks and publication](06_RISKS_AND_PUBLICATION.md): threats to validity, literature positioning and journal strategy.

## Selected approach
Hybrid classical CV + lightweight learning. Classical estimators generate interpretable local illuminant candidates. A compact MLP estimates candidate reliability. Spatial fusion generates an illumination map. The model does not directly regress final skin color from pixels in version 1.

## Non-negotiable rules
1. Do not claim universal recovery of physical skin reflectance from a single JPEG.
2. Prefer RAW or linearized RGB for the primary controlled experiment; evaluate JPEG separately.
3. Do not use nationality or ethnicity as a proxy for reflectance or illumination.
4. Split by participant before deriving patches, crops, or augmentations.
5. Keep illuminant ground truth separate from skin-color ground truth.
6. A ColorChecker at one scene location is not automatically local illuminant ground truth for the whole face.
7. Do not call a score probability of correctness unless calibrated and validated.
8. Do not claim novelty until a structured literature review and experiments support it.
9. Keep research code independently benchmarkable and do not destabilize the product pipeline.

## Branch
Planning branch: research/saew-color-plan. Implementation should begin after the research specification and acquisition protocol are reviewed.