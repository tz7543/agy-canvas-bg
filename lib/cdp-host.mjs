import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCodedError, ERROR_CODES } from './errors.mjs';
import { devToolsPortFile } from './paths.mjs';

const RENDERER_SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), 'renderer-bg.js');
const HUB_TITLE_RE = /(?:(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?|(?:\s|^)(?:\((?:SSH|WSL):\s*[^)]+\)|\[(?:SSH|WSL):\s*[^\]]+\]))$/;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|powertools|customizations|automations)(?:\/|$)/;
const CONVERSATION_ROUTE_RE = /^\/c\/([^/]+)/;
const CHUNK_CHAR_SIZE = 512 * 1024;
const DAILY_ROTATION_MS = 24 * 60 * 60 * 1000;

/**
 * Determine whether a CDP target is a local Antigravity Desktop loopback page.
 */
export function isHubTarget(target) {
  try {
    const url = new URL(target.url);
    if (target.type !== 'page' || url.protocol !== 'https:') return false;
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return false;
    return HUB_TITLE_RE.test(target.title || '') || HUB_PATH_RE.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Connect to a CDP WebSocket target and provide request/response JSON-RPC messaging.
 */
export function connectCdp(wsUrl, WebSocketImpl = globalThis.WebSocket) {
  if (typeof WebSocketImpl !== 'function') {
    return Promise.reject(createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, '目前 Node 環境不支援 WebSocket'));
  }
  return new Promise((resolve, reject) => {
    const socket = new WebSocketImpl(wsUrl);
    const pending = new Map();
    let seq = 0;
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { socket.close(); } catch {}
      reject(createCodedError(ERROR_CODES.ERR_CDP_TIMEOUT, 'CDP 連線逾時'));
    }, 4000);

    const rejectAll = reason => {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, reason));
      }
      pending.clear();
    };

    socket.addEventListener('error', () => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        reject(createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, '無法連線至本機除錯介面'));
      }
    });

    socket.addEventListener('close', () => {
      clearTimeout(timeout);
      rejectAll('CDP 連線已中斷');
      if (!settled) {
        settled = true;
        reject(createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, 'CDP 連線已中斷'));
      }
    });

    socket.addEventListener('message', event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      const item = pending.get(msg.id);
      if (!item) return;
      clearTimeout(item.timer);
      pending.delete(msg.id);
      if (msg.error) {
        item.reject(createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, msg.error.message || 'CDP 命令失敗'));
      } else {
        item.resolve(msg.result);
      }
    });

    socket.addEventListener('open', () => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;
      resolve({
        socket,
        send(method, params = {}) {
          if (socket.readyState !== 1) {
            return Promise.reject(createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, 'CDP 連線尚未就緒'));
          }
          return new Promise((res, rej) => {
            const id = ++seq;
            const timer = setTimeout(() => {
              pending.delete(id);
              rej(createCodedError(ERROR_CODES.ERR_CDP_TIMEOUT, `${method} 執行逾時`, { method }));
            }, 10000);
            pending.set(id, { resolve: res, reject: rej, timer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        }
      });
    });
  });
}

function splitChunks(str, size = CHUNK_CHAR_SIZE) {
  const out = [];
  for (let i = 0; i < str.length; i += size) out.push(str.slice(i, i + size));
  return out;
}

function emptyRendererSummary() {
  return {
    activeTheme: 'dark',
    currentRoutePath: '',
    hostCount: 0,
    passthroughCount: 0,
    hasActiveImage: false,
    diagnostics: null
  };
}

function resolveLibraryOverrideId(matchedBinding, slot, neededSlots) {
  const libIds = matchedBinding?.libraryIds;
  if (!libIds) return '';
  if (Array.isArray(libIds)) {
    if (libIds.length === 0) return '';
    if (slot === 'shared') return String(libIds[0] || '');
    if (slot === 'dark') return String(libIds[0] || '');
    if (slot === 'light') return String(libIds[1] || libIds[0] || '');
    return '';
  }
  if (typeof libIds === 'object') {
    if (typeof libIds[slot] === 'string' && libIds[slot]) return libIds[slot];
    if (neededSlots.includes(slot) && typeof libIds.shared === 'string' && libIds.shared) {
      return libIds.shared;
    }
  }
  return '';
}

/**
 * Passively attach to Antigravity's DevToolsActivePort without ever relaunching the app.
 */
export function startCdpHost({
  settingsStore,
  imageStore,
  portFile = null,
  diagnosticsPath = null,
  pollIntervalMs = 4000,
  connect = connectCdp,
  fetchImpl = globalThis.fetch
} = {}) {
  const rendererScript = readFileSync(RENDERER_SCRIPT_PATH, 'utf8');
  const clients = new Map();
  const hostStartedAt = Date.now();
  let stopped = false;
  let polling = false;
  let lastError = '';
  let lastErrorCode = '';
  let debugPort = null;
  let activeWorkspaceUris = [];
  let matchedWorkspaceKey = null;
  let lastConversationId = '';
  let syntheticRevision = 100000;
  let rendererSummary = emptyRendererSummary();
  let lastDiagPayloadJson = '';
  let lastDiagWriteAt = 0;
  let idleBackoffStep = 0;
  let hasEverConnected = false;
  let startupPollStep = 0;
  let timer = 0;
  const DIAG_HEARTBEAT_MS = 60000;
  const MAX_IDLE_BACKOFF_MS = 15000;
  const STARTUP_FAST_WINDOW_MS = 15000;
  const STARTUP_POLL_DELAYS_MS = [300, 500, 800, 1000];

  function resolvePortFilePath() {
    if (typeof portFile === 'function') return portFile();
    if (typeof portFile === 'string' && portFile) return portFile;
    return devToolsPortFile();
  }

  function resolveEffective() {
    if (typeof settingsStore.resolveEffectiveSettings === 'function') {
      const resolved = settingsStore.resolveEffectiveSettings(activeWorkspaceUris);
      matchedWorkspaceKey = resolved?.matchedKey || null;
      return {
        effectiveSettings: resolved?.effectiveSettings || settingsStore.get(),
        matchedKey: matchedWorkspaceKey,
        matchedBinding: resolved?.matchedBinding || null
      };
    }
    matchedWorkspaceKey = null;
    return {
      effectiveSettings: settingsStore.get(),
      matchedKey: null,
      matchedBinding: null
    };
  }

  function rebuildSummaryFromClients() {
    if (clients.size === 0) {
      rendererSummary = emptyRendererSummary();
      return;
    }
    let hostCount = 0;
    let passthroughCount = 0;
    let hasActiveImage = false;
    let primary = null;
    for (const client of clients.values()) {
      const st = client.lastStatus;
      if (!st) continue;
      if (!primary) primary = st;
      hostCount += Number(st.hostCount) || 0;
      passthroughCount += Number(st.passthroughCount) || 0;
      if (st.hasActiveImage) hasActiveImage = true;
    }
    rendererSummary = {
      activeTheme: primary?.activeTheme || 'dark',
      currentRoutePath: primary?.currentRoutePath || '',
      hostCount,
      passthroughCount,
      hasActiveImage,
      diagnostics: primary?.diagnostics || null
    };
  }

  function writeDiagnosticsSnapshot(force = false) {
    if (!diagnosticsPath) return;
    const tmp = `${diagnosticsPath}.tmp`;
    try {
      const status = getStatus();
      const bodyJson = JSON.stringify(status);
      const now = Date.now();
      if (!force && bodyJson === lastDiagPayloadJson && (now - lastDiagWriteAt) < DIAG_HEARTBEAT_MS) {
        return;
      }
      mkdirSync(dirname(diagnosticsPath), { recursive: true });
      const payload = {
        updatedAt: new Date(now).toISOString(),
        ...status
      };
      writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      renameSync(tmp, diagnosticsPath);
      lastDiagPayloadJson = bodyJson;
      lastDiagWriteAt = now;
    } catch {
      try { rmSync(tmp, { force: true }); } catch {}
    }
  }

  async function evalOnClient(client, expression) {
    const res = await client.send('Runtime.evaluate', { expression, returnByValue: true });
    if (res?.exceptionDetails) {
      throw createCodedError(
        ERROR_CODES.ERR_CDP_CONNECT_FAILED,
        res.exceptionDetails.exception?.description || res.exceptionDetails.text || '渲染腳本執行失敗'
      );
    }
    return res?.result?.value;
  }

  async function pushImagePayload(client, slot, loaded, revision) {
    const base64 = loaded.buffer.toString('base64');
    await evalOnClient(
      client,
      `globalThis.__agyCanvasBg?.beginImage(${JSON.stringify(slot)}, ${JSON.stringify({
        revision,
        mime: loaded.meta.mime
      })})`
    );
    for (const chunk of splitChunks(base64)) {
      await evalOnClient(
        client,
        `globalThis.__agyCanvasBg?.appendImageChunk(${JSON.stringify(slot)}, ${JSON.stringify(chunk)})`
      );
    }
    await evalOnClient(client, `globalThis.__agyCanvasBg?.commitImage(${JSON.stringify(slot)})`);
  }

  async function pushImagesToClient(client, effectiveSettings, matchedBinding, { preferredSlot = '', onlySlot = '' } = {}) {
    const metaInfo = imageStore.listMeta();
    const baseNeeded = effectiveSettings.imagePairing === 'separate' ? ['dark', 'light'] : ['shared'];
    const neededSlots = preferredSlot && baseNeeded.includes(preferredSlot)
      ? [preferredSlot, ...baseNeeded.filter(s => s !== preferredSlot)]
      : baseNeeded;
    const allSlots = onlySlot ? [onlySlot] : ['shared', 'dark', 'light'];
    let changed = false;

    for (const slot of allSlots) {
      if (!neededSlots.includes(slot)) {
        const pushedKey = client.pushedRevisions.get(slot) || 0;
        if (pushedKey !== 0) {
          await evalOnClient(client, `globalThis.__agyCanvasBg?.clearImage(${JSON.stringify(slot)})`);
          client.pushedRevisions.set(slot, 0);
          changed = true;
        }
        continue;
      }

      const overrideLibId = resolveLibraryOverrideId(matchedBinding, slot, neededSlots);
      if (overrideLibId && typeof imageStore.readLibraryItem === 'function') {
        const wantKey = `lib:${overrideLibId}`;
        if (client.pushedRevisions.get(slot) === wantKey) continue;
        const loadedLib = imageStore.readLibraryItem(overrideLibId);
        if (loadedLib) {
          await pushImagePayload(client, slot, loadedLib, ++syntheticRevision);
          client.pushedRevisions.set(slot, wantKey);
          changed = true;
          continue;
        }
      }

      const slotMeta = metaInfo.slots[slot];
      const wantRevision = slotMeta ? slotMeta.revision : 0;
      const pushedRev = client.pushedRevisions.get(slot) || 0;
      if (pushedRev === wantRevision) continue;

      if (wantRevision === 0) {
        await evalOnClient(client, `globalThis.__agyCanvasBg?.clearImage(${JSON.stringify(slot)})`);
        client.pushedRevisions.set(slot, 0);
        changed = true;
        continue;
      }

      const loaded = imageStore.readSlot(slot);
      if (!loaded) {
        await evalOnClient(client, `globalThis.__agyCanvasBg?.clearImage(${JSON.stringify(slot)})`);
        client.pushedRevisions.set(slot, 0);
        changed = true;
        continue;
      }

      await pushImagePayload(client, slot, loaded, loaded.meta.revision);
      client.pushedRevisions.set(slot, loaded.meta.revision);
      changed = true;
    }
    return changed;
  }

  async function syncClient(client, resolved = resolveEffective(), { prefetchedStatus = null, forceSettings = false, skipImages = false } = {}) {
    const imagesChanged = skipImages
      ? false
      : await pushImagesToClient(client, resolved.effectiveSettings, resolved.matchedBinding);
    const settingsJson = JSON.stringify(resolved.effectiveSettings);
    let fullStatus = prefetchedStatus;

    if (forceSettings || client.lastAppliedSettingsJson !== settingsJson) {
      const setRes = await evalOnClient(
        client,
        `globalThis.__agyCanvasBg?.setSettings(${settingsJson})`
      );
      client.lastAppliedSettingsJson = settingsJson;
      fullStatus = (setRes && typeof setRes === 'object' && setRes.diagnostics)
        ? setRes
        : (await evalOnClient(client, `globalThis.__agyCanvasBg?.getStatus()`) || setRes);
    } else if (imagesChanged || !fullStatus || typeof fullStatus !== 'object') {
      fullStatus = await evalOnClient(client, `globalThis.__agyCanvasBg?.getStatus()`);
    }

    if (fullStatus && typeof fullStatus === 'object') {
      client.lastStatus = fullStatus;
    }
    rebuildSummaryFromClients();
    writeDiagnosticsSnapshot();
  }

  async function attachTarget(target) {
    const client = await connect(target.webSocketDebuggerUrl);
    client.targetId = target.id;
    client.title = target.title || '';
    client.url = target.url || '';
    client.origin = new URL(target.url).origin;
    client.endpoint = target.webSocketDebuggerUrl;
    client.pushedRevisions = new Map();
    client.lastAppliedSettingsJson = '';
    client.lastStatus = null;
    client.scriptId = '';
    clients.set(target.id, client);
    client.socket.addEventListener?.('close', () => {
      if (clients.get(target.id) === client) {
        clients.delete(target.id);
        rebuildSummaryFromClients();
      }
    });

    const probe = await evalOnClient(
      client,
      `Boolean(/Antigravity\\//.test(navigator.userAgent||'') || globalThis.electronNative || globalThis.createFileRoute)`
    );
    if (!probe) {
      try { client.socket.close(); } catch {}
      clients.delete(target.id);
      return;
    }

    await evalOnClient(client, rendererScript);
    const resolved = resolveEffective();
    const effective = resolved.effectiveSettings;
    if (effective.enabled && effective.backgroundSource !== 'ambient' && effective.imagePairing === 'separate') {
      const detectedTheme = await evalOnClient(client, `globalThis.__agyCanvasBg?.getStatus?.()?.activeTheme || 'dark'`);
      const activeSlot = detectedTheme === 'light' ? 'light' : 'dark';
      await pushImagesToClient(client, effective, resolved.matchedBinding, { onlySlot: activeSlot });
      await syncClient(client, resolved, { forceSettings: true, skipImages: true });
      await pushImagesToClient(client, effective, resolved.matchedBinding, { preferredSlot: activeSlot });
    } else {
      await syncClient(client, resolved, { forceSettings: true });
    }
    await client.send('Page.enable');
    const installed = await client.send('Page.addScriptToEvaluateOnNewDocument', { source: rendererScript });
    client.scriptId = installed?.identifier || '';
  }

  async function syncSettings() {
    const resolved = resolveEffective();
    for (const client of clients.values()) {
      try { await syncClient(client, resolved); } catch {}
    }
    if (clients.size === 0) writeDiagnosticsSnapshot();
  }

  async function syncImages() {
    const resolved = resolveEffective();
    for (const client of clients.values()) {
      try { await syncClient(client, resolved); } catch {}
    }
    if (clients.size === 0) writeDiagnosticsSnapshot();
  }

  async function shuffleNow() {
    if (typeof imageStore.pickNextRotationItem !== 'function' || typeof imageStore.applyLibraryItemToSlot !== 'function') {
      return { rotated: false, reason: 'unsupported' };
    }
    const current = settingsStore.get();
    const neededSlots = current.imagePairing === 'separate' ? ['dark', 'light'] : ['shared'];
    const onlyFavorites = Boolean(current.rotation?.onlyFavorites);
    const metaInfo = imageStore.listMeta();
    const picked = [];
    let primarySlot = neededSlots[0];
    let primaryItem = null;

    for (const slot of neededSlots) {
      const currentHash = metaInfo.slots[slot]?.hash || '';
      const nextItem = imageStore.pickNextRotationItem({ currentHash, onlyFavorites });
      if (!nextItem) continue;
      imageStore.applyLibraryItemToSlot(nextItem.id, slot);
      picked.push({ slot, item: nextItem });
      if (!primaryItem) {
        primaryItem = nextItem;
        primarySlot = slot;
      }
    }

    if (picked.length === 0) {
      return { rotated: false, reason: 'no-candidate' };
    }

    const lastRotatedAt = new Date().toISOString();
    settingsStore.set({
      rotation: {
        lastRotatedAt
      }
    });
    await syncImages();
    return {
      rotated: true,
      slot: primarySlot,
      item: primaryItem,
      picked,
      lastRotatedAt
    };
  }

  function extractConversationId() {
    for (const client of clients.values()) {
      const routePath = client.lastStatus?.currentRoutePath || '';
      const m1 = CONVERSATION_ROUTE_RE.exec(routePath);
      if (m1) return m1[1];
      try {
        const pathname = new URL(client.url).pathname;
        const m2 = CONVERSATION_ROUTE_RE.exec(pathname);
        if (m2) return m2[1];
      } catch {}
    }
    return '';
  }

  async function maybeAutoRotate(effectiveSettings) {
    if (clients.size === 0) return;
    if (!effectiveSettings.enabled || effectiveSettings.backgroundSource === 'ambient') return;
    const mode = effectiveSettings.rotation?.mode || 'off';
    if (mode === 'off') return;
    const lib = typeof imageStore.listLibrary === 'function' ? imageStore.listLibrary() : [];
    if (lib.length < 2) return;

    if (mode === 'conversation') {
      const convId = extractConversationId();
      if (!convId) return;
      if (!lastConversationId) {
        lastConversationId = convId;
        return;
      }
      if (convId !== lastConversationId) {
        lastConversationId = convId;
        await shuffleNow();
      }
      return;
    }

    const lastMs = Date.parse(effectiveSettings.rotation?.lastRotatedAt || '') || 0;
    const baseline = lastMs > 0 ? lastMs : hostStartedAt;

    if (mode === 'interval') {
      const intervalMs = Math.max(5, Number(effectiveSettings.rotation?.intervalMinutes) || 30) * 60 * 1000;
      if (Date.now() - baseline >= intervalMs) {
        await shuffleNow();
      }
      return;
    }

    if (mode === 'daily') {
      const dayChanged = lastMs > 0 && new Date(lastMs).toDateString() !== new Date().toDateString();
      if (dayChanged || Date.now() - baseline >= DAILY_ROTATION_MS) {
        await shuffleNow();
      }
    }
  }

  async function pollNow() {
    if (stopped || polling) return;
    polling = true;
    try {
      const activePortFile = resolvePortFilePath();
      const rawPort = readFileSync(activePortFile, 'utf8').split(/\r?\n/)[0]?.trim();
      const port = Number(rawPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw createCodedError(ERROR_CODES.ERR_CDP_NO_PORT, '尚未偵測到有效的本機除錯埠');
      }
      debugPort = port;
      let res;
      try {
        res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
      } catch (err) {
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        throw createCodedError(
          isTimeout ? ERROR_CODES.ERR_CDP_TIMEOUT : ERROR_CODES.ERR_CDP_CONNECT_FAILED,
          err?.message || '無法連線至除錯介面'
        );
      }
      if (!res.ok) {
        throw createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, `除錯介面回應異常 (${res.status})`, { status: res.status });
      }
      const targets = await res.json();
      if (!Array.isArray(targets)) {
        throw createCodedError(ERROR_CODES.ERR_CDP_CONNECT_FAILED, '除錯目標列表格式異常');
      }

      const hubs = targets.filter(isHubTarget);
      const hubIds = new Set(hubs.map(t => t.id));
      for (const [id, client] of clients) {
        if (!hubIds.has(id)) {
          try { client.socket.close(); } catch {}
          clients.delete(id);
        }
      }

      const resolved = resolveEffective();
      lastError = '';
      lastErrorCode = '';
      let targetError = '';
      let targetErrorCode = '';
      for (const target of hubs) {
        let client = clients.get(target.id);
        try {
          const nextOrigin = new URL(target.url).origin;
          if (client && (client.origin !== nextOrigin || client.endpoint !== target.webSocketDebuggerUrl)) {
            try { client.socket.close(); } catch {}
            clients.delete(target.id);
            client = null;
          }
          if (!client) {
            await attachTarget(target);
          } else {
            client.title = target.title || client.title;
            client.url = target.url || client.url;
            const probeStatus = await evalOnClient(
              client,
              `(() => { const a = globalThis.__agyCanvasBg; return (a?.healthy && document.querySelector?.('[data-agy-canvas-bg-style]')) ? (a.getStatus() || true) : false; })()`
            );
            if (!probeStatus) {
              client.pushedRevisions.clear();
              client.lastAppliedSettingsJson = '';
              await evalOnClient(client, rendererScript);
              await syncClient(client, resolved, { forceSettings: true });
            } else {
              await syncClient(client, resolved, {
                prefetchedStatus: typeof probeStatus === 'object' ? probeStatus : null
              });
            }
          }
        } catch (err) {
          targetError = err?.message || String(err);
          targetErrorCode = err?.code || ERROR_CODES.ERR_CDP_CONNECT_FAILED;
          try { clients.get(target.id)?.socket.close(); } catch {}
          clients.delete(target.id);
        }
      }
      lastError = targetError;
      lastErrorCode = targetErrorCode;
      rebuildSummaryFromClients();
      await maybeAutoRotate(resolved.effectiveSettings);
      writeDiagnosticsSnapshot();
    } catch (err) {
      debugPort = null;
      if (err?.code === 'ENOENT') {
        lastErrorCode = ERROR_CODES.ERR_CDP_NO_PORT;
        lastError = '尚未偵測到 DevToolsActivePort（Antigravity 未開啟除錯埠）';
      } else {
        lastErrorCode = err?.code || (err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? ERROR_CODES.ERR_CDP_TIMEOUT
          : ERROR_CODES.ERR_CDP_CONNECT_FAILED);
        lastError = err?.message || String(err);
      }
      rebuildSummaryFromClients();
      writeDiagnosticsSnapshot();
    } finally {
      polling = false;
      scheduleNextPoll();
    }
  }

  function computeNextPollDelay() {
    if (pollIntervalMs < 1000) return pollIntervalMs;
    if (clients.size > 0) {
      hasEverConnected = true;
      idleBackoffStep = 0;
      startupPollStep = 0;
      return pollIntervalMs;
    }
    if (!hasEverConnected && pollIntervalMs <= 10000 && (Date.now() - hostStartedAt) < STARTUP_FAST_WINDOW_MS) {
      const idx = Math.min(startupPollStep, STARTUP_POLL_DELAYS_MS.length - 1);
      startupPollStep += 1;
      return STARTUP_POLL_DELAYS_MS[idx];
    }
    const shouldBackoff = lastErrorCode === ERROR_CODES.ERR_CDP_NO_PORT || !lastErrorCode;
    if (!shouldBackoff) {
      idleBackoffStep = 0;
      return pollIntervalMs;
    }
    const delay = Math.min(MAX_IDLE_BACKOFF_MS, Math.round(pollIntervalMs * Math.pow(1.5, idleBackoffStep)));
    idleBackoffStep = Math.min(idleBackoffStep + 1, 4);
    return delay;
  }

  function scheduleNextPoll() {
    if (stopped) return;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    timer = setTimeout(() => {
      timer = 0;
      void pollNow();
    }, computeNextPollDelay());
    timer.unref?.();
  }

  async function setActiveWorkspaceUris(uris = []) {
    activeWorkspaceUris = Array.isArray(uris)
      ? uris.map(u => String(u || '').trim()).filter(Boolean)
      : [];
    await syncSettings();
    return getStatus();
  }

  async function captureCanvasScreenshot({ maxWidth = 1440 } = {}) {
    let client = null;
    for (const c of clients.values()) {
      if (Number(c.lastStatus?.hostCount) > 0) {
        client = c;
        break;
      }
    }
    if (!client) {
      client = clients.values().next().value || null;
    }
    if (!client) return null;

    try {
      const rect = await evalOnClient(
        client,
        `(() => {
          const host = document.querySelector('[data-testid="conversation-view"]') || document.querySelector('[data-agy-canvas-bg-host]');
          if (!host) return null;
          const r = host.getBoundingClientRect();
          if (!r || !Number.isFinite(r.width) || !Number.isFinite(r.height) || r.width < 120 || r.height < 120) return null;
          return {
            x: Math.max(0, Math.floor(r.left)),
            y: Math.max(0, Math.floor(r.top)),
            width: Math.ceil(r.width),
            height: Math.ceil(r.height)
          };
        })()`
      ).catch(() => null);

      const safeMax = Number.isFinite(Number(maxWidth)) && Number(maxWidth) >= 320 ? Number(maxWidth) : 1440;
      const hasRect = Boolean(rect && Number.isFinite(rect.width) && Number.isFinite(rect.height) && rect.width >= 120 && rect.height >= 120);
      const baseParams = { format: 'png', fromSurface: true };
      let res = null;
      if (hasRect) {
        const scale = rect.width > safeMax ? Number((safeMax / rect.width).toFixed(3)) : 1;
        res = await client.send('Page.captureScreenshot', {
          ...baseParams,
          clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale }
        }).catch(() => null);
      }
      if (!res?.data) {
        res = await client.send('Page.captureScreenshot', baseParams).catch(() => null);
      }
      if (typeof res?.data !== 'string' || !res.data) return null;
      const buffer = Buffer.from(res.data, 'base64');
      if (!buffer.length) return null;
      return {
        buffer,
        mime: 'image/png',
        width: hasRect ? rect.width : 0,
        height: hasRect ? rect.height : 0,
        clipped: hasRect,
        activeTheme: client.lastStatus?.activeTheme || 'dark',
        targetTitle: client.title || ''
      };
    } catch {
      return null;
    }
  }

  function getStatus() {
    const windows = [];
    for (const client of clients.values()) {
      const st = client.lastStatus || {};
      windows.push({
        id: client.targetId,
        title: client.title || '',
        url: client.url || '',
        currentRoutePath: st.currentRoutePath || '',
        activeTheme: st.activeTheme || 'dark',
        hostCount: Number(st.hostCount) || 0,
        passthroughCount: Number(st.passthroughCount) || 0,
        hasActiveImage: Boolean(st.hasActiveImage)
      });
    }
    return {
      connected: clients.size > 0,
      windowCount: clients.size,
      windows,
      debugPort,
      lastError,
      lastErrorCode,
      activeWorkspaceUris: [...activeWorkspaceUris],
      matchedWorkspaceKey,
      ...rendererSummary
    };
  }

  async function stop() {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    for (const client of clients.values()) {
      try {
        if (client.scriptId) {
          await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId });
        }
        await evalOnClient(client, 'globalThis.__agyCanvasBg?.dispose?.()');
      } catch {}
      try { client.socket.close(); } catch {}
    }
    clients.clear();
    rebuildSummaryFromClients();
  }

  const initialPoll = pollNow();

  return {
    ready: initialPoll,
    pollNow,
    syncSettings,
    syncImages,
    setActiveWorkspaceUris,
    shuffleNow,
    captureCanvasScreenshot,
    getStatus,
    stop
  };
}
