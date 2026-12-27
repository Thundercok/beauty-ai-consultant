# Honest answers: where it stands and what is next

Updated 2026-12-27. Branch `honest-answers`, from GitHub's `main` (`64fe4b1`).
The local `main` still has the old git history (before the email clean-up). Start from `origin/main` or this branch, never from local `main`.

## What a user gets now

- One photo is enough. Every step opens, and the results page shows what the photo supports.
- Each lipstick gets one answer, the same on every screen (`answerShadeAlone`): "Hợp màu / Tạm hợp / Lệch màu" when it holds on the measured skin colour and 10 shifted copies, "Khả năng hợp" / "Khả năng không hợp" when it only leans one way, else "Chưa rõ".
- One optional tap, "Da bạn gần ô nào nhất?", replaces the photo's brightness guess (`skinShadePick.ts`).
- More photos are optional and merged quietly (`photoPool.ts`). They confirm each other only when their light really differs.
- The app judges colour only and says so. No buying orders, no claims about teeth, no hidden brand or price bonus.

## Measured

Four portraits, each darkened and relit 9 times (36 photos), 175 lipsticks. "Wrong" means the opposite of the answer from the unmodified photo ("suits" for a skip, "does not suit" for a buy).

| Skin shade tapped | Lipsticks answered: fair / office / café / tan | "Suits" that were wrong | "Does not suit" that were wrong |
|---|---|---|---|
| none | 74 / 42 / 43 / 53% | 5 of 268 | 40 of 3088 |
| the right one | 95 / 88 / 85 / 83% | 0 of 977 | 59 of 4541 |
| one step off | 95 / 85 / 82 / 81% | 2 of 953 | 63 of 4443 |
| two steps off | 92 / 82 / 79 / 82% | 36 of 938 | 118 of 4338 |

Without the tap, the tan portrait got no "suits" answer at all. Two steps off is where it starts to mislead: 25 of the 36 wrong "suits" were on the tan portrait.

## Next

1. **Try it with real people**, over the full range of skin tones: do they tap a shade within one step of a measured one? Everything above depends on it.
2. Real phone photos in bad light. The test light is simulated and skips the phone's own processing.
3. The brightness limit of 3.6 L* came from one portrait. It matters less now, but set it again once there are real photos.

## How it was measured

- Real app code in the browser (Vite dev server), default `adaptive` lighting. Other lighting settings skip the brightness step and give misleading numbers.
- It finds bugs. It does not show accuracy on real people, or that a lipstick suits anyone.
- Run `verify:release` from a folder without a dot in its path. Under `.claude/` Express refuses to serve the files and the check fails with 404.
