import test from "node:test";
import assert from "node:assert/strict";
import {
  applySaundersonCorrection,
  kubelkaMunkLipBlend,
  resolveLipFinishOptics,
} from "./kubelkaMunk";

test("applySaundersonCorrection stays bounded in [0, 1) and increases monotonically with internal reflectance", () => {
  const samples = [0, 0.05, 0.2, 0.5, 0.85, 0.99];
  const outputs = samples.map((r) => applySaundersonCorrection(r, 0.04, 0.48, true));

  for (let i = 0; i < outputs.length; i++) {
    assert.ok(Number.isFinite(outputs[i]), `Output ${outputs[i]} must be finite`);
    assert.ok(outputs[i] >= 0 && outputs[i] < 1, `Output ${outputs[i]} must stay in [0, 1)`);
    if (i > 0) {
      assert.ok(
        outputs[i] > outputs[i - 1],
        `Expected monotonic increase: ${outputs[i]} > ${outputs[i - 1]}`
      );
    }
  }

  // Without surface specular, zero internal reflectance returns zero
  assert.equal(applySaundersonCorrection(0, 0.05, 0.52, false), 0);
  // With surface specular, zero internal reflectance returns k1
  assert.ok(Math.abs(applySaundersonCorrection(0, 0.05, 0.52, true) - 0.05) < 1e-6);
});

test("resolveLipFinishOptics distinguishes glossy finishes from matte and lip-clay finishes", () => {
  const gloss = resolveLipFinishOptics("Mirror Gloss");
  const juicy = resolveLipFinishOptics("Juicy Tint");
  const matte = resolveLipFinishOptics("Matte Lipstick");
  const clay = resolveLipFinishOptics("Lip Clay / Mud");

  assert.ok(gloss.specularGloss > juicy.specularGloss);
  assert.ok(juicy.specularGloss > matte.specularGloss * 5);
  assert.ok(gloss.k1 > matte.k1);
  assert.ok(gloss.k2 > matte.k2);
  assert.ok(matte.creaseRetention > gloss.creaseRetention);
  assert.ok(clay.edgeSoftness > gloss.edgeSoftness);
});

test("kubelkaMunkLipBlend with Saunderson correction is deterministic and NaN-safe for extreme black pigments", () => {
  const substrate: [number, number, number] = [184, 122, 118];
  const blackPigment: [number, number, number] = [0, 0, 0];

  const a = kubelkaMunkLipBlend(substrate, blackPigment, {
    textureType: "Matte Lipstick",
    thickness: 1.5,
    applySaunderson: true,
    includeSurfaceSpecular: false,
  });
  const b = kubelkaMunkLipBlend(substrate, blackPigment, {
    textureType: "Matte Lipstick",
    thickness: 1.5,
    applySaunderson: true,
    includeSurfaceSpecular: false,
  });

  assert.deepEqual(a, b);
  for (const ch of a) {
    assert.ok(Number.isFinite(ch) && ch >= 0 && ch <= 255);
  }

  // Dark rich berry shade should stay deeper with Saunderson internal reflection (without flat k1 washout)
  const berry: [number, number, number] = [138, 36, 52];
  const rawKm = kubelkaMunkLipBlend(substrate, berry, {
    textureType: "Juicy Tint",
    thickness: 0.9,
    applySaunderson: false,
  });
  const saundersonDiffuse = kubelkaMunkLipBlend(substrate, berry, {
    textureType: "Juicy Tint",
    thickness: 0.9,
    applySaunderson: true,
    includeSurfaceSpecular: false,
  });
  const rawLuma = 0.2126 * rawKm[0] + 0.7152 * rawKm[1] + 0.0722 * rawKm[2];
  const saundersonLuma =
    0.2126 * saundersonDiffuse[0] + 0.7152 * saundersonDiffuse[1] + 0.0722 * saundersonDiffuse[2];
  assert.ok(
    saundersonLuma < rawLuma,
    `Saunderson internal multiple-reflection diffuse term (${saundersonLuma.toFixed(1)}) should deepen diffuse reflectance vs raw KM (${rawLuma.toFixed(1)})`
  );
});
