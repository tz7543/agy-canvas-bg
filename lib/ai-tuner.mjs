import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCodedError, ERROR_CODES } from './errors.mjs';
import { pluginDataDir } from './paths.mjs';
import { DEFAULT_SETTINGS, SAFE_VISIBILITY_CAP, UNLOCKED_VISIBILITY_CAP } from './settings.mjs';

export const AI_SNAPSHOT_DIR_NAME = 'ai-snapshots';

function writeAtomicBuffer(filePath, buffer) {
  const tmp = `${filePath}.tmp`;
  try {
    writeFileSync(tmp, buffer, { mode: 0o600 });
    renameSync(tmp, filePath);
  } catch (err) {
    try { rmSync(tmp, { force: true }); } catch {}
    throw err;
  }
}

/**
 * Build the preset prompt that brings a live canvas screenshot and active wallpaper context into a new conversation.
 */
export function buildAiTunePrompt({
  targetTheme = 'dark',
  settings = DEFAULT_SETTINGS,
  settingsPath = '',
  slot = 'shared',
  slotImagePath = '',
  screenshotPath = '',
  language = 'en'
} = {}) {
  const safeTheme = targetTheme === 'light' ? 'light' : 'dark';
  const maxCover = settings?.unlockUnsafeRange ? UNLOCKED_VISIBILITY_CAP : SAFE_VISIBILITY_CAP.cover;
  const maxWatermark = settings?.unlockUnsafeRange ? UNLOCKED_VISIBILITY_CAP : SAFE_VISIBILITY_CAP.watermark;

  const snapshot = {
    mode: settings?.mode || DEFAULT_SETTINGS.mode,
    [safeTheme]: settings?.[safeTheme] || DEFAULT_SETTINGS[safeTheme],
    surfaceMaterial: settings?.surfaceMaterial || DEFAULT_SETTINGS.surfaceMaterial
  };

  return [
    'Tune my **Canvas Wallpaper (`agy-canvas-bg`)** visual settings quickly and directly.',
    '',
    '## Fast-Path Rules (Important — Save Steps)',
    '- **Do NOT read `SKILL.md`, `diagnostics.json`, or any source files under `plugins/agy-canvas-bg/`**. Everything you need is already below.',
    '- **Do NOT run shell commands (`ls`, `rg`, `curl`, `node`)** to verify sync behavior or edit JSON. The running sidecar watches `settings.json` via `statSync` and syncs changes live to Antigravity within ~4 seconds.',
    '- **Turn 1**: Call `read_file` ONLY on the screenshot (if available; read the raw wallpaper only if uncropped framing is unclear or no screenshot exists). Then update ONLY the changed lines in `settings.json` using `edit_file` (use `read_file` on `settings.json` only if an `edit_file` target does not match).',
    '- **Follow-up tweaks** (e.g. darker/brighter, move character, adjust blur): Do NOT re-read images or any other files — immediately call `edit_file` on `settings.json` for ONLY the changed fields.',
    '',
    '## Context Files',
    screenshotPath
      ? `- Live canvas screenshot (\`read_file\`): \`${screenshotPath}\``
      : `- Live canvas screenshot: unavailable — read raw wallpaper (\`read_file\`): \`${slotImagePath || '<slot-image>'}\``,
    ...(screenshotPath
      ? [`- Raw wallpaper (optional fallback, slot \`${slot}\`, pairing \`${settings?.imagePairing || 'shared'}\`): \`${slotImagePath || '<slot-image>'}\``]
      : []),
    `- Target settings file (\`edit_file\`): \`${settingsPath || '<data-dir>/settings.json'}\``,
    '',
    `## Current Visual Snapshot (theme \`${safeTheme}\`, \`schemaVersion: 3\`, \`unlockUnsafeRange: ${Boolean(settings?.unlockUnsafeRange)}\`)`,
    '```json',
    JSON.stringify(snapshot, null, 2),
    '```',
    '',
    '## Allowed Bounds & Practical Tuning Notes',
    '- `mode`: `"cover"` | `"watermark"`',
    `- \`${safeTheme}\` profile: \`visibility\` (\`0..${maxCover}\` cover / \`0..${maxWatermark}\` watermark), \`blur\` (\`0..24\`), \`saturate\` (\`0..120\`), \`brightness\` (\`40..130\`), \`contrast\` (\`80..135\`), \`positionX\`/\`positionY\` (\`0..100\`), \`scale\` (\`100..200\`), \`flipX\` (\`true\`/\`false\`), \`centerVeil\` (\`0..60\`), \`readingBackdrop\` (\`0..85\`), \`blendMode\` (\`"normal"\` | \`"screen"\` | \`"multiply"\` | \`"soft-light"\`), \`watermarkCorner\` (\`"right-side"\` | \`"left-side"\` | \`"bottom-right"\` | \`"bottom-left"\` | \`"top-right"\` | \`"top-left"\`), \`watermarkSize\` (\`18..75\`), \`watermarkFeather\` (\`15..85\`)`,
    '- `surfaceMaterial`: `cardOpacity` (`75..100`), `cardBlur` (`0..24`), `readingStyle` (`"halo"` | `"card"` | `"none"`), `textShadow` (`"off"` | `"subtle"` | `"crisp"`), `edgeVignette` (`0..60`)',
    '- Guardrails: on `light` + `multiply`, avoid `brightness > 100` or heavy `centerVeil` (washes out art); adjust `visibility`, `readingBackdrop`, and `positionX`/`positionY` first. On `dark`, glowing/dark art works well with `"screen"`, bright art works better with `"normal"` and lower `brightness`.',
    '- Never alter `schemaVersion`, `unlockUnsafeRange`, `enabled`, `customPresets`, `workspaceBindings`, or `customCss`.',
    '',
    `Reply concisely in \`${language}\` listing only the modified fields (before -> after).`
  ].join('\n');
}

/**
 * Capture a live CDP canvas screenshot and start a new Antigravity conversation prefilled with the preset prompt.
 */
export function createAiTuner({
  dataDir = pluginDataDir(),
  settingsStore,
  imageStore,
  cdpHost,
  env = process.env,
  fetchImpl = globalThis.fetch
} = {}) {
  const snapshotsDir = join(dataDir, AI_SNAPSHOT_DIR_NAME);
  const screenshotFile = join(snapshotsDir, 'canvas-latest.png');
  const isAvailable = () => Boolean(env?.ANTIGRAVITY_LS_ADDRESS && env?.ANTIGRAVITY_CSRF_TOKEN);

  let lastConversationId = '';
  let lastScreenshotCaptured = false;

  const getState = () => ({
    available: isAvailable(),
    lastConversationId,
    screenshotCaptured: lastScreenshotCaptured
  });

  function resolveContext(theme = 'auto') {
    const settings = settingsStore.get();
    const targetTheme = (theme === 'dark' || theme === 'light')
      ? theme
      : (cdpHost?.getStatus?.()?.activeTheme === 'light' ? 'light' : 'dark');
    const slot = settings.imagePairing === 'separate' ? targetTheme : 'shared';
    const slotMeta = imageStore.listMeta()?.slots?.[slot] || null;
    const settingsPath = settingsStore.filePath || join(dataDir, 'settings.json');
    const slotImagePath = slotMeta?.file
      ? join(imageStore.imagesDir || join(dataDir, 'images'), slotMeta.file)
      : '';
    return { settings, targetTheme, slot, slotMeta, settingsPath, slotImagePath };
  }

  function getPromptPreview({ theme = 'auto', language = 'en' } = {}) {
    const { settings, targetTheme, slot, settingsPath, slotImagePath } = resolveContext(theme);
    return buildAiTunePrompt({
      targetTheme,
      settings,
      settingsPath,
      slot,
      slotImagePath: slotImagePath || '<no-image-set>',
      screenshotPath: screenshotFile,
      language
    });
  }

  async function startTuneConversation({ theme = 'auto', language = 'en' } = {}) {
    if (!isAvailable()) {
      throw Object.assign(
        createCodedError(ERROR_CODES.ERR_AI_UNAVAILABLE, '目前環境無法使用 Antigravity 內建 AI 服務'),
        { statusCode: 503 }
      );
    }

    const { settings, targetTheme, slot, slotMeta, settingsPath, slotImagePath } = resolveContext(theme);
    if (settings.backgroundSource !== 'image' || !slotMeta?.file) {
      throw Object.assign(
        createCodedError(ERROR_CODES.ERR_AI_NO_IMAGE, '請先在自訂圖片模式中設定背景圖片再執行 AI 調校'),
        { statusCode: 400 }
      );
    }

    let screenshotCaptured = false;
    try {
      const shot = await cdpHost?.captureCanvasScreenshot?.();
      if (shot?.buffer?.length) {
        mkdirSync(snapshotsDir, { recursive: true });
        writeAtomicBuffer(screenshotFile, shot.buffer);
        screenshotCaptured = true;
      }
    } catch {
      screenshotCaptured = false;
    }

    const prompt = buildAiTunePrompt({
      targetTheme,
      settings,
      settingsPath,
      slot,
      slotImagePath,
      screenshotPath: screenshotCaptured ? screenshotFile : '',
      language
    });

    try {
      const res = await fetchImpl(`http://${env.ANTIGRAVITY_LS_ADDRESS}/product.v1.ConversationService/CreateConversation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': env.ANTIGRAVITY_CSRF_TOKEN
        },
        body: JSON.stringify({
          title: `Canvas Wallpaper AI (${targetTheme})`,
          model: 'flash',
          tags: ['agy-canvas-bg', 'ai-tune'],
          prompt: [{ text: prompt }]
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw createCodedError(ERROR_CODES.ERR_AI_FAILED, errText || `CreateConversation 失敗 (${res.status})`);
      }
      const data = await res.json();
      const conversationId = data?.conversation?.id || data?.id || '';
      lastConversationId = conversationId;
      lastScreenshotCaptured = screenshotCaptured;
      return { conversationId, screenshotCaptured, theme: targetTheme, slot };
    } catch (err) {
      if (err?.code === ERROR_CODES.ERR_AI_FAILED) {
        throw Object.assign(err, { statusCode: 502 });
      }
      throw Object.assign(
        createCodedError(ERROR_CODES.ERR_AI_FAILED, err?.message || '無法建立 AI 調校對話'),
        { statusCode: 502 }
      );
    }
  }

  return {
    snapshotsDir,
    screenshotFile,
    getState,
    getPromptPreview,
    startTuneConversation
  };
}
