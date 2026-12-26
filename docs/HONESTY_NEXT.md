# Honest answers: where it stands and what is next

Parked 2026-12-27. Branch `honest-answers`, started from GitHub's `main` (`64fe4b1`). Not pushed, not merged.
The local `main` still has the old git history (before the email clean-up). Start from `origin/main` or this branch, never from local `main`.

## Done on this branch

- `bun.lock` matches `package.json` again. Until this is pushed, CI and the Pages deploy fail and the live site stays on an older version.
- A verdict, score or "Chốt được" shows only when it is the same on the measured skin colour and 10 shifted copies (`shadeStability.ts`). Otherwise "Chưa rõ".
- Extra photos are optional and merged quietly (`photoPool.ts`). Photos confirm each other only when their light really differs.
- Every step opens with any usable photo. The results page shows what the photo supports (`heldAnswers.ts`).
- 269 tests pass.

## Why it is not ready

The limits (3.6 L* uncertainty, +-28 L* shift) were set on one fair-skinned portrait. On the app's other three they do not fit:

| Portrait | Brightness uncertainty | Lipsticks with a verdict now (of 175) | Estimate with both changes below |
|---|---|---|---|
| `data/sample_face.jpg` (fair) | 2.1 | 110 | 172 |
| office | 3.4 | 84 | 159 |
| café | 5.0 | 23 | 135 |
| tan, outdoors | 5.8 | 11 | 124 |

- From one photo the app often cannot tell darker skin from a darker picture. People with darker skin would mostly see "Chưa rõ", which is unfair to them. More photos in ordinary light may not fix it.
- The limit is also too strict for some: relit office photos at 3.6-4.5 were at most 3.7 dE00 off.

## Next, in this order

1. **Softer answers.** Over the 11 colours: never "buy" gives "khả năng không hợp", never "skip" gives "khả năng hợp", a mix gives "Chưa rõ". Keep the firm verdict when all 11 agree.
2. **One tap for skin shade.** The user picks the closest of a few skin swatches, and that replaces the brightness guess. The estimate above assumes the pick is within +-6 L*. **That is not tested:** try it with real people, over the full range of skin tones, before relying on it.
3. **Set the limits again on all four portraits**, then on real photos. The results panel should also list shades that clearly do not suit, and sit at the top of the page (it is at the bottom now).
4. **Pushy or unsupported wording.**
   - `prePurchaseChecker.ts`: "yên tâm chốt đơn", "an toàn để mua", "đỡ phí tiền".
   - `honestMakeupAudit.ts`: "mua không phí tiền", "đừng mua màu này", the claims about teeth looking whiter or yellower.
   - `multiPhotoCheck.ts`: "bạn có thể yên tâm chọn son".
5. **Scores that do not mean what they say** (`prePurchaseChecker.ts`).
   - `catalogToMatchedProduct` calls a shade "Exact Match" from its score, not from dE00 as the docs require.
   - `similarityPct` never goes below 40%, even for unrelated colours.
   - Popular brands and cheaper products get a hidden ranking bonus.
   - `sampleSwatchColorFromRgba` returns a made-up colour when it reads no pixels.
   - A colour picked from a shop picture is treated as the real product colour.

## How it was measured

- Real app code in the browser (Vite dev server), default `adaptive` lighting. Other lighting settings skip the brightness step and give misleading numbers.
- The four portraits, relit in linear light: 2500-9000 K, 12-100% brightness, some green or magenta cast, side shadow and noise. "Error" is dE00 against the same portrait's own unmodified photo.
- **Limits of this:** four portraits, simulated light, no phone camera processing. It finds bugs. It does not show accuracy on real people, or that a lipstick suits anyone.
- Run `verify:release` from a folder without a dot in its path. Under `.claude/` Express refuses to serve the files and the check fails with 404.
