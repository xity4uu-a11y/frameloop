import { BACKDROPS, ASPECT_RATIO_VALUES } from './compositor';
import type {
  AspectRatioPreset,
  BackdropId,
  PresetPlugin,
  StudioConfig,
  WindowBezelStyle
} from '../types';

export const DEFAULT_STUDIO_CONFIG: StudioConfig = {
  framing: {
    aspectRatio: '16:9',
    paddingPx: 44,
    cornerRadiusPx: 12,
    shadowStrength: 0.75,
    bezelStyle: 'macos-light',
    windowTitle: 'frameloop — Product Demo'
  },
  backdropId: 'studio-alabaster',
  spring: {
    stiffness: 195,
    damping: 25,
    transitionSec: 0.45
  },
  exportSettings: {
    gifFps: 12,
    gifWidth: 800,
    gifMaxDurationSec: 15,
    gifDither: false,
    gifLoopCount: 0,
    webmFps: 30,
    webmWidth: 1280,
    webmBitrateKbps: 5000
  }
};

const VALID_BEZELS = new Set<WindowBezelStyle>([
  'macos-light',
  'macos-dark',
  'minimal-border',
  'none'
]);

const VALID_ASPECTS = new Set<AspectRatioPreset>(
  Object.keys(ASPECT_RATIO_VALUES) as AspectRatioPreset[]
);

const VALID_BACKDROPS = new Set<BackdropId>(Object.keys(BACKDROPS) as BackdropId[]);

export interface PluginValidationResult {
  valid: boolean;
  errors: string[];
}

export function validatePresetPlugin(raw: unknown): PluginValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Preset must be a JSON object'] };
  }

  const obj = raw as Record<string, unknown>;

  if (obj.schemaVersion !== '1.0') {
    errors.push('schemaVersion must equal "1.0"');
  }
  if (typeof obj.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(obj.id)) {
    errors.push('id must be a non-empty kebab-case slug');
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
  if (!Array.isArray(obj.tags) || obj.tags.length === 0 || !obj.tags.every((t) => typeof t === 'string' && t.length > 0)) {
    errors.push('tags must be a non-empty array of strings');
  }
  if (typeof obj.backdropId !== 'string' || !VALID_BACKDROPS.has(obj.backdropId as BackdropId)) {
    errors.push(`backdropId "${String(obj.backdropId)}" is not a supported backdrop`);
  }

  const framing = obj.framing as Record<string, unknown> | undefined;
  if (!framing || typeof framing !== 'object') {
    errors.push('framing object is required');
  } else {
    if (!VALID_ASPECTS.has(framing.aspectRatio as AspectRatioPreset)) {
      errors.push(`framing.aspectRatio "${String(framing.aspectRatio)}" is invalid`);
    }
    if (typeof framing.paddingPx !== 'number' || framing.paddingPx < 0 || framing.paddingPx > 140) {
      errors.push('framing.paddingPx must be a number between 0 and 140');
    }
    if (typeof framing.cornerRadiusPx !== 'number' || framing.cornerRadiusPx < 0 || framing.cornerRadiusPx > 32) {
      errors.push('framing.cornerRadiusPx must be a number between 0 and 32');
    }
    if (typeof framing.shadowStrength !== 'number' || framing.shadowStrength < 0 || framing.shadowStrength > 1) {
      errors.push('framing.shadowStrength must be a number between 0 and 1');
    }
    if (!VALID_BEZELS.has(framing.bezelStyle as WindowBezelStyle)) {
      errors.push(`framing.bezelStyle "${String(framing.bezelStyle)}" is invalid`);
    }
    if (typeof framing.windowTitle !== 'string') {
      errors.push('framing.windowTitle must be a string');
    }
  }

  const spring = obj.spring as Record<string, unknown> | undefined;
  if (!spring || typeof spring !== 'object') {
    errors.push('spring object is required');
  } else {
    if (typeof spring.stiffness !== 'number' || spring.stiffness < 60 || spring.stiffness > 450) {
      errors.push('spring.stiffness must be between 60 and 450');
    }
    if (typeof spring.damping !== 'number' || spring.damping < 10 || spring.damping > 60) {
      errors.push('spring.damping must be between 10 and 60');
    }
    if (typeof spring.transitionSec !== 'number' || spring.transitionSec < 0.15 || spring.transitionSec > 1.5) {
      errors.push('spring.transitionSec must be between 0.15 and 1.5');
    }
  }

  const exp = obj.exportSettings as Record<string, unknown> | undefined;
  if (!exp || typeof exp !== 'object') {
    errors.push('exportSettings object is required');
  } else {
    if (typeof exp.gifFps !== 'number' || exp.gifFps < 5 || exp.gifFps > 20) {
      errors.push('exportSettings.gifFps must be between 5 and 20');
    }
    if (typeof exp.gifWidth !== 'number' || exp.gifWidth < 360 || exp.gifWidth > 1280) {
      errors.push('exportSettings.gifWidth must be between 360 and 1280');
    }
    if (typeof exp.gifMaxDurationSec !== 'number' || exp.gifMaxDurationSec < 1 || exp.gifMaxDurationSec > 30) {
      errors.push('exportSettings.gifMaxDurationSec must be between 1 and 30');
    }
    if (typeof exp.gifDither !== 'boolean') {
      errors.push('exportSettings.gifDither must be boolean');
    }
    if (typeof exp.gifLoopCount !== 'number' || exp.gifLoopCount < 0 || exp.gifLoopCount > 65535) {
      errors.push('exportSettings.gifLoopCount must be between 0 and 65535');
    }
    if (typeof exp.webmFps !== 'number' || exp.webmFps < 24 || exp.webmFps > 60) {
      errors.push('exportSettings.webmFps must be between 24 and 60');
    }
    if (typeof exp.webmWidth !== 'number' || exp.webmWidth < 480 || exp.webmWidth > 1920) {
      errors.push('exportSettings.webmWidth must be between 480 and 1920');
    }
    if (typeof exp.webmBitrateKbps !== 'number' || exp.webmBitrateKbps < 1000 || exp.webmBitrateKbps > 20000) {
      errors.push('exportSettings.webmBitrateKbps must be between 1000 and 20000');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function presetToStudioConfig(preset: PresetPlugin): StudioConfig {
  return {
    framing: { ...preset.framing },
    backdropId: preset.backdropId,
    spring: { ...preset.spring },
    exportSettings: { ...preset.exportSettings }
  };
}

const FALLBACK_PRESET: PresetPlugin = {
  schemaVersion: '1.0',
  id: 'default-studio-16x9',
  name: 'Studio Default 16:9',
  author: 'frameloop',
  description: 'Balanced 16:9 workspace framing with alabaster backdrop and 15-second GIF export.',
  tags: ['default', '16:9', 'gif'],
  ...DEFAULT_STUDIO_CONFIG
};

/**
 * Loads validated community presets bundled from `plugins/*.json`.
 */
export function loadCommunityPresets(): PresetPlugin[] {
  const modules = import.meta.glob<{ default?: unknown }>('../../plugins/*.json', {
    eager: true
  });

  const loaded: PresetPlugin[] = [];
  for (const mod of Object.values(modules)) {
    const candidate = mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;
    const check = validatePresetPlugin(candidate);
    if (check.valid) {
      loaded.push(candidate as PresetPlugin);
    }
  }

  if (loaded.length === 0) {
    return [FALLBACK_PRESET];
  }

  // Keep GitHub README 15s GIF first for immediate ergonomics, then alphabetical
  return loaded.sort((a, b) => {
    if (a.id === 'github-readme-15s-gif') return -1;
    if (b.id === 'github-readme-15s-gif') return 1;
    return a.name.localeCompare(b.name);
  });
}
