import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAiTuner } from '../lib/ai-tuner.mjs';
import { ERROR_CODES } from '../lib/errors.mjs';
import { createImageStore } from '../lib/images.mjs';
import { createSettingsStore } from '../lib/settings.mjs';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

test('createAiTuner captures CDP canvas screenshot and creates a prefilled ConversationService chat', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-aituner-'));
  try {
    const settingsStore = createSettingsStore(dir);
    const imageStore = createImageStore(dir);

    // Missing LS env -> ERR_AI_UNAVAILABLE
    const unavailable = createAiTuner({
      dataDir: dir,
      settingsStore,
      imageStore,
      cdpHost: { getStatus: () => ({ activeTheme: 'dark' }) },
      env: {}
    });
    assert.equal(unavailable.getState().available, false);
    await assert.rejects(() => unavailable.startTuneConversation(), err => err.code === ERROR_CODES.ERR_AI_UNAVAILABLE);

    const lsRequests = [];
    let captureResult = {
      buffer: PNG_HEADER,
      mime: 'image/png',
      width: 1200,
      height: 800,
      clipped: true
    };
    let convSeq = 0;

    const tuner = createAiTuner({
      dataDir: dir,
      settingsStore,
      imageStore,
      cdpHost: {
        getStatus: () => ({ activeTheme: 'dark' }),
        captureCanvasScreenshot: async () => captureResult
      },
      env: {
        ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:45678',
        ANTIGRAVITY_CSRF_TOKEN: 'csrf-demo'
      },
      fetchImpl: async (url, init = {}) => {
        lsRequests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        convSeq += 1;
        return new Response(JSON.stringify({ conversation: { id: `conv-${convSeq}` } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    });

    // Empty slot -> ERR_AI_NO_IMAGE
    await assert.rejects(() => tuner.startTuneConversation(), err => err.code === ERROR_CODES.ERR_AI_NO_IMAGE);

    // Ambient source -> ERR_AI_NO_IMAGE even if slot has an image
    imageStore.saveSlot('shared', { buffer: PNG_HEADER, filename: 'hero.png', width: 1920, height: 1080 });
    settingsStore.set({ backgroundSource: 'ambient' });
    await assert.rejects(() => tuner.startTuneConversation(), err => err.code === ERROR_CODES.ERR_AI_NO_IMAGE);
    settingsStore.set({ backgroundSource: 'image' });

    // Preview includes image, screenshot path, and settings.json path
    const preview = tuner.getPromptPreview({ theme: 'dark', language: 'zh-TW' });
    assert.match(preview, /canvas-latest\.png/);
    assert.match(preview, /settings\.json/);
    assert.match(preview, /shared\.\w+/);

    // Happy path with live CDP screenshot
    const res = await tuner.startTuneConversation({ theme: 'dark', language: 'zh-TW' });
    assert.equal(res.conversationId, 'conv-1');
    assert.equal(res.screenshotCaptured, true);
    assert.equal(res.theme, 'dark');
    assert.equal(res.slot, 'shared');
    assert.equal(existsSync(tuner.screenshotFile), true);
    assert.deepEqual(readFileSync(tuner.screenshotFile), PNG_HEADER);
    assert.deepEqual(tuner.getState(), {
      available: true,
      lastConversationId: 'conv-1',
      screenshotCaptured: true
    });

    assert.equal(lsRequests.length, 1);
    assert.ok(lsRequests[0].url.endsWith('/product.v1.ConversationService/CreateConversation'));
    assert.equal(lsRequests[0].headers['Connect-Protocol-Version'], '1');
    assert.equal(lsRequests[0].headers['x-antigravity-csrf-token'], 'csrf-demo');
    assert.equal(lsRequests[0].body.model, 'flash');
    assert.deepEqual(lsRequests[0].body.tags, ['agy-canvas-bg', 'ai-tune']);
    const promptText = lsRequests[0].body.prompt[0].text;
    assert.ok(promptText.includes(tuner.screenshotFile));
    assert.ok(promptText.includes(settingsStore.filePath));
    assert.match(promptText, /shared\.\w+/);
    assert.match(promptText, /Do NOT read `SKILL\.md`, `diagnostics\.json`/);
    assert.match(promptText, /statSync/);
    assert.match(promptText, /edit_file/);
    assert.match(promptText, /Follow-up tweaks/);

    // Fallback when CDP screenshot is unavailable
    captureResult = null;
    const resNoShot = await tuner.startTuneConversation({ theme: 'dark', language: 'en' });
    assert.equal(resNoShot.conversationId, 'conv-2');
    assert.equal(resNoShot.screenshotCaptured, false);
    assert.match(lsRequests[1].body.prompt[0].text, /unavailable/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
