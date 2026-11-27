import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_CODES } from '../lib/errors.mjs';
import {
  createImageStore,
  detectImageFormat,
  MAX_IMAGE_BYTES,
  MAX_LIBRARY_ITEMS,
  MAX_THEME_PACK_IMAGE_BYTES,
  validateThemePackImage
} from '../lib/images.mjs';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP_HEADER = Buffer.from('RIFF\x24\x00\x00\x00WEBP', 'latin1');
const GIF_HEADER = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00', 'latin1');

test('detectImageFormat accepts valid raster magic bytes and rejects SVG/HTML', () => {
  assert.equal(detectImageFormat(PNG_HEADER)?.mime, 'image/png');
  assert.equal(detectImageFormat(JPEG_HEADER)?.mime, 'image/jpeg');
  assert.equal(detectImageFormat(WEBP_HEADER)?.mime, 'image/webp');
  assert.equal(detectImageFormat(GIF_HEADER)?.mime, 'image/gif');

  assert.equal(detectImageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageFormat(Buffer.from('<html><script>alert(1)</script></html>')), null);
});

test('imageStore saves, reads, replaces extension, and deletes slots safely', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-images-'));
  try {
    const store = createImageStore(dir);
    const meta1 = store.saveSlot('shared', {
      buffer: PNG_HEADER,
      filename: '../evil/bg.png',
      width: 1920,
      height: 1080
    });
    assert.equal(meta1.revision, 1);
    assert.equal(meta1.mime, 'image/png');
    assert.equal(meta1.file, 'shared.png');
    assert.equal(meta1.filename.includes('/'), false);
    assert.ok(meta1.libraryId);

    const read1 = store.readSlot('shared');
    assert.ok(read1);
    assert.deepEqual(read1.buffer, PNG_HEADER);

    const meta2 = store.saveSlot('shared', { buffer: JPEG_HEADER, filename: 'photo.jpg' });
    assert.equal(meta2.revision, 2);
    assert.equal(meta2.file, 'shared.jpg');

    assert.throws(
      () => store.saveSlot('shared', { buffer: Buffer.from('<svg></svg>'), filename: 'x.svg' }),
      err => err.code === ERROR_CODES.ERR_UNSUPPORTED_IMAGE_FORMAT && /僅支援 PNG/.test(err.message)
    );
    assert.throws(
      () => store.saveSlot('shared', { buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1, 0xff), filename: 'big.jpg' }),
      err => err.code === ERROR_CODES.ERR_IMAGE_TOO_LARGE && /超過 8 MB 上限/.test(err.message)
    );
    assert.throws(
      () => store.saveSlot('badslot', { buffer: PNG_HEADER }),
      err => err.code === ERROR_CODES.ERR_INVALID_SLOT
    );

    const del = store.deleteSlot('shared');
    assert.equal(del.deleted, true);
    assert.equal(del.revision, 3);
    assert.equal(store.readSlot('shared'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('validateThemePackImage validates raster base64 and rejects SVG/HTML/oversized', () => {
  const okRaw = validateThemePackImage(PNG_HEADER.toString('base64'));
  assert.equal(okRaw.mime, 'image/png');
  assert.deepEqual(okRaw.buffer, PNG_HEADER);

  const okDataUrl = validateThemePackImage(`data:image/jpeg;base64,${JPEG_HEADER.toString('base64')}`);
  assert.equal(okDataUrl.mime, 'image/jpeg');

  const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  assert.throws(
    () => validateThemePackImage(svgPayload),
    err => err.code === ERROR_CODES.ERR_UNSUPPORTED_IMAGE_FORMAT
  );
  assert.throws(
    () => validateThemePackImage(`data:image/svg+xml;base64,${svgPayload}`),
    err => err.code === ERROR_CODES.ERR_UNSUPPORTED_IMAGE_FORMAT
  );
  assert.throws(
    () => validateThemePackImage(''),
    err => err.code === ERROR_CODES.ERR_INVALID_PACK
  );
  assert.throws(
    () => validateThemePackImage(Buffer.alloc(MAX_THEME_PACK_IMAGE_BYTES + 1, 0xff).toString('base64')),
    err => err.code === ERROR_CODES.ERR_IMAGE_TOO_LARGE
  );
});

test('imageStore library CRUD, rotation picking, limit enforcement, and best-effort saveSlot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-lib-'));
  try {
    const store = createImageStore(dir);
    assert.deepEqual(store.listLibrary(), []);

    const item1 = store.addToLibrary({
      buffer: PNG_HEADER,
      filename: 'one.png',
      width: 1920,
      height: 1080,
      autoTone: { avgLuminance: 0.25, tone: 'dark' },
      favorite: true
    });
    const item2 = store.addToLibrary({
      buffer: JPEG_HEADER,
      filename: 'two.jpg',
      favorite: false
    });
    assert.equal(store.listLibrary().length, 2);

    // Path traversal / invalid ID guard
    assert.equal(store.readLibraryItem('../etc/passwd'), null);
    assert.equal(store.readLibraryItem('abc'), null);
    assert.throws(
      () => store.updateLibraryItem('../evil', { favorite: true }),
      err => err.code === ERROR_CODES.ERR_LIBRARY_NOT_FOUND
    );
    assert.throws(
      () => store.deleteLibraryItem('missing_id_123'),
      err => err.code === ERROR_CODES.ERR_LIBRARY_NOT_FOUND
    );

    const loaded = store.readLibraryItem(item1.id);
    assert.ok(loaded);
    assert.deepEqual(loaded.buffer, PNG_HEADER);
    assert.equal(loaded.meta.favorite, true);

    const updated = store.updateLibraryItem(item2.id, { favorite: true, filename: 'renamed.jpg' });
    assert.equal(updated.favorite, true);
    assert.equal(updated.filename, 'renamed.jpg');

    // Apply library item to slot without duplicating library
    const applied = store.applyLibraryItemToSlot(item1.id, 'dark');
    assert.equal(applied.libraryId, item1.id);
    assert.equal(store.listLibrary().length, 2);

    // Rotation picking
    const nextFromOne = store.pickNextRotationItem({ currentHash: item1.hash, onlyFavorites: true });
    assert.ok(nextFromOne);
    assert.equal(nextFromOne.id, item2.id);

    store.updateLibraryItem(item2.id, { favorite: false });
    assert.equal(store.pickNextRotationItem({ currentHash: item1.hash, onlyFavorites: true }), null);

    // Delete item
    const deleted = store.deleteLibraryItem(item2.id);
    assert.equal(deleted.deleted, true);
    assert.equal(store.listLibrary().length, 1);

    // Fill library to MAX_LIBRARY_ITEMS (currently 1 item)
    for (let i = 1; i < MAX_LIBRARY_ITEMS; i++) {
      store.addToLibrary({
        buffer: Buffer.concat([PNG_HEADER, Buffer.from([i])]),
        filename: `item-${i}.png`
      });
    }
    assert.equal(store.listLibrary().length, MAX_LIBRARY_ITEMS);
    assert.throws(
      () => store.addToLibrary({ buffer: WEBP_HEADER, filename: 'overflow.webp' }),
      err => err.code === ERROR_CODES.ERR_LIBRARY_LIMIT
    );

    // saveSlot still succeeds best-effort even when library is full
    const savedWhileFull = store.saveSlot('light', { buffer: WEBP_HEADER, filename: 'still-works.webp' });
    assert.equal(savedWhileFull.slot, 'light');
    assert.equal(savedWhileFull.libraryId, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('imageStore caches meta/library reads, invalidates on external change, isolates mutations, handles missing files, and cleans up .tmp', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-imgcache-'));
  try {
    let readCalls = 0;
    const store = createImageStore(dir, {
      readFileSync: (path, ...rest) => {
        if (String(path).endsWith('.json')) readCalls += 1;
        return readFileSync(path, ...rest);
      }
    });

    const slotMeta = store.saveSlot('shared', { buffer: PNG_HEADER, filename: 'cached.png' });
    const libItem = store.addToLibrary({ buffer: JPEG_HEADER, filename: 'lib2.jpg', favorite: true });
    assert.equal(readCalls, 0);

    // Repeated listMeta and listLibrary calls hit cache
    const m1 = store.listMeta();
    const m2 = store.listMeta();
    const l1 = store.listLibrary();
    const l2 = store.listLibrary();
    assert.equal(readCalls, 0);
    assert.equal(m1.slots.shared.filename, 'cached.png');
    assert.equal(l1.length, 2);

    // Caller mutation isolation
    m1.slots.shared.filename = 'corrupted';
    l1[0].filename = 'corrupted';
    assert.equal(m2.slots.shared.filename, 'cached.png');
    assert.equal(store.listMeta().slots.shared.filename, 'cached.png');
    assert.equal(l2[0].filename, 'cached.png');
    assert.equal(store.listLibrary()[0].filename, 'cached.png');

    // External overwrite of meta.json & library.json invalidates caches
    const metaPath = join(dir, 'images', 'meta.json');
    const diskMeta = JSON.parse(readFileSync(metaPath, 'utf8'));
    diskMeta.slots.shared.filename = 'external-edit.png';
    writeFileSync(metaPath, JSON.stringify(diskMeta, null, 2) + '\n', 'utf8');
    assert.equal(store.listMeta().slots.shared.filename, 'external-edit.png');

    const libPath = join(dir, 'images', 'library.json');
    const diskLib = JSON.parse(readFileSync(libPath, 'utf8'));
    diskLib.items[0].filename = 'external-lib.png';
    writeFileSync(libPath, JSON.stringify(diskLib, null, 2) + '\n', 'utf8');
    assert.equal(store.listLibrary()[0].filename, 'external-lib.png');

    // Missing underlying image files handled gracefully without throwing
    rmSync(join(dir, 'images', slotMeta.file), { force: true });
    rmSync(join(dir, 'images', 'library', libItem.file), { force: true });
    assert.equal(store.readSlot('shared'), null);
    assert.equal(store.readLibraryItem(libItem.id), null);
    assert.equal(store.pickNextRotationItem({ currentHash: slotMeta.hash, onlyFavorites: true }), null);
    assert.equal(store.deleteSlot('shared').deleted, true);
    assert.equal(store.deleteLibraryItem(libItem.id).deleted, true);

    // .tmp cleanup on write error
    const failingStore = createImageStore(dir, {
      renameSync: () => {
        throw new Error('ENOSPC simulated');
      }
    });
    assert.throws(() => failingStore.saveSlot('dark', { buffer: PNG_HEADER, filename: 'fail.png' }), /ENOSPC simulated/);
    assert.equal(existsSync(join(dir, 'images', 'dark.png.tmp')), false);
    assert.throws(() => failingStore.addToLibrary({ buffer: PNG_HEADER, filename: 'fail-lib.png' }), /ENOSPC simulated/);
    const libFiles = readdirSync(join(dir, 'images', 'library'));
    assert.equal(libFiles.some(name => name.endsWith('.tmp')), false);
    assert.equal(existsSync(join(dir, 'images', 'library.json.tmp')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
