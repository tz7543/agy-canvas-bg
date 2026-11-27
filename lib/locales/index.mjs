import en from './en.mjs';
import zhTW from './zh-TW.mjs';
import zhCN from './zh-CN.mjs';
import ja from './ja.mjs';
import ko from './ko.mjs';
import fr from './fr.mjs';
import de from './de.mjs';
import es from './es.mjs';
import ru from './ru.mjs';

export const LANGUAGE_LABELS = Object.freeze({
  'zh-TW': '繁體中文',
  'zh-CN': '简体中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  ru: 'Русский'
});

export const SUPPORTED_LANGUAGES = Object.freeze(Object.keys(LANGUAGE_LABELS));
export const LANGUAGE_OPTIONS = Object.freeze(['auto', ...SUPPORTED_LANGUAGES]);

const PACKS = Object.freeze({
  'zh-TW': zhTW,
  'zh-CN': zhCN,
  en,
  ja,
  ko,
  fr,
  de,
  es,
  ru
});

/**
 * Normalize a single BCP-47 / POSIX locale tag or Accept-Language list to a supported locale.
 */
export function matchLocale(raw) {
  const candidates = String(raw || '')
    .split(',')
    .map(part => part.split(';')[0].trim())
    .filter(Boolean);
  for (const item of candidates) {
    const tag = item.split(/[.@]/)[0].trim().replaceAll('_', '-').toLowerCase();
    if (!tag || tag === 'c' || tag === 'posix' || tag === '*') continue;
    if (/^zh(?:-|$)/.test(tag)) {
      return /^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(tag) ? 'zh-TW' : 'zh-CN';
    }
    const base = tag.split('-')[0];
    if (SUPPORTED_LANGUAGES.includes(base)) return base;
  }
  return 'en';
}

/**
 * Detect the OS/runtime default locale mapped to one of our 9 supported languages.
 */
export function detectSystemLanguage({ locale, env = process.env } = {}) {
  const candidates = [
    locale,
    env?.LC_ALL,
    env?.LC_MESSAGES,
    env?.LANG,
    (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().locale;
      } catch {
        return '';
      }
    })()
  ];
  for (const candidate of candidates) {
    const clean = String(candidate || '').trim();
    if (!clean || /^(?:c|posix)(?:[.@].*)?$/i.test(clean)) continue;
    return matchLocale(clean);
  }
  return 'en';
}

/**
 * Resolve the effective display language from stored setting, HTTP Accept-Language, and system locale.
 */
export function resolveLanguage(settingLang, { acceptLanguage = '', env = process.env } = {}) {
  if (SUPPORTED_LANGUAGES.includes(settingLang)) return settingLang;
  if (acceptLanguage && String(acceptLanguage).trim()) {
    const fromHeader = matchLocale(acceptLanguage);
    if (fromHeader !== 'en' || /\ben\b/i.test(String(acceptLanguage))) {
      return fromHeader;
    }
  }
  return detectSystemLanguage({ env });
}

/**
 * Return the full frozen message catalog for the given language code.
 */
export function getMessages(lang) {
  const resolved = SUPPORTED_LANGUAGES.includes(lang) ? lang : matchLocale(lang);
  return Object.hasOwn(PACKS, resolved) ? PACKS[resolved] : PACKS.en;
}

/**
 * Interpolate `{name}` placeholders in a message template.
 */
export function formatMessage(template, vars = {}) {
  return String(template ?? '').replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => (
    Object.hasOwn(vars, key) ? String(vars[key]) : match
  ));
}

/**
 * Translate a key for a given language with optional placeholder interpolation.
 */
export function t(lang, key, vars = {}) {
  const msgs = getMessages(lang);
  const template = Object.hasOwn(msgs, key) ? msgs[key] : (Object.hasOwn(PACKS.en, key) ? PACKS.en[key] : key);
  return formatMessage(template, vars);
}

export const ERROR_CODE_TO_KEY = Object.freeze({
  ERR_INVALID_SETTINGS: 'errInvalidSettings',
  ERR_UNSUPPORTED_FIELD: 'errUnsupportedField',
  ERR_INVALID_VALUE: 'errInvalidValue',
  ERR_UNKNOWN_PRESET: 'errUnknownPreset',
  ERR_INVALID_SLOT: 'errInvalidSlot',
  ERR_EMPTY_IMAGE: 'errEmptyImage',
  ERR_IMAGE_TOO_LARGE: 'errImageTooLarge',
  ERR_UNSUPPORTED_IMAGE_FORMAT: 'errUnsupportedImageFormat',
  ERR_LIBRARY_LIMIT: 'errLibraryLimit',
  ERR_LIBRARY_NOT_FOUND: 'errLibraryNotFound',
  ERR_INVALID_PACK: 'errInvalidPack',
  ERR_CDP_NO_PORT: 'errCdpNoPort',
  ERR_CDP_CONNECT_FAILED: 'errCdpConnectFailed',
  ERR_CDP_TIMEOUT: 'errCdpTimeout',
  ERR_CUSTOM_CSS_TOO_LARGE: 'errCustomCssTooLarge',
  ERR_PRESET_LIMIT: 'errPresetLimit',
  ERR_INVALID_PRESET_NAME: 'errInvalidPresetName',
  ERR_WORKSPACE_LIMIT: 'errWorkspaceLimit',
  ERR_AI_NO_IMAGE: 'errAiNoImage',
  ERR_AI_UNAVAILABLE: 'errAiUnavailable',
  ERR_AI_FAILED: 'errAiFailed'
});

/**
 * Translate a coded error (`ERR_*`) into the requested locale with optional metadata placeholders.
 */
export function localizeErrorCode(lang, code, meta = {}) {
  const normalized = typeof code === 'string' ? code.trim() : '';
  if (normalized && Object.hasOwn(ERROR_CODE_TO_KEY, normalized)) {
    return t(lang, ERROR_CODE_TO_KEY[normalized], meta || {});
  }
  if (meta && typeof meta.message === 'string' && meta.message.trim()) {
    return meta.message;
  }
  return normalized || '';
}
