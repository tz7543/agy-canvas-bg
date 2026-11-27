import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_CODES } from '../lib/errors.mjs';
import {
  applyPreset,
  assertValidPatch,
  BACKGROUND_SOURCES,
  createSettingsStore,
  DEFAULT_SETTINGS,
  MAX_CUSTOM_CSS_BYTES,
  MAX_CUSTOM_PRESETS,
  MAX_WORKSPACE_BINDINGS,
  normalizeSettings,
  READING_STYLES,
  ROTATION_MODES,
  SAFE_VISIBILITY_CAP,
  sanitizeExportConfig,
  SCHEMA_VERSION,
  TEXT_SHADOW_LEVELS,
  UNLOCKED_VISIBILITY_CAP,
  validateImportedConfig
} from '../lib/settings.mjs';

test('defaults and safe visibility clamping', () => {
  const normalized = normalizeSettings({
    mode: 'cover',
    unlockUnsafeRange: false,
    dark: { visibility: 99, blur: 100, saturate: -5, brightness: 20, contrast: 200, readingBackdrop: 120, blendMode: 'screen', scale: 250, flipX: true },
    light: { visibility: 70, centerVeil: 99, blendMode: 'multiply', scale: 50 }
  });
  assert.equal(normalized.schemaVersion, SCHEMA_VERSION);
  assert.equal(SCHEMA_VERSION, 3);
  assert.equal(normalized.dark.visibility, SAFE_VISIBILITY_CAP.cover);
  assert.equal(normalized.dark.blur, 24);
  assert.equal(normalized.dark.saturate, 0);
  assert.equal(normalized.dark.brightness, 40);
  assert.equal(normalized.dark.contrast, 135);
  assert.equal(normalized.dark.readingBackdrop, 85);
  assert.equal(normalized.dark.blendMode, 'screen');
  assert.equal(normalized.dark.scale, 200);
  assert.equal(normalized.dark.flipX, true);
  assert.equal(normalized.light.visibility, SAFE_VISIBILITY_CAP.cover);
  assert.equal(normalized.light.centerVeil, 60);
  assert.equal(normalized.light.blendMode, 'multiply');
  assert.equal(normalized.light.scale, 100);
  assert.equal(normalized.light.flipX, false);

  assert.deepEqual(BACKGROUND_SOURCES, ['image', 'ambient']);
  assert.deepEqual(ROTATION_MODES, ['off', 'conversation', 'interval', 'daily']);
  assert.deepEqual(READING_STYLES, ['halo', 'card', 'none']);
  assert.deepEqual(TEXT_SHADOW_LEVELS, ['off', 'subtle', 'crisp']);

  const watermarkClamped = normalizeSettings({
    mode: 'watermark',
    unlockUnsafeRange: false,
    dark: { visibility: 95, watermarkCorner: 'right-side' }
  });
  assert.equal(watermarkClamped.dark.visibility, SAFE_VISIBILITY_CAP.watermark);
  assert.equal(watermarkClamped.dark.watermarkCorner, 'right-side');

  const unlocked = normalizeSettings({
    mode: 'cover',
    unlockUnsafeRange: true,
    dark: { visibility: 100 }
  });
  assert.equal(unlocked.dark.visibility, UNLOCKED_VISIBILITY_CAP);
});

test('legacy v0.1.0 untouched defaults auto-migrate and v2 upgrades cleanly to v3', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-migrate-'));
  try {
    const legacy = {
      enabled: true,
      mode: 'cover',
      imagePairing: 'separate',
      unlockUnsafeRange: false,
      dark: { visibility: 14, blur: 6, centerVeil: 25, saturate: 68 },
      light: { visibility: 11, blur: 6, centerVeil: 25, saturate: 60 }
    };
    writeFileSync(join(dir, 'settings.json'), JSON.stringify(legacy), 'utf8');
    const store = createSettingsStore(dir);
    const migrated = store.get();
    assert.equal(migrated.schemaVersion, SCHEMA_VERSION);
    assert.equal(migrated.imagePairing, 'separate');
    assert.equal(migrated.dark.visibility, DEFAULT_SETTINGS.dark.visibility);
    assert.equal(migrated.dark.blur, 0);
    assert.equal(migrated.light.visibility, DEFAULT_SETTINGS.light.visibility);
    assert.equal(migrated.light.blendMode, 'multiply');

    const persisted = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'));
    assert.equal(persisted.schemaVersion, SCHEMA_VERSION);

    // Custom values that do not match untouched v0.1.0 defaults are preserved.
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({
      enabled: true,
      mode: 'cover',
      imagePairing: 'shared',
      dark: { visibility: 25, blur: 2, centerVeil: 10 },
      light: { visibility: 22, blur: 2, centerVeil: 10 }
    }), 'utf8');
    const customLoaded = createSettingsStore(dir).get();
    assert.equal(customLoaded.dark.visibility, 25);
    assert.equal(customLoaded.dark.blur, 2);

    // Schema v2 user values (even if numerically matching old v0.1.0) are preserved during v2 -> v3 upgrade.
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({
      schemaVersion: 2,
      enabled: true,
      language: 'en',
      mode: 'cover',
      imagePairing: 'separate',
      dark: { visibility: 14, blur: 6, centerVeil: 25, blendMode: 'screen' },
      light: { visibility: 30, blur: 0, centerVeil: 0, blendMode: 'multiply' }
    }), 'utf8');
    const v2Upgraded = createSettingsStore(dir).get();
    assert.equal(v2Upgraded.schemaVersion, 3);
    assert.equal(v2Upgraded.language, 'en');
    assert.equal(v2Upgraded.imagePairing, 'separate');
    assert.equal(v2Upgraded.dark.visibility, 14);
    assert.equal(v2Upgraded.dark.blur, 6);
    assert.equal(v2Upgraded.dark.scale, 100);
    assert.equal(v2Upgraded.dark.flipX, false);
    assert.equal(v2Upgraded.backgroundSource, 'image');
    assert.equal(v2Upgraded.surfaceMaterial.cardOpacity, 100);
    assert.equal('bossKey' in v2Upgraded, false);
    // Legacy bossKey, adaptiveDimming, and aiTuning in raw settings or imported config are safely ignored and stripped
    assert.equal('bossKey' in normalizeSettings({ bossKey: { enabled: true, shortcut: 'Mod+Shift+Alt+B' } }), false);
    assert.equal('adaptiveDimming' in normalizeSettings({ adaptiveDimming: { enabled: true, emptyCanvasBoost: 20 } }), false);
    assert.equal('bossKey' in validateImportedConfig({ bossKey: { enabled: true, shortcut: 'Mod+Shift+Alt+B' } }), false);
    assert.equal('adaptiveDimming' in validateImportedConfig({ adaptiveDimming: { enabled: true, emptyCanvasBoost: 20 } }), false);
    assert.equal('aiTuning' in validateImportedConfig({ aiTuning: { autoOnUpload: true } }), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('applyPreset updates mode, blendMode, and dark/light profiles for all 4 presets', () => {
  const animeDark = applyPreset(DEFAULT_SETTINGS, 'anime-dark');
  assert.equal(animeDark.mode, 'cover');
  assert.equal(animeDark.dark.blendMode, 'screen');
  assert.equal(animeDark.light.blendMode, 'multiply');
  assert.equal(animeDark.dark.blur, 0);

  const animeBright = applyPreset(DEFAULT_SETTINGS, 'anime-bright');
  assert.equal(animeBright.dark.brightness, 74);
  assert.equal(animeBright.light.blendMode, 'multiply');

  const sideArt = applyPreset(animeBright, 'side-art');
  assert.equal(sideArt.mode, 'watermark');
  assert.equal(sideArt.dark.watermarkCorner, 'right-side');

  const subtle = applyPreset(sideArt, 'subtle');
  assert.equal(subtle.mode, 'cover');
  assert.equal(subtle.dark.visibility, 16);
  assert.equal(subtle.dark.blur, 6);
});

test('settingsStore persists atomically and rejects invalid patches with coded errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-settings-'));
  try {
    const store = createSettingsStore(dir);
    assert.deepEqual(store.get(), DEFAULT_SETTINGS);
    assert.equal(store.get().language, 'auto');

    const updated = store.set({
      language: 'ja',
      backgroundSource: 'ambient',
      ambient: { pattern: 'dot-matrix', primaryColor: '#112233', useThemeAccent: false, scale: 140, opacity: 60 },
      rotation: { mode: 'interval', intervalMinutes: 45, onlyFavorites: true },
      surfaceMaterial: { cardOpacity: 88, cardBlur: 16, readingStyle: 'card', textShadow: 'crisp', edgeVignette: 20 },
      animation: { pauseOnBlur: false, respectReducedMotion: true },
      dark: { visibility: 48, blendMode: 'screen', readingBackdrop: 30, scale: 125, flipX: true },
      customCss: 'body { opacity: 1; }</STYLE><style>'
    });
    assert.equal(updated.language, 'ja');
    assert.equal(updated.backgroundSource, 'ambient');
    assert.equal(updated.ambient.pattern, 'dot-matrix');
    assert.equal(updated.rotation.mode, 'interval');
    assert.equal(updated.surfaceMaterial.cardOpacity, 88);
    assert.equal(updated.surfaceMaterial.readingStyle, 'card');
    assert.equal(updated.surfaceMaterial.textShadow, 'crisp');
    assert.equal(updated.dark.visibility, 48);
    assert.equal(updated.dark.blendMode, 'screen');
    assert.equal(updated.dark.readingBackdrop, 30);
    assert.equal(updated.dark.scale, 125);
    assert.equal(updated.dark.flipX, true);
    assert.equal(updated.light.visibility, DEFAULT_SETTINGS.light.visibility);
    assert.equal(/<\/style/i.test(updated.customCss), false);

    const reloaded = createSettingsStore(dir).get();
    assert.equal(reloaded.language, 'ja');
    assert.equal(reloaded.dark.visibility, 48);
    assert.equal(reloaded.dark.blendMode, 'screen');
    assert.equal(reloaded.dark.scale, 125);
    assert.equal(reloaded.dark.flipX, true);

    assert.throws(() => store.set({ unknownKey: true }), err => err.code === ERROR_CODES.ERR_UNSUPPORTED_FIELD && /不支援的設定欄位/.test(err.message));
    assert.throws(() => store.set({ language: 'klingon' }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE && /不支援的語言選項/.test(err.message));
    assert.throws(() => store.set({ mode: 'tile' }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE && /無效的版面模式/.test(err.message));
    assert.throws(() => store.set({ dark: { blendMode: 'difference' } }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE && /無效的混合模式/.test(err.message));
    assert.throws(() => store.set({ dark: { watermarkCorner: 'center' } }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE && /無效的浮水印位置/.test(err.message));
    assert.throws(() => store.set({ dark: { visibility: 'abc' } }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE && /必須為有效數值/.test(err.message));
    assert.throws(() => store.set({ dark: { flipX: 'yes' } }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE);
    assert.throws(() => store.set({ backgroundSource: 'video' }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE);
    assert.throws(() => store.set({ ambient: { primaryColor: 'red' } }), err => err.code === ERROR_CODES.ERR_INVALID_VALUE);
    assert.throws(
      () => store.set({ customCss: 'a'.repeat(MAX_CUSTOM_CSS_BYTES + 1) }),
      err => err.code === ERROR_CODES.ERR_CUSTOM_CSS_TOO_LARGE
    );

    // Prototype pollution attempts rejected
    const protoPayload = JSON.parse('{"__proto__":{"polluted":true}}');
    assert.throws(() => assertValidPatch(protoPayload), err => err.code === ERROR_CODES.ERR_UNSUPPORTED_FIELD);
    assert.throws(
      () => assertValidPatch(JSON.parse('{"dark":{"constructor":{"prototype":{"x":1}}}}')),
      err => err.code === ERROR_CODES.ERR_UNSUPPORTED_FIELD
    );

    const resetLight = store.set({ light: { visibility: 30 } });
    assert.equal(resetLight.light.visibility, 30);
    const afterThemeReset = store.resetTheme('light');
    assert.equal(afterThemeReset.light.visibility, DEFAULT_SETTINGS.light.visibility);
    assert.equal(afterThemeReset.dark.visibility, 48);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('custom presets, workspace bindings, and export/import sanitization', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-v3-'));
  try {
    const store = createSettingsStore(dir);
    store.set({ mode: 'watermark', dark: { visibility: 50, scale: 130, flipX: true } });

    const saved = store.saveCustomPreset('夜間立繪');
    assert.ok(saved.id);
    assert.equal(saved.preset.name, '夜間立繪');
    assert.equal(saved.settings.customPresets[saved.id].dark.scale, 130);

    store.set({ mode: 'cover', dark: { visibility: 20, scale: 100, flipX: false } });
    const applied = store.applyPreset(saved.id);
    assert.equal(applied.mode, 'watermark');
    assert.equal(applied.dark.visibility, 50);
    assert.equal(applied.dark.scale, 130);
    assert.equal(applied.dark.flipX, true);

    assert.throws(() => store.saveCustomPreset('   '), err => err.code === ERROR_CODES.ERR_INVALID_PRESET_NAME);
    assert.throws(() => store.applyPreset('nonexistent-preset'), err => err.code === ERROR_CODES.ERR_UNKNOWN_PRESET);

    const afterDelete = store.deleteCustomPreset(saved.id);
    assert.equal(afterDelete.customPresets[saved.id], undefined);
    assert.throws(() => store.deleteCustomPreset(saved.id), err => err.code === ERROR_CODES.ERR_UNKNOWN_PRESET);

    for (let i = 0; i < MAX_CUSTOM_PRESETS; i++) {
      store.saveCustomPreset(`Preset ${i}`);
    }
    assert.throws(() => store.saveCustomPreset('Overflow'), err => err.code === ERROR_CODES.ERR_PRESET_LIMIT);

    // Workspace bindings
    store.setWorkspaceBinding('file:///repo/alpha', {
      label: 'Alpha',
      mode: 'current',
      libraryIds: { shared: 'lib_abcdef12' }
    });
    store.setWorkspaceBinding('file:///repo/disabled', {
      label: 'Disabled',
      mode: 'disable'
    });

    const alphaResolved = store.resolveEffectiveSettings(['file:///repo/other', 'file:///repo/alpha/']);
    assert.equal(alphaResolved.matchedKey, 'file:///repo/alpha');
    assert.equal(alphaResolved.effectiveSettings.enabled, true);
    assert.equal(alphaResolved.matchedBinding.libraryIds.shared, 'lib_abcdef12');

    const disabledResolved = store.resolveEffectiveSettings(['file:///repo/disabled']);
    assert.equal(disabledResolved.matchedKey, 'file:///repo/disabled');
    assert.equal(disabledResolved.effectiveSettings.enabled, false);

    const noMatch = store.resolveEffectiveSettings(['file:///repo/unknown']);
    assert.equal(noMatch.matchedKey, null);
    assert.equal(noMatch.matchedBinding, null);

    // Export / Import
    store.set({ rotation: { lastRotatedAt: '2026-11-27T00:00:00.000Z' } });
    const exported = sanitizeExportConfig(store.get());
    assert.equal('workspaceBindings' in exported, false);
    assert.equal('lastRotatedAt' in exported.rotation, false);

    const imported = validateImportedConfig(exported);
    assert.equal(imported.schemaVersion, SCHEMA_VERSION);
    assert.deepEqual(imported.workspaceBindings, {});
    assert.equal(imported.rotation.lastRotatedAt, '');

    assert.throws(() => validateImportedConfig({ badField: 1 }), err => err.code === ERROR_CODES.ERR_UNSUPPORTED_FIELD);
    assert.throws(() => validateImportedConfig(null), err => err.code === ERROR_CODES.ERR_INVALID_SETTINGS);

    // Workspace binding limit
    for (let i = 0; i < MAX_WORKSPACE_BINDINGS - 2; i++) {
      store.setWorkspaceBinding(`file:///repo/extra-${i}`, { mode: 'disable' });
    }
    assert.throws(
      () => store.setWorkspaceBinding('file:///repo/overflow', { mode: 'disable' }),
      err => err.code === ERROR_CODES.ERR_WORKSPACE_LIMIT
    );
    store.deleteWorkspaceBinding('file:///repo/alpha');
    assert.equal(store.resolveEffectiveSettings(['file:///repo/alpha']).matchedKey, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('settingsStore caches unchanged disk reads, invalidates on external overwrite, isolates mutations, and cleans up .tmp on write error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-cache-'));
  try {
    let readCalls = 0;
    const store = createSettingsStore(dir, {
      readFileSync: (...args) => {
        readCalls += 1;
        return readFileSync(...args);
      }
    });

    store.set({ language: 'en', dark: { visibility: 44 } });
    assert.equal(readCalls, 0);

    // Repeated reads hit statSync cache and do not call readFileSync
    const r1 = store.get();
    const r2 = store.get();
    assert.equal(readCalls, 0);
    assert.equal(r1.language, 'en');
    assert.equal(r2.dark.visibility, 44);

    // Caller mutation isolation
    r1.dark.visibility = 999;
    r1.ambient.pattern = 'mutated';
    const r3 = store.get();
    assert.equal(r3.dark.visibility, 44);
    assert.equal(r3.ambient.pattern, DEFAULT_SETTINGS.ambient.pattern);

    // External overwrite invalidates cache
    const external = { ...r3, language: 'ko', dark: { ...r3.dark, visibility: 51 } };
    writeFileSync(join(dir, 'settings.json'), JSON.stringify(external, null, 2) + '\n', 'utf8');
    const r4 = store.get();
    assert.equal(readCalls, 1);
    assert.equal(r4.language, 'ko');
    assert.equal(r4.dark.visibility, 51);

    // Second read after external overwrite hits cache again
    const r5 = store.get();
    assert.equal(readCalls, 1);
    assert.equal(r5.language, 'ko');

    // .tmp cleanup when renameSync fails during write
    const failingStore = createSettingsStore(dir, {
      statSync,
      renameSync: () => {
        throw new Error('EACCES simulated');
      }
    });
    assert.throws(() => failingStore.set({ language: 'fr' }), /EACCES simulated/);
    assert.equal(existsSync(`${failingStore.filePath}.tmp`), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
