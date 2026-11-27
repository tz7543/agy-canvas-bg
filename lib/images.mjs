import { createHash, randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pluginDataDir } from './paths.mjs';
import { createCodedError, ERROR_CODES } from './errors.mjs';

export const IMAGE_SLOTS = Object.freeze(['shared', 'dark', 'light']);
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_LIBRARY_ITEMS = 24;
export const MAX_THEME_PACK_IMAGE_BYTES = 4 * 1024 * 1024;

const LIBRARY_ID_RE = /^[a-z0-9_-]{6,64}$/i;
const SAFE_FILENAME_RE = /^[a-z0-9_-]+\.[a-z0-9]+$/i;
const DATA_URL_RASTER_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,([A-Za-z0-9+/=\s]+)$/i;
const RAW_BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;

const FORMAT_INFO = Object.freeze({
  png: { ext: 'png', mime: 'image/png' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  webp: { ext: 'webp', mime: 'image/webp' },
  gif: { ext: 'gif', mime: 'image/gif' },
  avif: { ext: 'avif', mime: 'image/avif' }
});

/**
 * Inspect binary magic bytes to validate safe raster image payloads (rejects SVG/HTML/text).
 */
export function detectImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return FORMAT_INFO.png;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return FORMAT_INFO.jpeg;
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return FORMAT_INFO.webp;
  }
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return FORMAT_INFO.gif;
  }
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis') return FORMAT_INFO.avif;
  }
  return null;
}

/**
 * Decode and validate a base64-encoded image inside an imported Theme Pack (<= 4 MB, raster only).
 */
export function validateThemePackImage(base64Str) {
  if (typeof base64Str !== 'string' || !base64Str.trim()) {
    throw createCodedError(ERROR_CODES.ERR_INVALID_PACK, '主題包圖片資料無效');
  }
  const trimmed = base64Str.trim();
  let b64Payload = trimmed;
  if (trimmed.startsWith('data:')) {
    const match = trimmed.match(DATA_URL_RASTER_RE);
    if (!match) {
      throw createCodedError(ERROR_CODES.ERR_UNSUPPORTED_IMAGE_FORMAT, '僅支援 PNG、JPEG、WebP、GIF 或 AVIF 圖片格式');
    }
    b64Payload = match[1];
  } else if (!RAW_BASE64_RE.test(trimmed)) {
    throw createCodedError(ERROR_CODES.ERR_INVALID_PACK, '主題包圖片編碼格式無效');
  }

  const buffer = Buffer.from(b64Payload.replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) {
    throw createCodedError(ERROR_CODES.ERR_EMPTY_IMAGE, '圖片資料不能為空');
  }
  if (buffer.length > MAX_THEME_PACK_IMAGE_BYTES) {
    throw createCodedError(
      ERROR_CODES.ERR_IMAGE_TOO_LARGE,
      '主題包圖片檔案超過 4 MB 上限',
      { bytes: buffer.length, maxBytes: MAX_THEME_PACK_IMAGE_BYTES }
    );
  }
  const fmt = detectImageFormat(buffer);
  if (!fmt) {
    throw createCodedError(ERROR_CODES.ERR_UNSUPPORTED_IMAGE_FORMAT, '僅支援 PNG、JPEG、WebP、GIF 或 AVIF 圖片格式');
  }
  return { buffer, mime: fmt.mime, ext: fmt.ext, bytes: buffer.length };
}

function emptyMeta() {
  return {
    revision: 0,
    slots: { shared: null, dark: null, light: null }
  };
}

function emptyLibrary() {
  return {
    revision: 0,
    items: []
  };
}

function sanitizeFilename(name, fallbackExt) {
  const clean = String(name || '')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .trim()
    .slice(0, 120);
  return clean || `wallpaper.${fallbackExt}`;
}

function sanitizeAutoTone(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const key of ['avgLuminance', 'darkRatio', 'lightRatio', 'suggestedBrightness', 'suggestedBlendMode', 'suggestedBackdrop', 'tone']) {
    const val = raw[key];
    if (typeof val === 'number' && Number.isFinite(val)) out[key] = val;
    else if (typeof val === 'string') out[key] = val.slice(0, 32);
    else if (typeof val === 'boolean') out[key] = val;
  }
  return Object.keys(out).length > 0 ? out : null;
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

function writeAtomicBuffer(filePath, buffer, fsImpl = { writeFileSync, renameSync, rmSync }) {
  const tmpPath = `${filePath}.tmp`;
  try {
    fsImpl.writeFileSync(tmpPath, buffer, { mode: 0o600 });
    fsImpl.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fsImpl.rmSync(tmpPath, { force: true }); } catch {}
    throw err;
  }
}

function validateImageBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw createCodedError(ERROR_CODES.ERR_EMPTY_IMAGE, '圖片資料不能為空');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw createCodedError(
      ERROR_CODES.ERR_IMAGE_TOO_LARGE,
      '圖片檔案超過 8 MB 上限',
      { bytes: buffer.length, maxBytes: MAX_IMAGE_BYTES }
    );
  }
  const fmt = detectImageFormat(buffer);
  if (!fmt) {
    throw createCodedError(ERROR_CODES.ERR_UNSUPPORTED_IMAGE_FORMAT, '僅支援 PNG、JPEG、WebP、GIF 或 AVIF 圖片格式');
  }
  return fmt;
}

/**
 * Manage persistent wallpaper image files per slot (`shared`, `dark`, `light`) and the wallpaper library.
 */
export function createImageStore(directory = pluginDataDir(), fsOverrides = {}) {
  const fsImpl = {
    existsSync: fsOverrides.existsSync || existsSync,
    mkdirSync: fsOverrides.mkdirSync || mkdirSync,
    readFileSync: fsOverrides.readFileSync || readFileSync,
    renameSync: fsOverrides.renameSync || renameSync,
    rmSync: fsOverrides.rmSync || rmSync,
    statSync: fsOverrides.statSync || statSync,
    writeFileSync: fsOverrides.writeFileSync || writeFileSync
  };
  const imagesDir = join(directory, 'images');
  const metaPath = join(imagesDir, 'meta.json');
  const libraryDir = join(imagesDir, 'library');
  const libraryPath = join(imagesDir, 'library.json');

  let cachedMetaStat = null;
  let cachedMeta = null;
  let cachedLibraryStat = null;
  let cachedLibrary = null;

  const readMetaFile = () => {
    try {
      let st;
      try {
        st = extractStatKey(fsImpl.statSync(metaPath));
      } catch {
        cachedMetaStat = null;
        cachedMeta = null;
        return emptyMeta();
      }
      if (cachedMeta && statKeysEqual(cachedMetaStat, st)) {
        return structuredClone(cachedMeta);
      }
      const parsed = JSON.parse(fsImpl.readFileSync(metaPath, 'utf8'));
      const base = emptyMeta();
      base.revision = Number.isInteger(parsed?.revision) && parsed.revision >= 0 ? parsed.revision : 0;
      for (const slot of IMAGE_SLOTS) {
        const entry = parsed?.slots?.[slot];
        if (entry && typeof entry === 'object' && typeof entry.file === 'string' && typeof entry.mime === 'string') {
          base.slots[slot] = entry;
        }
      }
      cachedMetaStat = st;
      cachedMeta = structuredClone(base);
      return base;
    } catch {
      cachedMetaStat = null;
      cachedMeta = null;
      return emptyMeta();
    }
  };

  const writeMetaFile = meta => {
    const cloned = structuredClone(meta);
    fsImpl.mkdirSync(imagesDir, { recursive: true });
    writeAtomicJson(metaPath, cloned, fsImpl);
    try {
      cachedMetaStat = extractStatKey(fsImpl.statSync(metaPath));
      cachedMeta = structuredClone(cloned);
    } catch {
      cachedMetaStat = null;
      cachedMeta = null;
    }
  };

  const readLibraryFile = () => {
    try {
      let st;
      try {
        st = extractStatKey(fsImpl.statSync(libraryPath));
      } catch {
        cachedLibraryStat = null;
        cachedLibrary = null;
        return emptyLibrary();
      }
      if (cachedLibrary && statKeysEqual(cachedLibraryStat, st)) {
        return structuredClone(cachedLibrary);
      }
      const parsed = JSON.parse(fsImpl.readFileSync(libraryPath, 'utf8'));
      const base = emptyLibrary();
      base.revision = Number.isInteger(parsed?.revision) && parsed.revision >= 0 ? parsed.revision : 0;
      if (Array.isArray(parsed?.items)) {
        for (const item of parsed.items) {
          if (
            item && typeof item === 'object' &&
            typeof item.id === 'string' && LIBRARY_ID_RE.test(item.id) &&
            typeof item.file === 'string' && SAFE_FILENAME_RE.test(item.file) &&
            typeof item.mime === 'string'
          ) {
            base.items.push(item);
          }
        }
      }
      cachedLibraryStat = st;
      cachedLibrary = structuredClone(base);
      return base;
    } catch {
      cachedLibraryStat = null;
      cachedLibrary = null;
      return emptyLibrary();
    }
  };

  const writeLibraryFile = lib => {
    const cloned = structuredClone(lib);
    fsImpl.mkdirSync(libraryDir, { recursive: true });
    writeAtomicJson(libraryPath, cloned, fsImpl);
    try {
      cachedLibraryStat = extractStatKey(fsImpl.statSync(libraryPath));
      cachedLibrary = structuredClone(cloned);
    } catch {
      cachedLibraryStat = null;
      cachedLibrary = null;
    }
  };

  const resolveLibraryFilePath = file => {
    if (typeof file !== 'string' || !SAFE_FILENAME_RE.test(file)) return null;
    const resolvedBase = resolve(libraryDir);
    const resolvedTarget = resolve(libraryDir, file);
    const rel = relative(resolvedBase, resolvedTarget);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
    return resolvedTarget;
  };

  const cleanupOtherSlotFiles = (slot, keepFile = '') => {
    for (const info of Object.values(FORMAT_INFO)) {
      const candidate = `${slot}.${info.ext}`;
      if (candidate === keepFile) continue;
      const fullPath = join(imagesDir, candidate);
      if (fsImpl.existsSync(fullPath)) {
        try { fsImpl.rmSync(fullPath, { force: true }); } catch {}
      }
    }
  };

  const addToLibrary = ({ buffer, filename = '', width = 0, height = 0, autoTone = null, favorite = false } = {}) => {
    const fmt = validateImageBuffer(buffer);
    const lib = readLibraryFile();
    if (lib.items.length >= MAX_LIBRARY_ITEMS) {
      throw createCodedError(
        ERROR_CODES.ERR_LIBRARY_LIMIT,
        `壁紙庫已達上限 (${MAX_LIBRARY_ITEMS})`,
        { max: MAX_LIBRARY_ITEMS }
      );
    }

    fsImpl.mkdirSync(libraryDir, { recursive: true });
    const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    const id = `lib_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
    const file = `${id}.${fmt.ext}`;
    const targetPath = join(libraryDir, file);
    writeAtomicBuffer(targetPath, buffer, fsImpl);

    const now = new Date().toISOString();
    const entry = {
      id,
      file,
      mime: fmt.mime,
      bytes: buffer.length,
      hash,
      filename: sanitizeFilename(filename, fmt.ext),
      width: Number.isFinite(Number(width)) && Number(width) > 0 ? Math.round(Number(width)) : 0,
      height: Number.isFinite(Number(height)) && Number(height) > 0 ? Math.round(Number(height)) : 0,
      favorite: Boolean(favorite),
      autoTone: sanitizeAutoTone(autoTone),
      createdAt: now,
      updatedAt: now
    };
    lib.revision += 1;
    lib.items.push(entry);
    try {
      writeLibraryFile(lib);
    } catch (err) {
      try { fsImpl.rmSync(targetPath, { force: true }); } catch {}
      throw err;
    }
    return { ...entry };
  };

  const saveSlot = (slot, {
    buffer,
    filename = '',
    width = 0,
    height = 0,
    addToLibrary: shouldAddToLibrary = true,
    libraryId = null,
    autoTone = null
  } = {}) => {
    if (!IMAGE_SLOTS.includes(slot)) {
      throw createCodedError(ERROR_CODES.ERR_INVALID_SLOT, `無效的圖片槽位：${slot}`, { slot });
    }
    const fmt = validateImageBuffer(buffer);

    fsImpl.mkdirSync(imagesDir, { recursive: true });
    const file = `${slot}.${fmt.ext}`;
    const targetPath = join(imagesDir, file);
    writeAtomicBuffer(targetPath, buffer, fsImpl);
    cleanupOtherSlotFiles(slot, file);

    const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    let resolvedLibraryId = typeof libraryId === 'string' && LIBRARY_ID_RE.test(libraryId) ? libraryId : null;
    if (!resolvedLibraryId && shouldAddToLibrary !== false) {
      try {
        const lib = readLibraryFile();
        const existing = lib.items.find(item => item.hash === hash);
        if (existing) {
          resolvedLibraryId = existing.id;
        } else {
          const added = addToLibrary({ buffer, filename, width, height, autoTone });
          resolvedLibraryId = added.id;
        }
      } catch {
        // Best-effort: never fail slot save if library is full.
      }
    }

    const meta = readMetaFile();
    meta.revision += 1;
    const entry = {
      slot,
      file,
      mime: fmt.mime,
      bytes: buffer.length,
      hash,
      revision: meta.revision,
      filename: sanitizeFilename(filename, fmt.ext),
      width: Number.isFinite(Number(width)) && Number(width) > 0 ? Math.round(Number(width)) : 0,
      height: Number.isFinite(Number(height)) && Number(height) > 0 ? Math.round(Number(height)) : 0,
      libraryId: resolvedLibraryId,
      updatedAt: new Date().toISOString()
    };
    meta.slots[slot] = entry;
    writeMetaFile(meta);
    return { ...entry };
  };

  const readLibraryItem = id => {
    if (typeof id !== 'string' || !LIBRARY_ID_RE.test(id)) return null;
    const lib = readLibraryFile();
    const entry = lib.items.find(item => item.id === id);
    if (!entry) return null;
    const targetPath = resolveLibraryFilePath(entry.file);
    if (!targetPath || !fsImpl.existsSync(targetPath)) return null;
    try {
      const buffer = fsImpl.readFileSync(targetPath);
      return { meta: { ...entry }, buffer };
    } catch {
      return null;
    }
  };

  return {
    imagesDir,
    libraryDir,
    listMeta() {
      const meta = readMetaFile();
      return {
        revision: meta.revision,
        slots: {
          shared: meta.slots.shared ? { ...meta.slots.shared } : null,
          dark: meta.slots.dark ? { ...meta.slots.dark } : null,
          light: meta.slots.light ? { ...meta.slots.light } : null
        }
      };
    },
    saveSlot,
    readSlot(slot) {
      if (!IMAGE_SLOTS.includes(slot)) return null;
      const meta = readMetaFile();
      const entry = meta.slots[slot];
      if (!entry) return null;
      const targetPath = join(imagesDir, entry.file);
      if (!fsImpl.existsSync(targetPath)) return null;
      try {
        const buffer = fsImpl.readFileSync(targetPath);
        return { meta: { ...entry }, buffer };
      } catch {
        return null;
      }
    },
    deleteSlot(slot) {
      if (!IMAGE_SLOTS.includes(slot)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_SLOT, `無效的圖片槽位：${slot}`, { slot });
      }
      const meta = readMetaFile();
      const existed = Boolean(meta.slots[slot]);
      cleanupOtherSlotFiles(slot, '');
      meta.slots[slot] = null;
      if (existed) meta.revision += 1;
      writeMetaFile(meta);
      return { deleted: existed, revision: meta.revision };
    },
    listLibrary() {
      const lib = readLibraryFile();
      return lib.items.map(item => ({ ...item }));
    },
    addToLibrary,
    readLibraryItem,
    updateLibraryItem(id, { favorite, filename, autoTone } = {}) {
      if (typeof id !== 'string' || !LIBRARY_ID_RE.test(id)) {
        throw createCodedError(ERROR_CODES.ERR_LIBRARY_NOT_FOUND, '找不到指定的壁紙庫項目', { id });
      }
      const lib = readLibraryFile();
      const idx = lib.items.findIndex(item => item.id === id);
      if (idx === -1) {
        throw createCodedError(ERROR_CODES.ERR_LIBRARY_NOT_FOUND, '找不到指定的壁紙庫項目', { id });
      }
      const current = lib.items[idx];
      const ext = current.file.split('.').pop() || 'png';
      const updated = {
        ...current,
        favorite: favorite !== undefined ? Boolean(favorite) : current.favorite,
        filename: filename !== undefined ? sanitizeFilename(filename, ext) : current.filename,
        autoTone: autoTone !== undefined ? sanitizeAutoTone(autoTone) : current.autoTone,
        updatedAt: new Date().toISOString()
      };
      lib.items[idx] = updated;
      lib.revision += 1;
      writeLibraryFile(lib);
      return { ...updated };
    },
    deleteLibraryItem(id) {
      if (typeof id !== 'string' || !LIBRARY_ID_RE.test(id)) {
        throw createCodedError(ERROR_CODES.ERR_LIBRARY_NOT_FOUND, '找不到指定的壁紙庫項目', { id });
      }
      const lib = readLibraryFile();
      const idx = lib.items.findIndex(item => item.id === id);
      if (idx === -1) {
        throw createCodedError(ERROR_CODES.ERR_LIBRARY_NOT_FOUND, '找不到指定的壁紙庫項目', { id });
      }
      const [removed] = lib.items.splice(idx, 1);
      const targetPath = resolveLibraryFilePath(removed.file);
      if (targetPath && fsImpl.existsSync(targetPath)) {
        try { fsImpl.rmSync(targetPath, { force: true }); } catch {}
      }
      lib.revision += 1;
      writeLibraryFile(lib);
      return { deleted: true, id };
    },
    applyLibraryItemToSlot(id, slot) {
      if (!IMAGE_SLOTS.includes(slot)) {
        throw createCodedError(ERROR_CODES.ERR_INVALID_SLOT, `無效的圖片槽位：${slot}`, { slot });
      }
      const loaded = readLibraryItem(id);
      if (!loaded) {
        throw createCodedError(ERROR_CODES.ERR_LIBRARY_NOT_FOUND, '找不到指定的壁紙庫項目', { id });
      }
      return saveSlot(slot, {
        buffer: loaded.buffer,
        filename: loaded.meta.filename,
        width: loaded.meta.width,
        height: loaded.meta.height,
        addToLibrary: false,
        libraryId: loaded.meta.id
      });
    },
    pickNextRotationItem({ currentHash = '', onlyFavorites = false } = {}) {
      const lib = readLibraryFile();
      const available = lib.items.filter(item => {
        if (onlyFavorites && !item.favorite) return false;
        const p = resolveLibraryFilePath(item.file);
        return Boolean(p && fsImpl.existsSync(p));
      });
      if (available.length === 0) return null;
      const candidates = currentHash
        ? available.filter(item => item.hash !== currentHash)
        : available;
      if (candidates.length === 0) return null;
      const chosen = candidates[randomInt(candidates.length)];
      return { ...chosen };
    }
  };
}
