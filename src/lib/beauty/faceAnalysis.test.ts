import assert from "node:assert/strict";
import test from "node:test";

import { buildSkinMetrics, classifyItaCategory } from "./faceAnalysis";
import { translateItaCategory } from "./viLabels";

test("ITA bands use colorimetric labels without Fitzpatrick phototype equivalence", () => {
  const cases = [
    { lStar: 70, bStar: 10, category: "Very Light" },
    { lStar: 60, bStar: 10, category: "Light" },
    { lStar: 56, bStar: 10, category: "Intermediate" },
    { lStar: 53, bStar: 10, category: "Tan" },
    { lStar: 50, bStar: 10, category: "Brown" },
    { lStar: 40, bStar: 10, category: "Dark" },
  ];

  for (const item of cases) {
    const result = classifyItaCategory(item.lStar, item.bStar);
    assert.equal(result.category, item.category);
    assert.equal(/Fitzpatrick|phototype/i.test(result.category), false);
  }
});

test("skin metrics preserve the ITA band without phototype wording", () => {
  const metrics = buildSkinMetrics(80, 8, 10, 0.4, 0.2, 120, "test");
  assert.equal(metrics.ITA_category, "Light");
  assert.equal(/Fitzpatrick|phototype/i.test(metrics.ITA_category), false);
});

test("ITA labels translate to neutral Vietnamese color descriptions", () => {
  assert.equal(translateItaCategory("Very Light"), "Da rất sáng");
  assert.equal(translateItaCategory("Intermediate"), "Da trung bình sáng");
  assert.equal(translateItaCategory("Tan"), "Da rám nắng");
  assert.equal(translateItaCategory("Brown"), "Da nâu");
  assert.equal(translateItaCategory("Dark"), "Da sẫm");
  assert.equal(translateItaCategory("unknown"), "Chưa xác định nhóm ITA");
});
