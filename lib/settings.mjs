import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { pluginDataDir } from './paths.mjs';
import { LANGUAGE_OPTIONS } from './locales/index.mjs';
import { AMBIENT_PATTERNS, DEFAULT_AMBIENT, isValidHexColor, normalizeAmbient } from './ambient.mjs';
import { createCodedError, ERROR_CODES } from './errors.mjs';

export const SCHEMA_VERSION = 3;
export const MODES = Object.freeze(['cover', 'watermark']);
export const IMAGE_PAIRINGS = Object.freeze(['shared', 'separate']);
export const BLEND_MODES = Object.freeze(['normal', 'screen', 'multiply', 'soft-light']);
export const CORNERS = Object.freeze(['right-side', 'left-side', 'bottom-right', 'bottom-left', 'top-right', 'top-left']);
export const BACKGROUND_SOURCES = Object.freeze(['image', 'ambient']);
export const ROTATION_MODES = Object.freeze(['off', 'conversation', 'interval', 'daily']);
export const READING_STYLES = Object.freeze(['halo', 'card', 'none']);
export const TEXT_SHADOW_LEVELS = Object.freeze(['off', 'subtle', 'crisp']);
export const SAFE_VISIBILITY_CAP = Object.freeze({ cover: 60, watermark: 75 });
export const UNLOCKED_VISIBILITY_CAP = 100;
export const MAX_CUSTOM_PRESETS = 20;
export const MAX_WORKSPACE_BINDINGS = 30;
export const MAX_CUSTOM_CSS_BYTES = 8192;

const LIBRARY_ID_RE = /^[a-z0-9_-]{6,64}$/i;
const PRESET_ID_RE = /^[a-z0-9_-]{1,64}$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_THEME_PROFILE = Object.freeze({
  visibility: 42,
  blur: 0,
  saturate: 100,
  brightness: 95,
  contrast: 106,
  positionX: 50,
  positionY: 35,
  centerVeil: 0,
  readingBackdrop: 18,
  blendMode: 'normal',
  watermarkCorner: 'right-side',
  watermarkSize: 54,
  watermarkFeather: 40,
  scale: 100,
  flipX: false
});

export const DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  enabled: true,
  language: 'auto',
  backgroundSource: 'image',
  mode: 'cover',
  imagePairing: 'shared',
  unlockUnsafeRange: false,
  dark: Object.freeze({
    ...DEFAULT_THEME_PROFILE,
    visibility: 42,
    saturate: 100,
    brightness: 95,
    contrast: 106,
    readingBackdrop: 18,
    blendMode: 'normal'
  }),
  light: Object.freeze({
    ...DEFAULT_THEME_PROFILE,
    visibility: 36,
    saturate: 100,
    brightness: 100,
    contrast: 104,
    readingBackdrop: 18,
    blendMode: 'multiply'
  }),
  ambient: DEFAULT_AMBIENT,
  rotation: Object.freeze({
    mode: 'off',
    intervalMinutes: 30,
    onlyFavorites: false,
    lastRotatedAt: ''
  }),
  surfaceMaterial: Object.freeze({
    cardOpacity: 100,
    cardBlur: 12,
    readingStyle: 'halo',
    textShadow: 'subtle',
    edgeVignette: 0
  }),
  animation: Object.freeze({
    pauseOnBlur: true,
    respectReducedMotion: true
  }),
  customPresets: Object.freeze({}),
  workspaceBindings: Object.freeze({}),
  customCss: ''
});

export const PRESETS = Object.freeze({
  'anime-dark': Object.freeze({
    mode: 'cover',
    dark: { visibility: 52, blur: 0, saturate: 104, brightness: 100, contrast: 108, blendMode: 'screen', centerVeil: 0, readingBackdrop: 22 },
    light: { visibility: 36, blur: 0, saturate: 100, brightness: 100, contrast: 104, blendMode: 'multiply', centerVeil: 0, readingBackdrop: 18 }
  }),
  'anime-bright': Object.freeze({
    mode: 'cover',
    dark: { visibility: 40, blur: 0, saturate: 94, brightness: 74, contrast: 106, blendMode: 'normal', centerVeil: 0, readingBackdrop: 28 },
    light: { visibility: 38, blur: 0, saturate: 100, brightness: 100, contrast: 104, blendMode: 'multiply', centerVeil: 0, readingBackdrop: 18 }
  }),
  'side-art': Object.freeze({
    mode: 'watermark',
    dark: { visibility: 56, blur: 0, saturate: 100, brightness: 96, contrast: 105, blendMode: 'normal', watermarkCorner: 'right-side', watermarkSize: 56, watermarkFeather: 42, readingBackdrop: 0 },
    light: { visibility: 48, blur: 0, saturate: 98, brightness: 100, contrast: 104, blendMode: 'multiply', watermarkCorner: 'right-side', watermarkSize: 56, watermarkFeather: 42, readingBackdrop: 0 }
  }),
  subtle: Object.freeze({
    mode: 'cover',
    dark: { visibility: 16, blur: 6, saturate: 64, brightness: 92, contrast: 100, blendMode: 'normal', centerVeil: 20, readingBackdrop: 0 },
    light: { visibility: 14, blur: 6, saturate: 60, brightness: 100, contrast: 100, blendMode: 'normal', centerVeil: 20, readingBackdrop: 0 }
  })
});

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function isLegacyV1Dark(profile) {
  return Boolean(profile && profile.visibility === 14 && profile.blur === 6 && profile.centerVeil === 25);
}

function isLegacyV1Light(profile) {
  return Boolean(profile && profile.visibility === 11 && profile.blur === 6 && profile.centerVeil === 25);
}

function sanitizeCustomCss(raw) {
  if (typeof raw !== 'string') return '';
  let clean = raw.replace(/<\/style\s*>?/gi, '');
  if (Buffer.byteLength(clean, 'utf8') <= MAX_CUSTOM_CSS_BYTES) return clean;
  // Truncate safely without splitting multi-byte UTF-8 characters.
  let out = '';
  let bytes = 0;
  for (const ch of clean) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (bytes + chBytes > MAX_CUSTOM_CSS_BYTES) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

function assertNoForbiddenKeys(obj, context = '') {
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw createCodedError(
        ERROR_CODES.ERR_UNSUPPORTED_FIELD,
        context ? `不支援的 ${context} 子欄位：${key}` : `不支援的設定欄位：${key}`,
        { field: key, context }
      );
    }
  }
}

/**
 * Upgrade untouched v0.1.0 defaults and v2 schemas to SCHEMA_VERSION = 3 while preserving user choices.
 */
export function migrateLegacyRaw(raw) {
  if (!isPlainObject(raw)) return {};
  const ver = Number(raw.schemaVersion);
  if (Number.isFinite(ver) && ver >= SCHEMA_VERSION) return raw;
  const next = { ...raw, schemaVersion: SCHEMA_VERSION };
  // Only apply v0.1.0 default upgrade when migrating from pre-v2 (missing or < 2).
  if (!Number.isFinite(ver) || ver < 2) {
    if (isLegacyV1Dark(raw.dark)) {
      next.dark = { ...DEFAULT_SETTINGS.dark };
    }
    if (isLegacyV1Light(raw.light)) {
      next.light = { ...DEFAULT_SETTINGS.light };
    }
  }
  return next;
}

/**
 * Normalize a single theme profile (`dark` or `light`) enforcing safety bounds.
 */
export function normalizeThemeProfile(raw, fallback, { mode = 'cover', unlockUnsafeRange = false } = {}) {
  const src = isPlainObject(raw) ? raw : {};
  const maxVisibility = unlockUnsafeRange
    ? UNLOCKED_VISIBILITY_CAP
    : (SAFE_VISIBILITY_CAP[mode] ?? SAFE_VISIBILITY_CAP.cover);
  return {
    visibility: clampInt(src.visibility, 0, maxVisibility, Math.min(fallback.visibility, maxVisibility)),
    blur: clampInt(src.blur, 0, 24, fallback.blur),
    saturate: clampInt(src.saturate, 0, 120, fallback.saturate),
    brightness: clampInt(src.brightness, 40, 130, fallback.brightness),
    contrast: clampInt(src.contrast, 80, 135, fallback.contrast),
    positionX: clampInt(src.positionX, 0, 100, fallback.positionX),
    positionY: clampInt(src.positionY, 0, 100, fallback.positionY),
    centerVeil: clampInt(src.centerVeil, 0, 60, fallback.centerVeil),
    readingBackdrop: clampInt(src.readingBackdrop, 0, 85, fallback.readingBackdrop),
    blendMode: BLEND_MODES.includes(src.blendMode) ? src.blendMode : fallback.blendMode,
    watermarkCorner: CORNERS.includes(src.watermarkCorner) ? src.watermarkCorner : fallback.watermarkCorner,
    watermarkSize: clampInt(src.watermarkSize, 18, 75, fallback.watermarkSize),
    watermarkFeather: clampInt(src.watermarkFeather, 15, 85, fallback.watermarkFeather),
    scale: clampInt(src.scale, 100, 200, fallback.scale),
    flipX: typeof src.flipX === 'boolean' ? src.flipX : fallback.flipX
  };
}

function normalizeRotation(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    mode: ROTATION_MODES.includes(src.mode) ? src.mode : DEFAULT_SETTINGS.rotation.mode,
    intervalMinutes: clampInt(src.intervalMinutes, 5, 1440, DEFAULT_SETTINGS.rotation.intervalMinutes),
    onlyFavorites: typeof src.onlyFavorites === 'boolean' ? src.onlyFavorites : DEFAULT_SETTINGS.rotation.onlyFavorites,
    lastRotatedAt: typeof src.lastRotatedAt === 'string' ? src.lastRotatedAt.slice(0, 64) : DEFAULT_SETTINGS.rotation.lastRotatedAt
  };
}

function normalizeSurfaceMaterial(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    cardOpacity: clampInt(src.cardOpacity, 75, 100, DEFAULT_SETTINGS.surfaceMaterial.cardOpacity),
    cardBlur: clampInt(src.cardBlur, 0, 24, DEFAULT_SETTINGS.surfaceMaterial.cardBlur),
    readingStyle: READING_STYLES.includes(src.readingStyle) ? src.readingStyle : DEFAULT_SETTINGS.surfaceMaterial.readingStyle,
    textShadow: TEXT_SHADOW_LEVELS.includes(src.textShadow) ? src.textShadow : DEFAULT_SETTINGS.surfaceMaterial.textShadow,
    edgeVignette: clampInt(src.edgeVignette, 0, 60, DEFAULT_SETTINGS.surfaceMaterial.edgeVignette)
  };
}

function normalizeAnimation(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    pauseOnBlur: typeof src.pauseOnBlur === 'boolean' ? src.pauseOnBlur : DEFAULT_SETTINGS.animation.pauseOnBlur,
    respectReducedMotion: typeof src.respectReducedMotion === 'boolean'
      ? src.respectReducedMotion
      : DEFAULT_SETTINGS.animation.respectReducedMotion
  };
}

function normalizeCustomPresets(raw, unlockUnsafeRange = false) {
  if (!isPlainObject(raw)) return {};
  const out = {};
  let count = 0;
  for (const [id, item] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(id) || !PRESET_ID_RE.test(id) || Object.hasOwn(PRESETS, id)) continue;
    if (!isPlainObject(item)) continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 48) : '';
    if (!name) continue;
    if (count >= MAX_CUSTOM_PRESETS) break;
    const mode = MODES.includes(item.mode) ? item.mode : DEFAULT_SETTINGS.mode;
    const normalized = {
      id,
      name,
      mode,
      backgroundSource: BACKGROUND_SOURCES.includes(item.backgroundSource)
        ? item.backgroundSource
        : DEFAULT_SETTINGS.backgroundSource,
      dark: normalizeThemeProfile(item.dark, DEFAULT_SETTINGS.dark, { mode, unlockUnsafeRange }),
      light: normalizeThemeProfile(item.light, DEFAULT_SETTINGS.light, { mode, unlockUnsafeRange }),
      ambient: normalizeAmbient(item.ambient, DEFAULT_AMBIENT),
      surfaceMaterial: normalizeSurfaceMaterial(item.surfaceMaterial),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt.slice(0, 64) : ''
    };
    out[id] = normalized;
    count += 1;
  }
  return out;
}

function normalizeLibraryIds(raw) {
  if (Array.isArray(raw)) {
    const valid = raw.find(id => typeof id === 'string' && LIBRARY_ID_RE.test(id));
    return valid ? { shared: valid } : {};
  }
  if (!isPlainObject(raw)) return {};
  const out = {};
  for (const slot of ['shared', 'dark', 'light']) {
    if (typeof raw[slot] === 'string' && LIBRARY_ID_RE.test(raw[slot])) {
      out[slot] = raw[slot];
    }
  }
  return out;
}

function normalizeWorkspacePatch(rawPatch, unlockUnsafeRange = false) {
  if (!isPlainObject(rawPatch)) return {};
  const out = {};
  if (typeof rawPatch.enabled === 'boolean') out.enabled = rawPatch.enabled;
  if (BACKGROUND_SOURCES.includes(rawPatch.backgroundSource)) out.backgroundSource = rawPatch.backgroundSource;
  if (MODES.includes(rawPatch.mode)) out.mode = rawPatch.mode;
  if (IMAGE_PAIRINGS.includes(rawPatch.imagePairing)) out.imagePairing = rawPatch.imagePairing;
  const effectiveMode = out.mode || DEFAULT_SETTINGS.mode;
  if (isPlainObject(rawPatch.dark)) {
    out.dark = normalizeThemeProfile(rawPatch.dark, DEFAULT_SETTINGS.dark, { mode: effectiveMode, unlockUnsafeRange });
  }
  if (isPlainObject(rawPatch.light)) {
    out.light = normalizeThemeProfile(rawPatch.light, DEFAULT_SETTINGS.light, { mode: effectiveMode, unlockUnsafeRange });
  }
  if (isPlainObject(rawPatch.ambient)) {
    out.ambient = normalizeAmbient(rawPatch.ambient, DEFAULT_AMBIENT);
  }
  if (isPlainObject(rawPatch.surfaceMaterial)) {
    out.surfaceMaterial = normalizeSurfaceMaterial(rawPatch.surfaceMaterial);
  }
  return out;
}

function normalizeWorkspaceBindings(raw, unlockUnsafeRange = false) {
  if (!isPlainObject(raw)) return {};
  const out = {};
  let count = 0;
  for (const [uri, binding] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(uri)) continue;
    const cleanUri = typeof uri === 'string' ? uri.trim().slice(0, 512) : '';
    if (!cleanUri || !isPlainObject(binding)) continue;
    if (count >= MAX_WORKSPACE_BINDINGS) break;
    const mode = binding.mode === 'disable' ? 'disable' : 'current';
    out[cleanUri] = {
      workspaceUri: cleanUri,
      label: typeof binding.label === 'string' ? binding.label.trim().slice(0, 80) : '',
      mode,
      libraryIds: normalizeLibraryIds(binding.libraryIds),
      patch: mode === 'disable' ? { enabled: false } : normalizeWorkspacePatch(binding.patch, unlockUnsafeRange),
      updatedAt: typeof binding.updatedAt === 'string' ? binding.updatedAt.slice(0, 64) : ''
    };
    count += 1;
  }
  return out;
}

/**
 * Normalize full settings object with safe defaults and clamped visibility caps.
 */
export function normalizeSettings(raw = {}) {
  const src = migrateLegacyRaw(raw);
  const language = LANGUAGE_OPTIONS.includes(src.language) ? src.language : DEFAULT_SETTINGS.language;
  const backgroundSource = BACKGROUND_SOURCES.includes(src.backgroundSource)
    ? src.backgroundSource
    : DEFAULT_SETTINGS.backgroundSource;
  const mode = MODES.includes(src.mode) ? src.mode : DEFAULT_SETTINGS.mode;
  const imagePairing = IMAGE_PAIRINGS.includes(src.imagePairing) ? src.imagePairing : DEFAULT_SETTINGS.imagePairing;
  const unlockUnsafeRange = typeof src.unlockUnsafeRange === 'boolean'
    ? src.unlockUnsafeRange
    : DEFAULT_SETTINGS.unlockUnsafeRange;
  const enabled = typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled;
  return {
    schemaVersion: SCHEMA_VERSION,
    enabled,
    language,
    backgroundSource,
    mode,
    imagePairing,
    unlockUnsafeRange,
    dark: normalizeThemeProfile(src.dark, DEFAULT_SETTINGS.dark, { mode, unlockUnsafeRange }),
    light: normalizeThemeProfile(src.light, DEFAULT_SETTINGS.light, { mode, unlockUnsafeRange }),
    ambient: normalizeAmbient(src.ambient, DEFAULT_AMBIENT),
    rotation: normalizeRotation(src.rotation),
    surfaceMaterial: normalizeSurfaceMaterial(src.surfaceMaterial),
    animation: normalizeAnimation(src.animation),
    customPresets: normalizeCustomPresets(src.customPresets, unlockUnsafeRange),
    workspaceBindings: normalizeWorkspaceBindings(src.workspaceBindings, unlockUnsafeRange),
    customCss: sanitizeCustomCss(src.customCss)
  };
}

const TOP_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));
const PROFILE_KEYS = new Set(Object.keys(DEFAULT_THEME_PROFILE));
const AMBIENT_KEYS = new Set(Object.keys(DEFAULT_AMBIENT));
const ROTATION_KEYS = new Set(Object.keys(DEFAULT_SETTINGS.rotation));
const SURFACE_KEYS = new Set(Object.keys(DEFAULT_SETTINGS.surfaceMaterial));
const ANIMATION_KEYS = new Set(Object.keys(DEFAULT_SETTINGS.animation));

function assertValidProfilePatch(key, value) {
  if (!isPlainObject(value)) {
    throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `設定欄位 ${key} 必須為物件`, { field: key });
  }
  assertNoForbiddenKeys(value, key);
  for (const [subKey, subVal] of Object.entries(value)) {
    if (!PROFILE_KEYS.has(subKey)) {
      throw createCodedError(ERROR_CODES.ERR_UNSUPPORTED_FIELD, `不支援的 ${key} 子欄位：${subKey}`, { field: `${key}.${subKey}` });
    }
    if (subKey === 'watermarkCorner') {
      if (!CORNERS.includes(subVal)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的浮水印位置：${subVal}`, { field: `${key}.${subKey}` });
      }
    } else if (subKey === 'blendMode') {
      if (!BLEND_MODES.includes(subVal)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的混合模式：${subVal}`, { field: `${key}.${subKey}` });
      }
    } else if (subKey === 'flipX') {
      if (typeof subVal !== 'boolean') {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `設定欄位 ${key}.${subKey} 必須為布林值`, { field: `${key}.${subKey}` });
      }
    } else if (typeof subVal !== 'number' || !Number.isFinite(subVal)) {
      throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `設定欄位 ${key}.${subKey} 必須為有效數值`, { field: `${key}.${subKey}` });
    }
  }
}

function assertValidAmbientPatch(value) {
  if (!isPlainObject(value)) {
    throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 ambient 必須為物件', { field: 'ambient' });
  }
  assertNoForbiddenKeys(value, 'ambient');
  for (const [subKey, subVal] of Object.entries(value)) {
    if (!AMBIENT_KEYS.has(subKey)) {
      throw createCodedError(ERROR_CODES.ERR_UNSUPPORTED_FIELD, `不支援的 ambient 子欄位：${subKey}`, { field: `ambient.${subKey}` });
    }
    if (subKey === 'pattern') {
      if (!AMBIENT_PATTERNS.includes(subVal)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的環境紋理樣式：${subVal}`, { field: 'ambient.pattern' });
      }
    } else if (subKey === 'primaryColor' || subKey === 'secondaryColor') {
      if (!isValidHexColor(subVal)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的色彩色碼：${subVal}`, { field: `ambient.${subKey}` });
      }
    } else if (subKey === 'useThemeAccent') {
      if (typeof subVal !== 'boolean') {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 ambient.useThemeAccent 必須為布林值', { field: 'ambient.useThemeAccent' });
      }
    } else if (typeof subVal !== 'number' || !Number.isFinite(subVal)) {
      throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `設定欄位 ambient.${subKey} 必須為有效數值`, { field: `ambient.${subKey}` });
    }
  }
}

function assertValidSubObject(key, value, allowedKeys, validators) {
  if (!isPlainObject(value)) {
    throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `設定欄位 ${key} 必須為物件`, { field: key });
  }
  assertNoForbiddenKeys(value, key);
  for (const [subKey, subVal] of Object.entries(value)) {
    if (!allowedKeys.has(subKey)) {
      throw createCodedError(ERROR_CODES.ERR_UNSUPPORTED_FIELD, `不支援的 ${key} 子欄位：${subKey}`, { field: `${key}.${subKey}` });
    }
    const validate = validators[subKey];
    if (validate) validate(subVal, value);
  }
}

/**
 * Validate a settings patch object, rejecting unknown fields, prototype pollution keys, and invalid values.
 */
export function assertValidPatch(patch) {
  if (!isPlainObject(patch)) {
    throw createCodedError(ERROR_CODES.ERR_INVALID_SETTINGS, '設定格式無效');
  }
  assertNoForbiddenKeys(patch);
  for (const [key, value] of Object.entries(patch)) {
    if (!TOP_KEYS.has(key)) {
      throw createCodedError(ERROR_CODES.ERR_UNSUPPORTED_FIELD, `不支援的設定欄位：${key}`, { field: key });
    }
    if (key === 'schemaVersion') {
      if (!Number.isInteger(value) || value < 1) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '無效的設定版本', { field: 'schemaVersion' });
      }
    } else if (key === 'enabled' || key === 'unlockUnsafeRange') {
      if (typeof value !== 'boolean') {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `設定欄位 ${key} 必須為布林值`, { field: key });
      }
    } else if (key === 'language') {
      if (!LANGUAGE_OPTIONS.includes(value)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `不支援的語言選項：${value}`, { field: 'language' });
      }
    } else if (key === 'backgroundSource') {
      if (!BACKGROUND_SOURCES.includes(value)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的背景來源：${value}`, { field: 'backgroundSource' });
      }
    } else if (key === 'mode') {
      if (!MODES.includes(value)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的版面模式：${value}`, { field: 'mode' });
      }
    } else if (key === 'imagePairing') {
      if (!IMAGE_PAIRINGS.includes(value)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的圖片配對模式：${value}`, { field: 'imagePairing' });
      }
    } else if (key === 'dark' || key === 'light') {
      assertValidProfilePatch(key, value);
    } else if (key === 'ambient') {
      assertValidAmbientPatch(value);
    } else if (key === 'rotation') {
      assertValidSubObject(key, value, ROTATION_KEYS, {
        mode: v => {
          if (!ROTATION_MODES.includes(v)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的輪播模式：${v}`, { field: 'rotation.mode' });
          }
        },
        intervalMinutes: v => {
          if (typeof v !== 'number' || !Number.isFinite(v)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 rotation.intervalMinutes 必須為有效數值', { field: 'rotation.intervalMinutes' });
          }
        },
        onlyFavorites: v => {
          if (typeof v !== 'boolean') {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 rotation.onlyFavorites 必須為布林值', { field: 'rotation.onlyFavorites' });
          }
        },
        lastRotatedAt: v => {
          if (typeof v !== 'string') {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 rotation.lastRotatedAt 必須為字串', { field: 'rotation.lastRotatedAt' });
          }
        }
      });
    } else if (key === 'surfaceMaterial') {
      assertValidSubObject(key, value, SURFACE_KEYS, {
        cardOpacity: v => {
          if (typeof v !== 'number' || !Number.isFinite(v)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 surfaceMaterial.cardOpacity 必須為有效數值', { field: 'surfaceMaterial.cardOpacity' });
          }
        },
        cardBlur: v => {
          if (typeof v !== 'number' || !Number.isFinite(v)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 surfaceMaterial.cardBlur 必須為有效數值', { field: 'surfaceMaterial.cardBlur' });
          }
        },
        readingStyle: v => {
          if (!READING_STYLES.includes(v)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的閱讀保護樣式：${v}`, { field: 'surfaceMaterial.readingStyle' });
          }
        },
        textShadow: v => {
          if (!TEXT_SHADOW_LEVELS.includes(v)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的文字陰影等級：${v}`, { field: 'surfaceMaterial.textShadow' });
          }
        },
        edgeVignette: v => {
          if (typeof v !== 'number' || !Number.isFinite(v)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 surfaceMaterial.edgeVignette 必須為有效數值', { field: 'surfaceMaterial.edgeVignette' });
          }
        }
      });
    } else if (key === 'animation') {
      assertValidSubObject(key, value, ANIMATION_KEYS, {
        pauseOnBlur: v => {
          if (typeof v !== 'boolean') {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 animation.pauseOnBlur 必須為布林值', { field: 'animation.pauseOnBlur' });
          }
        },
        respectReducedMotion: v => {
          if (typeof v !== 'boolean') {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 animation.respectReducedMotion 必須為布林值', { field: 'animation.respectReducedMotion' });
          }
        }
      });
    } else if (key === 'customCss') {
      if (typeof value !== 'string') {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 customCss 必須為字串', { field: 'customCss' });
      }
      const stripped = value.replace(/<\/style\s*>?/gi, '');
      const bytes = Buffer.byteLength(stripped, 'utf8');
      if (bytes > MAX_CUSTOM_CSS_BYTES) {
        throw createCodedError(
          ERROR_CODES.ERR_CUSTOM_CSS_TOO_LARGE,
          `自訂 CSS 超過 ${MAX_CUSTOM_CSS_BYTES} 位元組上限`,
          { bytes, maxBytes: MAX_CUSTOM_CSS_BYTES }
        );
      }
    } else if (key === 'customPresets') {
      if (!isPlainObject(value)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 customPresets 必須為物件', { field: 'customPresets' });
      }
      assertNoForbiddenKeys(value, 'customPresets');
      const entries = Object.entries(value);
      if (entries.length > MAX_CUSTOM_PRESETS) {
        throw createCodedError(ERROR_CODES.ERR_PRESET_LIMIT, `自訂預設數量已達上限 (${MAX_CUSTOM_PRESETS})`, { max: MAX_CUSTOM_PRESETS });
      }
      for (const [id, preset] of entries) {
        if (!PRESET_ID_RE.test(id) || Object.hasOwn(PRESETS, id) || !isPlainObject(preset)) {
          throw createCodedError(ERROR_CODES.ERR_INVALID_PRESET_NAME, `無效的自訂預設項目：${id}`, { id });
        }
        assertNoForbiddenKeys(preset, `customPresets.${id}`);
        if (typeof preset.name !== 'string' || !preset.name.trim() || preset.name.trim().length > 48) {
          throw createCodedError(ERROR_CODES.ERR_INVALID_PRESET_NAME, '自訂預設名稱無效', { id });
        }
        if (preset.mode !== undefined && !MODES.includes(preset.mode)) {
          throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的版面模式：${preset.mode}`, { field: `customPresets.${id}.mode` });
        }
        if (preset.dark !== undefined) assertValidProfilePatch(`customPresets.${id}.dark`, preset.dark);
        if (preset.light !== undefined) assertValidProfilePatch(`customPresets.${id}.light`, preset.light);
      }
    } else if (key === 'workspaceBindings') {
      if (!isPlainObject(value)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '設定欄位 workspaceBindings 必須為物件', { field: 'workspaceBindings' });
      }
      assertNoForbiddenKeys(value, 'workspaceBindings');
      const entries = Object.entries(value);
      if (entries.length > MAX_WORKSPACE_BINDINGS) {
        throw createCodedError(ERROR_CODES.ERR_WORKSPACE_LIMIT, `工作區綁定數量已達上限 (${MAX_WORKSPACE_BINDINGS})`, { max: MAX_WORKSPACE_BINDINGS });
      }
      for (const [uri, binding] of entries) {
        if (!uri.trim() || !isPlainObject(binding)) {
          throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的工作區綁定：${uri}`, { field: 'workspaceBindings' });
        }
        assertNoForbiddenKeys(binding, `workspaceBindings.${uri}`);
      }
    }
  }
}

/**
 * Apply one of the built-in or custom presets onto current settings.
 */
export function applyPreset(currentSettings, presetId) {
  const builtin = Object.hasOwn(PRESETS, presetId) ? PRESETS[presetId] : null;
  const custom = !builtin && isPlainObject(currentSettings?.customPresets) && Object.hasOwn(currentSettings.customPresets, presetId)
    ? currentSettings.customPresets[presetId]
    : null;
  const preset = builtin || custom;
  if (!preset) {
    throw createCodedError(ERROR_CODES.ERR_UNKNOWN_PRESET, `未知的預設風格：${presetId}`, { presetId });
  }
  const base = normalizeSettings(currentSettings);
  const next = {
    ...base,
    schemaVersion: SCHEMA_VERSION,
    enabled: true,
    mode: preset.mode || base.mode,
    dark: { ...base.dark, ...(preset.dark || {}) },
    light: { ...base.light, ...(preset.light || {}) }
  };
  if (custom) {
    if (BACKGROUND_SOURCES.includes(custom.backgroundSource)) next.backgroundSource = custom.backgroundSource;
    if (custom.ambient) next.ambient = { ...base.ambient, ...custom.ambient };
    if (custom.surfaceMaterial) next.surfaceMaterial = { ...base.surfaceMaterial, ...custom.surfaceMaterial };
  }
  return normalizeSettings(next);
}

/**
 * Strip local-only workspace bindings and rotation timestamps before exporting settings.
 */
export function sanitizeExportConfig(settings) {
  const normalized = normalizeSettings(settings);
  const copy = {
    ...normalized,
    rotation: { ...normalized.rotation }
  };
  delete copy.workspaceBindings;
  delete copy.rotation.lastRotatedAt;
  return copy;
}

/**
 * Validate and normalize an imported settings configuration object.
 */
export function validateImportedConfig(raw) {
  if (!isPlainObject(raw)) {
    throw createCodedError(ERROR_CODES.ERR_INVALID_SETTINGS, '匯入的設定格式無效');
  }
  const candidate = { ...raw };
  if ('bossKey' in candidate) delete candidate.bossKey;
  if ('adaptiveDimming' in candidate) delete candidate.adaptiveDimming;
  if ('aiTuning' in candidate) delete candidate.aiTuning;
  assertValidPatch(candidate);
  const normalized = normalizeSettings(candidate);
  normalized.workspaceBindings = {};
  normalized.rotation = { ...normalized.rotation, lastRotatedAt: '' };
  return normalized;
}

function generateCustomPresetId(name, existing) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'custom';
  const hash = createHash('sha256').update(`${name}:${Date.now()}:${Math.random()}`).digest('hex').slice(0, 8);
  let candidate = `custom-${slug}-${hash}`;
  let idx = 2;
  while (Object.hasOwn(PRESETS, candidate) || Object.hasOwn(existing, candidate)) {
    candidate = `custom-${slug}-${hash}-${idx}`;
    idx += 1;
  }
  return candidate;
}

function extractStatKey(st) {
  return st ? { mtimeMs: st.mtimeMs, size: st.size, ino: st.ino } : null;
}

function statKeysEqual(a, b) {
  return Boolean(a && b && a.mtimeMs === b.mtimeMs && a.size === b.size && a.ino === b.ino);
}

function writeAtomicJson(filePath, value, fsImpl = { writeFileSync, renameSync, rmSync }) {
  const tmpPath = `${filePath}.tmp`;
  try {
    fsImpl.writeFileSync(tmpPath, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fsImpl.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fsImpl.rmSync(tmpPath, { force: true }); } catch {}
    throw err;
  }
}

/**
 * Create an atomic JSON-backed settings store for agy-canvas-bg.
 */
export function createSettingsStore(directory = pluginDataDir(), fsOverrides = {}) {
  const fsImpl = {
    mkdirSync: fsOverrides.mkdirSync || mkdirSync,
    readFileSync: fsOverrides.readFileSync || readFileSync,
    renameSync: fsOverrides.renameSync || renameSync,
    rmSync: fsOverrides.rmSync || rmSync,
    statSync: fsOverrides.statSync || statSync,
    writeFileSync: fsOverrides.writeFileSync || writeFileSync
  };
  const filePath = join(directory, 'settings.json');
  let cachedStat = null;
  let cachedValue = null;

  const persist = value => {
    const cloned = structuredClone(value);
    fsImpl.mkdirSync(directory, { recursive: true });
    writeAtomicJson(filePath, cloned, fsImpl);
    try {
      cachedStat = extractStatKey(fsImpl.statSync(filePath));
      cachedValue = structuredClone(cloned);
    } catch {
      cachedStat = null;
      cachedValue = null;
    }
    return cloned;
  };
  return {
    filePath,
    get() {
      try {
        let st;
        try {
          st = extractStatKey(fsImpl.statSync(filePath));
        } catch {
          cachedStat = null;
          cachedValue = null;
          return normalizeSettings(DEFAULT_SETTINGS);
        }
        if (cachedValue && statKeysEqual(cachedStat, st)) {
          return structuredClone(cachedValue);
        }
        const parsed = JSON.parse(fsImpl.readFileSync(filePath, 'utf8'));
        const normalized = normalizeSettings(parsed);
        if (!(Number(parsed?.schemaVersion) >= SCHEMA_VERSION)) {
          try {
            return persist(normalized);
          } catch {}
        }
        cachedStat = st;
        cachedValue = structuredClone(normalized);
        return normalized;
      } catch {
        cachedStat = null;
        cachedValue = null;
        return normalizeSettings(DEFAULT_SETTINGS);
      }
    },
    set(patch) {
      assertValidPatch(patch);
      const current = this.get();
      const merged = {
        ...current,
        ...patch,
        schemaVersion: SCHEMA_VERSION,
        dark: patch.dark ? { ...current.dark, ...patch.dark } : current.dark,
        light: patch.light ? { ...current.light, ...patch.light } : current.light,
        ambient: patch.ambient ? { ...current.ambient, ...patch.ambient } : current.ambient,
        rotation: patch.rotation ? { ...current.rotation, ...patch.rotation } : current.rotation,
        surfaceMaterial: patch.surfaceMaterial
          ? { ...current.surfaceMaterial, ...patch.surfaceMaterial }
          : current.surfaceMaterial,
        animation: patch.animation ? { ...current.animation, ...patch.animation } : current.animation,
        customPresets: patch.customPresets ?? current.customPresets,
        workspaceBindings: patch.workspaceBindings ?? current.workspaceBindings
      };
      return persist(normalizeSettings(merged));
    },
    applyPreset(presetId) {
      return persist(applyPreset(this.get(), presetId));
    },
    saveCustomPreset(name) {
      if (typeof name !== 'string') {
        throw createCodedError(ERROR_CODES.ERR_INVALID_PRESET_NAME, '自訂預設名稱無效');
      }
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 48) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_PRESET_NAME, '自訂預設名稱長度須為 1 至 48 字元');
      }
      const current = this.get();
      if (Object.keys(current.customPresets).length >= MAX_CUSTOM_PRESETS) {
        throw createCodedError(
          ERROR_CODES.ERR_PRESET_LIMIT,
          `自訂預設數量已達上限 (${MAX_CUSTOM_PRESETS})`,
          { max: MAX_CUSTOM_PRESETS }
        );
      }
      const id = generateCustomPresetId(trimmed, current.customPresets);
      const preset = {
        id,
        name: trimmed,
        mode: current.mode,
        backgroundSource: current.backgroundSource,
        dark: { ...current.dark },
        light: { ...current.light },
        ambient: { ...current.ambient },
        surfaceMaterial: { ...current.surfaceMaterial },
        createdAt: new Date().toISOString()
      };
      const saved = persist(normalizeSettings({
        ...current,
        customPresets: { ...current.customPresets, [id]: preset }
      }));
      return { id, preset: { ...saved.customPresets[id] }, settings: saved };
    },
    deleteCustomPreset(id) {
      const current = this.get();
      if (typeof id !== 'string' || !Object.hasOwn(current.customPresets, id)) {
        throw createCodedError(ERROR_CODES.ERR_UNKNOWN_PRESET, `未知的自訂預設風格：${id}`, { presetId: id });
      }
      const nextPresets = { ...current.customPresets };
      delete nextPresets[id];
      return persist(normalizeSettings({ ...current, customPresets: nextPresets }));
    },
    setWorkspaceBinding(workspaceUri, binding = {}) {
      const cleanUri = typeof workspaceUri === 'string' ? workspaceUri.trim().slice(0, 512) : '';
      if (!cleanUri || FORBIDDEN_KEYS.has(cleanUri)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '無效的工作區 URI', { field: 'workspaceUri' });
      }
      if (!isPlainObject(binding)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '無效的工作區綁定設定', { field: 'workspaceBindings' });
      }
      assertNoForbiddenKeys(binding, 'workspaceBinding');
      if (binding.mode !== undefined && binding.mode !== 'current' && binding.mode !== 'disable') {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, `無效的工作區綁定模式：${binding.mode}`, { field: 'mode' });
      }
      const current = this.get();
      const exists = Object.hasOwn(current.workspaceBindings, cleanUri);
      if (!exists && Object.keys(current.workspaceBindings).length >= MAX_WORKSPACE_BINDINGS) {
        throw createCodedError(
          ERROR_CODES.ERR_WORKSPACE_LIMIT,
          `工作區綁定數量已達上限 (${MAX_WORKSPACE_BINDINGS})`,
          { max: MAX_WORKSPACE_BINDINGS }
        );
      }
      const mode = binding.mode === 'disable' ? 'disable' : 'current';
      const patch = mode === 'disable'
        ? { enabled: false }
        : (isPlainObject(binding.patch)
          ? normalizeWorkspacePatch(binding.patch, current.unlockUnsafeRange)
          : {
              enabled: true,
              backgroundSource: current.backgroundSource,
              mode: current.mode,
              imagePairing: current.imagePairing,
              dark: { ...current.dark },
              light: { ...current.light },
              ambient: { ...current.ambient },
              surfaceMaterial: { ...current.surfaceMaterial }
            });
      const entry = {
        workspaceUri: cleanUri,
        label: typeof binding.label === 'string' ? binding.label.trim().slice(0, 80) : '',
        mode,
        libraryIds: normalizeLibraryIds(binding.libraryIds),
        patch,
        updatedAt: new Date().toISOString()
      };
      return persist(normalizeSettings({
        ...current,
        workspaceBindings: { ...current.workspaceBindings, [cleanUri]: entry }
      }));
    },
    deleteWorkspaceBinding(workspaceUri) {
      const cleanUri = typeof workspaceUri === 'string' ? workspaceUri.trim().slice(0, 512) : '';
      if (!cleanUri || FORBIDDEN_KEYS.has(cleanUri)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '無效的工作區 URI', { field: 'workspaceUri' });
      }
      const current = this.get();
      if (!Object.hasOwn(current.workspaceBindings, cleanUri)) {
        return current;
      }
      const nextBindings = { ...current.workspaceBindings };
      delete nextBindings[cleanUri];
      return persist(normalizeSettings({ ...current, workspaceBindings: nextBindings }));
    },
    resolveEffectiveSettings(workspaceUris = []) {
      const current = this.get();
      const list = Array.isArray(workspaceUris)
        ? workspaceUris
        : (typeof workspaceUris === 'string' ? [workspaceUris] : []);
      let matchedKey = null;
      let matchedBinding = null;
      for (const rawUri of list) {
        if (typeof rawUri !== 'string') continue;
        const trimmed = rawUri.trim();
        if (!trimmed || FORBIDDEN_KEYS.has(trimmed)) continue;
        if (Object.hasOwn(current.workspaceBindings, trimmed)) {
          matchedKey = trimmed;
          matchedBinding = current.workspaceBindings[trimmed];
          break;
        }
        const withoutSlash = trimmed.replace(/\/+$/, '');
        if (withoutSlash && Object.hasOwn(current.workspaceBindings, withoutSlash)) {
          matchedKey = withoutSlash;
          matchedBinding = current.workspaceBindings[withoutSlash];
          break;
        }
      }
      if (!matchedBinding) {
        return { effectiveSettings: current, matchedKey: null, matchedBinding: null };
      }
      if (matchedBinding.mode === 'disable') {
        return {
          effectiveSettings: normalizeSettings({ ...current, enabled: false }),
          matchedKey,
          matchedBinding: { ...matchedBinding }
        };
      }
      const p = matchedBinding.patch || {};
      const effectiveSettings = normalizeSettings({
        ...current,
        ...p,
        schemaVersion: SCHEMA_VERSION,
        dark: p.dark ? { ...current.dark, ...p.dark } : current.dark,
        light: p.light ? { ...current.light, ...p.light } : current.light,
        ambient: p.ambient ? { ...current.ambient, ...p.ambient } : current.ambient,
        surfaceMaterial: p.surfaceMaterial ? { ...current.surfaceMaterial, ...p.surfaceMaterial } : current.surfaceMaterial
      });
      return {
        effectiveSettings,
        matchedKey,
        matchedBinding: { ...matchedBinding }
      };
    },
    resetTheme(theme) {
      if (theme !== 'dark' && theme !== 'light') {
        throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, '無效的主題名稱', { field: 'theme', value: theme });
      }
      const current = this.get();
      return persist(normalizeSettings({ ...current, schemaVersion: SCHEMA_VERSION, [theme]: { ...DEFAULT_SETTINGS[theme] } }));
    },
    resetAll() {
      return persist(normalizeSettings(DEFAULT_SETTINGS));
    }
  };
}
