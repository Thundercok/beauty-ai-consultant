import test from "node:test";
import assert from "node:assert/strict";
import { PERSONAL_STYLE_GUIDES, getPersonalStyleGuide } from "./personalStyleGuide";
import type { SeasonName } from "./types";

const ALL_12_SEASONS: SeasonName[] = [
  "Light Spring",
  "Warm Spring",
  "Bright Spring",
  "Light Summer",
  "Cool Summer",
  "Soft Summer",
  "Warm Autumn",
  "Soft Autumn",
  "Deep Autumn",
  "Bright Winter",
  "Cool Winter",
  "Deep Winter",
];

const HEX_REGEX = /^#[0-9A-Fa-f]{6}$/;

test("PERSONAL_STYLE_GUIDES covers all 12 seasons with complete Hair, Outfit, and Jewelry swatches", () => {
  for (const season of ALL_12_SEASONS) {
    const guide = getPersonalStyleGuide(season);
    assert.equal(guide.season, season);
    assert.ok(guide.editorialSubtitleVi.length > 5);

    assert.equal(guide.hair.best.length, 4, `${season} should have 4 best hair shades`);
    assert.equal(guide.hair.avoid.length, 2, `${season} should have 2 avoid hair shades`);
    guide.hair.best.forEach((h) => assert.match(h.hex, HEX_REGEX));
    guide.hair.avoid.forEach((h) => assert.match(h.hex, HEX_REGEX));

    assert.equal(guide.outfit.best.length, 6, `${season} should have 6 outfit swatches`);
    assert.equal(guide.outfit.avoid.length, 3, `${season} should have 3 avoid outfit swatches`);
    guide.outfit.best.forEach((o) => assert.match(o.hex, HEX_REGEX));
    guide.outfit.avoid.forEach((o) => assert.match(o.hex, HEX_REGEX));

    assert.match(guide.jewelry.primaryMetal.hex, HEX_REGEX);
    assert.match(guide.jewelry.secondaryMetal.hex, HEX_REGEX);
    assert.match(guide.jewelry.avoidMetal.hex, HEX_REGEX);
    assert.ok(guide.jewelry.pearlAndStoneVi.length > 5);
    assert.ok(guide.jewelry.eyewearFrameVi.length > 5);
  }
  assert.equal(Object.keys(PERSONAL_STYLE_GUIDES).length, 12);
});

test("Warm seasons recommend gold primary metals while Cool seasons recommend silver/platinum", () => {
  const warmSeasons: SeasonName[] = ["Warm Spring", "Warm Autumn", "Deep Autumn"];
  const coolSeasons: SeasonName[] = ["Cool Summer", "Cool Winter", "Bright Winter"];

  for (const season of warmSeasons) {
    assert.match(getPersonalStyleGuide(season).jewelry.primaryMetal.name.toLowerCase(), /vàng/);
  }
  for (const season of coolSeasons) {
    assert.match(getPersonalStyleGuide(season).jewelry.primaryMetal.name.toLowerCase(), /bạc|bạch kim/);
  }
});
