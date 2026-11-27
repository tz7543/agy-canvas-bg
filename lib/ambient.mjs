export const AMBIENT_PATTERNS = Object.freeze([
  'aurora-mesh',
  'dot-matrix',
  'blueprint-grid',
  'soft-grain',
  'radial-glow'
]);

export const DEFAULT_AMBIENT = Object.freeze({
  pattern: 'aurora-mesh',
  primaryColor: '#6366f1',
  secondaryColor: '#ec4899',
  useThemeAccent: true,
  scale: 100,
  opacity: 45
});

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

/**
 * Validate a 6-digit `#rrggbb` hex color string.
 */
export function isValidHexColor(str) {
  return typeof str === 'string' && HEX_COLOR_RE.test(str);
}

/**
 * Normalize an ambient background configuration with clamped bounds and valid defaults.
 */
export function normalizeAmbient(raw, fallback = DEFAULT_AMBIENT) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    pattern: AMBIENT_PATTERNS.includes(src.pattern) ? src.pattern : fallback.pattern,
    primaryColor: isValidHexColor(src.primaryColor) ? src.primaryColor.toLowerCase() : fallback.primaryColor,
    secondaryColor: isValidHexColor(src.secondaryColor) ? src.secondaryColor.toLowerCase() : fallback.secondaryColor,
    useThemeAccent: typeof src.useThemeAccent === 'boolean' ? src.useThemeAccent : fallback.useThemeAccent,
    scale: clampInt(src.scale, 50, 200, fallback.scale),
    opacity: clampInt(src.opacity, 0, 100, fallback.opacity)
  };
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
 * Build pure-CSS / static geometric SVG data-URI background properties for an ambient pattern.
 */
export function buildAmbientCss(ambient, theme = 'dark') {
  const cfg = normalizeAmbient(ambient);
  const isLight = theme === 'light';
  const primary = cfg.useThemeAccent
    ? (isLight ? '#4f46e5' : '#818cf8')
    : cfg.primaryColor;
  const secondary = cfg.useThemeAccent
    ? (isLight ? '#0284c7' : '#ec4899')
    : cfg.secondaryColor;
  const factor = cfg.opacity / 100;
  const scaleRatio = cfg.scale / 100;

  if (cfg.pattern === 'dot-matrix') {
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

  if (cfg.pattern === 'blueprint-grid') {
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

  if (cfg.pattern === 'soft-grain') {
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

  if (cfg.pattern === 'radial-glow') {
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

  // Default: 'aurora-mesh'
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
