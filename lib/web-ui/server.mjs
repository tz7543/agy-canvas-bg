import { statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { AMBIENT_PATTERNS } from '../ambient.mjs';
import { createCodedError, ERROR_CODES } from '../errors.mjs';
import {
  IMAGE_SLOTS,
  MAX_THEME_PACK_IMAGE_BYTES,
  validateThemePackImage
} from '../images.mjs';
import {
  LANGUAGE_LABELS,
  LANGUAGE_OPTIONS,
  getMessages,
  localizeErrorCode,
  resolveLanguage,
  t
} from '../locales/index.mjs';
import { findPreloadJs, manualLaunchCommand } from '../paths.mjs';
import { sanitizeExportConfig, validateImportedConfig } from '../settings.mjs';
import { renderAuxPaneHtml } from './template.mjs';

export { renderAuxPaneHtml };

const MAX_SMALL_JSON_BYTES = 64 * 1024;
const MAX_UPLOAD_JSON_BYTES = 12 * 1024 * 1024;
const MAX_IMPORT_JSON_BYTES = 24 * 1024 * 1024;
const LIBRARY_ID_RE = /^[a-z0-9_-]{6,64}$/i;

function readJsonBody(req, maxBytes = MAX_SMALL_JSON_BYTES, lang = 'en') {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAbort);
    };

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    const onData = chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        finish(reject, Object.assign(new Error(t(lang, 'errBodyTooLarge')), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        finish(resolve, {});
        return;
      }
      try {
        finish(resolve, JSON.parse(raw));
      } catch {
        finish(reject, Object.assign(new Error(t(lang, 'errInvalidJson')), { statusCode: 400 }));
      }
    };

    const onError = err => {
      finish(reject, err);
    };

    const onAbort = () => {
      finish(reject, Object.assign(new Error(t(lang, 'errInvalidJson')), { statusCode: 400 }));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAbort);
  });
}

function computeFileEtag(filePath, tagPrefix) {
  try {
    const st = statSync(filePath);
    return `"${tagPrefix}-${st.size}-${Math.trunc(st.mtimeMs)}"`;
  } catch {
    return null;
  }
}

function ifNoneMatchMatches(headerValue, etag) {
  if (!headerValue || !etag) return false;
  const raw = String(headerValue).trim();
  if (raw === '*') return true;
  const normalizedTarget = etag.replace(/^W\//i, '');
  return raw
    .split(',')
    .map(part => part.trim().replace(/^W\//i, ''))
    .some(candidate => candidate === normalizedTarget);
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function localizeKnownError(err, lang) {
  if (err?.code && typeof localizeErrorCode === 'function') {
    const localized = localizeErrorCode(lang, err.code, err.meta || {});
    if (localized && localized !== err.code) return localized;
  }
  const msg = String(err?.message || '');
  if (msg.includes('超過 8 MB 上限')) return t(lang, 'errImageTooLarge');
  if (msg.includes('僅支援 PNG')) return t(lang, 'errUnsupportedImageFormat');
  if (msg.includes('圖片資料不能為空')) return t(lang, 'errEmptyImage');
  if (msg.includes('設定格式無效')) return t(lang, 'errInvalidSettings');
  const unsupportedMatch = /^不支援的設定欄位：(.+)$/.exec(msg);
  if (unsupportedMatch) return t(lang, 'errUnsupportedField', { field: unsupportedMatch[1] });
  return msg;
}

function errorStatusCode(err) {
  if (Number.isInteger(err?.statusCode) && err.statusCode >= 400) return err.statusCode;
  if (err?.code === ERROR_CODES.ERR_LIBRARY_NOT_FOUND) return 404;
  if (err?.code === ERROR_CODES.ERR_AI_UNAVAILABLE) return 503;
  if (err?.code === ERROR_CODES.ERR_AI_FAILED) return 502;
  return 400;
}

function decodeBase64Payload(raw) {
  const cleaned = String(raw || '').replace(/^data:[^;]+;base64,/, '');
  return Buffer.from(cleaned, 'base64');
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenOwnKey(obj) {
  if (!obj || typeof obj !== 'object') return false;
  return Object.getOwnPropertyNames(obj).some(k => FORBIDDEN_KEYS.has(k));
}

function normalizeValidatedPackImage(result) {
  if (Buffer.isBuffer(result)) return result;
  if (result && Buffer.isBuffer(result.buffer)) return result.buffer;
  return Buffer.alloc(0);
}

/**
 * Start the Aux Pane HTTP server on loopback.
 */
export function startWebUi({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT ?? -1),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  settingsStore,
  imageStore,
  cdpHost,
  aiTuner = null,
  env = process.env
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return Promise.resolve({ port: 0, close: async () => {} });
  }
  const preloadJs = findPreloadJs(env);
  const authorized = (req, url) => {
    if (url.pathname === '/preload.js') return true;
    if (!token) return true;
    return (req.headers['x-sidecar-token'] || url.searchParams.get('token')) === token;
  };

  const resolveReqLang = (req, overrideLang = null) => resolveLanguage(
    overrideLang ?? settingsStore.get().language,
    { acceptLanguage: req.headers['accept-language'] || '', env }
  );

  const listLibrarySafe = () => (typeof imageStore.listLibrary === 'function' ? imageStore.listLibrary() : []);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(preloadJs);
      return;
    }

    const reqLang = resolveReqLang(req);

    if (!authorized(req, url)) {
      sendJson(res, 401, { error: t(reqLang, 'errUnauthorized') });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      const currentSettings = settingsStore.get();
      const initialLang = resolveReqLang(req, currentSettings.language);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderAuxPaneHtml({
        initialLang,
        selectedLanguage: currentSettings.language,
        initialMessages: getMessages(initialLang)
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/i18n') {
      const currentSettings = settingsStore.get();
      const requested = url.searchParams.get('lang') || currentSettings.language;
      const language = LANGUAGE_OPTIONS.includes(requested) ? requested : 'auto';
      const resolved = resolveReqLang(req, language);
      sendJson(res, 200, {
        language,
        resolved,
        labels: LANGUAGE_LABELS,
        messages: getMessages(resolved)
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      const currentSettings = settingsStore.get();
      const cdp = cdpHost.getStatus();
      sendJson(res, 200, {
        settings: currentSettings,
        resolvedLanguage: resolveReqLang(req, currentSettings.language),
        images: imageStore.listMeta(),
        library: listLibrarySafe(),
        ambientPatterns: AMBIENT_PATTERNS,
        cdp,
        ai: aiTuner ? aiTuner.getState() : null,
        manualLaunchCommand: manualLaunchCommand()
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/ai/prompt-preview') {
      if (!aiTuner) {
        sendJson(res, 503, { error: localizeKnownError({ code: ERROR_CODES.ERR_AI_UNAVAILABLE }, reqLang) });
        return;
      }
      const theme = url.searchParams.get('theme') || 'auto';
      sendJson(res, 200, {
        ok: true,
        prompt: aiTuner.getPromptPreview({ theme, language: reqLang })
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ai/tune') {
      try {
        if (!aiTuner) {
          throw createCodedError(ERROR_CODES.ERR_AI_UNAVAILABLE, 'AI tuning is unavailable');
        }
        const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
        const result = await aiTuner.startTuneConversation({
          theme: body?.theme || 'auto',
          language: reqLang
        });
        sendJson(res, 200, { ok: true, ...result, ai: aiTuner.getState() });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/settings') {
      try {
        const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
        const saved = settingsStore.set(body);
        await cdpHost.syncSettings();
        sendJson(res, 200, { ok: true, settings: saved, cdp: cdpHost.getStatus() });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/preset') {
      try {
        const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
        const saved = settingsStore.applyPreset(body?.preset);
        await cdpHost.syncSettings();
        sendJson(res, 200, { ok: true, settings: saved, cdp: cdpHost.getStatus() });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/presets/custom') {
      try {
        const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
        const result = settingsStore.saveCustomPreset(body?.name);
        sendJson(res, 200, {
          ok: true,
          ...(result && typeof result === 'object' && result.id ? { id: result.id, preset: result.preset } : {}),
          settings: settingsStore.get()
        });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    const customPresetDelMatch = /^\/api\/presets\/custom\/([^/]+)$/.exec(url.pathname);
    if (customPresetDelMatch && req.method === 'DELETE') {
      try {
        const presetId = decodeURIComponent(customPresetDelMatch[1]);
        settingsStore.deleteCustomPreset(presetId);
        sendJson(res, 200, { ok: true, settings: settingsStore.get() });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      try {
        const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
        const saved = body?.scope === 'dark' || body?.scope === 'light'
          ? settingsStore.resetTheme(body.scope)
          : settingsStore.resetAll();
        await cdpHost.syncSettings();
        sendJson(res, 200, { ok: true, settings: saved, cdp: cdpHost.getStatus() });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/reconnect') {
      await cdpHost.pollNow();
      sendJson(res, 200, { ok: true, cdp: cdpHost.getStatus() });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/export') {
      const includeImages = url.searchParams.get('includeImages') === '1' || url.searchParams.get('includeImages') === 'true';
      const settings = sanitizeExportConfig(settingsStore.get());
      const images = {};
      if (includeImages) {
        for (const slot of IMAGE_SLOTS) {
          const loaded = imageStore.readSlot(slot);
          if (loaded && loaded.buffer.length <= MAX_THEME_PACK_IMAGE_BYTES) {
            images[slot] = {
              filename: loaded.meta.filename,
              mime: loaded.meta.mime,
              width: loaded.meta.width,
              height: loaded.meta.height,
              dataBase64: loaded.buffer.toString('base64')
            };
          }
        }
      }
      sendJson(res, 200, {
        format: 'agy-canvas-bg-pack',
        version: 1,
        exportedAt: new Date().toISOString(),
        settings,
        ...(includeImages ? { images } : {})
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/import') {
      try {
        const body = await readJsonBody(req, MAX_IMPORT_JSON_BYTES, reqLang);
        if (!body || typeof body !== 'object' || Array.isArray(body) || hasForbiddenOwnKey(body)) {
          throw createCodedError(ERROR_CODES.ERR_INVALID_PACK, 'Invalid theme pack');
        }
        if ('format' in body && body.format !== 'agy-canvas-bg-pack') {
          throw createCodedError(ERROR_CODES.ERR_INVALID_PACK, 'Invalid theme pack format');
        }
        if ('version' in body && Number(body.version) !== 1) {
          throw createCodedError(ERROR_CODES.ERR_INVALID_PACK, 'Unsupported theme pack version');
        }
        const rawSettings = Object.hasOwn(body, 'settings') ? body.settings : body;
        const validatedSettings = validateImportedConfig(rawSettings);

        const validatedImages = [];
        if (body.images !== undefined) {
          if (!body.images || typeof body.images !== 'object' || Array.isArray(body.images) || hasForbiddenOwnKey(body.images)) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_PACK, 'Invalid theme pack images');
          }
          for (const [slot, item] of Object.entries(body.images)) {
            if (!IMAGE_SLOTS.includes(slot)) {
              throw createCodedError(ERROR_CODES.ERR_INVALID_SLOT, `Invalid slot: ${slot}`, { slot });
            }
            if (!item) continue;
            const rawB64 = typeof item === 'string' ? item : (item?.dataBase64 || item?.dataUrl || '');
            const check = validateThemePackImage(rawB64);
            const buffer = normalizeValidatedPackImage(check);
            validatedImages.push({
              slot,
              buffer,
              filename: typeof item === 'object' ? item.filename : '',
              width: typeof item === 'object' ? item.width : 0,
              height: typeof item === 'object' ? item.height : 0
            });
          }
        }

        const current = settingsStore.get();
        const savedSettings = typeof settingsStore.importConfig === 'function'
          ? settingsStore.importConfig(validatedSettings)
          : settingsStore.set({
              ...validatedSettings,
              workspaceBindings: current.workspaceBindings
            });

        for (const img of validatedImages) {
          imageStore.saveSlot(img.slot, {
            buffer: img.buffer,
            filename: img.filename,
            width: img.width,
            height: img.height
          });
        }

        await cdpHost.syncImages();
        await cdpHost.syncSettings();
        sendJson(res, 200, {
          ok: true,
          settings: savedSettings,
          images: imageStore.listMeta(),
          library: listLibrarySafe(),
          cdp: cdpHost.getStatus()
        });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    if (url.pathname === '/api/workspace/active' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
        const uris = Array.isArray(body?.workspaceUris) ? body.workspaceUris : [];
        if (typeof cdpHost.setActiveWorkspaceUris === 'function') {
          await cdpHost.setActiveWorkspaceUris(uris);
        }
        const resolved = typeof settingsStore.resolveEffectiveSettings === 'function'
          ? settingsStore.resolveEffectiveSettings(uris)
          : null;
        sendJson(res, 200, { ok: true, workspaceUris: uris, resolved, cdp: cdpHost.getStatus() });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    if (url.pathname === '/api/workspace/bind') {
      if (req.method === 'POST') {
        try {
          const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
          const uri = String(body?.workspaceUri || '').trim();
          if (!uri) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, 'Missing workspaceUri', { field: 'workspaceUri' });
          }
          const mode = body?.mode === 'disable' ? 'disable' : 'current';
          const binding = {
            label: typeof body?.label === 'string' ? body.label : '',
            mode,
            ...(body?.libraryIds !== undefined ? { libraryIds: body.libraryIds } : {})
          };
          const saved = settingsStore.setWorkspaceBinding(uri, binding);
          await cdpHost.syncSettings();
          if (body?.libraryIds) await cdpHost.syncImages();
          sendJson(res, 200, { ok: true, settings: saved, cdp: cdpHost.getStatus() });
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
      if (req.method === 'DELETE') {
        try {
          const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
          const uri = String(body?.workspaceUri || url.searchParams.get('workspaceUri') || '').trim();
          if (!uri) {
            throw createCodedError(ERROR_CODES.ERR_INVALID_VALUE, 'Missing workspaceUri', { field: 'workspaceUri' });
          }
          const saved = settingsStore.deleteWorkspaceBinding(uri);
          await cdpHost.syncSettings();
          sendJson(res, 200, { ok: true, settings: saved, cdp: cdpHost.getStatus() });
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
    }

    if (url.pathname === '/api/library') {
      if (req.method === 'GET') {
        sendJson(res, 200, { library: listLibrarySafe() });
        return;
      }
      if (req.method === 'POST') {
        try {
          const body = await readJsonBody(req, MAX_UPLOAD_JSON_BYTES, reqLang);
          const buffer = decodeBase64Payload(body?.dataBase64);
          const item = imageStore.addToLibrary({
            buffer,
            filename: body?.filename,
            width: body?.width,
            height: body?.height,
            autoTone: body?.autoTone,
            favorite: Boolean(body?.favorite)
          });
          sendJson(res, 200, { ok: true, item, library: listLibrarySafe() });
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
    }

    const libApplyMatch = /^\/api\/library\/([^/]+)\/apply$/.exec(url.pathname);
    if (libApplyMatch && req.method === 'POST') {
      try {
        const id = decodeURIComponent(libApplyMatch[1]);
        if (!LIBRARY_ID_RE.test(id)) {
          throw createCodedError(ERROR_CODES.ERR_LIBRARY_NOT_FOUND, 'Library item not found', { id });
        }
        const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
        const slot = body?.slot || 'shared';
        if (!IMAGE_SLOTS.includes(slot)) {
          throw createCodedError(ERROR_CODES.ERR_INVALID_SLOT, `Invalid slot: ${slot}`, { slot });
        }
        const entry = imageStore.applyLibraryItemToSlot(id, slot);
        await cdpHost.syncImages();
        sendJson(res, 200, {
          ok: true,
          entry,
          images: imageStore.listMeta(),
          library: listLibrarySafe(),
          cdp: cdpHost.getStatus()
        });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    const libItemMatch = /^\/api\/library\/([^/]+)$/.exec(url.pathname);
    if (libItemMatch) {
      const id = decodeURIComponent(libItemMatch[1]);
      if (!LIBRARY_ID_RE.test(id)) {
        sendJson(res, 404, { error: localizeKnownError({ code: ERROR_CODES.ERR_LIBRARY_NOT_FOUND }, reqLang) });
        return;
      }
      if (req.method === 'GET') {
        try {
          let etag = null;
          if (typeof imageStore.listLibrary === 'function' && imageStore.libraryDir) {
            const itemMeta = imageStore.listLibrary().find(item => item.id === id);
            if (!itemMeta) {
              sendJson(res, 404, { error: localizeKnownError({ code: ERROR_CODES.ERR_LIBRARY_NOT_FOUND }, reqLang) });
              return;
            }
            etag = computeFileEtag(join(imageStore.libraryDir, itemMeta.file), `${itemMeta.id}-${itemMeta.hash || ''}`);
            if (!etag) {
              sendJson(res, 404, { error: localizeKnownError({ code: ERROR_CODES.ERR_LIBRARY_NOT_FOUND }, reqLang) });
              return;
            }
            if (ifNoneMatchMatches(req.headers['if-none-match'], etag)) {
              res.writeHead(304, { ETag: etag, 'Cache-Control': 'private, no-cache' });
              res.end();
              return;
            }
          }
          const loaded = imageStore.readLibraryItem(id);
          if (!loaded) {
            sendJson(res, 404, { error: localizeKnownError({ code: ERROR_CODES.ERR_LIBRARY_NOT_FOUND }, reqLang) });
            return;
          }
          res.writeHead(200, {
            'Content-Type': loaded.meta.mime,
            'Content-Length': loaded.buffer.length,
            ...(etag ? { ETag: etag, 'Cache-Control': 'private, no-cache' } : { 'Cache-Control': 'no-store' })
          });
          res.end(loaded.buffer);
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
      if (req.method === 'PATCH') {
        try {
          const body = await readJsonBody(req, MAX_SMALL_JSON_BYTES, reqLang);
          const item = imageStore.updateLibraryItem(id, {
            ...(Object.hasOwn(body, 'favorite') ? { favorite: body.favorite } : {}),
            ...(Object.hasOwn(body, 'filename') ? { filename: body.filename } : {}),
            ...(Object.hasOwn(body, 'autoTone') ? { autoTone: body.autoTone } : {})
          });
          sendJson(res, 200, { ok: true, item, library: listLibrarySafe() });
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
      if (req.method === 'DELETE') {
        try {
          const result = imageStore.deleteLibraryItem(id);
          if (result && result.deleted === false) {
            sendJson(res, 404, { error: localizeKnownError({ code: ERROR_CODES.ERR_LIBRARY_NOT_FOUND }, reqLang) });
            return;
          }
          sendJson(res, 200, { ok: true, library: listLibrarySafe() });
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
    }

    if (url.pathname === '/api/rotation/shuffle' && req.method === 'POST') {
      try {
        let result = null;
        if (typeof cdpHost.shuffleNow === 'function') {
          result = await cdpHost.shuffleNow();
        } else if (typeof imageStore.pickNextRotationItem === 'function') {
          const s = settingsStore.get();
          const slot = s.imagePairing === 'separate' ? (cdpHost.getStatus()?.activeTheme || 'dark') : 'shared';
          const currentHash = imageStore.listMeta()?.slots?.[slot]?.hash || '';
          const next = imageStore.pickNextRotationItem({
            currentHash,
            onlyFavorites: Boolean(s.rotation?.onlyFavorites)
          });
          if (next) {
            imageStore.applyLibraryItemToSlot(next.id, slot);
            await cdpHost.syncImages();
            result = { item: next, slot };
          }
        }
        sendJson(res, 200, {
          ok: true,
          ...(result && typeof result === 'object' ? result : {}),
          images: imageStore.listMeta(),
          settings: settingsStore.get(),
          cdp: cdpHost.getStatus()
        });
      } catch (err) {
        sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
      }
      return;
    }

    const imgMatch = /^\/api\/image\/(shared|dark|light)$/.exec(url.pathname);
    if (imgMatch) {
      const slot = imgMatch[1];
      if (!IMAGE_SLOTS.includes(slot)) {
        sendJson(res, 400, { error: t(reqLang, 'errInvalidSlot') });
        return;
      }
      if (req.method === 'GET') {
        let etag = null;
        if (imageStore.imagesDir) {
          const slotMeta = imageStore.listMeta()?.slots?.[slot];
          if (!slotMeta) {
            sendJson(res, 404, { error: t(reqLang, 'errImageNotSet') });
            return;
          }
          etag = computeFileEtag(join(imageStore.imagesDir, slotMeta.file), `${slotMeta.hash || slot}-${slotMeta.revision || 0}`);
          if (!etag) {
            sendJson(res, 404, { error: t(reqLang, 'errImageNotSet') });
            return;
          }
          if (ifNoneMatchMatches(req.headers['if-none-match'], etag)) {
            res.writeHead(304, { ETag: etag, 'Cache-Control': 'private, no-cache' });
            res.end();
            return;
          }
        }
        const loaded = imageStore.readSlot(slot);
        if (!loaded) {
          sendJson(res, 404, { error: t(reqLang, 'errImageNotSet') });
          return;
        }
        res.writeHead(200, {
          'Content-Type': loaded.meta.mime,
          'Content-Length': loaded.buffer.length,
          ...(etag ? { ETag: etag, 'Cache-Control': 'private, no-cache' } : { 'Cache-Control': 'no-store' })
        });
        res.end(loaded.buffer);
        return;
      }
      if (req.method === 'POST') {
        try {
          const body = await readJsonBody(req, MAX_UPLOAD_JSON_BYTES, reqLang);
          const buffer = decodeBase64Payload(body?.dataBase64);
          const entry = imageStore.saveSlot(slot, {
            buffer,
            filename: body?.filename,
            width: body?.width,
            height: body?.height,
            autoTone: body?.autoTone
          });
          await cdpHost.syncImages();
          sendJson(res, 200, {
            ok: true,
            entry,
            images: imageStore.listMeta(),
            library: listLibrarySafe(),
            cdp: cdpHost.getStatus()
          });
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
      if (req.method === 'DELETE') {
        try {
          imageStore.deleteSlot(slot);
          await cdpHost.syncImages();
          sendJson(res, 200, { ok: true, images: imageStore.listMeta(), cdp: cdpHost.getStatus() });
        } catch (err) {
          sendJson(res, errorStatusCode(err), { error: localizeKnownError(err, reqLang) });
        }
        return;
      }
    }

    sendJson(res, 404, { error: t(reqLang, 'errNotFound') });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: typeof addr === 'object' && addr ? addr.port : port,
        close: () => new Promise(done => {
          server.closeIdleConnections?.();
          server.close(() => done());
          server.closeAllConnections?.();
        })
      });
    });
  });
}
