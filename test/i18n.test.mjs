import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ERROR_CODE_TO_KEY,
  SUPPORTED_LANGUAGES,
  formatMessage,
  getMessages,
  localizeErrorCode,
  matchLocale,
  resolveLanguage,
  t
} from '../lib/locales/index.mjs';

const EXPECTED_ERROR_CODES = [
  'ERR_INVALID_SETTINGS',
  'ERR_UNSUPPORTED_FIELD',
  'ERR_INVALID_VALUE',
  'ERR_UNKNOWN_PRESET',
  'ERR_INVALID_SLOT',
  'ERR_EMPTY_IMAGE',
  'ERR_IMAGE_TOO_LARGE',
  'ERR_UNSUPPORTED_IMAGE_FORMAT',
  'ERR_LIBRARY_LIMIT',
  'ERR_LIBRARY_NOT_FOUND',
  'ERR_INVALID_PACK',
  'ERR_CDP_NO_PORT',
  'ERR_CDP_CONNECT_FAILED',
  'ERR_CDP_TIMEOUT',
  'ERR_CUSTOM_CSS_TOO_LARGE',
  'ERR_PRESET_LIMIT',
  'ERR_INVALID_PRESET_NAME',
  'ERR_WORKSPACE_LIMIT',
  'ERR_AI_NO_IMAGE',
  'ERR_AI_UNAVAILABLE',
  'ERR_AI_FAILED'
];

const EXPECTED_NEW_KEYS = [
  'sourceTitle', 'sourceImage', 'sourceAmbient', 'ambientPatternTitle',
  'ambientAuroraMesh', 'ambientDotMatrix', 'ambientBlueprintGrid',
  'ambientSoftGrain', 'ambientRadialGlow', 'ambientUseThemeAccent',
  'ambientPrimaryColor', 'ambientSecondaryColor', 'ambientScale',
  'ambientOpacity', 'ambientReadyHint',
  'autoToneBtn', 'autoToneHint', 'msgAutoToneApplied',
  'focalPickerLabel', 'focalPickerHint', 'sliderScale', 'flipXLabel',
  'libraryTitle', 'libraryEmpty', 'libraryCount', 'libraryApplyBtn',
  'libraryFavoriteBtn', 'libraryDeleteBtn', 'rotationLabel', 'rotationOff',
  'rotationConversation', 'rotationInterval', 'rotationDaily',
  'rotationIntervalSlider', 'rotationOnlyFavorites', 'shuffleNowBtn',
  'msgShuffled', 'msgLibraryApplied', 'msgLibraryDeleted',
  'workspaceTitle', 'workspaceCurrentLabel', 'workspaceNoneOpen',
  'workspaceBindCurrentBtn', 'workspaceDisableHereBtn', 'workspaceUnbindBtn',
  'workspaceBoundBadge', 'workspaceBindingsEmpty', 'msgWorkspaceBound',
  'msgWorkspaceUnbound',
  'customPresetsTitle', 'savePresetPlaceholder', 'savePresetBtn',
  'deletePresetBtn', 'exportSettingsBtn', 'exportPackBtn', 'importBtn',
  'msgPresetSaved', 'msgPresetDeleted', 'msgExported', 'msgImported',
  'advancedSummary', 'materialTitle', 'sliderCardOpacity', 'sliderCardBlur',
  'sliderEdgeVignette', 'readingStyleLabel', 'readingStyleHalo',
  'readingStyleCard', 'readingStyleNone', 'textShadowLabel',
  'textShadowOff', 'textShadowSubtle', 'textShadowCrisp', 'materialHint',
  'animationTitle', 'pauseOnBlurLabel', 'respectReducedMotionLabel',
  'customCssTitle', 'customCssPlaceholder', 'customCssSaveBtn',
  'customCssClearBtn', 'customCssWarning', 'msgCustomCssSaved',
  'msgCustomCssCleared',
  'errInvalidValue', 'errUnknownPreset', 'errLibraryLimit',
  'errLibraryNotFound', 'errInvalidPack', 'errCdpNoPort',
  'errCdpConnectFailed', 'errCdpTimeout', 'errCustomCssTooLarge',
  'errPresetLimit', 'errInvalidPresetName', 'errWorkspaceLimit',
  'aiTuneTitle', 'aiTuneBtn', 'aiOpenConvBtn', 'aiPromptPreviewSummary',
  'errAiNoImage', 'errAiUnavailable', 'errAiFailed'
];

function extractPlaceholders(str) {
  return [...String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
}

test('all 9 locale packs have identical keys, non-empty strings, and matching placeholders', () => {
  assert.deepEqual(SUPPORTED_LANGUAGES, ['zh-TW', 'zh-CN', 'en', 'ja', 'ko', 'fr', 'de', 'es', 'ru']);
  const base = getMessages('en');
  const baseKeys = Object.keys(base).sort();
  assert.ok(baseKeys.length >= 192, `Expected >= 192 keys, got ${baseKeys.length}`);
  for (const key of EXPECTED_NEW_KEYS) {
    assert.ok(Object.hasOwn(base, key), `Missing expected v1.0 key in en.mjs: ${key}`);
  }

  for (const lang of SUPPORTED_LANGUAGES) {
    const pack = getMessages(lang);
    assert.deepEqual(Object.keys(pack).sort(), baseKeys, `Key mismatch in ${lang}`);
    for (const key of baseKeys) {
      assert.equal(typeof pack[key], 'string', `${lang}.${key} must be string`);
      assert.ok(pack[key].trim().length > 0, `${lang}.${key} must be non-empty`);
      assert.deepEqual(
        extractPlaceholders(pack[key]),
        extractPlaceholders(base[key]),
        `Placeholder mismatch in ${lang}.${key}`
      );
    }
  }
});

test('ERROR_CODE_TO_KEY and localizeErrorCode cover all ERR_* codes across all 9 locales', () => {
  assert.deepEqual(Object.keys(ERROR_CODE_TO_KEY).sort(), [...EXPECTED_ERROR_CODES].sort());
  const base = getMessages('en');

  for (const code of EXPECTED_ERROR_CODES) {
    const key = ERROR_CODE_TO_KEY[code];
    assert.ok(Object.hasOwn(base, key), `ERROR_CODE_TO_KEY[${code}] -> missing key ${key}`);
  }

  for (const lang of SUPPORTED_LANGUAGES) {
    for (const code of EXPECTED_ERROR_CODES) {
      const msg = localizeErrorCode(lang, code, { field: 'opacity' });
      assert.equal(typeof msg, 'string');
      assert.ok(msg.trim().length > 0, `Empty localized error for ${lang}:${code}`);
      assert.equal(msg.includes('{field}'), false, `Uninterpolated {field} in ${lang}:${code}`);
    }
    assert.ok(localizeErrorCode(lang, 'ERR_INVALID_VALUE', { field: 'cardBlur' }).includes('cardBlur'));
    assert.ok(localizeErrorCode(lang, 'ERR_UNSUPPORTED_FIELD', { field: 'fooBar' }).includes('fooBar'));
  }

  assert.equal(localizeErrorCode('en', 'ERR_UNMAPPED_CODE', { message: 'Fallback detail' }), 'Fallback detail');
  assert.equal(localizeErrorCode('en', 'ERR_UNMAPPED_CODE'), 'ERR_UNMAPPED_CODE');
  assert.equal(localizeErrorCode('en', ''), '');
});

test('matchLocale, resolveLanguage, and t handle BCP-47, Accept-Language, and fallbacks', () => {
  assert.equal(matchLocale('zh-Hant-TW'), 'zh-TW');
  assert.equal(matchLocale('zh_HK.UTF-8'), 'zh-TW');
  assert.equal(matchLocale('zh-Hans-CN'), 'zh-CN');
  assert.equal(matchLocale('zh_CN.UTF-8'), 'zh-CN');
  assert.equal(matchLocale('ja-JP,en;q=0.8'), 'ja');
  assert.equal(matchLocale('fr-CA,en-US;q=0.7'), 'fr');
  assert.equal(matchLocale('de_DE'), 'de');
  assert.equal(matchLocale('es-419'), 'es');
  assert.equal(matchLocale('ru_RU'), 'ru');
  assert.equal(matchLocale('pt-BR'), 'en');

  assert.equal(resolveLanguage('ko', { acceptLanguage: 'ja-JP' }), 'ko');
  assert.equal(resolveLanguage('auto', { acceptLanguage: 'de-DE,en;q=0.8', env: { LANG: 'zh_TW.UTF-8' } }), 'de');
  assert.equal(resolveLanguage('auto', { acceptLanguage: '', env: { LANG: 'zh_TW.UTF-8' } }), 'zh-TW');

  assert.equal(formatMessage('Hello {name}', { name: 'World' }), 'Hello World');
  assert.equal(t('ja', 'msgRequestFailed', { status: 404 }), 'リクエスト失敗（404）');
});
