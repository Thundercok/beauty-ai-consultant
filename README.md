# Beauty AI Consultant

A Vietnam-first, browser-local beauty consultation app for skin-tone exploration, virtual makeup, cosmetic discovery, and evidence-aware beauty insights.

The production app is a static Vite build. Face analysis, colorimetry, virtual makeup, and local personalization run in the browser; there is no production API requirement. Portraits are processed client-side and are not uploaded to an application backend.

## What it does

- **Photo analysis:** upload a portrait or use the camera, detect facial landmarks with MediaPipe Face Landmarker, estimate lighting and white balance, sample skin/lip regions, and derive CIELAB/ITA-based color guidance.
- **Guided consultation:** a three-step flow takes the user from photo capture through an analysis verdict to try-on and product discovery.
- **Virtual makeup:** preview lipstick and blush, compare looks, and explore product shades using the measured color information.
- **Product discovery:** browse the bundled catalog of 495 products (206 foundation, 175 lipstick, 114 other), filter and search, inspect product details, and find lower-cost alternatives with the dupe finder.
- **Beauty insights:** optional deeper diagnostics, including color variance, face-shape estimates, landmark/audit views, and report export.
- **Local-first saved state:** saved products, palettes, analysis summaries, and preferences use browser storage (IndexedDB with fallbacks). This data stays in that browser and does not sync between devices.
- **PWA and offline support:** installable app shell, offline status indicator, and cached application/model assets.

The interface is primarily Vietnamese. Users can explore the catalog without first uploading a portrait.

## Privacy and claim boundaries

- Portrait processing and analysis run in the browser; the app does not send portrait images to an application backend. The page does load web fonts from Google Fonts (no image data is sent), and the share card includes the portrait by default when you choose to share it.
- Local profile data is stored on the current browser/device. Clearing browser data can remove it; it is not a cloud account or cross-device sync service.
- Skin-tone seasons, face-shape descriptions, facial symmetry, analysis-quality indicators, and product matches are estimates. They are not medical diagnoses or validated probabilities of correctness.
- CIEDE2000 expresses relative color difference; it does not establish that a cosmetic product is suitable for a person.
- Catalog prices are reference estimates, not verified live prices or stock.
- The app's scientific limitations and validation boundaries are documented in [Scientific Claims and Limitations](docs/SCIENTIFIC_CLAIMS_AND_LIMITATIONS.md).

## Run locally

Requirements: Node.js 22+ and Bun (the CI workflows use Bun 1.4.5).

```bash
git clone https://github.com/Thundercok/beauty-ai-consultant.git
cd beauty-ai-consultant
bun install
bun run dev
```

Open http://localhost:3000. The development server listens on loopback only (`127.0.0.1`), since it also serves Vite's dev middleware and the source tree; set `HOST=0.0.0.0` (e.g. `HOST=0.0.0.0 bun run dev`) to open it from a phone on the same network. `PORT` changes the port. The production server (`NODE_ENV=production`, as in the Dockerfile) still listens on every interface unless `HOST` is set.

## Verify and build

```bash
bun run lint
bun run test
bun run build
bun run verify:release
```

The CI workflow runs type-checking, unit and server-integration tests, a production build, a release-integrity/live-server smoke gate, and a high/critical dependency audit.

To build for the repository's GitHub Pages subpath locally:

```bash
BASE_PATH=/beauty-ai-consultant/ bun run build
cp dist/index.html dist/404.html
```

The [Pages workflow](.github/workflows/pages.yml) runs its quality gate, builds with the correct base path, verifies the static bundle (including PWA and MediaPipe assets), and deploys it to GitHub Pages. The static Pages deployment does not provide the local Express development/API server.

## Repository map

```text
src/
  App.tsx                  # Guided consultation and application state
  components/              # Capture, analysis, catalog, try-on, saved and insights UI
  lib/beauty/              # Color science, face analysis, matching, storage and tests
data/
  product_database.csv    # Bundled product catalog
  sample_face.jpg         # Explicit demo/sample portrait
experiments/               # Phase 3 analysis and policy experiments
docs/                      # Product requirements, validation and scientific limitations
scripts/                   # Release verification and synthetic benchmark tools
.github/workflows/         # CI and GitHub Pages deployment
server.ts                  # Local development / preview server
```

## Research and validation

- [Synthetic color benchmark](docs/SYNTHETIC_COLOR_BENCHMARK.md) — reproducible algorithm checks using generated scenes; not human or device validation.
- [CV validation plan](docs/CV_VALIDATION_PLAN.md) — proposed real-world validation protocol and data governance.
- [Scientific claims and limitations](docs/SCIENTIFIC_CLAIMS_AND_LIMITATIONS.md) — definitions and evidence boundaries.
- [Vietnam-first product requirements](docs/VIETNAM_MARKET_PRODUCT_REQUIREMENTS.md) — product direction and market risks.
- [Hair consultation scope](docs/HAIR_CONSULTATION_SCOPE.md) — boundaries for hairstyle and hair-color guidance.

These documents include planned work and open evidence gaps; they should not be read as proof that every proposed validation has been completed.

## License

MIT. See [LICENSE](LICENSE).
