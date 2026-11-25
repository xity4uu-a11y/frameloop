# Contributing to frameloop

Thanks for helping improve frameloop. This project intentionally stays small, zero-backend, and free of heavy runtime dependencies so anyone can audit or self-host it as a static folder.

## Local Development

Requirements: Node.js 20+ (developed and tested on Node 22/24).

```bash
npm install
npm run dev
```

Before opening a pull request, make sure all local verification checks pass:

```bash
npm run validate-plugins
npm run typecheck
npm test
npm run build
```

## Contributing a Community Preset Plugin

Presets live in `plugins/<slug>.json` and are automatically bundled into the Studio inspector at build time.

Rules for preset files:

1. Filename must match `id` in kebab-case (for example, `plugins/my-custom-preset.json` must have `"id": "my-custom-preset"`).
2. `schemaVersion` must be `"1.0"`.
3. `backdropId` must reference a supported neutral architectural backdrop defined in `src/lib/compositor.ts`.
4. `framing.aspectRatio` must be one of `16:9`, `16:10`, `4:3`, `1:1`, or `9:16`.
5. Keep descriptions concise and plain text (no emoji characters).
6. Run `npm run validate-plugins` and confirm your preset passes schema checks.

## Code Guidelines

- Keep `src/lib/gifEncoder.ts` strictly zero-dependency pure TypeScript. Any change to the LZW bitstream or palette quantizer must include a round-trip test in `tests/frameloop.test.ts`.
- Keep all screen capture, compositing, and export execution strictly client-side with zero outbound network telemetry or upload endpoints.
- Follow the light/dark CSS variable palette in `src/styles.css` (1px hairline borders, restrained monochrome chrome, muted semantic pass/warn/fail accents).
