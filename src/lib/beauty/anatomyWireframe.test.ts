import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEditorialCalloutLayouts,
  buildFaceAnatomyWireframe,
} from "./anatomyWireframe.ts";
import type { SpotlightZoneId } from "./faceSpotlight.ts";
import type { FaceLandmarksBox } from "./types.ts";

const ALL_ZONES: SpotlightZoneId[] = [
  "eyes",
  "undereye",
  "nose",
  "cheek_jaw",
  "lips",
  "skin_cheek",
  "hair_frame",
];

const DEFAULT_BOX: FaceLandmarksBox = {
  centerX: 0.5,
  centerY: 0.48,
  faceWidth: 0.42,
  faceHeight: 0.56,
  lipCenterY: 0.66,
  lipWidth: 0.14,
  jawRatio: 0.78,
  foreheadRatio: 0.88,
};

function makeFake468Landmarks(w: number, h: number): Array<[number, number, number]> {
  const arr: Array<[number, number, number]> = [];
  for (let i = 0; i < 478; i++) {
    const angle = (i / 478) * Math.PI * 2;
    const x = w * 0.5 + Math.cos(angle) * (w * 0.18 + (i % 7) * 2);
    const y = h * 0.48 + Math.sin(angle) * (h * 0.24 + (i % 5) * 2);
    arr.push([x, y, 0]);
  }
  // Place key landmarks accurately inside portrait frame
  arr[10] = [w * 0.5, h * 0.22, 0];
  arr[152] = [w * 0.5, h * 0.74, 0];
  arr[234] = [w * 0.29, h * 0.48, 0];
  arr[454] = [w * 0.71, h * 0.48, 0];
  arr[127] = [w * 0.31, h * 0.36, 0];
  arr[356] = [w * 0.69, h * 0.36, 0];
  arr[54] = [w * 0.33, h * 0.29, 0];
  arr[284] = [w * 0.67, h * 0.29, 0];
  arr[172] = [w * 0.34, h * 0.63, 0];
  arr[397] = [w * 0.66, h * 0.63, 0];
  arr[33] = [w * 0.37, h * 0.43, 0];
  arr[133] = [w * 0.45, h * 0.43, 0];
  arr[362] = [w * 0.55, h * 0.43, 0];
  arr[263] = [w * 0.63, h * 0.43, 0];
  arr[346] = [w * 0.62, h * 0.49, 0];
  arr[278] = [w * 0.55, h * 0.54, 0];
  arr[291] = [w * 0.57, h * 0.64, 0];
  arr[123] = [w * 0.34, h * 0.54, 0];
  return arr;
}

test("buildFaceAnatomyWireframe builds finite 7-zone editorial mesh from 468 neural landmarks", () => {
  const wf = buildFaceAnatomyWireframe({
    width: 800,
    height: 1000,
    neuralLandmarks: makeFake468Landmarks(800, 1000),
    box: DEFAULT_BOX,
    faceShape: "Heart",
    foreheadHairline: {
      hairlineY: 190,
      foreheadTopCurve: [[280, 230], [400, 210], [520, 230]],
      hairlineCurve: [[275, 200], [400, 185], [525, 200]],
      confidence: 0.9,
      hairlineDetected: true,
    } as never,
  });

  assert.equal(wf.hasNeuralLandmarks, true);
  assert.ok(wf.basePolylines.length >= 20);
  assert.ok(wf.baseNodes.length >= 20);
  assert.ok(wf.midline.d.startsWith("M ") && wf.midline.length > 0);
  assert.equal(wf.hairlineCurve.length, 3);

  for (const zoneId of ALL_ZONES) {
    const hl = wf.zoneHighlights[zoneId];
    assert.ok(hl, `missing highlight for ${zoneId}`);
    assert.ok(hl.paths.length >= 2, `${zoneId} should have multiple wireframe paths`);
    assert.ok(hl.nodes.length >= 2, `${zoneId} should have joint nodes`);
    assert.ok(Number.isFinite(hl.anchor.x) && Number.isFinite(hl.anchor.y));
    assert.ok(hl.labelVi.length > 0);

    for (const seg of hl.paths) {
      assert.ok(seg.d.includes("M "));
      assert.ok(!seg.d.includes("NaN") && !seg.d.includes("Infinity"));
      assert.ok(Number.isFinite(seg.length) && seg.length > 0);
    }
  }
});

test("buildFaceAnatomyWireframe synthesizes clean geometric cage fallback without neural landmarks", () => {
  const wf = buildFaceAnatomyWireframe({
    width: 600,
    height: 800,
    neuralLandmarks: null,
    box: DEFAULT_BOX,
    faceShape: "Oval",
  });

  assert.equal(wf.hasNeuralLandmarks, false);
  assert.ok(wf.basePolylines.length >= 12);
  assert.ok(wf.hairlineCurve.length >= 3);

  for (const zoneId of ALL_ZONES) {
    const hl = wf.zoneHighlights[zoneId];
    assert.ok(hl.paths.length >= 2);
    for (const seg of hl.paths) {
      assert.ok(!seg.d.includes("NaN") && seg.length > 0);
    }
  }
});

test("buildEditorialCalloutLayouts separates same-side callouts inside safe viewBox margins", () => {
  const wf = buildFaceAnatomyWireframe({
    width: 800,
    height: 1000,
    neuralLandmarks: makeFake468Landmarks(800, 1000),
    box: DEFAULT_BOX,
    faceShape: "Heart",
  });

  const vb = { x: 80, y: 80, w: 640, h: 820 };
  const layouts = buildEditorialCalloutLayouts({
    wireframe: wf,
    zones: ["undereye", "nose", "lips"],
    viewBox: vb,
    scaleFactor: 0.75,
  });

  assert.equal(layouts.length, 3);
  for (const item of layouts) {
    assert.ok(!item.leaderD.includes("NaN"));
    assert.ok(item.end.x >= vb.x && item.end.x <= vb.x + vb.w);
    assert.ok(item.end.y >= vb.y + 40 && item.end.y <= vb.y + vb.h - 40);
    assert.ok(item.labelX >= vb.x && item.labelX <= vb.x + vb.w);
  }

  // Same-side callouts must be separated vertically without overlap
  const rightSide = layouts.filter((l) => l.side === "right").sort((a, b) => a.end.y - b.end.y);
  for (let i = 1; i < rightSide.length; i++) {
    assert.ok(
      rightSide[i].end.y - rightSide[i - 1].end.y >= 45,
      `expected vertical separation on right side, got ${rightSide[i].end.y - rightSide[i - 1].end.y}`
    );
  }
});
