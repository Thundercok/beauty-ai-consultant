# Product catalog notes

## OFÉLIA and SUGARPLUM lipstick additions

Added the current SUGARPLUM MistyNow Blurring Tint shades 01–15 and OFÉLIA Lolli Glow Tint shades GT14–GT18 from the brand's product pages:

- [MistyNow Blurring Tint](https://shop.ofelia.vn/products/mistynow-blurring-tint)
- [Lolli Glow Tint](https://ofelia.vn/products/lolli-glow-tint)
- [Lolli Glow Tint mini](https://ofelia.vn/products/lolli-glow-tint-mini-size-1g)
- [MistyNow shade descriptions](https://thegioiskinfood.com/products/son-tint-li-thuan-chay-ofelia-sugarplum-mistynow-blurring-tint/)

The catalog's `hex_color` values are approximate display swatches inferred from the published shade descriptions and swatch images. They are not manufacturer-supplied color measurements and should be replaced with measured swatches when available. Product names, shade codes, and shade descriptions are sourced from the linked product pages.

## Medium-to-deep foundation shades (153 rows, added 2026-12-01)

Before this, all 53 foundation shades were in the "Very Light" ITA band (> 55°). These rows add the Light, Intermediate, Tan, Brown and Dark bands for product lines whose brands the catalog already carries.

- **Source:** The Pudding, "The Naked Truth" (2021), [`foundation-names/allShades.csv`](https://github.com/the-pudding/data/tree/master/foundation-names), MIT license, commit `b82e60f0f135f65255602dce5dbc655167ffc117`, file SHA-256 `2b2d72010426010c0d460a42b613ec83ce5e70f535fffe751849f05bd4fb87e5`. The source file is not committed here.
- **What the hex means:** the most common colour in each Sephora/Ulta US swatch image, scraped in January 2021. It is a product photo, not a spectrophotometer reading, and some shades may since have been reformulated or discontinued.
- **How the rows were made:** `npx tsx scripts/import-pudding-foundations.ts <allShades.csv>`. The script:
  - drops duplicate rows, shade codes that appear with two different hex values, and shades that share an identical hex with another shade;
  - keeps only shades with ITA ≤ 55°;
  - skips rows already in the catalog.
- **Quality gate per product line:** Spearman ρ between position on the retailer page and L* must be ≤ −0.90, with at least 10 shades and at most 3 conflicting codes.
  - Included: Maybelline Fit Me Matte + Poreless (31), Estée Lauder Double Wear (49), NARS Natural Radiant Longwear (29), Shiseido Synchro Skin Self-Refreshing (13), L'Oréal Infallible Fresh Wear (31).
  - Skipped: YSL All Hours (ρ −0.88), Armani Luminous Silk (ρ −0.43, 6 conflicting codes), Dior Forever Skin Glow (4 conflicting codes).
- **Undertone:** taken from the brand's C/N/W shade-code letter where one exists, otherwise from the retailer description (neutral or olive → Neutral; pink, rosy or cool → Cool; golden, yellow, peach or warm → Warm). Left blank when neither gives one (55 rows).
- **`best_seasons`:** left blank on purpose rather than guessed.
- **Not checked:** which of these shades are actually sold in Vietnam. Prices and availability were not sourced.
