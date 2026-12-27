import test from "node:test";
import assert from "node:assert/strict";
import {
  SHADE_STABILITY_VARIANT_COUNT,
  answerShadeStability,
  answerShadeStabilityCached,
  buildShiftedReports,
  evaluateStableMakeupAudit,
  hardBlockReason,
  judgeShadeStability,
  judgeShadeStabilityCached,
} from "./shadeStability";
import { blendTargetColorsLab } from "./productMatcher";
import { makeSyntheticReport } from "./testFixtures";

test("builds exactly 10 shifted copies with the specified shifts", () => {
  const report = makeSyntheticReport({ brightnessUncertaintyL: 3 });
  const copies = buildShiftedReports(report);
  assert.equal(copies.length, 10);
  assert.equal(SHADE_STABILITY_VARIANT_COUNT, 11);
  const shifts = copies.map((c) => [c.shift.dL, c.shift.dA, c.shift.dB].join(","));
  const expected = [
    "6,0,0", "-6,0,0", "0,3,0", "0,-3,0", "0,0,4", "0,0,-4",
    "6,0,4", "6,0,-4", "-6,0,4", "-6,0,-4",
  ];
  assert.deepEqual([...shifts].sort(), [...expected].sort());
});

test("shifted copies rebuild skin, season and blended targets like the pipeline", () => {
  const report = makeSyntheticReport({ brightnessUncertaintyL: 3 });
  const up = buildShiftedReports(report).find((c) => c.shift.dL === 6 && c.shift.dA === 0 && c.shift.dB === 0)!;
  assert.ok(Math.abs(up.report.skinMetrics.L_star - (report.skinMetrics.L_star + 6)) < 0.01);
  assert.ok(Math.abs(up.report.lipMetrics.lipBaseLab[0] - (report.lipMetrics.lipBaseLab[0] + 6)) < 0.01);
  const sum = Object.values(up.report.season.probabilities).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
  assert.deepEqual(up.report.blendedTargets, blendTargetColorsLab(up.report.season.probabilities));
  // original untouched
  assert.equal(report.skinMetrics.L_star, 65);
});

test("verdict holds only when all 11 evaluations give the same tier", () => {
  const report = makeSyntheticReport({});
  let calls = 0;
  const same = judgeShadeStability(report, () => {
    calls++;
    return "buy";
  });
  assert.equal(calls, 11);
  assert.equal(same.holds, true);
  assert.equal(same.tier, "buy");

  let n = 0;
  const diff = judgeShadeStability(report, () => (++n === 7 ? "skip" : "buy"));
  assert.equal(diff.holds, false);
  assert.equal(diff.tier, null);
  assert.ok(diff.reasonVi && diff.reasonVi.length > 0 && diff.reasonVi.length < 120);
});

test("the measured colour itself counts: a flip only on the original is unclear", () => {
  const report = makeSyntheticReport({});
  const r = judgeShadeStability(report, (rep) => (rep === report ? "skip" : "buy"));
  assert.equal(r.holds, false);
});

test("results are cached per report and key, and lazy", () => {
  const a = makeSyntheticReport({});
  const b = makeSyntheticReport({});
  let calls = 0;
  const f = () => {
    calls++;
    return "buy";
  };
  assert.equal(calls, 0);
  judgeShadeStabilityCached(a, "x", f);
  judgeShadeStabilityCached(a, "x", f);
  assert.equal(calls, 11);
  judgeShadeStabilityCached(a, "y", f);
  assert.equal(calls, 22);
  judgeShadeStabilityCached(b, "x", f);
  assert.equal(calls, 33);
});

test("hard block: no skin or rejected validity, nothing else", () => {
  const report = makeSyntheticReport({});
  assert.equal(hardBlockReason(report, null), null);
  assert.equal(hardBlockReason(report, { status: "warn", reason: "few_skin_pixels", message: "x" }), null);
  assert.equal(hardBlockReason(report, { status: "reject", reason: "no_face", message: "x" })?.kind, "validity");
  const noSkin = {
    ...report,
    skinEvidence: { verifiedSkinPixels: 0, faceRegionPixels: 100, usedRegionFallback: true },
  };
  assert.equal(hardBlockReason(noSkin, null)?.kind, "no_skin");
});

/** tierOf that returns `first` for the measured report and `rest[i]` for the i-th shifted copy. */
function scripted<T extends string>(report: object, first: T, rest: T[]) {
  let i = 0;
  let calls = 0;
  const f = (r: object): T => {
    calls++;
    return r === report ? first : rest[i++ % rest.length];
  };
  return { f, calls: () => calls };
}

test("answer: all 11 agree is firm and keeps its tier, for every tier", () => {
  const report = makeSyntheticReport({});
  for (const tier of ["buy", "consider", "skip"] as const) {
    const a = answerShadeStability(report, () => tier);
    assert.equal(a.kind, "firm");
    assert.equal(a.tier, tier);
    assert.equal(a.reasonVi, null);
  }
});

test("answer: none is buy gives unlikely, none is skip with a buy gives likely, else unclear", () => {
  const report = makeSyntheticReport({});
  const run = (first: string, rest: string[]) => answerShadeStability(report, scripted(report, first, rest).f as never);
  assert.equal(run("skip", ["consider"]).kind, "unlikely");
  assert.equal(run("consider", ["skip"]).kind, "unlikely");
  assert.equal(run("buy", ["consider"]).kind, "likely");
  assert.equal(run("consider", ["consider", "consider", "buy"]).kind, "likely");
  assert.equal(run("buy", ["skip"]).kind, "unclear");
  assert.equal(run("buy", ["consider", "skip"]).kind, "unclear");
  for (const kind of ["likely", "unlikely", "unclear"] as const) {
    const a = run(kind === "unlikely" ? "skip" : "buy", [kind === "unclear" ? "skip" : "consider"]);
    assert.equal(a.tier, null);
    assert.ok(a.reasonVi && a.reasonVi.length < 120);
  }
});

test("answer: needs every tier, no early stop", () => {
  const report = makeSyntheticReport({});
  const s = scripted(report, "buy", ["skip"]);
  answerShadeStability(report, s.f as never);
  assert.equal(s.calls(), SHADE_STABILITY_VARIANT_COUNT);
});

test("answer: untrusted brightness never gives a firm buy, but firm consider and skip stay", () => {
  const bad = makeSyntheticReport({ brightnessUncertaintyL: 6 });
  assert.equal(answerShadeStability(bad, () => "buy").kind, "likely");
  assert.equal(answerShadeStability(bad, () => "consider").kind, "firm");
  assert.equal(answerShadeStability(bad, () => "skip").kind, "firm");
  assert.equal(answerShadeStability(makeSyntheticReport({}), () => "buy").kind, "firm");
});

test("answer: cached per report and key, once per 11 tiers", () => {
  const a = makeSyntheticReport({});
  let calls = 0;
  const f = () => {
    calls++;
    return "buy";
  };
  answerShadeStabilityCached(a, "x", f);
  answerShadeStabilityCached(a, "x", f);
  assert.equal(calls, 11);
  answerShadeStabilityCached(a, "y", f);
  assert.equal(calls, 22);
});

test("stable makeup audit carries the answer, and unclear means not firm", () => {
  const report = makeSyntheticReport({});
  const out = evaluateStableMakeupAudit({
    report,
    lipstick: null,
    renderedLipHex: "#B56A78",
    lipThickness: 1,
    blushEnabled: false,
  });
  assert.ok(["firm", "likely", "unlikely", "unclear"].includes(out.answer.kind));
  assert.equal(out.unclear, out.answer.kind !== "firm");
  if (out.answer.kind === "firm") assert.ok(["buy", "consider", "skip"].includes(out.answer.tier));
});
