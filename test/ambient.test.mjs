import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AMBIENT_PATTERNS,
  buildAmbientCss,
  DEFAULT_AMBIENT,
  isValidHexColor,
  normalizeAmbient
} from '../lib/ambient.mjs';

test('isValidHexColor validates 6-digit hex colors strictly', () => {
  assert.equal(isValidHexColor('#6366f1'), true);
  assert.equal(isValidHexColor('#AABBCC'), true);
  assert.equal(isValidHexColor('#00ff99'), true);

  assert.equal(isValidHexColor('6366f1'), false);
  assert.equal(isValidHexColor('#123'), false);
  assert.equal(isValidHexColor('#1234567'), false);
  assert.equal(isValidHexColor('#gggggg'), false);
  assert.equal(isValidHexColor(' #6366f1 '), false);
  assert.equal(isValidHexColor(null), false);
});

test('normalizeAmbient clamps bounds and falls back on invalid fields', () => {
  assert.deepEqual(normalizeAmbient(), DEFAULT_AMBIENT);
  assert.deepEqual(normalizeAmbient('bad'), DEFAULT_AMBIENT);

  const normalized = normalizeAmbient({
    pattern: 'blueprint-grid',
    primaryColor: '#FF00AA',
    secondaryColor: 'invalid',
    useThemeAccent: false,
    scale: 999,
    opacity: -10
  });
  assert.equal(normalized.pattern, 'blueprint-grid');
  assert.equal(normalized.primaryColor, '#ff00aa');
  assert.equal(normalized.secondaryColor, DEFAULT_AMBIENT.secondaryColor);
  assert.equal(normalized.useThemeAccent, false);
  assert.equal(normalized.scale, 200);
  assert.equal(normalized.opacity, 0);

  const lowScale = normalizeAmbient({ pattern: 'unknown', scale: 10, opacity: 150 });
  assert.equal(lowScale.pattern, DEFAULT_AMBIENT.pattern);
  assert.equal(lowScale.scale, 50);
  assert.equal(lowScale.opacity, 100);
});

test('buildAmbientCss produces safe CSS and static geometric SVGs for all 5 patterns', () => {
  assert.deepEqual(AMBIENT_PATTERNS, [
    'aurora-mesh',
    'dot-matrix',
    'blueprint-grid',
    'soft-grain',
    'radial-glow'
  ]);

  for (const pattern of AMBIENT_PATTERNS) {
    for (const theme of ['dark', 'light']) {
      const css = buildAmbientCss(
        {
          pattern,
          primaryColor: '#123456',
          secondaryColor: '#abcdef',
          useThemeAccent: false,
          scale: 120,
          opacity: 60
        },
        theme
      );
      assert.equal(typeof css.backgroundImage, 'string');
      assert.ok(css.backgroundImage.length > 0);
      assert.equal(typeof css.backgroundSize, 'string');
      assert.equal(typeof css.backgroundPosition, 'string');
      assert.equal(typeof css.backgroundRepeat, 'string');

      const svgMatches = [...css.backgroundImage.matchAll(/data:image\/svg\+xml,([^")]+)/g)];
      const decoded = [
        css.backgroundImage,
        ...svgMatches.map(m => decodeURIComponent(m[1]))
      ].join('\n');
      assert.equal(/<script/i.test(decoded), false, `unexpected script in ${pattern}`);
      assert.equal(/\bon[a-z]+\s*=/i.test(decoded), false, `unexpected event handler in ${pattern}`);
      assert.equal(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(decoded), false, `unexpected external URL in ${pattern}`);
    }
  }

  const customColorCss = buildAmbientCss(
    { pattern: 'dot-matrix', primaryColor: '#123456', secondaryColor: '#abcdef', useThemeAccent: false },
    'dark'
  );
  const customMatch = customColorCss.backgroundImage.match(/data:image\/svg\+xml,([^")]+)/);
  assert.ok(customMatch);
  assert.ok(decodeURIComponent(customMatch[1]).includes('#123456'));
});
