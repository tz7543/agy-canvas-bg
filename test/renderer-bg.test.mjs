import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AMBIENT_PATTERNS, buildAmbientCss } from '../lib/ambient.mjs';

const RENDERER_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'renderer-bg.js');
const RENDERER_SCRIPT = readFileSync(RENDERER_PATH, 'utf8');

function createMockDom() {
  const docListeners = new Map();
  const winListeners = new Map();

  class MockElement {
    constructor(tagName, attrs = {}) {
      this.nodeType = 1;
      this.tagName = tagName.toUpperCase();
      this.attrs = new Map();
      this.children = [];
      this.parentElement = null;
      this.textContent = '';
      this.className = '';
      this.isContentEditable = false;
      this.isConnected = true;
      this._rect = { width: 0, height: 0, left: 0, top: 0, bottom: 0 };
      this._styleMap = new Map();
      this._priorityMap = new Map();
      this._canvasLastDataUrl = 'data:image/png;base64,ZmFrZS1zdGF0aWM=';
      this._drawCalls = 0;
      this.pseudoStyles = {
        '::before': null,
        '::after': null
      };
      this.computedStyle = {
        position: 'static',
        backgroundColor: 'transparent',
        backgroundImage: 'none',
        borderTopWidth: '0px',
        borderRightWidth: '0px',
        borderBottomWidth: '0px',
        borderLeftWidth: '0px',
        borderTopColor: 'transparent',
        outlineStyle: 'none',
        outlineWidth: '0px',
        boxShadow: 'none',
        pointerEvents: 'auto',
        colorScheme: 'light'
      };
      this.classList = {
        _set: new Set(),
        add: (...cls) => cls.forEach(c => this.classList._set.add(c)),
        remove: (...cls) => cls.forEach(c => this.classList._set.delete(c)),
        contains: c => this.classList._set.has(c)
      };
      this.style = {
        setProperty: (k, v, p = '') => { this._styleMap.set(k, String(v)); this._priorityMap.set(k, p); },
        removeProperty: k => { this._styleMap.delete(k); this._priorityMap.delete(k); },
        getPropertyValue: k => this._styleMap.get(k) || '',
        getPropertyPriority: k => this._priorityMap.get(k) || '',
        set color(v) { this._color = v; },
        get color() { return this._color || ''; }
      };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
    }
    getBoundingClientRect() { return this._rect; }
    getContext(kind) {
      if (this.tagName !== 'CANVAS' || kind !== '2d') return null;
      let fill = '#000000';
      const self = this;
      return {
        set fillStyle(val) {
          const s = String(val || '').trim();
          if (s.startsWith('#') || s.startsWith('oklch') || s.startsWith('color(') || s.startsWith('rgb')) {
            fill = s;
          }
        },
        get fillStyle() { return fill; },
        clearRect() {},
        fillRect() {},
        drawImage() { self._drawCalls += 1; },
        getImageData() {
          if (fill.includes('oklch(0.99')) return { data: new Uint8ClampedArray([250, 251, 252, 255]) };
          if (fill.includes('color(srgb 0.98')) return { data: new Uint8ClampedArray([250, 250, 250, 255]) };
          return { data: new Uint8ClampedArray([248, 250, 252, 255]) };
        }
      };
    }
    toDataURL(mime = 'image/png') {
      if (this.tagName !== 'CANVAS') return '';
      return mime === 'image/png' ? this._canvasLastDataUrl : '';
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'class') {
        this.className = String(v);
        this.classList._set = new Set(this.className.split(/\s+/).filter(Boolean));
      }
    }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    append(...nodes) {
      for (const n of nodes) {
        if (n.parentElement) n.parentElement.children = n.parentElement.children.filter(c => c !== n);
        n.parentElement = this;
        n.isConnected = true;
        this.children.push(n);
      }
    }
    prepend(...nodes) {
      for (const n of [...nodes].reverse()) {
        n.parentElement = this;
        n.isConnected = true;
        this.children.unshift(n);
      }
    }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter(c => c !== this);
        this.parentElement = null;
      }
      this.isConnected = false;
    }
    contains(target) {
      if (target === this) return true;
      return this.children.some(c => c.contains(target));
    }
    matches(selectorList) {
      return selectorList.split(',').map(s => s.trim()).some(sel => matchSingle(this, sel));
    }
    closest(selectorList) {
      let cur = this;
      while (cur) {
        if (cur.matches(selectorList)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selectorList) {
      const out = [];
      const walk = node => {
        for (const child of node.children) {
          if (child.matches(selectorList)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selectorList) {
      return this.querySelectorAll(selectorList)[0] || null;
    }
  }

  function matchSingle(el, sel) {
    if (!sel) return false;
    if (sel.startsWith(':scope > ')) return matchSingle(el, sel.slice(9));
    if (sel === 'div, main, section, footer, header, span') {
      return ['DIV', 'MAIN', 'SECTION', 'FOOTER', 'HEADER', 'SPAN'].includes(el.tagName);
    }
    if (/^[a-z]+$/i.test(sel)) return el.tagName === sel.toUpperCase();
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    const attrPrefix = /^\[([a-zA-Z0-9_-]+)\^="([^"]+)"\]$/.exec(sel);
    if (attrPrefix) return (el.getAttribute(attrPrefix[1]) || '').startsWith(attrPrefix[2]);
    const attrEq = /^\[([a-zA-Z0-9_-]+)="([^"]+)"\]$/.exec(sel);
    if (attrEq) return el.getAttribute(attrEq[1]) === attrEq[2];
    const attrHas = /^\[([a-zA-Z0-9_-]+)\]$/.exec(sel);
    if (attrHas) return el.hasAttribute(attrHas[1]);
    return false;
  }

  const documentElement = new MockElement('html');
  documentElement.classList.add('light');
  documentElement.computedStyle.backgroundColor = 'rgb(255, 255, 255)';
  const head = new MockElement('head');
  const body = new MockElement('body');
  body.computedStyle.backgroundColor = 'rgb(255, 255, 255)';
  documentElement.append(head, body);

  const document = {
    documentElement,
    head,
    body,
    hidden: false,
    createElement: tag => new MockElement(tag),
    querySelectorAll: sel => documentElement.querySelectorAll(sel),
    querySelector: sel => documentElement.querySelector(sel),
    elementsFromPoint: null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      for (const fn of [...(docListeners.get(evt.type) || [])]) fn(evt);
    }
  };

  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      for (const fn of [...(winListeners.get(evt.type) || [])]) fn(evt);
    }
  };

  return { document, windowObj, docListeners, winListeners, MockElement };
}

function runRendererInSandbox({ document, windowObj, pathname = '/c/test-conv', matchMedia = null, ImageImpl = null } = {}) {
  const revokedUrls = [];
  let urlSeq = 0;
  const sandbox = {
    document,
    window: windowObj,
    location: { pathname },
    getComputedStyle: (el, pseudo = null) => (pseudo ? (el.pseudoStyles?.[pseudo] || null) : el.computedStyle),
    Blob: class MockBlob { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } },
    URL: {
      createObjectURL: () => `blob:https://127.0.0.1/img-${++urlSeq}`,
      revokeObjectURL: u => revokedUrls.push(u)
    },
    atob: b64 => Buffer.from(b64, 'base64').toString('latin1'),
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: fn => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    ...(matchMedia ? { matchMedia } : {}),
    ...(ImageImpl ? { Image: ImageImpl } : {})
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(RENDERER_SCRIPT, sandbox);
  return { sandbox, api: sandbox.__agyCanvasBg, revokedUrls };
}

test('renderer-bg v1.0.0 strips composer dock fade bars, composer top band overlays (incl. pointer-events:none & upward shadows), while keeping input card solid', () => {
  const { document, windowObj, MockElement } = createMockDom();
  const canvas = new MockElement('div', { 'data-testid': 'conversation-view' });
  canvas._rect = { width: 1000, height: 800, left: 0, top: 0, bottom: 800 };
  canvas.computedStyle.backgroundColor = 'transparent';

  const oklchWrapper = new MockElement('div');
  oklchWrapper._rect = { width: 1000, height: 800, left: 0, top: 0, bottom: 800 };
  oklchWrapper.computedStyle.backgroundColor = 'oklch(0.99 0.002 250)';
  oklchWrapper.style.setProperty('background-color', 'rgb(252, 252, 253)', '');

  const largeShell = new MockElement('div');
  largeShell._rect = { width: 960, height: 720, left: 0, top: 0, bottom: 720 };
  largeShell.computedStyle.backgroundColor = 'color(srgb 0.98 0.98 0.99)';

  const footerFade = new MockElement('footer');
  footerFade._rect = { width: 920, height: 64, left: 0, top: 600, bottom: 664 };
  footerFade.pseudoStyles['::before'] = {
    content: '""',
    backgroundImage: 'linear-gradient(to top, rgb(255,255,255), transparent)',
    backgroundColor: 'transparent',
    borderTopWidth: '0px',
    borderRightWidth: '0px',
    borderBottomWidth: '0px',
    borderLeftWidth: '0px',
    boxShadow: 'none',
    pointerEvents: 'none'
  };

  const spanFade = new MockElement('span');
  spanFade._rect = { width: 700, height: 48, left: 100, top: 580, bottom: 628 };
  spanFade.textContent = '跳至最新';
  spanFade.computedStyle.backgroundImage = 'linear-gradient(to top, rgb(255,255,255), transparent)';

  // Pointer-events: none neutral solid strip overlapping [composer.top - 72, composer.top + 14]
  const peNoneWhiteStrip = new MockElement('div');
  peNoneWhiteStrip._rect = { width: 800, height: 32, left: 50, top: 632, bottom: 664 };
  peNoneWhiteStrip.computedStyle.pointerEvents = 'none';
  peNoneWhiteStrip.computedStyle.backgroundColor = 'rgb(255, 255, 255)';

  // Borderless empty upward shadow strip in the composer top band
  const upwardShadowStrip = new MockElement('div');
  upwardShadowStrip._rect = { width: 780, height: 24, left: 60, top: 648, bottom: 672 };
  upwardShadowStrip.computedStyle.pointerEvents = 'none';
  upwardShadowStrip.computedStyle.boxShadow = '0 -24px 28px rgb(255, 255, 255)';
  upwardShadowStrip.style.setProperty('box-shadow', '0 -24px 28px rgb(255, 255, 255)', '');

  const composerDock = new MockElement('div', { 'data-testid': 'agent-input-box' });
  composerDock._rect = { width: 900, height: 140, left: 50, top: 660, bottom: 800 };
  composerDock.computedStyle.backgroundColor = 'transparent';

  const dockTopFade = new MockElement('div');
  dockTopFade._rect = { width: 900, height: 36, left: 50, top: 656, bottom: 692 };
  dockTopFade.computedStyle.backgroundImage = 'linear-gradient(to top, rgb(255,255,255), transparent)';

  document.elementsFromPoint = () => [dockTopFade, composerDock, largeShell, canvas];

  const inputCard = new MockElement('div');
  inputCard._rect = { width: 680, height: 92, left: 110, top: 680, bottom: 772 };
  inputCard.computedStyle.backgroundColor = 'rgb(255, 255, 255)';
  inputCard.computedStyle.borderTopWidth = '1px';
  inputCard.computedStyle.borderTopColor = 'rgb(210, 214, 220)';

  const editor = new MockElement('div', { contenteditable: 'true' });
  editor.isContentEditable = true;
  editor.computedStyle.backgroundColor = 'rgb(255, 255, 255)';
  inputCard.append(editor);
  composerDock.append(dockTopFade, inputCard);

  const borderedCard = new MockElement('div');
  borderedCard._rect = { width: 320, height: 180 };
  borderedCard.computedStyle.backgroundColor = 'rgb(255, 255, 255)';
  borderedCard.computedStyle.borderTopWidth = '1px';
  borderedCard.computedStyle.borderTopColor = 'rgb(220, 224, 230)';

  const bubble = new MockElement('div', { 'data-testid': 'user-message-bubble' });
  bubble.computedStyle.backgroundColor = 'rgb(240, 244, 248)';

  const pre = new MockElement('pre');
  pre.computedStyle.backgroundColor = 'rgb(248, 250, 252)';
  const code = new MockElement('code');
  code.computedStyle.backgroundColor = 'rgb(248, 250, 252)';
  pre.append(code);

  const sidebar = new MockElement('aside', { 'data-testid': 'sidebar-navigation-items' });
  sidebar.computedStyle.backgroundColor = 'rgb(255, 255, 255)';

  const overviewPanelHost = new MockElement('div', { 'data-testid': 'overview-panel-host' });
  overviewPanelHost._rect = { width: 960, height: 720 };
  overviewPanelHost.computedStyle.backgroundColor = 'transparent';

  const overviewPanel = new MockElement('div', { 'data-testid': 'overview-panel' });
  overviewPanel._rect = { width: 320, height: 240 };
  overviewPanel.computedStyle.backgroundColor = 'rgb(255, 255, 255)';

  const roundedComposerCard = new MockElement('div');
  roundedComposerCard._rect = { width: 680, height: 92, left: 110, top: 680, bottom: 772 };
  roundedComposerCard.computedStyle.backgroundColor = 'rgb(255, 255, 255)';
  roundedComposerCard.computedStyle.borderRadius = '16px';
  const roundedEditor = new MockElement('div', { contenteditable: 'true' });
  roundedEditor.isContentEditable = true;
  roundedEditor.computedStyle.backgroundColor = 'rgb(255, 255, 255)';
  roundedComposerCard.append(roundedEditor);
  composerDock.append(roundedComposerCard);

  largeShell.append(borderedCard, bubble, pre, footerFade, spanFade, peNoneWhiteStrip, upwardShadowStrip, composerDock);
  overviewPanelHost.append(largeShell, overviewPanel);
  oklchWrapper.append(overviewPanelHost);
  canvas.append(oklchWrapper);
  document.body.append(sidebar, canvas);

  const { sandbox, api } = runRendererInSandbox({ document, windowObj });
  assert.ok(api);
  assert.equal(api.version, '1.0.0');
  const css = api.__buildStylesheet();
  assert.match(css, /data-agy-bg-hide-before="true"/);
  assert.match(css, /data-agy-bg-hide-after="true"/);
  assert.match(css, /box-shadow:\s*none\s*!important/);

  api.beginImage('shared', { revision: 1, mime: 'image/png' });
  api.appendImageChunk('shared', Buffer.from('fake-png-bytes').toString('base64'));
  api.commitImage('shared');

  assert.equal(oklchWrapper.getAttribute('data-agy-bg-passthrough'), 'true');
  assert.equal(largeShell.getAttribute('data-agy-bg-passthrough'), 'true');
  assert.equal(footerFade.getAttribute('data-agy-bg-hide-before'), 'true');
  assert.equal(spanFade.getAttribute('data-agy-bg-fade-strip'), 'true');
  assert.equal(dockTopFade.getAttribute('data-agy-bg-fade-strip'), 'true');
  assert.equal(dockTopFade.style.getPropertyValue('background-image'), 'none');
  assert.equal(peNoneWhiteStrip.getAttribute('data-agy-bg-fade-strip'), 'true');
  assert.equal(upwardShadowStrip.getAttribute('data-agy-bg-fade-strip'), 'true');
  assert.equal(upwardShadowStrip.style.getPropertyValue('box-shadow'), 'none');

  // Protected & input card surfaces stay solid
  assert.equal(inputCard.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(inputCard.getAttribute('data-agy-bg-fade-strip'), null);
  assert.equal(roundedComposerCard.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(roundedEditor.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(overviewPanel.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(editor.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(borderedCard.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(bubble.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(pre.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(code.getAttribute('data-agy-bg-passthrough'), null);
  assert.equal(sidebar.getAttribute('data-agy-bg-passthrough'), null);

  const st = api.getStatus();
  assert.equal(st.currentRoutePath, '/c/test-conv');
  assert.ok(st.passthroughCount > 0);
  assert.ok(st.diagnostics.hosts[0].fadeElements.length >= 3);
  assert.ok(Array.isArray(st.diagnostics.hosts[0].composerBandOverlays));
  assert.ok(st.diagnostics.hosts[0].composerBandOverlays.length >= 3);
  assert.equal(st.diagnostics.version, '1.0.0');
  assert.ok(Array.isArray(st.diagnostics.hosts[0].composerTopStack));
  assert.ok(st.diagnostics.hosts[0].composerTopStack.length >= 2);
  assert.equal(Object.hasOwn(st.diagnostics.hosts[0].composerTopStack[0], 'textContent'), false);

  api.dispose();
  assert.equal(footerFade.getAttribute('data-agy-bg-hide-before'), null);
  assert.equal(spanFade.getAttribute('data-agy-bg-fade-strip'), null);
  assert.equal(dockTopFade.getAttribute('data-agy-bg-fade-strip'), null);
  assert.equal(upwardShadowStrip.style.getPropertyValue('box-shadow'), '0 -24px 28px rgb(255, 255, 255)');
  assert.equal(oklchWrapper.style.getPropertyValue('background-color'), 'rgb(252, 252, 253)');
  assert.equal(sandbox.__agyCanvasBg, undefined);
});

test('renderer-bg renders procedural ambient themes without an image and matches lib/ambient.mjs', () => {
  const { document, windowObj, MockElement } = createMockDom();
  const canvas = new MockElement('div', { 'data-testid': 'conversation-view' });
  canvas._rect = { width: 900, height: 700, left: 0, top: 0, bottom: 700 };
  document.body.append(canvas);

  const { api } = runRendererInSandbox({ document, windowObj, pathname: '/c/ambient-1' });

  for (const pattern of AMBIENT_PATTERNS) {
    const ambientCfg = {
      pattern,
      primaryColor: '#112233',
      secondaryColor: '#445566',
      useThemeAccent: false,
      scale: 120,
      opacity: 55
    };
    assert.deepEqual({ ...api.__buildAmbientCss(ambientCfg, 'dark') }, buildAmbientCss(ambientCfg, 'dark'));
    assert.deepEqual({ ...api.__buildAmbientCss(ambientCfg, 'light') }, buildAmbientCss(ambientCfg, 'light'));
  }

  const st = api.setSettings({
    enabled: true,
    backgroundSource: 'ambient',
    ambient: { pattern: 'blueprint-grid', primaryColor: '#112233', secondaryColor: '#445566', useThemeAccent: false, scale: 120, opacity: 50 },
    dark: { visibility: 42 },
    light: { visibility: 36 }
  });
  assert.equal(st.hostCount, 1);
  assert.equal(st.hasActiveImage, false);
  assert.equal(canvas.getAttribute('data-agy-bg-source'), 'ambient');
  assert.notEqual(document.documentElement.style.getPropertyValue('--agy-bg-image'), 'none');
  assert.equal(document.documentElement.style.getPropertyValue('--agy-bg-opacity'), '0.500');
  api.dispose();
});

test('renderer-bg supports scale & flipX via element layer without host overflow:hidden, surface material, and customCss', () => {
  const { document, windowObj, MockElement } = createMockDom();
  document.documentElement.classList.remove('light');
  document.documentElement.classList.add('dark');
  const canvas = new MockElement('div', { 'data-testid': 'conversation-view' });
  canvas._rect = { width: 1000, height: 700, left: 0, top: 0, bottom: 700 };
  document.body.append(canvas);

  const { api } = runRendererInSandbox({ document, windowObj });
  const css = api.__buildStylesheet();
  assert.match(css, /\[data-agy-canvas-bg-host="true"\]\[data-agy-bg-glass="true"\].*\[data-testid="agent-input-box"\].*\[data-testid="user-message-bubble"\].*\[data-testid="overview-panel"\]/s);
  assert.match(css, /backdrop-filter:\s*blur\(var\(--agy-bg-card-blur/);
  assert.match(css, /color-mix\(in oklab/);
  assert.doesNotMatch(css, /\[data-agy-canvas-bg-host="true"\]\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\[data-agy-canvas-bg-layer="true"\]\s*\{[^}]*overflow:\s*hidden/);

  api.beginImage('shared', { revision: 1, mime: 'image/png' });
  api.appendImageChunk('shared', Buffer.from('png').toString('base64'));
  api.commitImage('shared');

  // Empty canvas + scale/flipX + glass + edgeVignette + readingStyle + textShadow + customCss (opacity stays steady)
  let st = api.setSettings({
    enabled: true,
    mode: 'cover',
    imagePairing: 'shared',
    backgroundSource: 'image',
    surfaceMaterial: { cardOpacity: 86, cardBlur: 14, readingStyle: 'card', textShadow: 'crisp', edgeVignette: 28 },
    customCss: '.demo-rule { opacity: 0.9; }</style><script>alert(1)</script>',
    dark: { visibility: 45, scale: 135, flipX: true, readingBackdrop: 22 }
  });

  assert.equal(canvas.getAttribute('data-agy-bg-layer-mode'), 'element');
  assert.ok(canvas.querySelector('[data-agy-canvas-bg-layer="true"]'));
  assert.equal(document.documentElement.style.getPropertyValue('--agy-bg-scale'), '1.350');
  assert.equal(document.documentElement.style.getPropertyValue('--agy-bg-flip-x'), '-1');
  assert.equal(document.documentElement.style.getPropertyValue('--agy-bg-opacity'), '0.450');
  assert.equal(canvas.getAttribute('data-agy-bg-glass'), 'true');
  assert.equal(canvas.getAttribute('data-agy-bg-reading-style'), 'card');
  assert.equal(canvas.getAttribute('data-agy-bg-text-shadow'), 'crisp');
  assert.equal(canvas.getAttribute('data-agy-bg-vignette'), 'true');

  const customEl = document.head.querySelector('[data-agy-canvas-bg-custom="true"]');
  assert.ok(customEl);
  assert.equal(customEl.textContent.includes('</style'), false);
  assert.match(customEl.textContent, /\.demo-rule/);

  // Non-empty canvas + cardOpacity 100 removes glass while keeping opacity identical
  const resp = new MockElement('div', { 'data-testid': 'agent-response' });
  canvas.append(resp);
  st = api.setSettings({
    enabled: true,
    mode: 'cover',
    imagePairing: 'shared',
    backgroundSource: 'image',
    surfaceMaterial: { cardOpacity: 100, cardBlur: 12, readingStyle: 'halo', textShadow: 'off', edgeVignette: 0 },
    customCss: '.demo-rule { opacity: 0.9; }',
    dark: { visibility: 45, scale: 100, flipX: false, readingBackdrop: 18 }
  });
  assert.equal(document.documentElement.style.getPropertyValue('--agy-bg-opacity'), '0.450');
  assert.equal(st.diagnostics.hostCount, 1);
  assert.equal(canvas.getAttribute('data-agy-bg-glass'), null);
  assert.equal(canvas.getAttribute('data-agy-bg-vignette'), 'false');

  api.dispose();
  assert.equal(document.head.querySelector('[data-agy-canvas-bg-custom="true"]'), null);
});

test('renderer-bg auto-pauses animated GIF/WebP on blur, visibilitychange, and prefers-reduced-motion', () => {
  const { document, windowObj, docListeners, winListeners, MockElement } = createMockDom();
  const canvas = new MockElement('div', { 'data-testid': 'conversation-view' });
  canvas._rect = { width: 900, height: 700 };
  document.body.append(canvas);

  let mqlListener = null;
  const mql = {
    matches: false,
    addEventListener: (_ev, fn) => { mqlListener = fn; },
    removeEventListener: (_ev, fn) => { if (mqlListener === fn) mqlListener = null; }
  };
  const createdProbes = [];
  class MockImage {
    constructor() {
      this.naturalWidth = 320;
      this.naturalHeight = 180;
      this._src = '';
      createdProbes.push(this);
    }
    set src(val) {
      this._src = val;
      this.onload?.();
    }
    get src() { return this._src; }
  }

  const { api } = runRendererInSandbox({
    document,
    windowObj,
    matchMedia: () => mql,
    ImageImpl: MockImage
  });

  api.beginImage('shared', { revision: 1, mime: 'image/gif' });
  const animatedGifMock = Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
    0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x21, 0xf9, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00
  ]);
  api.appendImageChunk('shared', animatedGifMock.toString('base64'));
  api.commitImage('shared');
  api.setSettings({
    enabled: true,
    backgroundSource: 'image',
    animation: { pauseOnBlur: true, respectReducedMotion: true },
    dark: { visibility: 40 },
    light: { visibility: 40 }
  });

  assert.equal(createdProbes.length, 1);
  assert.match(document.documentElement.style.getPropertyValue('--agy-bg-image'), /blob:https:\/\/127\.0\.0\.1/);
  assert.equal(api.getStatus().diagnostics.animationPaused, false);

  // Blur pauses to static first frame
  windowObj.dispatchEvent({ type: 'blur' });
  assert.match(document.documentElement.style.getPropertyValue('--agy-bg-image'), /data:image\/png;base64,ZmFrZS1zdGF0aWM=/);
  assert.equal(api.getStatus().diagnostics.animationPaused, true);

  // Focus resumes animated blob
  windowObj.dispatchEvent({ type: 'focus' });
  assert.match(document.documentElement.style.getPropertyValue('--agy-bg-image'), /blob:https:\/\/127\.0\.0\.1/);
  assert.equal(api.getStatus().diagnostics.animationPaused, false);

  // Hidden document pauses
  document.hidden = true;
  document.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(api.getStatus().diagnostics.animationPaused, true);
  document.hidden = false;
  document.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(api.getStatus().diagnostics.animationPaused, false);

  // Reduced motion pauses
  mqlListener?.({ matches: true });
  assert.equal(api.getStatus().diagnostics.animationPaused, true);

  // Static WebP (no ANIM/VP8X anim flag) must NOT pause or leave blob URL on blur/reduced-motion
  const staticWebpMock = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x20, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
  ]);
  api.beginImage('shared', { revision: 2, mime: 'image/webp' });
  api.appendImageChunk('shared', staticWebpMock.toString('base64'));
  api.commitImage('shared');
  windowObj.dispatchEvent({ type: 'blur' });
  assert.equal(api.getStatus().diagnostics.animationPaused, false);
  assert.match(document.documentElement.style.getPropertyValue('--agy-bg-image'), /blob:https:\/\/127\.0\.0\.1/);

  api.dispose();
  assert.equal(mqlListener, null);
  assert.equal(docListeners.get('visibilitychange')?.size || 0, 0);
  assert.equal(winListeners.get('blur')?.size || 0, 0);
  assert.equal(winListeners.get('focus')?.size || 0, 0);
});

test('renderer-bg v1.0.0+perf1 skips nested response spans, caches parseRgb, emits --agy-bg-filter: none by default, throttles elementsFromPoint, and debounces body mutations', () => {
  const { document, windowObj, winListeners, MockElement } = createMockDom();
  const canvas = new MockElement('div', { 'data-testid': 'conversation-view' });
  canvas._rect = { width: 1000, height: 700, left: 0, top: 0, bottom: 700 };

  const composer = new MockElement('div', { 'data-testid': 'agent-input-box' });
  composer._rect = { width: 800, height: 100, left: 100, top: 600, bottom: 700 };

  const resp = new MockElement('div', { 'data-testid': 'agent-response' });
  let nestedStyleReads = 0;
  for (let i = 0; i < 20; i++) {
    const tokenSpan = new MockElement('span');
    tokenSpan._rect = { width: 80, height: 18 };
    Object.defineProperty(tokenSpan, 'computedStyle', {
      get() {
        nestedStyleReads += 1;
        return { backgroundColor: 'rgb(255, 255, 255)', pointerEvents: 'auto' };
      }
    });
    resp.append(tokenSpan);
  }

  // Sibling using identical complex color strings to verify parseRgb caching
  let getImageDataCalls = 0;
  const origCreateElement = document.createElement;
  document.createElement = tag => {
    const el = origCreateElement(tag);
    if (String(tag).toLowerCase() === 'canvas') {
      const origGetContext = el.getContext.bind(el);
      el.getContext = kind => {
        const ctx = origGetContext(kind);
        if (!ctx) return null;
        const origGetImageData = ctx.getImageData.bind(ctx);
        ctx.getImageData = (...args) => {
          getImageDataCalls += 1;
          return origGetImageData(...args);
        };
        return ctx;
      };
    }
    return el;
  };

  for (let i = 0; i < 5; i++) {
    const strip = new MockElement('div');
    strip._rect = { width: 920, height: 700 };
    strip.computedStyle.backgroundColor = 'oklch(0.99 0.002 250)';
    canvas.append(strip);
  }
  canvas.append(resp, composer);
  document.body.append(canvas);

  let elementsFromPointCalls = 0;
  document.elementsFromPoint = () => {
    elementsFromPointCalls += 1;
    return [composer, canvas];
  };

  const observers = [];
  const scheduledTimeouts = [];
  let nextTimerId = 1;
  const sandbox = {
    document,
    window: windowObj,
    location: { pathname: '/c/perf-test' },
    getComputedStyle: (el, pseudo = null) => (pseudo ? (el.pseudoStyles?.[pseudo] || null) : el.computedStyle),
    Blob: class MockBlob { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } },
    URL: { createObjectURL: () => 'blob:https://127.0.0.1/img-1', revokeObjectURL: () => {} },
    atob: b64 => Buffer.from(b64, 'base64').toString('latin1'),
    MutationObserver: class {
      constructor(cb) { this.cb = cb; observers.push(this); }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: fn => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, ms) => { const id = nextTimerId++; scheduledTimeouts.push({ id, fn, ms }); return id; },
    clearTimeout: id => {
      const idx = scheduledTimeouts.findIndex(t => t.id === id);
      if (idx !== -1) scheduledTimeouts.splice(idx, 1);
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(RENDERER_SCRIPT, sandbox);

  const api = sandbox.__agyCanvasBg;
  assert.equal(api.build, '1.0.0+perf3');
  assert.match(api.__buildStylesheet(), /filter:\s*var\(--agy-bg-filter,\s*none\)/);

  api.beginImage('shared', { revision: 1, mime: 'image/png' });
  api.appendImageChunk('shared', Buffer.from('png').toString('base64'));
  api.commitImage('shared');

  // Default neutral filter emits 'none'
  api.setSettings({
    enabled: true,
    backgroundSource: 'image',
    dark: { visibility: 40, blur: 0, saturate: 100, brightness: 100, contrast: 100 },
    light: { visibility: 40, blur: 0, saturate: 100, brightness: 100, contrast: 100 }
  });
  assert.equal(document.documentElement.style.getPropertyValue('--agy-bg-filter'), 'none');

  // Non-neutral filter emits blur/saturate/brightness/contrast chain
  api.setSettings({
    enabled: true,
    backgroundSource: 'image',
    dark: { visibility: 40, blur: 4, saturate: 105, brightness: 95, contrast: 100 },
    light: { visibility: 40, blur: 4, saturate: 105, brightness: 95, contrast: 100 }
  });
  assert.equal(
    document.documentElement.style.getPropertyValue('--agy-bg-filter'),
    'blur(4px) saturate(105%) brightness(95%) contrast(100%)'
  );

  // Pruned walk skipped all 20 nested response spans
  assert.equal(nestedStyleReads, 0);

  // parseRgb cache invoked 2D canvas getImageData only once across repeated applyNow calls for identical oklch string
  assert.equal(getImageDataCalls, 1);

  // probeComposerTopStack throttled within 5000ms when layout unchanged (only ran once on first active apply)
  const callsAfterBurst = elementsFromPointCalls;
  api.applyNow();
  api.applyNow();
  assert.equal(elementsFromPointCalls, callsAfterBurst);

  // bodyObserver skips streaming token mutations strictly inside agent-response
  const bodyObs = observers[1];
  assert.ok(bodyObs);
  const streamedSpan = new MockElement('span');
  resp.append(streamedSpan);
  bodyObs.cb([{ target: resp, addedNodes: [streamedSpan], removedNodes: [] }]);
  assert.equal(scheduledTimeouts.length, 0);

  // Non-ignorable outer mutation triggers a 250ms trailing debounce
  const outerDiv = new MockElement('div');
  bodyObs.cb([{ target: canvas, addedNodes: [outerDiv], removedNodes: [] }]);
  assert.equal(scheduledTimeouts.length, 1);
  assert.equal(scheduledTimeouts[0].ms, 250);

  api.dispose();
  assert.equal(scheduledTimeouts.length, 0);
  assert.equal(winListeners.get('resize')?.size || 0, 0);
});

test('renderer-bg anchors wallpaper to viewport across titlebar offsets and paints immediately on route/host mounts', () => {
  const { document, windowObj, winListeners, MockElement } = createMockDom();
  windowObj.innerHeight = 1050;

  // Layout mirroring New Conversation: aux-pane-split -> titleBarContainer (titlebar + bodyPane) -> composer
  const auxSplit = new MockElement('div', { 'data-testid': 'aux-pane-split' });
  const titleBarContainer = new MockElement('div');
  const topBar = new MockElement('div');
  const toolbar = new MockElement('div', { 'data-testid': 'pane-titlebar-toolbar' });
  topBar.append(toolbar);
  const bodyPane = new MockElement('div');
  bodyPane._rect = { width: 1655, height: 1002, left: 257, top: 40, bottom: 1042 };
  const composer = new MockElement('div', { 'data-testid': 'agent-input-box' });
  composer._rect = { width: 768, height: 82, left: 701, top: 944, bottom: 1026 };
  bodyPane.append(composer);
  titleBarContainer.append(topBar, bodyPane);
  auxSplit.append(titleBarContainer);
  document.body.append(auxSplit);

  const observers = [];
  const scheduledTimeouts = [];
  let nextTimerId = 1;
  const origPushStateCalls = [];
  const historyObj = {
    pushState(...args) {
      origPushStateCalls.push(args);
      sandbox.location.pathname = String(args[2] || sandbox.location.pathname);
    },
    replaceState(...args) {
      sandbox.location.pathname = String(args[2] || sandbox.location.pathname);
    }
  };

  const sandbox = {
    document,
    window: windowObj,
    history: historyObj,
    location: { pathname: '/new-conversation' },
    getComputedStyle: (el, pseudo = null) => (pseudo ? (el.pseudoStyles?.[pseudo] || null) : el.computedStyle),
    Blob: class MockBlob { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } },
    URL: { createObjectURL: () => 'blob:https://127.0.0.1/img-anchor', revokeObjectURL: () => {} },
    atob: b64 => Buffer.from(b64, 'base64').toString('latin1'),
    MutationObserver: class {
      constructor(cb) { this.cb = cb; observers.push(this); }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: fn => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    setTimeout: (fn, ms) => { const id = nextTimerId++; scheduledTimeouts.push({ id, fn, ms }); return id; },
    clearTimeout: id => {
      const idx = scheduledTimeouts.findIndex(t => t.id === id);
      if (idx !== -1) scheduledTimeouts.splice(idx, 1);
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(RENDERER_SCRIPT, sandbox);

  const api = sandbox.__agyCanvasBg;
  const sheet = api.__buildStylesheet();
  assert.match(sheet, /--agy-bg-anchor-top/);
  assert.match(sheet, /--agy-bg-anchor-bottom/);
  assert.match(sheet, /html\[data-agy-bg-active="true"\]\s+\[data-testid="conversation-view"\]\s+\.absolute\.bottom-0\.pointer-events-none:empty/);
  assert.match(sheet, /@media\s*\(forced-colors:\s*active\)[\s\S]*html\[data-agy-bg-active="true"\]\s+\[data-testid="conversation-view"\]\s+\.absolute\.bottom-0\.pointer-events-none:empty[\s\S]*background:\s*revert\s*!important/);
  assert.equal(/transition:\s*opacity\s+180ms/i.test(sheet), false);

  api.beginImage('shared', { revision: 1, mime: 'image/png' });
  api.appendImageChunk('shared', Buffer.from('png').toString('base64'));
  api.commitImage('shared');
  api.setSettings({ enabled: true, backgroundSource: 'image' });
  assert.equal(document.documentElement.getAttribute('data-agy-bg-active'), 'true');

  // Fallback on New Conversation must stop at bodyPane and NEVER swallow topBar or auxSplit
  assert.equal(bodyPane.getAttribute('data-agy-canvas-bg-host'), 'true');
  assert.equal(titleBarContainer.hasAttribute('data-agy-canvas-bg-host'), false);
  assert.equal(auxSplit.hasAttribute('data-agy-canvas-bg-host'), false);
  assert.equal(bodyPane.style.getPropertyValue('--agy-bg-anchor-top'), '40px');
  assert.equal(bodyPane.style.getPropertyValue('--agy-bg-anchor-bottom'), '8px');

  // Navigate to excluded /settings route via wrapped history.pushState -> cleans host marks cleanly
  historyObj.pushState({}, '', '/settings');
  assert.equal(bodyPane.hasAttribute('data-agy-canvas-bg-host'), false);
  assert.equal(bodyPane.style.getPropertyValue('--agy-bg-anchor-top'), '');

  // Switch back to an existing conversation and mount [data-testid="conversation-view"] -> paints IMMEDIATELY without 250ms debounce
  sandbox.location.pathname = '/c/conv-anchor';
  const conv = new MockElement('div', { 'data-testid': 'conversation-view' });
  conv._rect = { width: 1655, height: 1002, left: 257, top: 40, bottom: 1042 };
  bodyPane.append(conv);
  const bodyObs = observers[1];
  assert.ok(bodyObs);
  bodyObs.cb([{ target: bodyPane, addedNodes: [conv], removedNodes: [] }]);
  assert.equal(scheduledTimeouts.length, 0);
  assert.equal(conv.getAttribute('data-agy-canvas-bg-host'), 'true');
  assert.equal(conv.style.getPropertyValue('--agy-bg-anchor-top'), '40px');
  assert.equal(conv.style.getPropertyValue('--agy-bg-anchor-bottom'), '8px');

  api.dispose();
  assert.equal(document.documentElement.hasAttribute('data-agy-bg-active'), false);
  assert.equal(conv.style.getPropertyValue('--agy-bg-anchor-top'), '');
  assert.equal(winListeners.get('popstate')?.size || 0, 0);
  // history.pushState cleanly unwrapped on dispose
  historyObj.pushState({}, '', '/after-dispose');
  assert.equal(origPushStateCalls.length, 2);
});
