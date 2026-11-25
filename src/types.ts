export type AspectRatioPreset = '16:9' | '16:10' | '4:3' | '1:1' | '9:16';

export type WindowBezelStyle = 'macos-light' | 'macos-dark' | 'minimal-border' | 'none';

export type BackdropId =
  | 'studio-alabaster'
  | 'studio-slate'
  | 'studio-obsidian'
  | 'studio-charcoal'
  | 'studio-grid-light'
  | 'studio-grid-dark'
  | 'studio-pure-white'
  | 'studio-pure-black';

export interface BackdropDefinition {
  id: BackdropId;
  label: string;
  baseColor: string;
  gridColor?: string;
  gridSizePx?: number;
  tone: 'light' | 'dark';
}

export interface FramingConfig {
  aspectRatio: AspectRatioPreset;
  paddingPx: number;
  cornerRadiusPx: number;
  shadowStrength: number; // 0 to 1
  bezelStyle: WindowBezelStyle;
  windowTitle: string;
}

export interface SpringConfig {
  stiffness: number; // e.g. 120 - 340
  damping: number; // e.g. 16 - 40
  transitionSec: number; // e.g. 0.25 - 1.2
}

export interface ExportConfig {
  gifFps: number; // 5 - 20
  gifWidth: number; // 360 - 1280
  gifMaxDurationSec: number; // 1 - 30
  gifDither: boolean;
  gifLoopCount: number; // 0 = infinite
  webmFps: number; // 24 - 60
  webmWidth: number; // 640 - 1920
  webmBitrateKbps: number; // 1500 - 12000
}

export interface ZoomKeyframe {
  id: string;
  timeSec: number;
  durationSec: number;
  x: number; // normalized 0..1 on source frame
  y: number; // normalized 0..1 on source frame
  scale: number; // 1.0..3.5
  label?: string;
}

export interface TrimRange {
  inTime: number;
  outTime: number;
}

export interface StudioConfig {
  framing: FramingConfig;
  backdropId: BackdropId;
  spring: SpringConfig;
  exportSettings: ExportConfig;
}

export interface PresetPlugin {
  schemaVersion: '1.0';
  id: string;
  name: string;
  author: string;
  description: string;
  tags: string[];
  framing: FramingConfig;
  backdropId: BackdropId;
  spring: SpringConfig;
  exportSettings: ExportConfig;
}

export interface ZoomEvaluation {
  scale: number;
  focusX: number;
  focusY: number;
  activeKeyframeId: string | null;
  progress: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameLayout {
  canvasWidth: number;
  canvasHeight: number;
  outerRect: Rect;
  titleBarHeight: number;
  contentRect: Rect;
  sourceCropRect: Rect;
  cornerRadiusPx: number;
}

export type SourceMode = 'demo' | 'live' | 'recorded';

export interface ExportProgress {
  format: 'gif' | 'webm';
  phase: 'sampling' | 'quantizing' | 'encoding' | 'recording' | 'finalizing';
  percent: number;
  currentFrame: number;
  totalFrames: number;
  detail: string;
}

export interface ExportResult {
  format: 'gif' | 'webm';
  filename: string;
  blob: Blob;
  byteLength: number;
  width: number;
  height: number;
  frameCount: number;
  durationSec: number;
  elapsedMs: number;
  objectUrl: string;
}

export type ThemeMode = 'light' | 'dark';
