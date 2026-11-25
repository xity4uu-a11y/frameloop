import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pluginsDir = path.resolve(__dirname, '..', 'plugins');

const VALID_ASPECTS = new Set(['16:9', '16:10', '4:3', '1:1', '9:16']);
const VALID_BEZELS = new Set(['macos-light', 'macos-dark', 'minimal-border', 'none']);
const VALID_BACKDROPS = new Set([
  'studio-alabaster',
  'studio-slate',
  'studio-obsidian',
  'studio-charcoal',
  'studio-grid-light',
  'studio-grid-dark',
  'studio-pure-white',
  'studio-pure-black'
]);

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\uFE0F]/u;

function validatePluginObject(obj, filename) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return ['Root value must be a JSON object'];
  }

  const rawText = JSON.stringify(obj);
  if (EMOJI_PATTERN.test(rawText)) {
    errors.push('Preset must not contain emoji characters');
  }

  if (obj.schemaVersion !== '1.0') {
    errors.push('schemaVersion must equal "1.0"');
  }

  const expectedId = filename.replace(/\.json$/i, '');
  if (typeof obj.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(obj.id)) {
    errors.push('id must be a non-empty kebab-case slug');
  } else if (obj.id !== expectedId) {
    errors.push(`id "${obj.id}" must match filename "${expectedId}"`);
  }

  if (typeof obj.name !== 'string' || obj.name.trim().length < 2) {
    errors.push('name must be a non-empty string');
  }
  if (typeof obj.author !== 'string' || obj.author.trim().length < 2) {
    errors.push('author must be a non-empty string');
  }
  if (typeof obj.description !== 'string' || obj.description.trim().length < 8) {
    errors.push('description must be at least 8 characters');
  }
  if (!Array.isArray(obj.tags) || obj.tags.length === 0 || !obj.tags.every((t) => typeof t === 'string' && t.trim().length > 0)) {
    errors.push('tags must be a non-empty array of strings');
  }
  if (!VALID_BACKDROPS.has(obj.backdropId)) {
    errors.push(`backdropId "${String(obj.backdropId)}" is not supported`);
  }

  const framing = obj.framing;
  if (!framing || typeof framing !== 'object') {
    errors.push('framing object is required');
  } else {
    if (!VALID_ASPECTS.has(framing.aspectRatio)) {
      errors.push(`framing.aspectRatio "${String(framing.aspectRatio)}" is invalid`);
    }
    if (typeof framing.paddingPx !== 'number' || framing.paddingPx < 0 || framing.paddingPx > 140) {
      errors.push('framing.paddingPx must be within [0, 140]');
    }
    if (typeof framing.cornerRadiusPx !== 'number' || framing.cornerRadiusPx < 0 || framing.cornerRadiusPx > 32) {
      errors.push('framing.cornerRadiusPx must be within [0, 32]');
    }
    if (typeof framing.shadowStrength !== 'number' || framing.shadowStrength < 0 || framing.shadowStrength > 1) {
      errors.push('framing.shadowStrength must be within [0, 1]');
    }
    if (!VALID_BEZELS.has(framing.bezelStyle)) {
      errors.push(`framing.bezelStyle "${String(framing.bezelStyle)}" is invalid`);
    }
    if (typeof framing.windowTitle !== 'string') {
      errors.push('framing.windowTitle must be a string');
    }
  }

  const spring = obj.spring;
  if (!spring || typeof spring !== 'object') {
    errors.push('spring object is required');
  } else {
    if (typeof spring.stiffness !== 'number' || spring.stiffness < 60 || spring.stiffness > 450) {
      errors.push('spring.stiffness must be within [60, 450]');
    }
    if (typeof spring.damping !== 'number' || spring.damping < 10 || spring.damping > 60) {
      errors.push('spring.damping must be within [10, 60]');
    }
    if (typeof spring.transitionSec !== 'number' || spring.transitionSec < 0.15 || spring.transitionSec > 1.5) {
      errors.push('spring.transitionSec must be within [0.15, 1.5]');
    }
  }

  const exp = obj.exportSettings;
  if (!exp || typeof exp !== 'object') {
    errors.push('exportSettings object is required');
  } else {
    if (typeof exp.gifFps !== 'number' || exp.gifFps < 5 || exp.gifFps > 20) {
      errors.push('exportSettings.gifFps must be within [5, 20]');
    }
    if (typeof exp.gifWidth !== 'number' || exp.gifWidth < 360 || exp.gifWidth > 1280) {
      errors.push('exportSettings.gifWidth must be within [360, 1280]');
    }
    if (typeof exp.gifMaxDurationSec !== 'number' || exp.gifMaxDurationSec < 1 || exp.gifMaxDurationSec > 30) {
      errors.push('exportSettings.gifMaxDurationSec must be within [1, 30]');
    }
    if (typeof exp.gifDither !== 'boolean') {
      errors.push('exportSettings.gifDither must be a boolean');
    }
    if (typeof exp.gifLoopCount !== 'number' || exp.gifLoopCount < 0 || exp.gifLoopCount > 65535) {
      errors.push('exportSettings.gifLoopCount must be within [0, 65535]');
    }
    if (typeof exp.webmFps !== 'number' || exp.webmFps < 24 || exp.webmFps > 60) {
      errors.push('exportSettings.webmFps must be within [24, 60]');
    }
    if (typeof exp.webmWidth !== 'number' || exp.webmWidth < 480 || exp.webmWidth > 1920) {
      errors.push('exportSettings.webmWidth must be within [480, 1920]');
    }
    if (typeof exp.webmBitrateKbps !== 'number' || exp.webmBitrateKbps < 1000 || exp.webmBitrateKbps > 20000) {
      errors.push('exportSettings.webmBitrateKbps must be within [1000, 20000]');
    }
  }

  return errors;
}

function main() {
  if (!fs.existsSync(pluginsDir)) {
    console.error(`[FAIL] Plugins directory not found: ${pluginsDir}`);
    process.exit(1);
  }

  const files = fs
    .readdirSync(pluginsDir)
    .filter((f) => f.endsWith('.json'))
    .sort();

  if (files.length === 0) {
    console.error('[FAIL] No JSON preset plugins found in plugins/');
    process.exit(1);
  }

  const seenIds = new Set();
  let passCount = 0;
  let failCount = 0;

  for (const file of files) {
    const fullPath = path.join(pluginsDir, file);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    } catch (err) {
      console.error(`[FAIL] ${file}: Invalid JSON (${err.message})`);
      failCount++;
      continue;
    }

    const errors = validatePluginObject(parsed, file);
    if (parsed && typeof parsed.id === 'string') {
      if (seenIds.has(parsed.id)) {
        errors.push(`Duplicate preset id "${parsed.id}"`);
      }
      seenIds.add(parsed.id);
    }

    if (errors.length === 0) {
      passCount++;
      console.log(
        `[PASS] ${file} (${parsed.id} | ${parsed.framing.aspectRatio} | ${parsed.exportSettings.gifWidth}px @ ${parsed.exportSettings.gifFps}fps)`
      );
    } else {
      failCount++;
      console.error(`[FAIL] ${file}:`);
      for (const msg of errors) {
        console.error(`       - ${msg}`);
      }
    }
  }

  console.log(`\nSummary: ${passCount}/${files.length} plugins passed validation.`);
  process.exit(failCount === 0 ? 0 : 1);
}

main();
