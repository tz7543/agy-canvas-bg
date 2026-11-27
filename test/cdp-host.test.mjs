import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ERROR_CODES } from '../lib/errors.mjs';
import { createImageStore } from '../lib/images.mjs';
import { devToolsPortFile, isWsl, wslDevToolsPortCandidates } from '../lib/paths.mjs';
import { createSettingsStore } from '../lib/settings.mjs';
import { isHubTarget, startCdpHost } from '../lib/cdp-host.mjs';

const PNG_HEADER_1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x01]);
const PNG_HEADER_2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x02]);

function startMockCdpServer({ targetsProvider = null } = {}) {
  const sockets = new Set();
  const calls = [];
  const clientStates = new Map();

  const sendWsText = (socket, text) => {
    const payload = Buffer.from(text, 'utf8');
    const header = payload.length < 126
      ? Buffer.from([0x81, payload.length])
      : Buffer.from([0x81, 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
    socket.write(Buffer.concat([header, payload]));
  };

  const server = createServer((req, res) => {
    if (req.url === '/json/list') {
      const addr = server.address();
      const baseTargets = targetsProvider
        ? targetsProvider(addr.port)
        : [
            {
              id: 'hub-1',
              type: 'page',
              title: 'Antigravity',
              url: 'https://127.0.0.1:4433/c/demo',
              webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/hub-1`
            }
          ];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(baseTargets));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    const targetId = req.url.split('/').pop() || 'hub-1';
    if (!clientStates.has(targetId)) {
      clientStates.set(targetId, {
        routePath: '/c/demo',
        lastSettings: null,
        committedRevs: []
      });
    }
    const state = clientStates.get(targetId);

    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    sockets.add(socket);

    let buf = Buffer.alloc(0);
    socket.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < offset + maskLen + len) return;
        const mask = masked ? buf.subarray(offset, offset + 4) : null;
        const raw = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + len));
        buf = buf.subarray(offset + maskLen + len);
        if (opcode === 8) { socket.end(); return; }
        if (mask) for (let i = 0; i < raw.length; i++) raw[i] ^= mask[i % 4];
        const msg = JSON.parse(raw.toString('utf8'));
        calls.push({ targetId, ...msg });

        let result = {};
        if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          result = { identifier: `script-${targetId}` };
        } else if (msg.method === 'Page.captureScreenshot') {
          result = { data: PNG_HEADER_1.toString('base64') };
        } else if (msg.method === 'Runtime.evaluate') {
          const expr = msg.params?.expression || '';
          if (expr.includes('navigator.userAgent')) {
            result = { result: { value: true } };
          } else if (expr.includes('document.querySelector')) {
            if (expr.includes('getBoundingClientRect')) {
              result = { result: { value: { x: 240, y: 40, width: 1200, height: 800 } } };
            } else {
              result = { result: { value: true } };
            }
          } else if (expr.includes('beginImage(')) {
            const m = /revision":(\d+)/.exec(expr);
            if (m) state.pendingRev = Number(m[1]);
            result = { result: { value: true } };
          } else if (expr.includes('commitImage(')) {
            if (state.pendingRev !== undefined) state.committedRevs.push(state.pendingRev);
            result = { result: { value: true } };
          } else if (expr.includes('setSettings(')) {
            const m = /setSettings\(([\s\S]+)\)$/.exec(expr);
            if (m) {
              try { state.lastSettings = JSON.parse(m[1]); } catch {}
            }
            result = {
              result: {
                value: {
                  activeTheme: 'dark',
                  currentRoutePath: state.routePath,
                  hostCount: 1,
                  passthroughCount: 2,
                  hasActiveImage: true
                }
              }
            };
          } else if (expr.includes('getStatus()')) {
            result = {
              result: {
                value: {
                  activeTheme: 'dark',
                  currentRoutePath: state.routePath,
                  hostCount: 1,
                  passthroughCount: 2,
                  hasActiveImage: true,
                  diagnostics: {
                    activeTheme: 'dark',
                    hostCount: 1,
                    passthroughCount: 2
                  }
                }
              }
            };
          } else {
            result = { result: { value: true } };
          }
        }
        sendWsText(socket, JSON.stringify({ id: msg.id, result }));
      }
    });
    socket.on('close', () => sockets.delete(socket));
  });

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        calls,
        clientStates,
        close: async () => {
          for (const s of sockets) s.destroy();
          await new Promise(done => server.close(() => done()));
        }
      });
    });
  });
}

test('isHubTarget filters Antigravity loopback pages accurately', () => {
  assert.equal(isHubTarget({ type: 'page', title: 'Antigravity', url: 'https://127.0.0.1:4433/c/123' }), true);
  assert.equal(isHubTarget({ type: 'page', title: 'Google', url: 'https://google.com/' }), false);
  assert.equal(isHubTarget({ type: 'iframe', title: 'Antigravity', url: 'https://127.0.0.1:4433/' }), false);
});

test('paths WSL2 helpers detect WSL and resolve Windows-host DevToolsActivePort fallback', () => {
  assert.equal(isWsl({ platform: 'darwin', env: { WSL_DISTRO_NAME: 'Ubuntu' } }), false);
  assert.equal(isWsl({ platform: 'linux', env: { WSL_DISTRO_NAME: 'Ubuntu' } }), true);
  assert.equal(isWsl({ platform: 'linux', env: {}, readFile: () => 'Linux version 5.15.0-microsoft-standard-WSL2' }), true);
  assert.equal(isWsl({ platform: 'linux', env: {}, readFile: () => 'Linux version 6.8.0-generic' }), false);

  const candidates = wslDevToolsPortCandidates({
    env: { USERPROFILE: 'C:\\Users\\Alice' },
    exists: p => p === '/mnt/c/Users',
    readdir: () => ['Public', 'Default', 'Default User', 'All Users', 'Bob', 'Alice']
  });
  assert.deepEqual(candidates, [
    '/mnt/c/Users/Alice/AppData/Roaming/Antigravity/DevToolsActivePort',
    '/mnt/c/Users/Bob/AppData/Roaming/Antigravity/DevToolsActivePort'
  ]);

  const winPort = '/mnt/c/Users/Bob/AppData/Roaming/Antigravity/DevToolsActivePort';
  const resolvedWsl = devToolsPortFile({
    platform: 'linux',
    home: '/home/bob',
    env: { WSL_DISTRO_NAME: 'Ubuntu' },
    exists: p => p === '/mnt/c/Users' || p === winPort,
    readdir: () => ['Public', 'Bob']
  });
  assert.equal(resolvedWsl, winPort);

  const linuxPort = '/home/bob/.config/Antigravity/DevToolsActivePort';
  const resolvedLinuxFirst = devToolsPortFile({
    platform: 'linux',
    home: '/home/bob',
    env: { WSL_DISTRO_NAME: 'Ubuntu' },
    exists: p => p === linuxPort || p === '/mnt/c/Users' || p === winPort,
    readdir: () => ['Bob']
  });
  assert.equal(resolvedLinuxFirst, linuxPort);
});

test('startCdpHost passively attaches, deduplicates image pushes, reports lastErrorCode, and disposes cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-cdp-'));
  const mockCdp = await startMockCdpServer();
  const portFile = join(dir, 'DevToolsActivePort');

  try {
    const settingsStore = createSettingsStore(dir);
    const imageStore = createImageStore(dir);
    imageStore.saveSlot('shared', { buffer: PNG_HEADER_1, filename: 'bg.png' });

    const diagnosticsPath = join(dir, 'diagnostics.json');
    const host = startCdpHost({ settingsStore, imageStore, portFile, diagnosticsPath, pollIntervalMs: 60000 });
    await host.ready;
    assert.equal(host.getStatus().connected, false);
    assert.equal(host.getStatus().lastErrorCode, ERROR_CODES.ERR_CDP_NO_PORT);
    assert.match(host.getStatus().lastError, /DevToolsActivePort/);

    writeFileSync(portFile, `${mockCdp.port}\n/devtools/browser/test\n`);
    await host.pollNow();

    const st = host.getStatus();
    assert.equal(st.connected, true);
    assert.equal(st.lastErrorCode, '');
    assert.equal(st.windowCount, 1);
    assert.equal(st.windows.length, 1);
    assert.equal(st.windows[0].id, 'hub-1');
    assert.equal(st.hostCount, 1);
    assert.equal(st.passthroughCount, 2);
    assert.equal(existsSync(diagnosticsPath), true);
    const savedDiag = JSON.parse(readFileSync(diagnosticsPath, 'utf8'));
    assert.equal(savedDiag.connected, true);
    assert.equal(savedDiag.diagnostics.passthroughCount, 2);

    const commitCountBefore = mockCdp.calls.filter(c => c.params?.expression?.startsWith('globalThis.__agyCanvasBg?.commitImage(')).length;
    assert.equal(commitCountBefore, 1);

    const setSettingsBeforeIdle = mockCdp.calls.filter(c => c.params?.expression?.includes('setSettings(')).length;
    const diagStatBeforeIdle = statSync(diagnosticsPath);
    // Idle poll with unchanged settings & status must produce 0 redundant setSettings() calls & 0 diagnostics.json rewrites
    await host.pollNow();
    const setSettingsAfterIdle = mockCdp.calls.filter(c => c.params?.expression?.includes('setSettings(')).length;
    const diagStatAfterIdle = statSync(diagnosticsPath);
    assert.equal(setSettingsAfterIdle, setSettingsBeforeIdle);
    assert.equal(diagStatAfterIdle.ino, diagStatBeforeIdle.ino);
    assert.equal(diagStatAfterIdle.mtimeMs, diagStatBeforeIdle.mtimeMs);

    settingsStore.set({ dark: { visibility: 20 } });
    await host.syncSettings();
    const setSettingsAfterChange = mockCdp.calls.filter(c => c.params?.expression?.includes('setSettings(')).length;
    assert.equal(setSettingsAfterChange, setSettingsBeforeIdle + 1);
    const commitCountAfter = mockCdp.calls.filter(c => c.params?.expression?.startsWith('globalThis.__agyCanvasBg?.commitImage(')).length;
    assert.equal(commitCountAfter, 1);

    await host.stop();
    const disposedCall = mockCdp.calls.find(c => c.params?.expression?.includes('dispose'));
    assert.ok(disposedCall);
  } finally {
    await mockCdp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startCdpHost tracks multi-window status, applies workspace bindings, and runs rotation engine', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-cdp-multi-'));
  const mockCdp = await startMockCdpServer({
    targetsProvider: port => [
      {
        id: 'hub-1',
        type: 'page',
        title: 'Project A - Antigravity',
        url: 'https://127.0.0.1:4433/c/conv-1',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/hub-1`
      },
      {
        id: 'hub-2',
        type: 'page',
        title: 'Project B - Antigravity',
        url: 'https://127.0.0.1:4433/c/conv-2',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/hub-2`
      }
    ]
  });
  const portFile = join(dir, 'DevToolsActivePort');

  try {
    const settingsStore = createSettingsStore(dir);
    const imageStore = createImageStore(dir);
    const item1 = imageStore.addToLibrary({ buffer: PNG_HEADER_1, filename: 'one.png' });
    const item2 = imageStore.addToLibrary({ buffer: PNG_HEADER_2, filename: 'two.png' });
    imageStore.applyLibraryItemToSlot(item1.id, 'shared');

    writeFileSync(portFile, `${mockCdp.port}\n/devtools/browser/test\n`);
    const host = startCdpHost({ settingsStore, imageStore, portFile, pollIntervalMs: 60000 });
    await host.ready;

    // Multi-window aggregation
    let st = host.getStatus();
    assert.equal(st.windowCount, 2);
    assert.equal(st.windows.length, 2);
    assert.equal(st.hostCount, 2);
    assert.equal(st.passthroughCount, 4);

    // Workspace binding with libraryIds override & disable mode
    const wsA = 'file:///workspace/alpha';
    const wsDisabled = 'file:///workspace/muted';
    settingsStore.setWorkspaceBinding(wsA, {
      label: 'Alpha',
      mode: 'current',
      libraryIds: { shared: item2.id },
      patch: { mode: 'watermark' }
    });
    settingsStore.setWorkspaceBinding(wsDisabled, {
      label: 'Muted',
      mode: 'disable'
    });

    const commitsBeforeWs = mockCdp.clientStates.get('hub-1').committedRevs.length;
    st = await host.setActiveWorkspaceUris([wsA]);
    assert.equal(st.matchedWorkspaceKey, wsA);
    assert.equal(mockCdp.clientStates.get('hub-1').lastSettings.mode, 'watermark');
    assert.ok(mockCdp.clientStates.get('hub-1').committedRevs.length > commitsBeforeWs);

    st = await host.setActiveWorkspaceUris([wsDisabled]);
    assert.equal(st.matchedWorkspaceKey, wsDisabled);
    assert.equal(mockCdp.clientStates.get('hub-1').lastSettings.enabled, false);

    st = await host.setActiveWorkspaceUris([]);
    assert.equal(st.matchedWorkspaceKey, null);
    assert.equal(mockCdp.clientStates.get('hub-1').lastSettings.enabled, true);

    // Rotation: manual shuffleNow
    const shuffleRes = await host.shuffleNow();
    assert.equal(shuffleRes.rotated, true);
    assert.equal(shuffleRes.item.id, item2.id);
    assert.equal(imageStore.listMeta().slots.shared.libraryId, item2.id);

    // Rotation: conversation route change
    settingsStore.set({ rotation: { mode: 'conversation' } });
    mockCdp.clientStates.get('hub-1').routePath = '/c/conv-1';
    await host.pollNow(); // sets baseline conv-1
    mockCdp.clientStates.get('hub-1').routePath = '/c/conv-2';
    await host.pollNow(); // triggers rotation to item1
    assert.equal(imageStore.listMeta().slots.shared.libraryId, item1.id);

    // Rotation: interval elapsed
    settingsStore.set({
      rotation: {
        mode: 'interval',
        intervalMinutes: 10,
        lastRotatedAt: new Date(Date.now() - 15 * 60 * 1000).toISOString()
      }
    });
    await host.pollNow();
    assert.equal(imageStore.listMeta().slots.shared.libraryId, item2.id);

    // Rotation: daily elapsed
    settingsStore.set({
      rotation: {
        mode: 'daily',
        lastRotatedAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString()
      }
    });
    await host.pollNow();
    assert.equal(imageStore.listMeta().slots.shared.libraryId, item1.id);

    await host.stop();
  } finally {
    await mockCdp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('startCdpHost prioritizes active theme slot in separate pairing and uses fast startup polling', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bg-cdp-fast-'));
  const lightCalls = [];
  const mockCdp = await startMockCdpServer({
    targetsProvider: port => [
      {
        id: 'hub-light',
        type: 'page',
        title: 'Antigravity',
        url: 'https://127.0.0.1:4433/c/light-conv',
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/hub-light`
      }
    ]
  });
  const portFile = join(dir, 'DevToolsActivePort');

  try {
    const settingsStore = createSettingsStore(dir);
    settingsStore.set({ imagePairing: 'separate', backgroundSource: 'image' });
    const imageStore = createImageStore(dir);
    imageStore.saveSlot('dark', { buffer: PNG_HEADER_1, filename: 'dark.png' });
    imageStore.saveSlot('light', { buffer: PNG_HEADER_2, filename: 'light.png' });

    // Intercept light theme detection via custom WebSocket wrapper checking setSettings/commitImage order
    const { WebSocket: NativeWs } = globalThis;
    const hostStartedMs = Date.now();
    const delayWriteTimer = setTimeout(() => {
      writeFileSync(portFile, `${mockCdp.port}\n/devtools/browser/test\n`);
    }, 120);

    const host = startCdpHost({
      settingsStore,
      imageStore,
      portFile,
      pollIntervalMs: 4000,
      connect: async wsUrl => {
        const client = await import('../lib/cdp-host.mjs').then(m => m.connectCdp(wsUrl, NativeWs));
        const rawSend = client.send.bind(client);
        client.send = async (method, params = {}) => {
          if (method === 'Runtime.evaluate') {
            const expr = params.expression || '';
            if (expr.includes('getStatus?.()?.activeTheme')) {
              lightCalls.push('detectTheme:light');
              return { result: { value: 'light' } };
            }
            if (expr.startsWith('globalThis.__agyCanvasBg?.beginImage("light"')) lightCalls.push('begin:light');
            if (expr.startsWith('globalThis.__agyCanvasBg?.commitImage("light"')) lightCalls.push('commit:light');
            if (expr.startsWith('globalThis.__agyCanvasBg?.setSettings(')) lightCalls.push('setSettings');
            if (expr.startsWith('globalThis.__agyCanvasBg?.beginImage("dark"')) lightCalls.push('begin:dark');
            if (expr.startsWith('globalThis.__agyCanvasBg?.commitImage("dark"')) lightCalls.push('commit:dark');
          }
          return rawSend(method, params);
        };
        return client;
      }
    });

    await host.ready;
    assert.equal(host.getStatus().connected, false);

    // Wait up to 1500ms for the fast startup ramp (300ms/500ms) and initial active-first slot push to finish
    while ((!host.getStatus().connected || !lightCalls.includes('commit:dark')) && Date.now() - hostStartedMs < 1500) {
      await new Promise(r => setTimeout(r, 40));
    }
    clearTimeout(delayWriteTimer);
    assert.equal(host.getStatus().connected, true, 'Fast startup poll should attach within 1.5s despite 4000ms steady interval');

    // Light slot & setSettings must complete BEFORE pushing standby dark slot
    const idxCommitLight = lightCalls.indexOf('commit:light');
    const idxSetSettings = lightCalls.indexOf('setSettings');
    const idxBeginDark = lightCalls.indexOf('begin:dark');
    assert.ok(idxCommitLight !== -1 && idxSetSettings !== -1 && idxBeginDark !== -1, `Expected all stages, got: ${lightCalls.join(',')}`);
    assert.ok(idxCommitLight < idxSetSettings && idxSetSettings < idxBeginDark, `Expected commit:light -> setSettings -> begin:dark, got: ${lightCalls.join(',')}`);

    const shot = await host.captureCanvasScreenshot();
    assert.ok(shot);
    assert.equal(shot.mime, 'image/png');
    assert.equal(shot.clipped, true);
    assert.equal(shot.width, 1200);
    assert.equal(shot.height, 800);
    assert.deepEqual(shot.buffer, PNG_HEADER_1);

    await host.stop();
  } finally {
    await mockCdp.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
