import type { Scope } from '../../../contracts/v0.ts';

export type SceneId = 'clean_white' | 'seminar_day' | 'study_warm';
export type PaletteId = 'clair' | 'ether' | 'celadon' | 'twilight';
export type ThemeMode = 'light' | 'dark';
export type FontScaleId = 'sm' | 'md' | 'lg';
export type XiaoZMode = 'floating' | 'docked' | 'hidden';
export type ImmersiveFraming = 'half' | 'full';
export type LayoutPreset = 'balanced' | 'reading' | 'discussion' | 'experiment';

export const IMMERSIVE_FRAMING_VERSION = 4;

export interface StoredPreferences {
  theme: ThemeMode;
  scene: SceneId;
  palette: PaletteId;
  fontScale: FontScaleId;
  reducedMotion: boolean;
  soundEnabled: boolean;
  splashEnabled: boolean;
  hasSeenFirstLaunch: boolean;
  xiaoZMode: XiaoZMode;
  xiaoZPos: { x: number; y: number } | null;
  xiaoZScale: number;
  immersiveFraming: ImmersiveFraming;
  immersiveFramingVersion: number;
  layoutPresetsByWorkspace: Record<string, LayoutPreset>;
  customSpaces: Scope[];
}

export const PREFS_STORAGE_KEY = 'parallax.ui.prefs.v2';
const LEGACY_KEYS = ['parallax.ui.prefs.v1', 'parallax.prefs'];

export function mapLegacyPalette(raw: unknown): PaletteId {
  switch (raw) {
    case 'clair':
    case 'classic':
    case 'amber':
    case 'rose':
      return 'clair';
    case 'ether':
    case 'iris':
      return 'ether';
    case 'celadon':
    case 'jade':
      return 'celadon';
    case 'twilight':
      return 'twilight';
    default:
      return 'clair';
  }
}

export function defaultPreferences(): StoredPreferences {
  const sysReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    theme: 'light',
    scene: 'clean_white',
    palette: 'clair',
    fontScale: 'md',
    reducedMotion: sysReduced,
    soundEnabled: true,
    splashEnabled: true,
    hasSeenFirstLaunch: false,
    xiaoZMode: 'floating',
    xiaoZPos: null,
    xiaoZScale: 1,
    immersiveFraming: 'half',
    immersiveFramingVersion: IMMERSIVE_FRAMING_VERSION,
    layoutPresetsByWorkspace: {},
    customSpaces: [],
  };
}

function readRawStorage(key: string): Record<string, unknown> | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function loadPreferences(): StoredPreferences {
  const base = defaultPreferences();
  const v2 = readRawStorage(PREFS_STORAGE_KEY);
  let legacy: Record<string, unknown> | null = null;
  if (!v2) {
    for (const key of LEGACY_KEYS) {
      legacy = readRawStorage(key);
      if (legacy) break;
    }
  }
  const source = v2 ?? legacy;
  if (!source) return base;

  const theme: ThemeMode = source.theme === 'dark' ? 'dark' : 'light';
  const palette = mapLegacyPalette(source.palette);
  const fontScale: FontScaleId =
    source.fontScale === 'sm' || source.fontScale === 'lg' ? source.fontScale : 'md';
  const reducedMotion =
    typeof source.reducedMotion === 'boolean' ? source.reducedMotion : base.reducedMotion;
  const soundEnabled =
    typeof source.soundEnabled === 'boolean' ? source.soundEnabled : base.soundEnabled;
  const splashEnabled =
    typeof source.splashEnabled === 'boolean' ? source.splashEnabled : base.splashEnabled;
  const hasSeenFirstLaunch =
    typeof source.hasSeenFirstLaunch === 'boolean' ? source.hasSeenFirstLaunch : false;
  const xiaoZMode: XiaoZMode =
    source.xiaoZMode === 'docked' || source.xiaoZMode === 'hidden' ? source.xiaoZMode : 'floating';

  let xiaoZPos: { x: number; y: number } | null = null;
  if (
    source.xiaoZPos &&
    typeof source.xiaoZPos === 'object' &&
    typeof (source.xiaoZPos as { x?: unknown }).x === 'number' &&
    typeof (source.xiaoZPos as { y?: unknown }).y === 'number'
  ) {
    xiaoZPos = {
      x: (source.xiaoZPos as { x: number }).x,
      y: (source.xiaoZPos as { y: number }).y,
    };
  }

  const xiaoZScale =
    typeof source.xiaoZScale === 'number' && Number.isFinite(source.xiaoZScale)
      ? Math.max(0.75, Math.min(1.4, source.xiaoZScale))
      : 1;

  // RC4 defaults immersive classroom to 'half' body and intentionally overrides
  // legacy saves lacking immersiveFramingVersion >= IMMERSIVE_FRAMING_VERSION.
  const savedFramingVersion =
    typeof source.immersiveFramingVersion === 'number' ? source.immersiveFramingVersion : 0;
  const immersiveFraming: ImmersiveFraming =
    savedFramingVersion >= IMMERSIVE_FRAMING_VERSION &&
    (source.immersiveFraming === 'full' || source.immersiveFraming === 'half')
      ? source.immersiveFraming
      : 'half';

  const layoutPresetsByWorkspace: Record<string, LayoutPreset> = {};
  if (source.layoutPresetsByWorkspace && typeof source.layoutPresetsByWorkspace === 'object') {
    for (const [k, v] of Object.entries(source.layoutPresetsByWorkspace as Record<string, unknown>)) {
      if (v === 'balanced' || v === 'reading' || v === 'discussion' || v === 'experiment') {
        layoutPresetsByWorkspace[k] = v;
      }
    }
  }

  const customSpaces: Scope[] = Array.isArray(source.customSpaces)
    ? source.customSpaces.filter(
        (s): s is Scope =>
          !!s &&
          typeof s === 'object' &&
          (((s as Scope).kind === 'domain' ||
            (s as Scope).kind === 'project' ||
            (s as Scope).kind === 'course') &&
            typeof (s as { id?: unknown }).id === 'string' &&
            (s as { id: string }).id.trim().length > 0),
      )
    : [];

  return {
    theme,
    scene: source.scene === 'seminar_day' || source.scene === 'study_warm' ? source.scene : 'clean_white',
    palette,
    fontScale,
    reducedMotion,
    soundEnabled,
    splashEnabled,
    hasSeenFirstLaunch,
    xiaoZMode,
    xiaoZPos,
    xiaoZScale,
    immersiveFraming,
    immersiveFramingVersion: IMMERSIVE_FRAMING_VERSION,
    layoutPresetsByWorkspace,
    customSpaces,
  };
}

export function savePreferences(prefs: StoredPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota / restricted webview errors
  }
}

export function updateStoredPreferences(patch: Partial<StoredPreferences>): StoredPreferences {
  const next = { ...loadPreferences(), ...patch };
  savePreferences(next);
  return next;
}
