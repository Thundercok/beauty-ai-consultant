# Vietnam-First Product Requirements & Market Risks

**Status:** Accepted product direction; implementation not started  
**Audience:** Product, design, frontend, computer vision, catalog/data  
**Principle:** Build for Vietnamese users first, validate with real users, and do not treat European or North American beauty conventions as universal defaults.

This document records four high-priority product concerns raised from the intended customer experience. These are product requirements and risks, not claims that the current implementation already satisfies them.

## 1. iPhone camera opens a video-style interface instead of a photo capture flow

**User problem**

On iPhone, opening the camera currently appears to show a video-oriented/live-video interface rather than a clear still-photo capture experience. This is confusing for a product whose primary input is a portrait photo for analysis.

**Expected experience**

- The primary action is clearly **Take photo**, not record video.
- The user sees a live camera preview, framing guidance, and a single shutter button.
- Tapping the shutter captures one still image and opens a review/retake/confirm step.
- No video recording, video timeline, or video permission language is shown unless a separately scoped video feature is intentionally introduced.
- Upload from Photos remains available as an equivalent fallback.
- The experience is tested on real iPhones and iOS Safari, including the installed PWA if supported.

**Implementation investigation**

- Audit the camera component, capture state machine, media constraints, and all iOS-specific branches.
- Verify whether the current screen is actually using a video element as a live preview (which is normal for camera capture) but presenting video controls or a video-oriented interaction by mistake.
- Confirm capture uses a still frame from the preview (e.g. canvas/image blob) and that the resulting file is treated as an image.
- Check permission denial, camera unavailable, front/back camera switching, orientation, safe areas, and interrupted sessions.
- Do not assume desktop Chrome behavior predicts iOS Safari behavior.

**Acceptance criteria**

1. On a supported iPhone, the user can open the front camera and take a still photo with one obvious shutter action.
2. The captured still can be reviewed, retaken, or confirmed before analysis.
3. No video recording UI or video upload is accidentally triggered.
4. If camera access fails, the user receives a useful explanation and can select a photo instead.
5. QA records device model, iOS version, browser/PWA mode, and outcome.

**Priority:** P0 — blocks trust in the core capture journey.

## 2. Vietnam-first and Asian-context beauty standards

**Product risk**

A generic beauty model or recommendation system can silently encode a narrow European/North American aesthetic: preferred skin lightness, face proportions, lip colors, makeup styles, hair textures, and what counts as a flattering result. This is not a neutral default. If the app assumes that lighter skin, a particular face shape, or Western makeup trends are inherently better, Vietnamese users may receive irrelevant or alienating advice.

At the same time, **“Asian beauty standard” is not one standard**. Vietnam itself has substantial variation by region, age, personal taste, skin tone, undertone, facial features, hair texture, budget, and everyday context. The product must not replace one universal ideal with another.

**Required product direction**

- Make the experience **Vietnam-first**, not “European defaults translated into Vietnamese”.
- Treat skin lightness, facial geometry, lip fullness, and other appearance traits as descriptive inputs, never as beauty scores or measures of attractiveness.
- Do not rank users against a single ideal face, ideal skin tone, or ideal lip shape.
- Recommendations should reflect user goals and context: natural daily makeup, office/school, event, bridal, bold/editorial, local trends, climate, comfort, and budget.
- Include a broad range of Vietnamese-relevant skin tones, undertones, lip pigmentation, facial features, and hair types in design reviews and validation.
- Do not assume all Vietnamese users want pale/pink makeup, nor that all Asian users share the same preferences.
- Let users override inferred undertone, season, face-shape tendency, and style preference.
- Explain why a shade or look is suggested; allow users to compare alternatives rather than presenting one “correct” answer.
- Avoid skin whitening or colorist language. Never frame darker skin as a defect to correct.

**Lipstick and makeup requirements**

- Build shade guidance around actual product swatches and real-world wear evidence where available, not only a theoretical target skin color.
- Account for natural lip pigmentation, opacity, formula/finish, layering, lighting, and the difference between a digital swatch and the result on lips.
- Separate color similarity from suitability, popularity, and personal preference.
- Include Vietnamese user testing across varied lip pigmentation and skin-tone ranges before claiming that recommendations work well for Vietnamese users.

**Validation requirements**

- Recruit consenting Vietnamese participants with varied skin tones, undertones, natural lip pigmentation, ages (18+ for research participation), and makeup preferences.
- Collect preference feedback rather than defining a single attractiveness ground truth.
- Report performance and user satisfaction by relevant cohort; do not hide poor performance in aggregate averages.
- Include qualitative review with Vietnamese makeup users and practitioners.
- Keep participant images private and follow the existing data-governance requirements in the CV validation plan.

**Acceptance criteria**

1. The app contains no universal attractiveness score or skin-lightness objective.
2. Core recommendations can be overridden and explain their reasoning.
3. Product/design review includes Vietnamese users with varied appearances and preferences.
4. Lipstick and makeup claims are backed by user testing, not only colorimetric calculations.
5. Marketing copy does not claim “perfect for Asian skin” without a defined, measured population and evidence.

**Priority:** P0 — foundational positioning and user trust; audit alongside feature work.

## 3. Product database freshness, coverage, and update operations

**User problem**

The product catalog is perceived as outdated and too limited. A static catalog can become inaccurate quickly as shades are discontinued, prices change, products sell out, and new local launches appear. A catalog that looks large but contains stale or unverifiable information damages trust.

**Required product direction**

Move from a one-time bundled CSV mindset toward a maintainable catalog with a repeatable update workflow. Keep the current static-first architecture unless a measured product need justifies a backend; do not introduce a fragile scraper as the default solution.

**Catalog data requirements**

Each product and variant should have, where available:

- Stable product ID, brand, product name, category, and product-line identity.
- Exact shade/variant name and shade code; do not merge distinct shades into one generic product.
- Official product page and source/retailer references.
- Vietnam availability, seller/retailer, displayed price, currency, and last-checked timestamp.
- Stock/availability status only when a reliable source provides it.
- Formula/finish, coverage/opacity, texture, and relevant ingredient/claim metadata only when verified.
- Swatch images and provenance/usage rights.
- Source confidence and data-quality status.

**Update workflow requirements**

- Prefer official brand feeds/pages, authorized retailer feeds, affiliate/catalog APIs where permitted, and curated manual submissions with provenance.
- Do not bypass access controls, violate website terms, or rely on brittle scraping as the sole source.
- Build a repeatable import/validation process (CSV or JSON initially) with schema validation, duplicate detection, variant matching, and change reports.
- Track `last_verified_at`, source URL, and field-level provenance where practical.
- Mark stale prices and stock as **unverified** rather than presenting old values as current.
- Separate catalog metadata updates from user-facing releases so content can be refreshed without waiting for a full app redesign.
- Maintain an editorial review queue for new brands, products, shade names, and suspicious entries.

**Suggested freshness policy (initial targets; confirm with operations)**

- Price and stock: refresh at least every 7 days where a reliable source exists; show the check date and mark older values as unverified.
- Product identity, shade/variant, and official URLs: review at least every 30 days and when a source reports a change.
- Broken links and discontinued items: flag during each import; remove from recommendations only after review or clear evidence.
- New product coverage: prioritize brands and products requested by Vietnamese users, not catalog size for its own sake.

**Acceptance criteria**

1. Users can see whether a price/availability value is current, estimated, or unverified.
2. Every published product has a traceable source and stable identifier.
3. Product variants and shades are represented separately when they differ materially.
4. A catalog update can be imported and validated without editing application code.
5. The team can produce a change report showing added, changed, stale, and removed entries.
6. Catalog expansion prioritizes Vietnam availability, user demand, and reliable data—not just global popularity.

**Priority:** P0 — catalog credibility and repeat usage.

## 4. Deeper hair consultation and hair-dye recommendations

**User need**

Customers want a more in-depth consultation about hairstyles and hair color, not just a shallow list of generic suggestions. Hair is a major decision with real maintenance, damage, cost, and salon-communication implications.

This expands the existing decision in [HAIR_CONSULTATION_SCOPE.md](./HAIR_CONSULTATION_SCOPE.md). It does not automatically authorize generative hairstyle try-on or automatic hair recoloring.

**Consultation inputs**

Allow users to provide or skip:

- Current hair length, texture/pattern, density, and approximate thickness.
- Current color, natural base level if known, previous dye/bleach/perm/straightening history.
- Hair condition and concerns (dryness, breakage, damage); avoid diagnosing scalp or medical conditions.
- Desired change, preferred colors, colors they dislike, and willingness to bleach.
- Maintenance tolerance, salon visit frequency, time, and budget.
- Work/school dress constraints and styling time.
- Optional reference photos and user-selected inspiration images.

Do not infer all of these reliably from one selfie. Ask the user or let them correct the profile.

**Haircut and hairstyle advice**

- Offer deeper options for length, layers, fringe/bangs, face-framing, volume, texture, and styling effort.
- Explain trade-offs and maintenance rather than saying one style is objectively best for a face shape.
- Treat face-shape estimates as optional, uncertain inputs, not hard constraints.
- Include reference photos that represent varied Vietnamese users and hair textures.

**Hair-color and dye advice**

For each suggestion, show:

- Color family and a comprehensible name (e.g. chocolate brown, ash brown, chestnut, burgundy, muted copper), plus an approximate depth/level when useful.
- Warm/cool/neutral direction and how the color may read under indoor, daylight, and warm lighting.
- Whether pre-lightening/bleaching is likely, with uncertainty and a clear warning that results depend on the current base and hair history.
- Expected fading direction, upkeep frequency, root visibility, and likely salon maintenance.
- Relative damage/commitment level and possible need for strand testing or professional assessment.
- A reference swatch/image as inspiration, not a guarantee of the final result.

Never promise an exact dye outcome from a selfie. Do not recommend chemical processing as risk-free. Encourage a strand test and consultation with a qualified stylist for major color changes, damaged hair, or uncertain chemical history.

**Consultation flow**

1. User describes current hair and history.
2. User selects desired outcome and constraints.
3. App returns a small, reasoned shortlist with trade-offs.
4. User can compare options and save a salon brief.
5. The brief summarizes current base/history, target color/style, bleach tolerance, budget, and maintenance expectations.

**Acceptance criteria**

1. Users can get meaningful advice without uploading a face photo.
2. Recommendations account for current hair base and chemical history, or clearly state what is unknown.
3. Every dye suggestion includes maintenance and bleaching implications where relevant.
4. Users can override assumptions and save/share a concise salon brief.
5. No generated preview is represented as a reliable prediction of salon results.

**Priority:** P1 — high-value expansion after core capture, localization, and catalog trust are addressed.

## 5. Cross-cutting release principles

- **Vietnam-first, evidence-led:** validate with Vietnamese users; do not use nationality as a proxy for one appearance or preference.
- **User agency:** inferred attributes are editable, optional, and explainable.
- **No false precision:** distinguish measured color values, heuristic estimates, product facts, and subjective recommendations.
- **Freshness visibility:** disclose source and age for volatile product facts.
- **Privacy:** collect only what the feature needs; do not commit identifiable participant photos or personal consultation data to the repository.
- **No scope creep by implication:** this document records requirements. It does not mean these features have been implemented.

## 6. Recommended priority order

| Priority | Workstream | Why now |
|---|---|---|
| P0 | iPhone still-photo capture UX | Core entry point must work reliably |
| P0 | Vietnam-first beauty audit and validation | Prevents culturally irrelevant or harmful defaults |
| P0 | Product catalog freshness workflow | Product discovery cannot be trusted if data is stale |
| P1 | In-depth hairstyle and hair-dye consultation | Meaningful product expansion with user demand |
| P2 | Advanced hair visualization | Consider only after consultation value and technical feasibility are validated |

**Definition of done for this planning phase:** requirements are documented and linked from the project README. No runtime behavior is claimed to have changed.
