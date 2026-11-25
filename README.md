<p align="center">
  <img src="./assets/banner.svg" alt="frameloop banner" width="100%" />
</p>

# frameloop

**frameloop** is a browser-only screen recorder and product demo studio built with React 19, TypeScript, and Canvas 2D. It captures a tab, window, or screen via `getDisplayMedia()`, composites clean studio framing and spring-eased cursor zoom keyframes in real time, lets you trim the timeline with draggable In/Out handles, and exports animated **GIF89a** or **WebM** files straight to disk.

Everything runs inside local browser memory. There is no backend service, no sign-in wall, no watermark, and `0` bytes ever leave your machine.

<p align="center">
  <img src="./assets/demo-studio.svg" alt="frameloop studio workspace" width="100%" />
</p>

## Why I built this

Recording a clean 12-second GIF for a GitHub README or a bug report shouldn't require installing a 250 MB desktop recorder, opening ffmpeg to fight palettegen filters, or uploading internal screens to a cloud link just to share a clip.

Most browser screen recorders only dump raw unstyled `.webm` files, which GitHub Markdown cannot embed cleanly without manual conversion. `frameloop` pairs a minimalist framing compositor with a zero-dependency GIF89a encoder written in TypeScript so you can capture, add two or three smooth spring zooms, trim the dead air at the start and end, and download a README-ready `.gif` or `.webm` in one tab.

## What's inside

- **Pure-TypeScript GIF89a Encoder (`src/lib/gifEncoder.ts`)**
  - Zero external runtime dependencies and no WASM downloads.
  - 15-bit RGB histogram + **Median-Cut 256-color quantizer** shared cleanly across frames to prevent palette flicker and keep file size compact.
  - Fast cached nearest-color lookup with optional **Floyd-Steinberg dithering** (off by default to keep UI text and monospace code razor-sharp).
  - Spec-compliant **variable-width LZW compression** (9 to 12-bit codes with synchronized `Clear` resets and `EOI` width handling), **Netscape 2.0** infinite-loop extension block, and per-frame **Graphic Control Extension** delays.
  - Includes a canonical `decodeGif89a()` reader used in our Vitest suite to verify multi-frame LZW round-trip integrity byte-for-byte.
- **Compositor, Spring Auto-Zoom & Framing Engine (`src/lib/compositor.ts`)**
  - Analytical second-order damped spring solver (`springResponse`) driving smooth zoom-in, hold, and zoom-out keyframes (`zoomAt(x, y, scale)`).
  - Click anywhere on the captured preview surface to drop a zoom keyframe accurately mapped to the underlying source coordinates—even while already zoomed in.
  - Safe source crop clamping guarantees zoomed views never expose blank gaps inside the window frame.
  - Rounded macOS Light / Dark bezels, minimal 1px borderless mode, subtle ambient studio drop shadow, adjustable padding and corner radius, aspect-ratio presets (`16:9`, `16:10`, `4:3`, `1:1`, `9:16`), and 8 neutral architectural backdrops.
- **Deterministic Synthetic Demo Scene (`src/lib/demoScene.ts`)**
  - Loads immediately on startup so you can test spring zoom keyframes, timeline trimming, presets, and real GIF89a / WebM export without granting OS screen-capture permissions first.
- **Zero-Upload Recording & Export Pipeline (`src/lib/recorder.ts`)**
  - Live `getDisplayMedia()` screen capture buffered locally via `MediaRecorder` (`video/webm;codecs=vp9` with automatic `vp8` fallback).
  - Interactive timeline scrubber with pointer-captured In/Out trim handles and keyframe track markers.
  - Direct local Blob download plus inline animated GIF preview card showing exact file size, output dimensions, frame count, and encode timing.
- **Validated Community Preset Plugins (`plugins/*.json`)**
  - Ships with 5 JSON presets (`github-readme-15s-gif`, `product-hunt-16x9`, `terminal-crisp-capture`, `mobile-portrait-reel`, `minimal-dark-bezel`) loaded via Vite glob imports and checked by `scripts/validate-plugins.mjs`.

## Quick start

```bash
git clone https://github.com/xity4uu-a11y/frameloop.git
cd frameloop
npm install
npm run dev
```

Open the local URL printed by Vite. The built-in synthetic demo scene starts playing immediately:

1. Click anywhere on the preview window to drop a spring zoom keyframe, or select an existing keyframe on the bottom Zoom Track to tune its scale, hold duration, and spring stiffness.
2. Drag the left (`In`) and right (`Out`) handles on the timeline to trim your clip.
3. Switch tabs in the right inspector to try presets, aspect ratios, bezels, or neutral light/dark backdrops.
4. Click **Export GIF (GitHub Ready)** or **Export WebM** to encode and save locally.
5. Click **Start Screen Capture** whenever you want to record a real browser tab, application window, or monitor.

## Static deployment & Docker

`vite.config.ts` sets `base: './'`, so the production output in `dist/` can be hosted from any static file host, subdirectory, GitHub Pages branch, or local web server with no server-side routing required.

```bash
npm run build
```

Or run the included multi-stage container (builds static assets in Node 22, serves via Nginx on port `8080`):

```bash
docker build -t frameloop .
docker run --rm -p 8080:8080 frameloop
```

## Verification & tests

```bash
npm run validate-plugins   # Schema-validates all 5 JSON presets in plugins/
npm run typecheck          # Strict TypeScript check (tsc --noEmit)
npm test                   # Vitest suite (GIF89a + LZW round-trip, spring math, trim, layout, plugins)
npm run build              # Production static build to dist/
```

## Project structure

```text
frameloop/
├── assets/
│   ├── banner.svg
│   └── demo-studio.svg
├── ci/
│   └── ci.yml
├── plugins/
│   ├── github-readme-15s-gif.json
│   ├── minimal-dark-bezel.json
│   ├── mobile-portrait-reel.json
│   ├── product-hunt-16x9.json
│   └── terminal-crisp-capture.json
├── scripts/
│   └── validate-plugins.mjs
├── src/
│   ├── components/
│   │   ├── CanvasStage.tsx
│   │   ├── ExportBanner.tsx
│   │   ├── InspectorPanel.tsx
│   │   ├── TimelineTrimmer.tsx
│   │   └── Toolbar.tsx
│   ├── lib/
│   │   ├── compositor.ts
│   │   ├── demoScene.ts
│   │   ├── gifEncoder.ts
│   │   ├── presets.ts
│   │   └── recorder.ts
│   ├── App.tsx
│   ├── main.tsx
│   ├── styles.css
│   └── types.ts
├── tests/
│   └── frameloop.test.ts
├── Dockerfile
├── CONTRIBUTING.md
└── LICENSE
```

## License

MIT — see [LICENSE](./LICENSE).
