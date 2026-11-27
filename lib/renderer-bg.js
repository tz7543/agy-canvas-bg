(() => {
  const VERSION = '1.0.0';
  const BUILD = '1.0.0+perf3';
  if (globalThis.__agyCanvasBg?.version === VERSION && globalThis.__agyCanvasBg?.build === BUILD && globalThis.__agyCanvasBg?.healthy) return;
  try {
    globalThis.__agyCanvasBg?.dispose?.();
  } catch {}

  const HOST_ATTR = 'data-agy-canvas-bg-host';
  const ACTIVE_ATTR = 'data-agy-bg-active';
  const REL_ATTR = 'data-agy-canvas-bg-rel';
  const SOLID_ATTR = 'data-agy-canvas-bg-solid';
  const LAYER_MODE_ATTR = 'data-agy-bg-layer-mode';
  const MODE_ATTR = 'data-agy-bg-mode';
  const SOURCE_ATTR = 'data-agy-bg-source';
  const CORNER_ATTR = 'data-agy-bg-corner';
  const CENTER_VEIL_ATTR = 'data-agy-bg-center-veil';
  const VIGNETTE_ATTR = 'data-agy-bg-vignette';
  const READING_BACKDROP_ATTR = 'data-agy-bg-reading-backdrop';
  const READING_STYLE_ATTR = 'data-agy-bg-reading-style';
  const TEXT_SHADOW_ATTR = 'data-agy-bg-text-shadow';
  const GLASS_ATTR = 'data-agy-bg-glass';
  const PASSTHROUGH_ATTR = 'data-agy-bg-passthrough';
  const FADE_STRIP_ATTR = 'data-agy-bg-fade-strip';
  const HIDE_BEFORE_ATTR = 'data-agy-bg-hide-before';
  const HIDE_AFTER_ATTR = 'data-agy-bg-hide-after';
  const STYLE_ATTR = 'data-agy-canvas-bg-style';
  const CUSTOM_STYLE_ATTR = 'data-agy-canvas-bg-custom';
  const LAYER_ATTR = 'data-agy-canvas-bg-layer';

  const EXCLUDED_ROUTES = new Set(['/powertools', '/customizations', '/automations', '/settings']);
  const INTERACTIVE_OR_MEDIA_TAGS = new Set([
    'BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'LABEL',
    'PRE', 'CODE', 'KBD', 'SAMP', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
    'ASIDE', 'NAV',
    'CANVAS', 'VIDEO', 'IMG', 'IFRAME', 'SVG', 'AUDIO'
  ]);

  const PROTECTED_SURFACE_SELECTORS = [
    '[data-testid="user-message-bubble"]',
    '.agy-user-bubble-frame',
    'pre',
    'code',
    '.code-block',
    '[data-testid="tool-group-collapsible"]',
    '[data-testid="worked-for-collapsible"]',
    '[data-testid="overview-panel"]',
    '[data-testid="conversation-navigator"]',
    '[data-testid="sidebar-navigation-items"]',
    '.xterm',
    'canvas',
    'video',
    'img',
    'iframe',
    'svg',
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[role="menu"]',
    '[role="listbox"]',
    '[role="tooltip"]',
    '[data-radix-popper-content-wrapper]',
    '[data-floating-ui-portal]',
    '[popover]',
    '[data-agy-powertools-root]',
    '.pt-tip-pop',
    '[data-testid^="agy-"]'
  ];
  const PROTECTED_SELECTOR_QUERY = PROTECTED_SURFACE_SELECTORS.join(',');
  const RESPONSE_CONTAINER_QUERY = '[data-testid="agent-response"],[data-testid="user-input-step"]';

  const BLEND_MODES = new Set(['normal', 'screen', 'multiply', 'soft-light']);
  const READING_STYLES = new Set(['halo', 'card', 'none']);
  const TEXT_SHADOW_LEVELS = new Set(['off', 'subtle', 'crisp']);
  const AMBIENT_PATTERNS = new Set(['aurora-mesh', 'dot-matrix', 'blueprint-grid', 'soft-grain', 'radial-glow']);
  const CORNER_ANCHORS = {
    'right-side': { pos: '50% 35%', origin: '100% 50%' },
    'left-side': { pos: '50% 35%', origin: '0% 50%' },
    'bottom-right': { pos: 'right bottom', origin: '100% 100%' },
    'bottom-left': { pos: 'left bottom', origin: '0% 100%' },
    'top-right': { pos: 'right top', origin: '100% 0%' },
    'top-left': { pos: 'left top', origin: '0% 0%' }
  };

  const DEFAULT_SETTINGS = {
    schemaVersion: 3,
    enabled: true,
    backgroundSource: 'image',
    ambient: {
      pattern: 'aurora-mesh',
      primaryColor: '#6366f1',
      secondaryColor: '#ec4899',
      useThemeAccent: true,
      scale: 100,
      opacity: 45
    },
    mode: 'cover',
    imagePairing: 'shared',
    unlockUnsafeRange: false,
    surfaceMaterial: {
      cardOpacity: 100,
      cardBlur: 12,
      readingStyle: 'halo',
      textShadow: 'subtle',
      edgeVignette: 0
    },
    animation: {
      pauseOnBlur: true,
      respectReducedMotion: true
    },
    customCss: '',
    dark: {
      visibility: 42,
      blur: 0,
      saturate: 100,
      brightness: 95,
      contrast: 106,
      positionX: 50,
      positionY: 35,
      scale: 100,
      flipX: false,
      centerVeil: 0,
      readingBackdrop: 18,
      blendMode: 'normal',
      watermarkCorner: 'right-side',
      watermarkSize: 54,
      watermarkFeather: 40
    },
    light: {
      visibility: 36,
      blur: 0,
      saturate: 100,
      brightness: 100,
      contrast: 104,
      positionX: 50,
      positionY: 35,
      scale: 100,
      flipX: false,
      centerVeil: 0,
      readingBackdrop: 18,
      blendMode: 'multiply',
      watermarkCorner: 'right-side',
      watermarkSize: 54,
      watermarkFeather: 40
    }
  };

  let settings = structuredCloneCompat(DEFAULT_SETTINGS);
  const slotImages = new Map();
  const pendingChunks = new Map();
  const savedInlineStyles = new WeakMap();
  const lastProbeByHost = new WeakMap();
  const rgbCache = new Map();
  const RGB_CACHE_MAX = 256;
  const PROBE_THROTTLE_MS = 5000;
  const BODY_DEBOUNCE_MS = 250;
  const MAX_DEBOUNCE_WAIT_MS = 300;
  const HOST_MOUNT_SELECTOR = '[data-testid="conversation-view"],[data-testid="agent-input-box"]';
  const SCAN_TAGS = new Set(['DIV', 'MAIN', 'SECTION', 'FOOTER', 'HEADER', 'SPAN']);
  const STRUCTURAL_CONTAINER_SELECTOR = '[data-testid="conversation-view"],[data-testid="agent-input-box"],[data-testid="agent-response"],[data-testid="user-input-step"]';
  const IGNORABLE_MUTATION_ANCESTOR_SELECTOR = '[data-testid="agent-response"],[data-testid="user-message-bubble"],.agent-response,[class*="agent-response"],pre,code,.code-block,.xterm,[data-agy-powertools-root],[class*="agy-powertools-"],[data-testid^="agy-"]';
  let colorCtx = null;
  let colorCtxChecked = false;
  let styleEl = null;
  let customStyleEl = null;
  let rootObserver = null;
  let bodyObserver = null;
  let rafId = 0;
  let debounceTimer = 0;
  let debounceFirstQueuedAt = 0;
  let lastAppliedPathname = '';
  let lastAppliedHosts = new Set();
  let origPushState = null;
  let origReplaceState = null;
  let hookedHistory = null;
  let disposed = false;
  let windowBlurred = false;
  let docHidden = Boolean(globalThis.document?.hidden);
  let reducedMotionMql = null;
  let reducedMotion = false;
  let lastStatus = {
    version: VERSION,
    healthy: true,
    activeTheme: 'dark',
    currentRoutePath: '',
    hostCount: 0,
    passthroughCount: 0,
    hasActiveImage: false,
    diagnostics: null
  };

  function structuredCloneCompat(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function isValidHexColor(str) {
    return typeof str === 'string' && /^#[0-9a-f]{6}$/i.test(str.trim());
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.slice(1);
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    const clamped = Math.max(0, Math.min(1, Number(alpha) || 0));
    return `rgba(${r}, ${g}, ${b}, ${Number(clamped.toFixed(3))})`;
  }

  function svgToDataUri(svg) {
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }

  /**
   * Build procedural ambient background CSS properties matching lib/ambient.mjs.
   */
  function buildAmbientCss(ambient = {}, theme = 'dark') {
    const pattern = AMBIENT_PATTERNS.has(ambient?.pattern) ? ambient.pattern : 'aurora-mesh';
    const isLight = theme === 'light';
    const useAccent = ambient?.useThemeAccent !== false;
    const rawPrimary = isValidHexColor(ambient?.primaryColor) ? ambient.primaryColor.trim().toLowerCase() : '#6366f1';
    const rawSecondary = isValidHexColor(ambient?.secondaryColor) ? ambient.secondaryColor.trim().toLowerCase() : '#ec4899';
    const primary = useAccent ? (isLight ? '#4f46e5' : '#818cf8') : rawPrimary;
    const secondary = useAccent ? (isLight ? '#0284c7' : '#ec4899') : rawSecondary;
    const opacity = Math.max(0, Math.min(100, Math.round(Number(ambient?.opacity) ?? 45)));
    const scale = Math.max(50, Math.min(200, Math.round(Number(ambient?.scale) || 100)));
    const factor = opacity / 100;
    const scaleRatio = scale / 100;

    if (pattern === 'dot-matrix') {
      const step = Math.max(10, Math.round(24 * scaleRatio));
      const dotAlpha = Number((factor * (isLight ? 0.38 : 0.48)).toFixed(3));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="1.4" fill="${primary}" fill-opacity="${dotAlpha}"/></svg>`;
      const wash = `radial-gradient(circle at 20% 20%, ${hexToRgba(secondary, factor * 0.14)}, transparent 65%)`;
      return {
        backgroundImage: `${svgToDataUri(svg)}, ${wash}`,
        backgroundSize: `${step}px ${step}px, 100% 100%`,
        backgroundPosition: '0 0, center',
        backgroundRepeat: 'repeat, no-repeat'
      };
    }

    if (pattern === 'blueprint-grid') {
      const step = Math.max(20, Math.round(48 * scaleRatio));
      const minorAlpha = Number((factor * (isLight ? 0.22 : 0.28)).toFixed(3));
      const majorAlpha = Number((factor * (isLight ? 0.36 : 0.45)).toFixed(3));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="M24 0v48M0 24h48" stroke="${secondary}" stroke-opacity="${minorAlpha}" stroke-width="0.75" fill="none"/><path d="M48 0H0v48" stroke="${primary}" stroke-opacity="${majorAlpha}" stroke-width="1" fill="none"/></svg>`;
      const wash = `linear-gradient(135deg, ${hexToRgba(primary, factor * 0.1)}, ${hexToRgba(secondary, factor * 0.08)})`;
      return {
        backgroundImage: `${svgToDataUri(svg)}, ${wash}`,
        backgroundSize: `${step}px ${step}px, 100% 100%`,
        backgroundPosition: '0 0, center',
        backgroundRepeat: 'repeat, no-repeat'
      };
    }

    if (pattern === 'soft-grain') {
      const tile = Math.max(48, Math.round(96 * scaleRatio));
      const grainAlpha = Number((factor * (isLight ? 0.28 : 0.36)).toFixed(3));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><circle cx="14" cy="18" r="0.9" fill="${primary}" fill-opacity="${grainAlpha}"/><circle cx="44" cy="12" r="0.8" fill="${secondary}" fill-opacity="${grainAlpha}"/><circle cx="78" cy="28" r="1" fill="${primary}" fill-opacity="${grainAlpha}"/><circle cx="28" cy="52" r="0.85" fill="${secondary}" fill-opacity="${grainAlpha}"/><circle cx="62" cy="58" r="0.9" fill="${primary}" fill-opacity="${grainAlpha}"/><circle cx="84" cy="76" r="0.8" fill="${secondary}" fill-opacity="${grainAlpha}"/><circle cx="18" cy="82" r="1" fill="${primary}" fill-opacity="${grainAlpha}"/><circle cx="52" cy="86" r="0.85" fill="${secondary}" fill-opacity="${grainAlpha}"/></svg>`;
      const wash = `radial-gradient(ellipse at 50% 35%, ${hexToRgba(primary, factor * 0.22)}, ${hexToRgba(secondary, factor * 0.14)} 55%, transparent 85%)`;
      return {
        backgroundImage: `${svgToDataUri(svg)}, ${wash}`,
        backgroundSize: `${tile}px ${tile}px, 100% 100%`,
        backgroundPosition: '0 0, center',
        backgroundRepeat: 'repeat, no-repeat'
      };
    }

    if (pattern === 'radial-glow') {
      const pct = Math.round(100 * scaleRatio);
      const c1 = hexToRgba(primary, factor * (isLight ? 0.34 : 0.48));
      const c2 = hexToRgba(secondary, factor * (isLight ? 0.22 : 0.32));
      return {
        backgroundImage: [
          `radial-gradient(circle at 50% 42%, ${c1} 0%, ${c2} 42%, transparent 74%)`,
          `radial-gradient(circle at 82% 78%, ${hexToRgba(secondary, factor * 0.2)}, transparent 58%)`
        ].join(', '),
        backgroundSize: `${pct}% ${pct}%, 100% 100%`,
        backgroundPosition: 'center, center',
        backgroundRepeat: 'no-repeat, no-repeat'
      };
    }

    const meshPct = Math.round(125 * scaleRatio);
    const a1 = hexToRgba(primary, factor * (isLight ? 0.32 : 0.46));
    const a2 = hexToRgba(secondary, factor * (isLight ? 0.26 : 0.38));
    const a3 = hexToRgba(primary, factor * (isLight ? 0.18 : 0.26));
    return {
      backgroundImage: [
        `radial-gradient(ellipse 68% 54% at 18% 16%, ${a1}, transparent 70%)`,
        `radial-gradient(ellipse 62% 52% at 84% 24%, ${a2}, transparent 72%)`,
        `radial-gradient(ellipse 74% 58% at 50% 88%, ${a3}, transparent 75%)`
      ].join(', '),
      backgroundSize: `${meshPct}% ${meshPct}%`,
      backgroundPosition: '0% 0%, 100% 0%, 50% 100%',
      backgroundRepeat: 'no-repeat'
    };
  }

  function buildStylesheet() {
    return `
      [data-agy-canvas-bg-host="true"] {
        isolation: isolate;
      }
      [data-agy-canvas-bg-host="true"][data-agy-canvas-bg-rel="true"] {
        position: relative;
      }
      [data-agy-canvas-bg-host="true"][data-agy-canvas-bg-solid="true"] {
        background-color: var(--background, var(--agy-bg-fallback-base, #0b0f17));
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="pseudo"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        content: "";
        position: absolute;
        z-index: -2;
        border-radius: inherit;
        pointer-events: none;
        user-select: none;
        background-image: var(--agy-bg-image, none);
        background-repeat: var(--agy-bg-repeat, no-repeat);
        opacity: var(--agy-bg-opacity, 0);
        mix-blend-mode: var(--agy-bg-blend, normal);
        filter: var(--agy-bg-filter, none);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"] > [data-agy-canvas-bg-layer="true"] {
        position: absolute;
        inset: 0;
        overflow: hidden;
        z-index: -1;
        border-radius: inherit;
        pointer-events: none;
        user-select: none;
        mix-blend-mode: var(--agy-bg-blend, normal);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        z-index: 0;
        mix-blend-mode: normal;
        transform-origin: center;
        transform: scale(calc(var(--agy-bg-scale, 1) * var(--agy-bg-flip-x, 1)), var(--agy-bg-scale, 1));
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="pseudo"][data-agy-bg-mode="cover"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"][data-agy-bg-mode="cover"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-start: calc((var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-top, 0px)) * -1);
        inset-block-end: calc((var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-bottom, 0px)) * -1);
        inset-inline: calc(var(--agy-bg-blur-pad, 0px) * -1);
        clip-path: inset(
          calc(var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-top, 0px))
          var(--agy-bg-blur-pad, 0px)
          calc(var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-bottom, 0px))
          var(--agy-bg-blur-pad, 0px)
        );
        background-size: var(--agy-bg-size, cover);
        background-position: var(--agy-bg-pos, var(--agy-bg-pos-x, 50%) var(--agy-bg-pos-y, 35%));
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="ambient"][data-agy-bg-layer-mode="pseudo"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="ambient"][data-agy-bg-layer-mode="element"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-start: calc((var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-top, 0px)) * -1);
        inset-block-end: calc((var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-bottom, 0px)) * -1);
        inset-inline: calc(var(--agy-bg-blur-pad, 0px) * -1);
        clip-path: inset(
          calc(var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-top, 0px))
          var(--agy-bg-blur-pad, 0px)
          calc(var(--agy-bg-blur-pad, 0px) + var(--agy-bg-anchor-bottom, 0px))
          var(--agy-bg-blur-pad, 0px)
        );
        width: auto;
        height: auto;
        background-size: var(--agy-bg-size, auto);
        background-position: var(--agy-bg-pos, center);
        background-repeat: var(--agy-bg-repeat, no-repeat);
        -webkit-mask-image: none;
        mask-image: none;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="pseudo"]::after,
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-veil {
        content: "";
        position: absolute;
        inset: 0;
        z-index: -1;
        border-radius: inherit;
        pointer-events: none;
        user-select: none;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-veil {
        z-index: 1;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-center-veil="false"][data-agy-bg-vignette="false"]::after,
      [data-agy-canvas-bg-host="true"][data-agy-bg-center-veil="false"][data-agy-bg-vignette="false"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-veil {
        display: none;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-mode="cover"][data-agy-bg-center-veil="true"][data-agy-bg-vignette="false"]::after,
      [data-agy-canvas-bg-host="true"][data-agy-bg-mode="cover"][data-agy-bg-center-veil="true"][data-agy-bg-vignette="false"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-veil {
        background: radial-gradient(
          ellipse 70% 84% at 50% 48%,
          color-mix(in oklab, var(--background, #0b0f17) var(--agy-bg-center-veil, 0%), transparent) 0%,
          transparent 100%
        );
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-vignette="true"]::after,
      [data-agy-canvas-bg-host="true"][data-agy-bg-vignette="true"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-veil {
        background: radial-gradient(
          ellipse 85% 85% at 50% 50%,
          transparent 45%,
          color-mix(in oklab, var(--background, #0b0f17) var(--agy-bg-vignette, 0%), transparent) 100%
        );
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-mode="cover"][data-agy-bg-center-veil="true"][data-agy-bg-vignette="true"]::after,
      [data-agy-canvas-bg-host="true"][data-agy-bg-mode="cover"][data-agy-bg-center-veil="true"][data-agy-bg-vignette="true"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-veil {
        background:
          radial-gradient(
            ellipse 85% 85% at 50% 50%,
            transparent 45%,
            color-mix(in oklab, var(--background, #0b0f17) var(--agy-bg-vignette, 0%), transparent) 100%
          ),
          radial-gradient(
            ellipse 70% 84% at 50% 48%,
            color-mix(in oklab, var(--background, #0b0f17) var(--agy-bg-center-veil, 0%), transparent) 0%,
            transparent 100%
          );
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="pseudo"][data-agy-bg-source="image"][data-agy-bg-mode="watermark"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"][data-agy-bg-source="image"][data-agy-bg-mode="watermark"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        width: min(var(--agy-bg-wm-size, 42%), 620px);
        height: min(var(--agy-bg-wm-size, 42%), 620px);
        background-size: contain;
        background-position: var(--agy-bg-wm-bg-pos, right bottom);
        -webkit-mask-image: radial-gradient(
          ellipse 100% 100% at var(--agy-bg-wm-origin, 100% 100%),
          #000 0%,
          #000 var(--agy-bg-wm-solid, 60%),
          transparent 100%
        );
        mask-image: radial-gradient(
          ellipse 100% 100% at var(--agy-bg-wm-origin, 100% 100%),
          #000 0%,
          #000 var(--agy-bg-wm-solid, 60%),
          transparent 100%
        );
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-mode="watermark"][data-agy-bg-corner="right-side"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-mode="watermark"][data-agy-bg-corner="right-side"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-start: calc(var(--agy-bg-anchor-top, 0px) * -1);
        inset-block-end: calc(var(--agy-bg-anchor-bottom, 0px) * -1);
        inset-inline-end: 0;
        width: min(var(--agy-bg-wm-size, 54%), 760px);
        height: auto;
        background-size: cover;
        background-position: var(--agy-bg-pos-x, 50%) var(--agy-bg-pos-y, 35%);
        clip-path: inset(var(--agy-bg-anchor-top, 0px) 0px var(--agy-bg-anchor-bottom, 0px) 0px);
        -webkit-mask-image: linear-gradient(to left, #000 0%, #000 var(--agy-bg-wm-solid, 58%), transparent 100%);
        mask-image: linear-gradient(to left, #000 0%, #000 var(--agy-bg-wm-solid, 58%), transparent 100%);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-mode="watermark"][data-agy-bg-corner="left-side"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-mode="watermark"][data-agy-bg-corner="left-side"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-start: calc(var(--agy-bg-anchor-top, 0px) * -1);
        inset-block-end: calc(var(--agy-bg-anchor-bottom, 0px) * -1);
        inset-inline-start: 0;
        width: min(var(--agy-bg-wm-size, 54%), 760px);
        height: auto;
        background-size: cover;
        background-position: var(--agy-bg-pos-x, 50%) var(--agy-bg-pos-y, 35%);
        clip-path: inset(var(--agy-bg-anchor-top, 0px) 0px var(--agy-bg-anchor-bottom, 0px) 0px);
        -webkit-mask-image: linear-gradient(to right, #000 0%, #000 var(--agy-bg-wm-solid, 58%), transparent 100%);
        mask-image: linear-gradient(to right, #000 0%, #000 var(--agy-bg-wm-solid, 58%), transparent 100%);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="bottom-right"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="bottom-right"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-end: 16px;
        inset-inline-end: 16px;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="bottom-left"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="bottom-left"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-end: 16px;
        inset-inline-start: 16px;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="top-right"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="top-right"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-start: 16px;
        inset-inline-end: 16px;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="top-left"]::before,
      [data-agy-canvas-bg-host="true"][data-agy-bg-source="image"][data-agy-bg-corner="top-left"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
        inset-block-start: 16px;
        inset-inline-start: 16px;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-reading-backdrop="true"][data-agy-bg-reading-style="halo"] [data-testid="agent-response"] {
        background-color: color-mix(in oklab, var(--background, transparent) var(--agy-bg-reading-backdrop, 0%), transparent);
        border-radius: 14px;
        box-shadow: 0 0 34px 18px color-mix(in oklab, var(--background, transparent) calc(var(--agy-bg-reading-backdrop, 0%) * 0.7), transparent);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-reading-backdrop="true"][data-agy-bg-reading-style="card"] [data-testid="agent-response"] {
        background-color: color-mix(in oklab, var(--background, transparent) var(--agy-bg-reading-backdrop, 0%), transparent);
        border-radius: 14px;
        padding: 12px 16px;
        border: 1px solid color-mix(in oklab, var(--foreground, #f8fafc) 10%, transparent);
        box-shadow: 0 4px 20px color-mix(in oklab, var(--background, #0b0f17) 28%, transparent);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-text-shadow="subtle"] [data-testid="agent-response"] :where(p, li, h1, h2, h3, h4, h5, h6, span, blockquote):not(pre *, code *, button *, kbd *, samp *) {
        text-shadow:
          0 0 10px color-mix(in oklab, var(--background, transparent) 85%, transparent),
          0 1px 2px color-mix(in oklab, var(--background, transparent) 55%, transparent);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-text-shadow="crisp"] [data-testid="agent-response"] :where(p, li, h1, h2, h3, h4, h5, h6, span, blockquote):not(pre *, code *, button *, kbd *, samp *) {
        text-shadow:
          0 0 14px color-mix(in oklab, var(--background, transparent) 95%, transparent),
          0 1px 3px color-mix(in oklab, var(--background, transparent) 85%, transparent),
          0 2px 6px color-mix(in oklab, var(--background, transparent) 65%, transparent);
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-text-shadow="off"] [data-testid="agent-response"] :where(p, li, h1, h2, h3, h4, h5, h6, span, blockquote):not(pre *, code *, button *, kbd *, samp *) {
        text-shadow: none;
      }
      [data-agy-canvas-bg-host="true"][data-agy-bg-glass="true"] :is([data-testid="agent-input-box"], [data-testid="user-message-bubble"], [data-testid="overview-panel"]) {
        background-color: color-mix(in oklab, var(--card, var(--background, #0b0f17)) var(--agy-bg-card-opacity, 100%), transparent);
        -webkit-backdrop-filter: blur(var(--agy-bg-card-blur, 12px));
        backdrop-filter: blur(var(--agy-bg-card-blur, 12px));
      }
      [data-agy-bg-passthrough="true"] {
        background-color: transparent !important;
      }
      [data-agy-bg-fade-strip="true"],
      html[data-agy-bg-active="true"] [data-testid="conversation-view"] .absolute.bottom-0.pointer-events-none:empty:not([data-agy-canvas-bg-layer]):not([data-agy-powertools-root]):not([class*="agy-powertools-"]):not([data-testid^="agy-"]),
      [data-agy-canvas-bg-host="true"] .absolute.bottom-0.pointer-events-none:empty:not([data-agy-canvas-bg-layer]):not([data-agy-powertools-root]):not([class*="agy-powertools-"]):not([data-testid^="agy-"]) {
        background: transparent !important;
        background-image: none !important;
        background-color: transparent !important;
        box-shadow: none !important;
      }
      [data-agy-bg-hide-before="true"]::before {
        background: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }
      [data-agy-bg-hide-after="true"]::after {
        background: transparent !important;
        background-image: none !important;
        box-shadow: none !important;
      }
      @media (prefers-reduced-motion: reduce) {
        [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="pseudo"]::before,
        [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="element"] > [data-agy-canvas-bg-layer="true"] > .agy-canvas-bg-img {
          transition: none !important;
        }
      }
      @media (forced-colors: active) {
        [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="pseudo"]::before,
        [data-agy-canvas-bg-host="true"][data-agy-bg-layer-mode="pseudo"]::after,
        [data-agy-canvas-bg-host="true"] > [data-agy-canvas-bg-layer="true"] {
          display: none !important;
        }
        [data-agy-canvas-bg-host="true"][data-agy-bg-reading-backdrop="true"] [data-testid="agent-response"] {
          background-color: revert !important;
          box-shadow: none !important;
          border-color: revert !important;
        }
        [data-agy-canvas-bg-host="true"][data-agy-bg-glass="true"] :is([data-testid="agent-input-box"], [data-testid="user-message-bubble"], [data-testid="overview-panel"]) {
          background-color: revert !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
        [data-agy-canvas-bg-host="true"] [data-testid="agent-response"] :where(p, li, h1, h2, h3, h4, h5, h6, span, blockquote):not(pre *, code *, button *, kbd *, samp *) {
          text-shadow: none !important;
        }
        [data-agy-bg-passthrough="true"],
        [data-agy-bg-fade-strip="true"],
        html[data-agy-bg-active="true"] [data-testid="conversation-view"] .absolute.bottom-0.pointer-events-none:empty:not([data-agy-canvas-bg-layer]):not([data-agy-powertools-root]):not([class*="agy-powertools-"]):not([data-testid^="agy-"]),
        [data-agy-canvas-bg-host="true"] .absolute.bottom-0.pointer-events-none:empty:not([data-agy-canvas-bg-layer]):not([data-agy-powertools-root]):not([class*="agy-powertools-"]):not([data-testid^="agy-"]) {
          background: revert !important;
          background-color: revert !important;
          background-image: revert !important;
          box-shadow: revert !important;
        }
        [data-agy-bg-hide-before="true"]::before,
        [data-agy-bg-hide-after="true"]::after {
          background: revert !important;
          background-image: revert !important;
          box-shadow: revert !important;
        }
      }
    `;
  }

  function getComputedStyleSafe(el, pseudo = null) {
    try {
      return el && typeof globalThis.getComputedStyle === 'function'
        ? globalThis.getComputedStyle(el, pseudo)
        : null;
    } catch {
      return null;
    }
  }

  function getColorContext() {
    if (colorCtxChecked) return colorCtx;
    colorCtxChecked = true;
    try {
      const canvas = document.createElement?.('canvas');
      if (!canvas || typeof canvas.getContext !== 'function') return null;
      canvas.width = 1;
      canvas.height = 1;
      colorCtx = canvas.getContext('2d', { willReadFrequently: true }) || canvas.getContext('2d') || null;
    } catch {
      colorCtx = null;
    }
    return colorCtx;
  }

  function setRgbCache(key, value) {
    if (rgbCache.size >= RGB_CACHE_MAX) {
      const oldestKey = rgbCache.keys().next().value;
      if (oldestKey !== undefined) rgbCache.delete(oldestKey);
    }
    rgbCache.set(key, value);
    return value ? { ...value } : null;
  }

  function parseHexRgb(trimmed) {
    if (trimmed[0] !== '#') return undefined;
    const hex = trimmed.slice(1);
    if (!/^[0-9a-f]+$/i.test(hex)) return undefined;
    let r, g, b, a = 1;
    if (hex.length === 3 || hex.length === 4) {
      r = Number.parseInt(hex[0] + hex[0], 16);
      g = Number.parseInt(hex[1] + hex[1], 16);
      b = Number.parseInt(hex[2] + hex[2], 16);
      if (hex.length === 4) a = Number.parseInt(hex[3] + hex[3], 16) / 255;
    } else if (hex.length === 6 || hex.length === 8) {
      r = Number.parseInt(hex.slice(0, 2), 16);
      g = Number.parseInt(hex.slice(2, 4), 16);
      b = Number.parseInt(hex.slice(4, 6), 16);
      if (hex.length === 8) a = Number.parseInt(hex.slice(6, 8), 16) / 255;
    } else {
      return undefined;
    }
    if (a <= 0.02) return null;
    return { r, g, b, a };
  }

  function parseRgb(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return null;
    if (rgbCache.has(trimmed)) {
      const cached = rgbCache.get(trimmed);
      return cached ? { ...cached } : null;
    }
    const hexParsed = parseHexRgb(trimmed);
    if (hexParsed !== undefined) {
      return setRgbCache(trimmed, hexParsed);
    }
    const m = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(trimmed);
    if (m) {
      const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
      let a = 1;
      if (m[4] !== undefined) {
        a = m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
      }
      if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
        return setRgbCache(trimmed, null);
      }
      if (a <= 0.02) return setRgbCache(trimmed, null);
      return setRgbCache(trimmed, { r, g, b, a });
    }
    const ctx = getColorContext();
    if (ctx) {
      try {
        ctx.fillStyle = '#010203';
        ctx.fillStyle = trimmed;
        if (ctx.fillStyle === '#010203' && trimmed !== '#010203') {
          ctx.fillStyle = '#fefdfc';
          ctx.fillStyle = trimmed;
          if (ctx.fillStyle === '#fefdfc') return setRgbCache(trimmed, null);
        }
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillRect(0, 0, 1, 1);
        const data = ctx.getImageData(0, 0, 1, 1).data;
        if (!data || data[3] <= 5) return setRgbCache(trimmed, null);
        return setRgbCache(trimmed, { r: data[0], g: data[1], b: data[2], a: data[3] / 255 });
      } catch {
        return null;
      }
    }
    return null;
  }

  function isNearColor(c1, c2, tol = 26) {
    if (!c1 || !c2) return false;
    return (
      Math.abs(c1.r - c2.r) <= tol &&
      Math.abs(c1.g - c2.g) <= tol &&
      Math.abs(c1.b - c2.b) <= tol
    );
  }

  function isNeutralSurface(rgb, theme) {
    if (!rgb) return false;
    const chroma = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
    if (chroma > 24) return false;
    const lum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
    return theme === 'light' ? lum >= 225 : lum <= 45;
  }

  function detectTheme() {
    const docEl = document.documentElement;
    if (!docEl) return 'dark';
    if (docEl.classList?.contains('dark') || document.body?.classList?.contains('dark')) return 'dark';
    if (docEl.classList?.contains('light') || document.body?.classList?.contains('light')) return 'light';
    const dataTheme = String(docEl.getAttribute?.('data-theme') || '').toLowerCase();
    if (dataTheme === 'dark' || dataTheme === 'light') return dataTheme;
    const scheme = String(getComputedStyleSafe(docEl)?.colorScheme || '').toLowerCase();
    if (scheme.includes('dark') && !scheme.includes('light')) return 'dark';
    if (scheme.includes('light') && !scheme.includes('dark')) return 'light';
    const bodyRgb = parseRgb(getComputedStyleSafe(document.body)?.backgroundColor || '');
    if (bodyRgb) {
      const lum = 0.299 * bodyRgb.r + 0.587 * bodyRgb.g + 0.114 * bodyRgb.b;
      return lum < 128 ? 'dark' : 'light';
    }
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
  }

  function resolveActiveSlotKey(theme) {
    return settings.imagePairing === 'separate' ? theme : 'shared';
  }

  function resolveActiveSlot(theme) {
    return slotImages.get(resolveActiveSlotKey(theme)) || null;
  }

  function collectCanvasBaseColors(host) {
    const colors = [];
    const pushRgb = rgb => {
      if (rgb && !colors.some(existing => isNearColor(existing, rgb, 4))) colors.push(rgb);
    };
    pushRgb(parseRgb(getComputedStyleSafe(host)?.backgroundColor || ''));
    if (document.body) pushRgb(parseRgb(getComputedStyleSafe(document.body)?.backgroundColor || ''));
    if (document.documentElement) {
      pushRgb(parseRgb(getComputedStyleSafe(document.documentElement)?.getPropertyValue?.('--background') || ''));
    }
    for (const child of Array.from(host.children || [])) {
      if (isProtectedElement(child)) continue;
      const st = getComputedStyleSafe(child);
      if (!st || hasVisibleChrome(st)) continue;
      const rgb = parseRgb(st.backgroundColor || '');
      if (rgb) {
        pushRgb(rgb);
        break;
      }
    }
    return colors;
  }

  function isExcludedPath() {
    const pathname = String(globalThis.location?.pathname || '');
    for (const prefix of EXCLUDED_ROUTES) {
      if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return true;
    }
    return false;
  }

  function discoverHosts() {
    const primary = Array.from(document.querySelectorAll?.('[data-testid="conversation-view"]') || []);
    if (primary.length > 0) return primary;
    if (isExcludedPath()) return [];
    const composer = document.querySelector?.('[data-testid="agent-input-box"]');
    if (!composer) return [];
    let cur = composer.parentElement;
    let fallback = null;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const hasSidebar = Boolean(cur.querySelector?.('[data-testid="sidebar-navigation-items"]'));
      const hasOverview = Boolean(cur.querySelector?.('[data-testid="overview-panel"]'));
      const hasTitlebar = Boolean(cur.querySelector?.('[data-testid="pane-titlebar-toolbar"],[data-testid="breadcrumb-segment"]'));
      const hasAuxSplit = cur.getAttribute?.('data-testid') === 'aux-pane-split' || Boolean(cur.querySelector?.('[data-testid="aux-pane-split"]'));
      if (hasSidebar || hasTitlebar || hasAuxSplit) {
        break;
      }
      if (!hasOverview && (cur.tagName === 'MAIN' || cur.tagName === 'SECTION' || cur.tagName === 'DIV')) {
        fallback = cur;
        if (cur.tagName === 'MAIN') break;
      }
      cur = cur.parentElement;
    }
    return fallback ? [fallback] : [];
  }

  function isProtectedElement(el) {
    if (!el || el.nodeType !== 1) return true;
    if (INTERACTIVE_OR_MEDIA_TAGS.has(el.tagName)) return true;
    if (el.getAttribute?.('contenteditable') === 'true' || el.isContentEditable) return true;
    if (el.hasAttribute?.(LAYER_ATTR)) return true;
    try {
      if (typeof el.matches === 'function' && el.matches(PROTECTED_SELECTOR_QUERY)) return true;
      if (typeof el.closest === 'function' && el.closest(PROTECTED_SELECTOR_QUERY)) return true;
    } catch {}
    return false;
  }

  function isResponseContainer(el) {
    try {
      if (typeof el.matches === 'function' && el.matches(RESPONSE_CONTAINER_QUERY)) return true;
      if (typeof el.closest === 'function' && el.closest(RESPONSE_CONTAINER_QUERY)) return true;
    } catch {}
    return false;
  }

  function hasBorderOrOutline(style) {
    if (!style) return false;
    const widths = [
      parseFloat(style.borderTopWidth || '0'),
      parseFloat(style.borderRightWidth || '0'),
      parseFloat(style.borderBottomWidth || '0'),
      parseFloat(style.borderLeftWidth || '0')
    ];
    if (widths.some(w => Number.isFinite(w) && w > 0)) {
      if (parseRgb(style.borderTopColor || style.borderColor || '')) return true;
    }
    const outlineStyle = String(style.outlineStyle || '').trim().toLowerCase();
    const outlineWidth = parseFloat(style.outlineWidth || '0');
    if (outlineStyle && outlineStyle !== 'none' && Number.isFinite(outlineWidth) && outlineWidth > 0) {
      return true;
    }
    return false;
  }

  function hasVisibleChrome(style) {
    if (!style) return false;
    if (hasBorderOrOutline(style)) return true;
    const shadow = String(style.boxShadow || '').trim().toLowerCase();
    if (shadow && shadow !== 'none') return true;
    return false;
  }

  function hasBoxShadow(style) {
    const shadow = String(style?.boxShadow || '').trim().toLowerCase();
    return Boolean(shadow && shadow !== 'none');
  }

  function isRoundedInputCardContainer(el, style) {
    if (!style) return false;
    const radius = parseFloat(style.borderTopLeftRadius || style.borderRadius || '0');
    if (!Number.isFinite(radius) || radius < 10) return false;
    return Boolean(el.querySelector?.('[contenteditable="true"], textarea'));
  }

  function isInsideInputCard(el, host) {
    const composer = el.closest?.('[data-testid="agent-input-box"]') || null;
    if (!composer) return false;
    let cur = el;
    while (cur && cur !== composer && cur !== host) {
      const st = getComputedStyleSafe(cur);
      if (hasVisibleChrome(st) || isRoundedInputCardContainer(cur, st)) return true;
      cur = cur.parentElement;
    }
    if (el === composer) {
      const compSt = getComputedStyleSafe(el);
      if (hasVisibleChrome(compSt)) return true;
    }
    return false;
  }

  function getRectSafe(el) {
    try {
      return typeof el?.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    } catch {
      return null;
    }
  }

  function probeComposerTopStack(host) {
    if (typeof document.elementsFromPoint !== 'function') return [];
    const composer = host.querySelector?.('[data-testid="agent-input-box"]') || document.querySelector?.('[data-testid="agent-input-box"]');
    const hostRect = getRectSafe(host);
    const compRect = getRectSafe(composer);
    if (!hostRect || !compRect || hostRect.width <= 0 || hostRect.height <= 0 || compRect.width <= 0) {
      return [];
    }
    const sig = `${Math.round(hostRect.width)}x${Math.round(hostRect.height)}:${Math.round(compRect.top)}:${Math.round(compRect.width)}x${Math.round(compRect.height)}`;
    const now = Date.now();
    const cached = lastProbeByHost.get(host);
    if (cached && cached.sig === sig && (now - cached.at) < PROBE_THROTTLE_MS) {
      return cached.result;
    }
    const leftX = hostRect.left + Math.min(80, hostRect.width * 0.12);
    const midX = hostRect.left + hostRect.width * 0.5;
    const aboveY = Math.max(hostRect.top + 4, compRect.top - 14);
    const edgeY = compRect.top + 2;
    const points = [
      [leftX, aboveY],
      [midX, aboveY],
      [leftX, edgeY]
    ];
    const seen = new Set();
    const out = [];
    for (const [x, y] of points) {
      let hits = [];
      try { hits = document.elementsFromPoint(x, y) || []; } catch { hits = []; }
      for (const el of hits) {
        if (!el || el.nodeType !== 1 || seen.has(el) || el === document.body || el === document.documentElement) continue;
        seen.add(el);
        const r = getRectSafe(el);
        const st = getComputedStyleSafe(el);
        const bst = getComputedStyleSafe(el, '::before');
        const ast = getComputedStyleSafe(el, '::after');
        out.push({
          tag: el.tagName.toLowerCase(),
          testid: el.getAttribute?.('data-testid') || '',
          w: Math.round(r?.width || 0),
          h: Math.round(r?.height || 0),
          top: Math.round(r?.top || 0),
          bottom: Math.round(r?.bottom || 0),
          pos: st?.position || '',
          z: st?.zIndex || '',
          bg: st?.backgroundColor || '',
          bgImg: String(st?.backgroundImage || '').slice(0, 120),
          shadow: String(st?.boxShadow || '').slice(0, 120),
          mask: String(st?.maskImage || st?.webkitMaskImage || '').slice(0, 120),
          backdrop: String(st?.backdropFilter || '').slice(0, 80),
          pe: st?.pointerEvents || '',
          beforeBg: bst?.backgroundColor || '',
          beforeBgImg: String(bst?.backgroundImage || '').slice(0, 100),
          afterBg: ast?.backgroundColor || '',
          afterBgImg: String(ast?.backgroundImage || '').slice(0, 100),
          insideHost: Boolean(host.contains?.(el)),
          insideComposer: Boolean(composer?.contains?.(el))
        });
        if (out.length >= 15) {
          lastProbeByHost.set(host, { at: now, sig, result: out });
          return out;
        }
      }
    }
    lastProbeByHost.set(host, { at: now, sig, result: out });
    return out;
  }

  function isFadeOrSpacerStrip(el, style, rect, hostRect, composer, inComposerDock) {
    if (!style || hasVisibleChrome(style)) return false;
    const bgImg = String(style.backgroundImage || '').toLowerCase();
    if (!bgImg.includes('gradient')) return false;
    if ((el.textContent || '').trim().length === 0) return true;
    if (inComposerDock || (composer && (el === composer || el.contains?.(composer)))) return true;
    if (hostRect && hostRect.width > 200 && rect && rect.width >= hostRect.width * 0.45 && rect.height > 0 && rect.height <= 180) {
      return true;
    }
    return false;
  }

  function shouldHidePseudoFade(pseudoStyle, theme, inComposerBand = false) {
    if (!pseudoStyle) return false;
    const content = String(pseudoStyle.content || '').trim();
    if (!content || content === 'none' || content === 'normal') return false;
    const bgImg = String(pseudoStyle.backgroundImage || '').toLowerCase();
    if (bgImg.includes('gradient')) return true;
    if ((inComposerBand || pseudoStyle.pointerEvents === 'none') && !hasBorderOrOutline(pseudoStyle)) {
      const rgb = parseRgb(pseudoStyle.backgroundColor || '');
      if (rgb && isNeutralSurface(rgb, theme)) return true;
      if (inComposerBand && hasBoxShadow(pseudoStyle)) return true;
    }
    return false;
  }

  function saveInlineStyle(el) {
    if (savedInlineStyles.has(el) || !el.style) return;
    savedInlineStyles.set(el, {
      bgColor: el.style.getPropertyValue?.('background-color') || '',
      bgColorPrio: el.style.getPropertyPriority?.('background-color') || '',
      bgImage: el.style.getPropertyValue?.('background-image') || '',
      bgImagePrio: el.style.getPropertyPriority?.('background-image') || '',
      boxShadow: el.style.getPropertyValue?.('box-shadow') || '',
      boxShadowPrio: el.style.getPropertyPriority?.('box-shadow') || ''
    });
  }

  function restoreInlineStyle(el) {
    const saved = savedInlineStyles.get(el);
    if (!saved || !el.style) return;
    if (saved.bgColor) el.style.setProperty?.('background-color', saved.bgColor, saved.bgColorPrio);
    else el.style.removeProperty?.('background-color');
    if (saved.bgImage) el.style.setProperty?.('background-image', saved.bgImage, saved.bgImagePrio);
    else el.style.removeProperty?.('background-image');
    if (saved.boxShadow) el.style.setProperty?.('box-shadow', saved.boxShadow, saved.boxShadowPrio);
    else el.style.removeProperty?.('box-shadow');
    savedInlineStyles.delete(el);
  }

  function applyInlinePassthrough(el, kind) {
    saveInlineStyle(el);
    if (kind === 'fade') {
      el.setAttribute(FADE_STRIP_ATTR, 'true');
      el.style?.setProperty?.('background-color', 'transparent', 'important');
      el.style?.setProperty?.('background-image', 'none', 'important');
      el.style?.setProperty?.('box-shadow', 'none', 'important');
    } else {
      el.setAttribute(PASSTHROUGH_ATTR, 'true');
      el.style?.setProperty?.('background-color', 'transparent', 'important');
    }
  }

  function clearPassthroughMarks(scope = document) {
    const sel = `[${PASSTHROUGH_ATTR}],[${FADE_STRIP_ATTR}],[${HIDE_BEFORE_ATTR}],[${HIDE_AFTER_ATTR}]`;
    for (const el of Array.from(scope.querySelectorAll?.(sel) || [])) {
      el.removeAttribute(PASSTHROUGH_ATTR);
      el.removeAttribute(FADE_STRIP_ATTR);
      el.removeAttribute(HIDE_BEFORE_ATTR);
      el.removeAttribute(HIDE_AFTER_ATTR);
      restoreInlineStyle(el);
    }
  }

  /**
   * Collect candidate layout elements under host via pruned TreeWalker/DFS,
   * rejecting protected surfaces, AI response subtrees, and input card internals.
   */
  function collectCandidateElements(host) {
    const isRejectedSubtree = node => {
      if (!node || node.nodeType !== 1) return true;
      if (node === host) return false;
      if (isProtectedElement(node) || isResponseContainer(node)) return true;
      if (isInsideInputCard(node, host)) return true;
      return false;
    };

    const out = [];
    if (typeof document.createTreeWalker === 'function') {
      const FILTER_ACCEPT = globalThis.NodeFilter?.FILTER_ACCEPT ?? 1;
      const FILTER_REJECT = globalThis.NodeFilter?.FILTER_REJECT ?? 2;
      const FILTER_SKIP = globalThis.NodeFilter?.FILTER_SKIP ?? 3;
      const SHOW_ELEMENT = globalThis.NodeFilter?.SHOW_ELEMENT ?? 1;
      const walker = document.createTreeWalker(host, SHOW_ELEMENT, {
        acceptNode(node) {
          if (node === host) return FILTER_SKIP;
          if (isRejectedSubtree(node)) return FILTER_REJECT;
          return SCAN_TAGS.has(node.tagName) ? FILTER_ACCEPT : FILTER_SKIP;
        }
      });
      let cur;
      while ((cur = walker.nextNode())) {
        out.push(cur);
      }
      return out;
    }

    const walk = parent => {
      for (const child of Array.from(parent.children || [])) {
        if (isRejectedSubtree(child)) continue;
        if (SCAN_TAGS.has(child.tagName)) out.push(child);
        walk(child);
      }
    };
    walk(host);
    return out;
  }

  /**
   * Scan descendants overlapping the band just above the composer for white/dark fade strips,
   * neutral solid strips, pseudo-element overlays, and borderless empty-element upward shadows.
   */
  function scanComposerTopOverlays(host, composer, theme, hostRect, candidates = null) {
    if (!composer || !hostRect || hostRect.width <= 0) return { marked: 0, overlays: [] };
    const compRect = getRectSafe(composer);
    if (!compRect || !Number.isFinite(compRect.top) || compRect.width <= 0) {
      return { marked: 0, overlays: [] };
    }
    const bandTop = compRect.top - 72;
    const bandBottom = compRect.top + 14;
    const minWidth = hostRect.width * 0.45;
    const descendants = candidates || collectCandidateElements(host);
    let marked = 0;
    const overlays = [];

    const recordOverlay = (el, rect, kind, styleObj) => {
      if (overlays.length >= 12) return;
      overlays.push({
        tag: el.tagName.toLowerCase(),
        testid: el.getAttribute?.('data-testid') || '',
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        top: Math.round(rect.top),
        bottom: Math.round(Number.isFinite(rect.bottom) ? rect.bottom : rect.top + rect.height),
        kind,
        pe: styleObj?.pointerEvents || '',
        bg: styleObj?.backgroundColor || '',
        bgImg: String(styleObj?.backgroundImage || '').slice(0, 80),
        shadow: String(styleObj?.boxShadow || '').slice(0, 80)
      });
    };

    for (const el of descendants) {
      if (el === host || isProtectedElement(el) || isResponseContainer(el)) continue;
      if (isInsideInputCard(el, host)) continue;
      const rect = getRectSafe(el);
      if (!rect || !Number.isFinite(rect.top) || rect.width < minWidth || rect.height <= 0 || rect.height > 140) {
        continue;
      }
      const rBottom = Number.isFinite(rect.bottom) ? rect.bottom : (rect.top + rect.height);
      if (rect.top > bandBottom || rBottom < bandTop) continue;

      const style = getComputedStyleSafe(el);
      if (!style) continue;

      const beforeStyle = getComputedStyleSafe(el, '::before');
      if (shouldHidePseudoFade(beforeStyle, theme, true) && !el.hasAttribute(HIDE_BEFORE_ATTR)) {
        el.setAttribute(HIDE_BEFORE_ATTR, 'true');
        marked++;
        recordOverlay(el, rect, 'before', beforeStyle);
      }

      const afterStyle = getComputedStyleSafe(el, '::after');
      if (shouldHidePseudoFade(afterStyle, theme, true) && !el.hasAttribute(HIDE_AFTER_ATTR)) {
        el.setAttribute(HIDE_AFTER_ATTR, 'true');
        marked++;
        recordOverlay(el, rect, 'after', afterStyle);
      }

      if (hasBorderOrOutline(style)) continue;

      const isEmpty = (el.textContent || '').trim().length === 0;
      const bgImg = String(style.backgroundImage || '').toLowerCase();
      const hasGradient = bgImg.includes('gradient');
      const bgRgb = parseRgb(style.backgroundColor || '');
      const isNeutralEmpty = Boolean(isEmpty && bgRgb && isNeutralSurface(bgRgb, theme));
      const isShadowStrip = Boolean(isEmpty && hasBoxShadow(style));

      if ((hasGradient && (isEmpty || !hasBoxShadow(style))) || isNeutralEmpty || isShadowStrip) {
        if (!el.hasAttribute(FADE_STRIP_ATTR)) {
          applyInlinePassthrough(el, 'fade');
          marked++;
        }
        const kind = isShadowStrip && !hasGradient && !isNeutralEmpty
          ? 'shadow'
          : (hasGradient ? 'gradient' : 'neutral-strip');
        recordOverlay(el, rect, kind, style);
      }
    }

    return { marked, overlays };
  }

  function scanPassthrough(host, active, theme) {
    if (!active) return { marked: 0, opaqueLargeChildren: [], fadeElements: [], composerBandOverlays: [] };
    const baseColors = collectCanvasBaseColors(host);
    const hostRect = getRectSafe(host);
    const composer = host.querySelector?.('[data-testid="agent-input-box"]') || null;
    const descendants = collectCandidateElements(host);
    const bandScan = scanComposerTopOverlays(host, composer, theme, hostRect, descendants);
    let marked = bandScan.marked;
    const opaqueLargeChildren = [];
    const fadeElements = [];

    const recordFade = (el, rect, kind, styleObj) => {
      if (fadeElements.length >= 10) return;
      fadeElements.push({
        tag: el.tagName.toLowerCase(),
        testid: el.getAttribute?.('data-testid') || '',
        w: rect ? Math.round(rect.width) : 0,
        h: rect ? Math.round(rect.height) : 0,
        kind,
        bg: styleObj?.backgroundColor || '',
        bgImg: String(styleObj?.backgroundImage || '').slice(0, 80)
      });
    };

    for (const el of descendants) {
      if (el === host || isProtectedElement(el) || isResponseContainer(el)) continue;
      if (isInsideInputCard(el, host)) continue;

      const style = getComputedStyleSafe(el);
      if (!style) continue;
      const rect = getRectSafe(el);
      const inComposerDock = Boolean(composer && (el === composer || composer.contains?.(el)));

      const beforeStyle = getComputedStyleSafe(el, '::before');
      if (!el.hasAttribute(HIDE_BEFORE_ATTR) && shouldHidePseudoFade(beforeStyle, theme, false)) {
        el.setAttribute(HIDE_BEFORE_ATTR, 'true');
        marked++;
        recordFade(el, rect, 'before', beforeStyle);
      }

      const afterStyle = getComputedStyleSafe(el, '::after');
      if (!el.hasAttribute(HIDE_AFTER_ATTR) && shouldHidePseudoFade(afterStyle, theme, false)) {
        el.setAttribute(HIDE_AFTER_ATTR, 'true');
        marked++;
        recordFade(el, rect, 'after', afterStyle);
      }

      if (el.hasAttribute(FADE_STRIP_ATTR)) {
        recordFade(el, rect, 'fade', style);
        continue;
      }

      if (isFadeOrSpacerStrip(el, style, rect, hostRect, composer, inComposerDock)) {
        applyInlinePassthrough(el, 'fade');
        marked++;
        recordFade(el, rect, 'fade', style);
        continue;
      }

      const hasChrome = hasVisibleChrome(style);
      const bgRgb = parseRgb(style.backgroundColor || '');

      if (hasChrome) {
        if (bgRgb && rect && rect.width >= 200 && rect.height >= 120 && opaqueLargeChildren.length < 10) {
          opaqueLargeChildren.push({
            tag: el.tagName.toLowerCase(),
            testid: el.getAttribute?.('data-testid') || '',
            w: Math.round(rect.width),
            h: Math.round(rect.height),
            bg: style.backgroundColor || '',
            reason: 'chrome'
          });
        }
        continue;
      }

      if (!bgRgb) continue;

      if (inComposerDock) {
        const isSafeDockWrapper = Boolean(
          el === composer ||
          (el.textContent || '').trim().length === 0 ||
          (rect && hostRect && hostRect.width > 200 && rect.width >= hostRect.width * 0.65 && rect.height <= 160)
        );
        if (isSafeDockWrapper) {
          applyInlinePassthrough(el, 'bg');
          marked++;
          recordFade(el, rect, 'bg', style);
        }
        continue;
      }

      const matchesBase = baseColors.some(base => isNearColor(bgRgb, base, 26));
      const isLargeShell = Boolean(
        hostRect && hostRect.width > 200 && hostRect.height > 200 &&
        rect && rect.width >= hostRect.width * 0.7 && rect.height >= hostRect.height * 0.5
      );
      const isWideEmptyBar = Boolean(
        hostRect && hostRect.width > 200 &&
        rect && rect.width >= hostRect.width * 0.55 && rect.height > 0 && rect.height <= 96 &&
        (el.textContent || '').trim().length === 0 &&
        isNeutralSurface(bgRgb, theme)
      );

      if (matchesBase || isLargeShell || isWideEmptyBar) {
        applyInlinePassthrough(el, 'bg');
        marked++;
        if (isWideEmptyBar) recordFade(el, rect, 'bg', style);
      } else if (rect && rect.width >= 200 && rect.height >= 120 && opaqueLargeChildren.length < 10) {
        opaqueLargeChildren.push({
          tag: el.tagName.toLowerCase(),
          testid: el.getAttribute?.('data-testid') || '',
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          bg: style.backgroundColor || '',
          reason: 'distinct-bg'
        });
      }
    }
    return { marked, opaqueLargeChildren, fadeElements, composerBandOverlays: bandScan.overlays };
  }

  function usesPseudoContent(host) {
    for (const pseudo of ['::before', '::after']) {
      const style = getComputedStyleSafe(host, pseudo);
      const content = String(style?.content || '').trim();
      if (content && content !== 'none' && content !== 'normal') {
        return true;
      }
    }
    return false;
  }

  function ensureFallbackLayer(host) {
    let layer = host.querySelector?.(`:scope > [${LAYER_ATTR}="true"]`) ||
      Array.from(host.children || []).find(child => child.hasAttribute?.(LAYER_ATTR));
    if (!layer) {
      layer = document.createElement('div');
      layer.setAttribute(LAYER_ATTR, 'true');
      layer.setAttribute('aria-hidden', 'true');
      const img = document.createElement('div');
      img.className = 'agy-canvas-bg-img';
      const veil = document.createElement('div');
      veil.className = 'agy-canvas-bg-veil';
      layer.append(img, veil);
      host.prepend(layer);
    }
    return layer;
  }

  function removeFallbackLayer(host) {
    for (const child of Array.from(host.children || [])) {
      if (child.hasAttribute?.(LAYER_ATTR)) child.remove();
    }
  }

  function isAnimationPaused(imageEntry) {
    if (!imageEntry || !imageEntry.isAnimatedCandidate) return false;
    const animCfg = settings.animation || {};
    const pauseOnBlur = animCfg.pauseOnBlur !== false;
    const respectReducedMotion = animCfg.respectReducedMotion !== false;
    if (respectReducedMotion && reducedMotion) return true;
    if (pauseOnBlur && (docHidden || windowBlurred)) return true;
    return false;
  }

  function activeImageUrl(imageEntry, paused = false) {
    if (!imageEntry) return '';
    if (paused) {
      if (imageEntry.staticBlobUrl) return imageEntry.staticBlobUrl;
      if (imageEntry.staticDataUrl) return imageEntry.staticDataUrl;
    }
    return imageEntry.useDataUrl ? (imageEntry.dataUrl || '') : (imageEntry.blobUrl || '');
  }

  function applyRootTokens(theme, activeImage, { animationPaused = false } = {}) {
    const docEl = document.documentElement;
    const rootStyle = docEl?.style;
    if (!rootStyle) return;
    const profile = settings[theme] || settings.dark || DEFAULT_SETTINGS[theme] || DEFAULT_SETTINGS.dark;
    const mode = settings.mode === 'watermark' ? 'watermark' : 'cover';
    const isAmbient = settings.backgroundSource === 'ambient';
    const url = activeImageUrl(activeImage, animationPaused);
    const enabled = Boolean(settings.enabled && (isAmbient || url));
    const maxCap = settings.unlockUnsafeRange ? 100 : (mode === 'watermark' ? 75 : 60);
    const visibility = Math.max(0, Math.min(maxCap, Number(profile.visibility) ?? 42));
    const blur = Math.max(0, Math.min(24, Number(profile.blur) || 0));
    const saturate = Math.max(0, Math.min(120, Number(profile.saturate) ?? 100));
    const brightness = Math.max(40, Math.min(130, Number(profile.brightness) ?? 100));
    const contrast = Math.max(80, Math.min(135, Number(profile.contrast) ?? 100));
    const posX = Math.max(0, Math.min(100, Number(profile.positionX) ?? 50));
    const posY = Math.max(0, Math.min(100, Number(profile.positionY) ?? 35));
    const scale = Math.max(100, Math.min(200, Math.round(Number(profile.scale) || 100)));
    const flipX = Boolean(profile.flipX);
    const centerVeil = Math.max(0, Math.min(60, Number(profile.centerVeil) ?? 0));
    const readingBackdrop = Math.max(0, Math.min(85, Number(profile.readingBackdrop) ?? 18));
    const blendMode = BLEND_MODES.has(profile.blendMode) ? profile.blendMode : 'normal';
    const corner = CORNER_ANCHORS[profile.watermarkCorner] ? profile.watermarkCorner : 'right-side';
    const anchor = CORNER_ANCHORS[corner];
    const wmSize = Math.max(18, Math.min(75, Number(profile.watermarkSize) || 54));
    const wmFeather = Math.max(15, Math.min(85, Number(profile.watermarkFeather) || 40));
    const wmSolid = Math.max(10, Math.min(85, 100 - wmFeather));
    const material = settings.surfaceMaterial || {};
    const cardOpacity = Math.max(75, Math.min(100, Math.round(Number(material.cardOpacity) ?? 100)));
    const cardBlur = Math.max(0, Math.min(24, Math.round(Number(material.cardBlur) ?? 12)));
    const edgeVignette = Math.max(0, Math.min(60, Math.round(Number(material.edgeVignette) || 0)));

    if (!enabled) {
      if (docEl.hasAttribute?.(ACTIVE_ATTR)) docEl.removeAttribute?.(ACTIVE_ATTR);
      rootStyle.setProperty('--agy-bg-image', 'none');
      rootStyle.setProperty('--agy-bg-opacity', '0');
      rootStyle.setProperty('--agy-bg-size', 'cover');
      rootStyle.setProperty('--agy-bg-pos', `${posX}% ${posY}%`);
      rootStyle.setProperty('--agy-bg-repeat', 'no-repeat');
    } else if (isAmbient) {
      if (docEl.getAttribute?.(ACTIVE_ATTR) !== 'true') docEl.setAttribute?.(ACTIVE_ATTR, 'true');
      const ambientCss = buildAmbientCss({ ...(settings.ambient || {}), opacity: 100 }, theme);
      const ambientOpacity = Math.max(0, Math.min(100, Number(settings.ambient?.opacity) ?? 45));
      rootStyle.setProperty('--agy-bg-image', ambientCss.backgroundImage);
      rootStyle.setProperty('--agy-bg-size', ambientCss.backgroundSize);
      rootStyle.setProperty('--agy-bg-pos', ambientCss.backgroundPosition);
      rootStyle.setProperty('--agy-bg-repeat', ambientCss.backgroundRepeat);
      rootStyle.setProperty('--agy-bg-opacity', (ambientOpacity / 100).toFixed(3));
    } else {
      if (docEl.getAttribute?.(ACTIVE_ATTR) !== 'true') docEl.setAttribute?.(ACTIVE_ATTR, 'true');
      rootStyle.setProperty('--agy-bg-image', `url("${url}")`);
      rootStyle.setProperty('--agy-bg-size', 'cover');
      rootStyle.setProperty('--agy-bg-pos', `${posX}% ${posY}%`);
      rootStyle.setProperty('--agy-bg-repeat', 'no-repeat');
      rootStyle.setProperty('--agy-bg-opacity', (visibility / 100).toFixed(3));
    }

    const isNeutralFilter = blur === 0 && saturate === 100 && brightness === 100 && contrast === 100;
    const filterValue = isNeutralFilter
      ? 'none'
      : `blur(${blur}px) saturate(${saturate}%) brightness(${brightness}%) contrast(${contrast}%)`;
    rootStyle.setProperty('--agy-bg-fallback-base', theme === 'light' ? '#ffffff' : '#0b0f17');
    rootStyle.setProperty('--agy-bg-filter', filterValue);
    rootStyle.setProperty('--agy-bg-blur', `${blur}px`);
    rootStyle.setProperty('--agy-bg-blur-pad', `${Math.ceil(blur * 2.2)}px`);
    rootStyle.setProperty('--agy-bg-saturate', `${saturate}%`);
    rootStyle.setProperty('--agy-bg-brightness', `${brightness}%`);
    rootStyle.setProperty('--agy-bg-contrast', `${contrast}%`);
    rootStyle.setProperty('--agy-bg-blend', blendMode);
    rootStyle.setProperty('--agy-bg-pos-x', `${posX}%`);
    rootStyle.setProperty('--agy-bg-pos-y', `${posY}%`);
    rootStyle.setProperty('--agy-bg-scale', (scale / 100).toFixed(3));
    rootStyle.setProperty('--agy-bg-flip-x', flipX ? '-1' : '1');
    rootStyle.setProperty('--agy-bg-center-veil', `${centerVeil}%`);
    rootStyle.setProperty('--agy-bg-vignette', `${edgeVignette}%`);
    rootStyle.setProperty('--agy-bg-reading-backdrop', `${readingBackdrop}%`);
    rootStyle.setProperty('--agy-bg-card-opacity', `${cardOpacity}%`);
    rootStyle.setProperty('--agy-bg-card-blur', `${cardBlur}px`);
    rootStyle.setProperty('--agy-bg-wm-size', `${wmSize}%`);
    rootStyle.setProperty('--agy-bg-wm-bg-pos', anchor.pos);
    rootStyle.setProperty('--agy-bg-wm-origin', anchor.origin);
    rootStyle.setProperty('--agy-bg-wm-solid', `${wmSolid}%`);
  }

  function clearRootTokens() {
    const docEl = document.documentElement;
    if (docEl?.hasAttribute?.(ACTIVE_ATTR)) docEl.removeAttribute?.(ACTIVE_ATTR);
    const rootStyle = docEl?.style;
    if (!rootStyle) return;
    for (const prop of [
      '--agy-bg-image', '--agy-bg-size', '--agy-bg-pos', '--agy-bg-repeat',
      '--agy-bg-opacity', '--agy-bg-fallback-base', '--agy-bg-filter', '--agy-bg-blur', '--agy-bg-blur-pad',
      '--agy-bg-saturate', '--agy-bg-brightness', '--agy-bg-contrast', '--agy-bg-blend',
      '--agy-bg-pos-x', '--agy-bg-pos-y', '--agy-bg-scale', '--agy-bg-flip-x',
      '--agy-bg-center-veil', '--agy-bg-vignette', '--agy-bg-reading-backdrop',
      '--agy-bg-card-opacity', '--agy-bg-card-blur',
      '--agy-bg-wm-size', '--agy-bg-wm-bg-pos', '--agy-bg-wm-origin', '--agy-bg-wm-solid'
    ]) {
      rootStyle.removeProperty(prop);
    }
  }

  function syncHostViewportAnchor(host, hostRect) {
    if (!host?.style) return;
    const viewportH = Number(
      globalThis.innerHeight || globalThis.window?.innerHeight || document.documentElement?.clientHeight || 0
    );
    if (
      viewportH > 300 &&
      hostRect &&
      hostRect.height >= viewportH * 0.65 &&
      hostRect.top >= 0 &&
      hostRect.top <= 120 &&
      hostRect.bottom <= viewportH + 4
    ) {
      const topPad = `${Math.round(hostRect.top)}px`;
      const bottomPad = `${Math.max(0, Math.round(viewportH - hostRect.bottom))}px`;
      if (host.style.getPropertyValue?.('--agy-bg-anchor-top') !== topPad) {
        host.style.setProperty('--agy-bg-anchor-top', topPad);
      }
      if (host.style.getPropertyValue?.('--agy-bg-anchor-bottom') !== bottomPad) {
        host.style.setProperty('--agy-bg-anchor-bottom', bottomPad);
      }
    } else {
      host.style.removeProperty?.('--agy-bg-anchor-top');
      host.style.removeProperty?.('--agy-bg-anchor-bottom');
    }
  }

  function clearHostMarks(keepHosts = new Set()) {
    for (const el of Array.from(document.querySelectorAll?.(`[${HOST_ATTR}]`) || [])) {
      if (keepHosts.has(el)) continue;
      el.removeAttribute(HOST_ATTR);
      el.removeAttribute(REL_ATTR);
      el.removeAttribute(SOLID_ATTR);
      el.removeAttribute(LAYER_MODE_ATTR);
      el.removeAttribute(MODE_ATTR);
      el.removeAttribute(SOURCE_ATTR);
      el.removeAttribute(CORNER_ATTR);
      el.removeAttribute(CENTER_VEIL_ATTR);
      el.removeAttribute(VIGNETTE_ATTR);
      el.removeAttribute(READING_BACKDROP_ATTR);
      el.removeAttribute(READING_STYLE_ATTR);
      el.removeAttribute(TEXT_SHADOW_ATTR);
      el.removeAttribute(GLASS_ATTR);
      el.style?.removeProperty?.('--agy-bg-anchor-top');
      el.style?.removeProperty?.('--agy-bg-anchor-bottom');
      removeFallbackLayer(el);
    }
  }

  function ensureStyleElement() {
    if (styleEl && styleEl.isConnected) return styleEl;
    if (!document.head || typeof document.createElement !== 'function') return null;
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, VERSION);
    styleEl.textContent = buildStylesheet();
    document.head.append(styleEl);
    return styleEl;
  }

  function syncCustomStyleElement(active) {
    const rawCss = typeof settings.customCss === 'string'
      ? settings.customCss.replace(/<\/style/gi, '').trim()
      : '';
    const shouldMount = Boolean(active && rawCss);
    if (!shouldMount) {
      try { customStyleEl?.remove?.(); } catch {}
      customStyleEl = null;
      return;
    }
    if (!document.head || typeof document.createElement !== 'function') return;
    if (!customStyleEl || !customStyleEl.isConnected) {
      customStyleEl = document.createElement('style');
      customStyleEl.setAttribute(CUSTOM_STYLE_ATTR, 'true');
      document.head.append(customStyleEl);
    }
    if (customStyleEl.textContent !== rawCss) {
      customStyleEl.textContent = rawCss;
    }
  }

  function applyNow() {
    if (disposed) return lastStatus;
    debounceFirstQueuedAt = 0;
    ensureStyleElement();
    const theme = detectTheme();
    const currentRoutePath = String(globalThis.location?.pathname || '');
    lastAppliedPathname = currentRoutePath;
    const activeSlot = resolveActiveSlotKey(theme);
    const activeImage = resolveActiveSlot(theme);
    const isAmbient = settings.backgroundSource === 'ambient';
    const animationPaused = !isAmbient && isAnimationPaused(activeImage);
    const url = activeImageUrl(activeImage, animationPaused);
    const active = Boolean(settings.enabled && (isAmbient || url));

    const hosts = active ? discoverHosts() : [];

    applyRootTokens(theme, activeImage, { animationPaused });
    syncCustomStyleElement(active);
    clearPassthroughMarks(document);

    const rootOpacity = document.documentElement?.style?.getPropertyValue?.('--agy-bg-opacity') || '0';
    const rootBlendMode = document.documentElement?.style?.getPropertyValue?.('--agy-bg-blend') || 'normal';
    const imageSourceKind = isAmbient
      ? 'ambient'
      : (activeImage ? (animationPaused && (activeImage.staticBlobUrl || activeImage.staticDataUrl) ? 'static-paused' : (activeImage.useDataUrl ? 'data' : 'blob')) : 'none');
    const imageProbeState = activeImage ? (activeImage.probeState || 'pending') : 'none';

    if (!active) {
      lastAppliedHosts = new Set();
      clearHostMarks(new Set());
      lastStatus = {
        version: VERSION,
        healthy: true,
        activeTheme: theme,
        currentRoutePath,
        hostCount: 0,
        passthroughCount: 0,
        hasActiveImage: Boolean(url),
        diagnostics: {
          version: VERSION,
          urlPath: currentRoutePath,
          activeTheme: theme,
          activeSlot,
          backgroundSource: isAmbient ? 'ambient' : 'image',
          imageSourceKind,
          imageProbeState,
          animationPaused,
          rootOpacity,
          rootBlendMode,
          hostCount: 0,
          passthroughCount: 0,
          hosts: []
        }
      };
      return lastStatus;
    }

    const keep = new Set(hosts);
    lastAppliedHosts = keep;
    clearHostMarks(keep);

    const mode = settings.mode === 'watermark' ? 'watermark' : 'cover';
    const sourceKind = isAmbient ? 'ambient' : 'image';
    const profile = settings[theme] || settings.dark || DEFAULT_SETTINGS[theme] || DEFAULT_SETTINGS.dark;
    const scale = Math.max(100, Math.min(200, Math.round(Number(profile.scale) || 100)));
    const flipX = Boolean(profile.flipX);
    const corner = CORNER_ANCHORS[profile.watermarkCorner] ? profile.watermarkCorner : 'right-side';
    const material = settings.surfaceMaterial || {};
    const cardOpacity = Math.max(75, Math.min(100, Math.round(Number(material.cardOpacity) ?? 100)));
    const readingStyle = READING_STYLES.has(material.readingStyle) ? material.readingStyle : 'halo';
    const textShadow = TEXT_SHADOW_LEVELS.has(material.textShadow) ? material.textShadow : 'subtle';
    const edgeVignette = Math.max(0, Math.min(60, Math.round(Number(material.edgeVignette) || 0)));
    const hasCenterVeil = (Number(profile.centerVeil) || 0) > 0;
    const hasReadingBackdrop = (Number(profile.readingBackdrop) || 0) > 0 && readingStyle !== 'none';
    let passthroughCount = 0;
    const hostDiags = [];

    for (const host of hosts) {
      const hadOurPseudo = host.hasAttribute(HOST_ATTR) && host.getAttribute(LAYER_MODE_ATTR) === 'pseudo';
      const hasOccupiedPseudo = !hadOurPseudo && usesPseudoContent(host);
      const layerMode = (hasOccupiedPseudo || scale > 100 || flipX) ? 'element' : 'pseudo';

      host.setAttribute(HOST_ATTR, 'true');
      const hostStyle = getComputedStyleSafe(host);
      const pos = String(hostStyle?.position || '');
      if (pos === 'static' || !pos) host.setAttribute(REL_ATTR, 'true');
      else host.removeAttribute(REL_ATTR);
      if (!parseRgb(hostStyle?.backgroundColor || '')) host.setAttribute(SOLID_ATTR, 'true');
      else host.removeAttribute(SOLID_ATTR);
      host.setAttribute(LAYER_MODE_ATTR, layerMode);
      host.setAttribute(MODE_ATTR, mode);
      host.setAttribute(SOURCE_ATTR, sourceKind);
      host.setAttribute(CORNER_ATTR, corner);
      host.setAttribute(CENTER_VEIL_ATTR, hasCenterVeil ? 'true' : 'false');
      host.setAttribute(VIGNETTE_ATTR, edgeVignette > 0 ? 'true' : 'false');
      host.setAttribute(READING_BACKDROP_ATTR, hasReadingBackdrop ? 'true' : 'false');
      host.setAttribute(READING_STYLE_ATTR, readingStyle);
      host.setAttribute(TEXT_SHADOW_ATTR, textShadow);
      if (cardOpacity < 100) host.setAttribute(GLASS_ATTR, 'true');
      else host.removeAttribute(GLASS_ATTR);

      if (layerMode === 'element') ensureFallbackLayer(host);
      else removeFallbackLayer(host);

      const scan = scanPassthrough(host, true, theme);
      passthroughCount += scan.marked;
      const rect = getRectSafe(host);
      syncHostViewportAnchor(host, rect);
      hostDiags.push({
        tag: host.tagName.toLowerCase(),
        testid: host.getAttribute?.('data-testid') || '',
        layerMode,
        w: rect ? Math.round(rect.width) : 0,
        h: rect ? Math.round(rect.height) : 0,
        bg: hostStyle?.backgroundColor || '',
        fadeElements: scan.fadeElements,
        composerBandOverlays: scan.composerBandOverlays,
        opaqueLargeChildren: scan.opaqueLargeChildren,
        composerTopStack: probeComposerTopStack(host)
      });
    }

    lastStatus = {
      version: VERSION,
      healthy: true,
      activeTheme: theme,
      currentRoutePath,
      hostCount: hosts.length,
      passthroughCount,
      hasActiveImage: Boolean(url),
      diagnostics: {
        version: VERSION,
        urlPath: currentRoutePath,
        activeTheme: theme,
        activeSlot,
        backgroundSource: sourceKind,
        imageSourceKind,
        imageProbeState,
        animationPaused,
        rootOpacity,
        rootBlendMode,
        hostCount: hosts.length,
        passthroughCount,
        hosts: hostDiags
      }
    };
    return lastStatus;
  }

  function scheduleApply() {
    if (disposed || rafId) return;
    const raf = globalThis.requestAnimationFrame || (fn => setTimeout(fn, 16));
    rafId = raf(() => {
      rafId = 0;
      applyNow();
    });
  }

  function scheduleDebouncedApply(delayMs = BODY_DEBOUNCE_MS) {
    if (disposed) return;
    const now = Date.now();
    if (!debounceFirstQueuedAt) debounceFirstQueuedAt = now;
    if (now - debounceFirstQueuedAt >= MAX_DEBOUNCE_WAIT_MS) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = 0;
      }
      debounceFirstQueuedAt = 0;
      scheduleApply();
      return;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = 0;
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = 0;
      debounceFirstQueuedAt = 0;
      if (!disposed) applyNow();
    }, delayMs);
  }

  function isUnmarkedHostNode(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      if (node.matches?.('[data-testid="conversation-view"]') && !node.hasAttribute?.(HOST_ATTR)) return true;
      const conv = node.querySelector?.('[data-testid="conversation-view"]');
      if (conv && !conv.hasAttribute?.(HOST_ATTR)) return true;
      if (node.matches?.('[data-testid="agent-input-box"]') || node.querySelector?.('[data-testid="agent-input-box"]')) {
        return true;
      }
    } catch {}
    return false;
  }

  function onRouteChange() {
    if (disposed) return;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = 0;
    }
    debounceFirstQueuedAt = 0;
    scheduleApply();
  }

  function isStructuralNode(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      if (node.matches?.(STRUCTURAL_CONTAINER_SELECTOR)) return true;
      if (node.querySelector?.(STRUCTURAL_CONTAINER_SELECTOR)) return true;
    } catch {}
    return false;
  }

  function isInsideIgnorableMutationSubtree(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      if (node.matches?.(IGNORABLE_MUTATION_ANCESTOR_SELECTOR) || node.closest?.(IGNORABLE_MUTATION_ANCESTOR_SELECTOR)) {
        return true;
      }
    } catch {}
    return false;
  }

  function onVisibilityChange() {
    docHidden = Boolean(document.hidden);
    applyNow();
  }

  function onWindowBlur() {
    windowBlurred = true;
    applyNow();
  }

  function onWindowFocus() {
    windowBlurred = false;
    applyNow();
  }

  function onWindowResize() {
    scheduleDebouncedApply(BODY_DEBOUNCE_MS);
  }

  function onReducedMotionChange(e) {
    reducedMotion = Boolean(e?.matches);
    applyNow();
  }

  function getEventTarget() {
    if (typeof globalThis.window?.addEventListener === 'function') return globalThis.window;
    if (typeof globalThis.addEventListener === 'function') return globalThis;
    return null;
  }

  function setupListeners() {
    const winTarget = getEventTarget();
    if (winTarget) {
      winTarget.addEventListener('blur', onWindowBlur);
      winTarget.addEventListener('focus', onWindowFocus);
      winTarget.addEventListener('resize', onWindowResize);
      winTarget.addEventListener('popstate', onRouteChange);
    }
    if (!origPushState && globalThis.history && typeof globalThis.history.pushState === 'function') {
      try {
        hookedHistory = globalThis.history;
        origPushState = hookedHistory.pushState;
        origReplaceState = typeof hookedHistory.replaceState === 'function' ? hookedHistory.replaceState : null;
        hookedHistory.pushState = function patchedPushState(...args) {
          const ret = origPushState.apply(this, args);
          onRouteChange();
          return ret;
        };
        if (origReplaceState) {
          hookedHistory.replaceState = function patchedReplaceState(...args) {
            const ret = origReplaceState.apply(this, args);
            onRouteChange();
            return ret;
          };
        }
      } catch {
        hookedHistory = null;
        origPushState = null;
        origReplaceState = null;
      }
    }
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof globalThis.matchMedia === 'function') {
      try {
        reducedMotionMql = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotion = Boolean(reducedMotionMql?.matches);
        if (typeof reducedMotionMql?.addEventListener === 'function') {
          reducedMotionMql.addEventListener('change', onReducedMotionChange);
        } else if (typeof reducedMotionMql?.addListener === 'function') {
          reducedMotionMql.addListener(onReducedMotionChange);
        }
      } catch {
        reducedMotionMql = null;
      }
    }
  }

  function teardownListeners() {
    const winTarget = getEventTarget();
    if (winTarget && typeof winTarget.removeEventListener === 'function') {
      winTarget.removeEventListener('blur', onWindowBlur);
      winTarget.removeEventListener('focus', onWindowFocus);
      winTarget.removeEventListener('resize', onWindowResize);
      winTarget.removeEventListener('popstate', onRouteChange);
    }
    if (hookedHistory) {
      try {
        if (origPushState) hookedHistory.pushState = origPushState;
        if (origReplaceState) hookedHistory.replaceState = origReplaceState;
      } catch {}
      hookedHistory = null;
      origPushState = null;
      origReplaceState = null;
    }
    if (typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (reducedMotionMql) {
      try {
        if (typeof reducedMotionMql.removeEventListener === 'function') {
          reducedMotionMql.removeEventListener('change', onReducedMotionChange);
        } else if (typeof reducedMotionMql.removeListener === 'function') {
          reducedMotionMql.removeListener(onReducedMotionChange);
        }
      } catch {}
      reducedMotionMql = null;
    }
  }

  function setupObservers() {
    if (typeof globalThis.MutationObserver !== 'function') return;
    if (!rootObserver && document.documentElement) {
      rootObserver = new MutationObserver(scheduleApply);
      rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme']
      });
    }
    if (!bodyObserver && document.body) {
      bodyObserver = new MutationObserver(mutations => {
        const curRoute = String(globalThis.location?.pathname || '');
        let lostHost = false;
        for (const h of lastAppliedHosts) {
          if (!h?.isConnected) {
            lostHost = true;
            break;
          }
        }
        let needDebounced = false;
        for (const mutation of mutations) {
          const targetInIgnorable = isInsideIgnorableMutationSubtree(mutation.target);
          for (const node of [...(mutation.addedNodes || []), ...(mutation.removedNodes || [])]) {
            if (!node || node.nodeType !== 1 || node.hasAttribute?.(LAYER_ATTR)) continue;
            if (isUnmarkedHostNode(node)) {
              if (debounceTimer) {
                clearTimeout(debounceTimer);
                debounceTimer = 0;
              }
              debounceFirstQueuedAt = 0;
              applyNow();
              return;
            }
            if (targetInIgnorable) {
              if (isStructuralNode(node)) needDebounced = true;
              continue;
            }
            if (isInsideIgnorableMutationSubtree(node) && !isStructuralNode(node)) continue;
            needDebounced = true;
          }
        }
        if (curRoute !== lastAppliedPathname || lostHost) {
          if (debounceTimer) {
            clearTimeout(debounceTimer);
            debounceTimer = 0;
          }
          debounceFirstQueuedAt = 0;
          applyNow();
          return;
        }
        if (needDebounced) {
          scheduleDebouncedApply(BODY_DEBOUNCE_MS);
        }
      });
      bodyObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  function base64ToUint8Array(base64) {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function revokeSlot(slot) {
    const prev = slotImages.get(slot);
    if (prev?.blobUrl) {
      try { globalThis.URL?.revokeObjectURL?.(prev.blobUrl); } catch {}
    }
    if (prev?.staticBlobUrl) {
      try { globalThis.URL?.revokeObjectURL?.(prev.staticBlobUrl); } catch {}
    }
    slotImages.delete(slot);
  }

  function setSettings(next) {
    if (next && typeof next === 'object') {
      settings = structuredCloneCompat(next);
    }
    return applyNow();
  }

  function beginImage(slot, meta) {
    pendingChunks.set(slot, { meta: meta || {}, chunks: [] });
  }

  function appendImageChunk(slot, chunk) {
    const entry = pendingChunks.get(slot);
    if (!entry) return false;
    entry.chunks.push(String(chunk || ''));
    return true;
  }

  function asciiAt(bytes, offset, len) {
    if (!bytes || offset + len > bytes.length) return '';
    let out = '';
    for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[offset + i]);
    return out;
  }

  /**
   * Detect whether raw raster bytes represent a multi-frame animated GIF or animated WebP
   * so static WebP/GIF wallpapers keep their zero-copy blob URL even when the window blurs.
   */
  function isAnimatedRasterBytes(bytes, mime) {
    if (!bytes || bytes.length < 12) return false;
    if (mime === 'image/webp') {
      if (asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WEBP') return false;
      let offset = 12;
      while (offset + 8 <= bytes.length) {
        const fourcc = asciiAt(bytes, offset, 4);
        const size = (bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24)) >>> 0;
        if (fourcc === 'ANIM' || fourcc === 'ANMF') return true;
        if (fourcc === 'VP8X' && offset + 9 <= bytes.length && (bytes[offset + 8] & 0x02) !== 0) {
          return true;
        }
        offset += 8 + size + (size % 2);
      }
      return false;
    }
    if (mime === 'image/gif') {
      let gceCount = 0;
      const limit = Math.min(bytes.length, 512 * 1024);
      for (let i = 6; i < limit - 1; i++) {
        if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9) {
          gceCount += 1;
          if (gceCount >= 2) return true;
        }
      }
      return false;
    }
    return false;
  }

  function captureFirstFrameStatic(img, onReady) {
    if (!img || typeof document.createElement !== 'function') return;
    const render = () => {
      try {
        const canvas = document.createElement('canvas');
        const w = Number(img.naturalWidth || img.width || 0);
        const h = Number(img.naturalHeight || img.height || 0);
        if (!canvas || typeof canvas.getContext !== 'function' || w <= 0 || h <= 0) return;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx || typeof ctx.drawImage !== 'function') return;
        ctx.drawImage(img, 0, 0, w, h);
        if (typeof canvas.toBlob === 'function' && typeof globalThis.URL?.createObjectURL === 'function') {
          canvas.toBlob(blob => {
            if (!blob) return;
            try {
              onReady({ blobUrl: globalThis.URL.createObjectURL(blob), dataUrl: '' });
            } catch {}
          }, 'image/png');
          return;
        }
        if (typeof canvas.toDataURL === 'function') {
          const out = canvas.toDataURL('image/png');
          if (typeof out === 'string' && out.startsWith('data:image/png')) {
            onReady({ blobUrl: '', dataUrl: out });
          }
        }
      } catch {}
    };
    if (typeof img.decode === 'function') {
      Promise.resolve(img.decode()).then(render, render);
    } else {
      render();
    }
  }

  function commitImage(slot) {
    const entry = pendingChunks.get(slot);
    pendingChunks.delete(slot);
    if (!entry) return false;
    const base64 = entry.chunks.join('');
    if (!base64) return false;
    const mime = entry.meta?.mime || 'image/png';
    const bytes = base64ToUint8Array(base64);
    const blob = new globalThis.Blob([bytes], { type: mime });
    const blobUrl = globalThis.URL.createObjectURL(blob);
    const dataUrl = `data:${mime};base64,${base64}`;
    const record = {
      revision: Number(entry.meta?.revision) || 0,
      mime,
      isAnimatedCandidate: isAnimatedRasterBytes(bytes, mime),
      blobUrl,
      dataUrl,
      staticBlobUrl: '',
      staticDataUrl: '',
      useDataUrl: false,
      probeState: typeof globalThis.Image === 'function' ? 'pending' : 'ok'
    };
    revokeSlot(slot);
    slotImages.set(slot, record);

    if (typeof globalThis.Image === 'function') {
      try {
        const probe = new globalThis.Image();
        probe.onload = () => {
          if (slotImages.get(slot) === record) {
            record.probeState = 'ok';
            record.dataUrl = '';
            if (record.isAnimatedCandidate) {
              captureFirstFrameStatic(probe, res => {
                if (slotImages.get(slot) !== record || disposed) {
                  if (res?.blobUrl) try { globalThis.URL?.revokeObjectURL?.(res.blobUrl); } catch {}
                  return;
                }
                if (res?.blobUrl) record.staticBlobUrl = res.blobUrl;
                if (res?.dataUrl) record.staticDataUrl = res.dataUrl;
                applyNow();
              });
            }
            applyNow();
          }
        };
        probe.onerror = () => {
          if (slotImages.get(slot) === record) {
            record.useDataUrl = true;
            record.probeState = 'fallback-data';
            try { globalThis.URL?.revokeObjectURL?.(record.blobUrl); } catch {}
            record.blobUrl = '';
            applyNow();
          }
        };
        probe.src = blobUrl;
      } catch {
        record.probeState = 'error';
      }
    } else {
      record.dataUrl = '';
    }

    applyNow();
    return true;
  }

  function clearImage(slot) {
    pendingChunks.delete(slot);
    revokeSlot(slot);
    return applyNow();
  }

  function getStatus() {
    return {
      ...lastStatus,
      activeTheme: detectTheme(),
      currentRoutePath: String(globalThis.location?.pathname || ''),
      slotRevisions: {
        shared: slotImages.get('shared')?.revision || 0,
        dark: slotImages.get('dark')?.revision || 0,
        light: slotImages.get('light')?.revision || 0
      }
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (rafId) {
      const cancelRaf = globalThis.cancelAnimationFrame || clearTimeout;
      try { cancelRaf(rafId); } catch {}
      rafId = 0;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = 0;
    }
    debounceFirstQueuedAt = 0;
    lastAppliedPathname = '';
    lastAppliedHosts = new Set();
    teardownListeners();
    try { rootObserver?.disconnect?.(); } catch {}
    try { bodyObserver?.disconnect?.(); } catch {}
    rootObserver = null;
    bodyObserver = null;
    clearPassthroughMarks(document);
    clearHostMarks(new Set());
    clearRootTokens();
    try { styleEl?.remove?.(); } catch {}
    styleEl = null;
    try { customStyleEl?.remove?.(); } catch {}
    customStyleEl = null;
    for (const slot of [...slotImages.keys()]) revokeSlot(slot);
    pendingChunks.clear();
    rgbCache.clear();
    if (globalThis.__agyCanvasBg === api) {
      delete globalThis.__agyCanvasBg;
    }
  }

  const api = {
    version: VERSION,
    build: BUILD,
    get healthy() { return !disposed; },
    setSettings,
    beginImage,
    appendImageChunk,
    commitImage,
    clearImage,
    applyNow,
    getStatus,
    dispose,
    __buildStylesheet: buildStylesheet,
    __buildAmbientCss: buildAmbientCss,
    __scanComposerTopOverlays: scanComposerTopOverlays
  };

  globalThis.__agyCanvasBg = api;
  setupListeners();
  setupObservers();
  applyNow();
})();
