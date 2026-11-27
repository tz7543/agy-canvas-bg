import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createImageStore } from '../lib/images.mjs';
import { getMessages } from '../lib/locales/index.mjs';
import { createSettingsStore } from '../lib/settings.mjs';
import { renderAuxPaneHtml, startWebUi } from '../lib/web-ui.mjs';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const PNG_HEADER_2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0e]);

test('renderAuxPaneHtml follows modern web guidelines and includes all v1.0 controls and i18n keys', () => {
  const html = renderAuxPaneHtml({ initialLang: 'zh-TW', selectedLanguage: 'auto' });
  assert.match(html, /<html lang="zh-TW">/);
  assert.match(html, /id="lang-select"/);
  assert.match(html, /color-scheme:\s*light dark/);
  assert.match(html, /role="switch"/);
  assert.match(html, /accent-color/);
  assert.match(html, /@supports not \(accent-color:/);
  assert.match(html, /@media \(forced-colors: active\)/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(html, /color-mix\(in oklab,/);
  assert.equal(/color-mix\(in oklch/i.test(html), false);
  assert.equal(/\*\s*\{/.test(html), false);

  assert.match(html, /data-blend="screen"/);
  assert.match(html, /id="slider-brightness"/);
  assert.match(html, /id="slider-reading-backdrop"/);
  assert.match(html, /id="diag-details"/);
  assert.match(html, /id="advanced-details"/);
  assert.match(html, /data-preset="anime-dark"/);
  assert.match(html, /data-preset="side-art"/);

  for (const id of [
    'source-image-btn',
    'source-ambient-btn',
    'ambient-accent-switch',
    'ambient-primary-color',
    'slider-ambient-scale',
    'slider-ambient-opacity',
    'auto-tone-btn',
    'library-grid',
    'rotation-mode-select',
    'rotation-fav-switch',
    'shuffle-now-btn',
    'focal-pad',
    'slider-scale',
    'flip-x-switch',
    'workspace-bind-current-btn',
    'workspace-disable-here-btn',
    'custom-preset-name',
    'save-preset-btn',
    'export-settings-btn',
    'export-pack-btn',
    'import-pack-btn',
    'slider-card-opacity',
    'slider-card-blur',
    'slider-edge-vignette',
    'pause-blur-switch',
    'reduced-motion-switch',
    'custom-css-input',
    'save-custom-css-btn',
    'clear-custom-css-btn',
    'ai-tune-panel',
    'ai-tune-hint',
    'ai-tune-btn',
    'ai-open-conv-btn',
    'ai-prompt-details',
    'ai-prompt-output'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing HTML element id="${id}"`);
  }

  assert.match(html, /data-ambient-pattern="aurora-mesh"/);
  assert.match(html, /data-reading-style="card"/);
  assert.match(html, /data-text-shadow="crisp"/);

  const enMsgs = getMessages('en');
  for (const m of html.matchAll(/data-i18n(?:-placeholder)?="([a-zA-Z0-9_]+)"/g)) {
    assert.ok(Object.hasOwn(enMsgs, m[1]), `Missing i18n key in en.mjs: ${m[1]}`);
  }
});

test('web-ui enforces token auth, localizes endpoints across languages, and handles settings/presets/images', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-webui-'));
  const settingsStore = createSettingsStore(dir);
  const imageStore = createImageStore(dir);
  let settingsSyncs = 0;
  let imageSyncs = 0;
  let activeWorkspaceUris = [];
  const mockCdpHost = {
    getStatus: () => ({
      connected: false,
      windowCount: 0,
      debugPort: null,
      lastError: '等待連線',
      lastErrorCode: 'ERR_CDP_NO_PORT',
      activeTheme: 'dark',
      hostCount: 0,
      passthroughCount: 0,
      hasActiveImage: false
    }),
    syncSettings: async () => { settingsSyncs++; },
    syncImages: async () => { imageSyncs++; },
    pollNow: async () => {},
    setActiveWorkspaceUris: async uris => { activeWorkspaceUris = [...uris]; }
  };

  const server = await startWebUi({
    port: 0,
    token: 'secret-token',
    settingsStore,
    imageStore,
    cdpHost: mockCdpHost
  });

  try {
    const base = `http://127.0.0.1:${server.port}`;

    const preloadRes = await fetch(`${base}/preload.js`);
    assert.equal(preloadRes.status, 200);

    const unauth = await fetch(`${base}/api/status`);
    assert.equal(unauth.status, 401);

    // Auto-detect respects Accept-Language when settings.language === 'auto'
    const htmlDe = await fetch(`${base}/?token=secret-token`, { headers: { 'Accept-Language': 'de-DE,en;q=0.8' } });
    assert.equal(htmlDe.status, 200);
    const htmlDeText = await htmlDe.text();
    assert.match(htmlDeText, /<html lang="de">/);
    assert.match(htmlDeText, /Canvas-Hintergrund/);

    const i18nUnauth = await fetch(`${base}/api/i18n?lang=ja`);
    assert.equal(i18nUnauth.status, 401);

    const i18nJa = await fetch(`${base}/api/i18n?lang=ja&token=secret-token`);
    assert.equal(i18nJa.status, 200);
    const i18nJaJson = await i18nJa.json();
    assert.equal(i18nJaJson.resolved, 'ja');
    assert.equal(i18nJaJson.messages.pageTitle, 'キャンバス背景');

    // Persisting language 'fr' localizes subsequent HTML and API error responses
    const setFr = await fetch(`${base}/api/settings?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'fr' })
    });
    assert.equal(setFr.status, 200);

    const htmlFr = await fetch(`${base}/?token=secret-token`, { headers: { 'Accept-Language': 'en-US' } });
    assert.match(await htmlFr.text(), /<html lang="fr">/);

    const badUploadFr = await fetch(`${base}/api/image/shared?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: Buffer.from('<svg></svg>').toString('base64'), filename: 'bad.svg' })
    });
    assert.equal(badUploadFr.status, 400);
    const badUploadJson = await badUploadFr.json();
    assert.match(badUploadJson.error, /PNG, JPEG, WebP, GIF/);

    const okStatus = await fetch(`${base}/api/status`, { headers: { 'x-sidecar-token': 'secret-token' } });
    assert.equal(okStatus.status, 200);
    const statusJson = await okStatus.json();
    assert.equal(statusJson.settings.enabled, true);
    assert.equal(statusJson.resolvedLanguage, 'fr');
    assert.ok(Array.isArray(statusJson.library));
    assert.ok(Array.isArray(statusJson.ambientPatterns));

    const presetRes = await fetch(`${base}/api/preset?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'anime-dark' })
    });
    assert.equal(presetRes.status, 200);
    const presetJson = await presetRes.json();
    assert.equal(presetJson.settings.mode, 'cover');
    assert.equal(presetJson.settings.dark.blendMode, 'screen');
    assert.equal(settingsSyncs, 2);

    const sideArtRes = await fetch(`${base}/api/preset?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'side-art' })
    });
    assert.equal(sideArtRes.status, 200);
    const sideArtJson = await sideArtRes.json();
    assert.equal(sideArtJson.settings.mode, 'watermark');
    assert.equal(sideArtJson.settings.dark.watermarkCorner, 'right-side');

    const uploadRes = await fetch(`${base}/api/image/shared?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataBase64: PNG_HEADER.toString('base64'),
        filename: 'test.png',
        width: 100,
        height: 100
      })
    });
    assert.equal(uploadRes.status, 200);
    assert.equal(imageSyncs, 1);

    const getImg = await fetch(`${base}/api/image/shared?token=secret-token`);
    assert.equal(getImg.status, 200);
    assert.equal(getImg.headers.get('content-type'), 'image/png');
    const slotEtag = getImg.headers.get('etag');
    assert.ok(slotEtag, 'GET /api/image/:slot should include an ETag header');

    const getImg304 = await fetch(`${base}/api/image/shared?token=secret-token`, {
      headers: { 'If-None-Match': slotEtag }
    });
    assert.equal(getImg304.status, 304);
    assert.equal((await getImg304.text()), '');

    const delImg = await fetch(`${base}/api/image/shared?token=secret-token`, { method: 'DELETE' });
    assert.equal(delImg.status, 200);
    assert.equal(imageSyncs, 2);

    // v1.0 settings patch (ambient, surfaceMaterial, animation, customCss, scale/flipX)
    const v3SettingsRes = await fetch(`${base}/api/settings?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        backgroundSource: 'ambient',
        ambient: { pattern: 'dot-matrix', useThemeAccent: false, primaryColor: '#123456', scale: 140, opacity: 55 },
        dark: { scale: 135, flipX: true },
        surfaceMaterial: { cardOpacity: 88, cardBlur: 16, readingStyle: 'card', textShadow: 'crisp', edgeVignette: 25 },
        animation: { pauseOnBlur: false, respectReducedMotion: true },
        customCss: '.test { opacity: 0.9; }</style><script>alert(1)</script>'
      })
    });
    assert.equal(v3SettingsRes.status, 200);
    const v3Settings = (await v3SettingsRes.json()).settings;
    assert.equal(v3Settings.backgroundSource, 'ambient');
    assert.equal(v3Settings.ambient.pattern, 'dot-matrix');
    assert.equal(v3Settings.dark.scale, 135);
    assert.equal(v3Settings.dark.flipX, true);
    assert.equal(v3Settings.surfaceMaterial.cardOpacity, 88);
    assert.equal(v3Settings.customCss.includes('</style>'), false);

    // Custom presets save / apply / delete
    const savePresetRes = await fetch(`${base}/api/presets/custom?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'My Glass Theme' })
    });
    assert.equal(savePresetRes.status, 200);
    const savePresetJson = await savePresetRes.json();
    assert.ok(savePresetJson.id);
    assert.equal(savePresetJson.settings.customPresets[savePresetJson.id].name, 'My Glass Theme');

    const applyCustomRes = await fetch(`${base}/api/preset?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: savePresetJson.id })
    });
    assert.equal(applyCustomRes.status, 200);

    const delPresetRes = await fetch(`${base}/api/presets/custom/${encodeURIComponent(savePresetJson.id)}?token=secret-token`, {
      method: 'DELETE'
    });
    assert.equal(delPresetRes.status, 200);
    assert.equal(Object.hasOwn((await delPresetRes.json()).settings.customPresets, savePresetJson.id), false);

    // Library CRUD, path traversal rejection, apply & shuffle
    const addLibRes = await fetch(`${base}/api/library?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataBase64: PNG_HEADER_2.toString('base64'),
        filename: 'second.png',
        width: 200,
        height: 200,
        favorite: true
      })
    });
    assert.equal(addLibRes.status, 200);
    const addLibJson = await addLibRes.json();
    const libId = addLibJson.item.id;
    assert.ok(addLibJson.library.length >= 2);

    const getLibRes = await fetch(`${base}/api/library/${encodeURIComponent(libId)}?token=secret-token`);
    assert.equal(getLibRes.status, 200);
    assert.equal(getLibRes.headers.get('content-type'), 'image/png');
    const libEtag = getLibRes.headers.get('etag');
    assert.ok(libEtag, 'GET /api/library/:id should include an ETag header');

    const getLib304 = await fetch(`${base}/api/library/${encodeURIComponent(libId)}?token=secret-token`, {
      headers: { 'If-None-Match': libEtag }
    });
    assert.equal(getLib304.status, 304);
    assert.equal((await getLib304.text()), '');

    const traversalRes = await fetch(`${base}/api/library/..%2F..%2Fetc%2Fpasswd?token=secret-token`);
    assert.equal(traversalRes.status, 404);

    const patchLibRes = await fetch(`${base}/api/library/${encodeURIComponent(libId)}?token=secret-token`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: false, filename: 'renamed.png' })
    });
    assert.equal(patchLibRes.status, 200);
    assert.equal((await patchLibRes.json()).item.filename, 'renamed.png');

    const applyLibRes = await fetch(`${base}/api/library/${encodeURIComponent(libId)}/apply?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 'shared' })
    });
    assert.equal(applyLibRes.status, 200);
    assert.equal((await applyLibRes.json()).entry.libraryId, libId);

    const shuffleRes = await fetch(`${base}/api/rotation/shuffle?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(shuffleRes.status, 200);
    const shuffleJson = await shuffleRes.json();
    assert.ok(shuffleJson.item);
    assert.notEqual(shuffleJson.item.id, libId);

    const delLibRes = await fetch(`${base}/api/library/${encodeURIComponent(libId)}?token=secret-token`, { method: 'DELETE' });
    assert.equal(delLibRes.status, 200);

    // Workspace active + bind + unbind
    const wsActiveRes = await fetch(`${base}/api/workspace/active?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceUris: ['file:///tmp/demo-ws'] })
    });
    assert.equal(wsActiveRes.status, 200);
    assert.deepEqual(activeWorkspaceUris, ['file:///tmp/demo-ws']);

    const wsBindRes = await fetch(`${base}/api/workspace/bind?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceUri: 'file:///tmp/demo-ws', label: 'demo-ws', mode: 'disable' })
    });
    assert.equal(wsBindRes.status, 200);
    assert.equal((await wsBindRes.json()).settings.workspaceBindings['file:///tmp/demo-ws'].mode, 'disable');

    // Export Theme Pack (must strip workspaceBindings)
    const exportPackRes = await fetch(`${base}/api/export?includeImages=1&token=secret-token`);
    assert.equal(exportPackRes.status, 200);
    const packJson = await exportPackRes.json();
    assert.equal(packJson.format, 'agy-canvas-bg-pack');
    assert.equal(packJson.version, 1);
    assert.equal('workspaceBindings' in packJson.settings, false);
    assert.ok(packJson.images.shared.dataBase64);

    // Import rejects malicious SVG inside Theme Pack
    const badSvgPackRes = await fetch(`${base}/api/import?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: 'agy-canvas-bg-pack',
        version: 1,
        settings: packJson.settings,
        images: {
          shared: {
            filename: 'evil.svg',
            dataBase64: 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64')
          }
        }
      })
    });
    assert.equal(badSvgPackRes.status, 400);

    // Import rejects HTML disguised as raw base64
    const badHtmlPackRes = await fetch(`${base}/api/import?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: 'agy-canvas-bg-pack',
        version: 1,
        settings: packJson.settings,
        images: {
          shared: {
            filename: 'evil.png',
            dataBase64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64')
          }
        }
      })
    });
    assert.equal(badHtmlPackRes.status, 400);

    // Import rejects prototype pollution payloads
    const protoPackRes = await fetch(`${base}/api/import?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"format":"agy-canvas-bg-pack","version":1,"settings":{"__proto__":{"polluted":true}}}'
    });
    assert.equal(protoPackRes.status, 400);

    // Valid Theme Pack import succeeds and preserves local workspaceBindings
    const goodImportRes = await fetch(`${base}/api/import?token=secret-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(packJson)
    });
    assert.equal(goodImportRes.status, 200);
    const goodImportJson = await goodImportRes.json();
    assert.ok(goodImportJson.settings.workspaceBindings['file:///tmp/demo-ws']);

    const wsUnbindRes = await fetch(`${base}/api/workspace/bind?token=secret-token`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceUri: 'file:///tmp/demo-ws' })
    });
    assert.equal(wsUnbindRes.status, 200);
    assert.equal(Object.hasOwn((await wsUnbindRes.json()).settings.workspaceBindings, 'file:///tmp/demo-ws'), false);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('web-ui ETag 304 avoids reading image bytes and server.close() shuts down cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-webui-etag-'));
  const settingsStore = createSettingsStore(dir);
  const realImageStore = createImageStore(dir);
  const slotEntry = realImageStore.saveSlot('shared', { buffer: PNG_HEADER, filename: 'cached.png', width: 10, height: 10 });

  let slotReads = 0;
  let libraryReads = 0;
  const wrappedImageStore = {
    ...realImageStore,
    readSlot(slot) {
      slotReads++;
      return realImageStore.readSlot(slot);
    },
    readLibraryItem(id) {
      libraryReads++;
      return realImageStore.readLibraryItem(id);
    }
  };

  const server = await startWebUi({
    port: 0,
    token: 'etag-token',
    settingsStore,
    imageStore: wrappedImageStore,
    cdpHost: {
      getStatus: () => ({ connected: false, windowCount: 0, debugPort: null, lastError: '', activeTheme: 'dark', hostCount: 0, passthroughCount: 0, hasActiveImage: false }),
      syncSettings: async () => {},
      syncImages: async () => {},
      pollNow: async () => {}
    }
  });

  try {
    const base = `http://127.0.0.1:${server.port}`;

    const slot200 = await fetch(`${base}/api/image/shared?token=etag-token`);
    assert.equal(slot200.status, 200);
    const slotEtag = slot200.headers.get('etag');
    assert.ok(slotEtag);
    assert.equal(slotReads, 1);

    const slot304 = await fetch(`${base}/api/image/shared?token=etag-token`, {
      headers: { 'If-None-Match': slotEtag }
    });
    assert.equal(slot304.status, 304);
    assert.equal(slotReads, 1);

    const lib200 = await fetch(`${base}/api/library/${encodeURIComponent(slotEntry.libraryId)}?token=etag-token`);
    assert.equal(lib200.status, 200);
    const libEtag = lib200.headers.get('etag');
    assert.ok(libEtag);
    assert.equal(libraryReads, 1);

    const lib304 = await fetch(`${base}/api/library/${encodeURIComponent(slotEntry.libraryId)}?token=etag-token`, {
      headers: { 'If-None-Match': libEtag }
    });
    assert.equal(lib304.status, 304);
    assert.equal(libraryReads, 1);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('web-ui exposes /api/ai/prompt-preview and /api/ai/tune to launch screenshot + prompt conversation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-webui-ai-'));
  const settingsStore = createSettingsStore(dir);
  const imageStore = createImageStore(dir);
  const { createAiTuner } = await import('../lib/ai-tuner.mjs');

  const mockCdpHost = {
    getStatus: () => ({ connected: true, windowCount: 1, debugPort: 9222, lastError: '', activeTheme: 'dark', hostCount: 1, passthroughCount: 1, hasActiveImage: true }),
    syncSettings: async () => {},
    syncImages: async () => {},
    pollNow: async () => {},
    captureCanvasScreenshot: async () => ({
      buffer: PNG_HEADER,
      mime: 'image/png',
      width: 1200,
      height: 800,
      clipped: true
    })
  };

  const aiTuner = createAiTuner({
    dataDir: dir,
    settingsStore,
    imageStore,
    cdpHost: mockCdpHost,
    env: {
      ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:44444',
      ANTIGRAVITY_CSRF_TOKEN: 'webui-csrf'
    },
    fetchImpl: async () => new Response(JSON.stringify({ conversation: { id: 'webui-conv-1' } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  });

  const server = await startWebUi({
    port: 0,
    token: 'ai-token',
    settingsStore,
    imageStore,
    cdpHost: mockCdpHost,
    aiTuner
  });

  try {
    const base = `http://127.0.0.1:${server.port}`;

    // Before setting an image -> 400
    const noImgRes = await fetch(`${base}/api/ai/tune?token=ai-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'dark' })
    });
    assert.equal(noImgRes.status, 400);

    // Upload image first
    const uploadRes = await fetch(`${base}/api/image/shared?token=ai-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataBase64: PNG_HEADER.toString('base64'), filename: 'ai-demo.png' })
    });
    assert.equal(uploadRes.status, 200);

    // Prompt preview
    const previewRes = await fetch(`${base}/api/ai/prompt-preview?theme=dark&token=ai-token`);
    assert.equal(previewRes.status, 200);
    const previewJson = await previewRes.json();
    assert.match(previewJson.prompt, /settings\.json/);

    // Launch AI conversation with screenshot + prompt
    const tuneRes = await fetch(`${base}/api/ai/tune?token=ai-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'dark' })
    });
    assert.equal(tuneRes.status, 200);
    const tuneJson = await tuneRes.json();
    assert.equal(tuneJson.ok, true);
    assert.equal(tuneJson.conversationId, 'webui-conv-1');
    assert.equal(tuneJson.screenshotCaptured, true);
    assert.equal(tuneJson.ai.lastConversationId, 'webui-conv-1');

    // Status exposes ai capability + lastConversationId
    const statusRes = await fetch(`${base}/api/status?token=ai-token`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.ai.lastConversationId, 'webui-conv-1');
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
