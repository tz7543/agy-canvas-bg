import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_PLUGIN_KEYS = new Set([
  '$schema',
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'suggestedPrompts',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords'
]);

test('plugin.json, package.json, and sidecar.json adhere to v1.0.0 strict packaging schema', () => {
  const pluginJson = JSON.parse(readFileSync(join(ROOT_DIR, 'plugin.json'), 'utf8'));
  const packageJson = JSON.parse(readFileSync(join(ROOT_DIR, 'package.json'), 'utf8'));
  const sidecarJson = JSON.parse(readFileSync(join(ROOT_DIR, 'sidecars', 'wallpaper', 'sidecar.json'), 'utf8'));

  assert.equal(pluginJson.name, 'agy-canvas-bg');
  assert.equal(pluginJson.displayName, 'Canvas Wallpaper');
  assert.equal(pluginJson.version, '1.0.0');
  assert.equal(typeof pluginJson.description, 'string');
  assert.ok(pluginJson.description.length > 20);
  assert.equal(pluginJson.logo, 'assets/logo.svg');
  assert.ok(existsSync(join(ROOT_DIR, pluginJson.logo)));
  assert.ok(Array.isArray(pluginJson.suggestedPrompts) && pluginJson.suggestedPrompts.length >= 3);

  for (const key of Object.keys(pluginJson)) {
    assert.ok(ALLOWED_PLUGIN_KEYS.has(key), `Unexpected plugin.json key: ${key}`);
  }
  assert.equal(pluginJson.author?.name, 'tz7543');
  assert.equal(pluginJson.author?.url, 'https://github.com/tz7543');
  assert.equal(pluginJson.homepage, 'https://github.com/tz7543/agy-canvas-bg');
  assert.equal(pluginJson.repository, 'https://github.com/tz7543/agy-canvas-bg');

  assert.equal(packageJson.name, 'agy-canvas-bg');
  assert.equal(packageJson.version, '1.0.0');
  assert.equal(packageJson.license, 'MIT');
  assert.equal(packageJson.type, 'module');
  assert.match(packageJson.engines?.node || '', /^>=22/);
  assert.equal(packageJson.scripts?.test, 'node --test test/*.test.mjs');
  assert.match(packageJson.scripts?.check || '', /^node --check /);

  assert.equal(sidecarJson.command, 'node');
  assert.deepEqual(sidecarJson.args, ['main.mjs']);
  assert.equal(sidecarJson.has_web_ui, true);
  assert.equal(sidecarJson.ui_config?.views?.[0]?.entrypoint, 'SIDECAR_UI_ENTRYPOINT_AUX_PANE');
});

test('OSS docs, CI workflow, scripts, and canvas-wallpaper SKILL.md are present and valid', () => {
  const requiredFiles = [
    '.gitignore',
    'LICENSE',
    'README.md',
    'README.zh-TW.md',
    'CHANGELOG.md',
    'docs/INSTALL_AGENT.md',
    '.github/workflows/ci.yml',
    'install.sh',
    'install.ps1',
    'uninstall.sh',
    'uninstall.ps1',
    'scripts/launch-with-debug.sh',
    'scripts/launch-with-debug.ps1',
    'skills/canvas-wallpaper/SKILL.md'
  ];

  for (const rel of requiredFiles) {
    assert.ok(existsSync(join(ROOT_DIR, rel)), `Missing packaging file: ${rel}`);
  }

  const skillText = readFileSync(join(ROOT_DIR, 'skills', 'canvas-wallpaper', 'SKILL.md'), 'utf8');
  const fmMatch = skillText.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  assert.ok(fmMatch, 'SKILL.md must start with YAML frontmatter');
  assert.match(fmMatch[1], /^name:\s*canvas-wallpaper\s*$/m);
  assert.match(fmMatch[1], /^description:\s*\S+/m);
  assert.match(skillText, /sidecar:\/\/agy-canvas-bg\/wallpaper\//);
  assert.match(skillText, /diagnostics\.json/);
  assert.match(skillText, /config\.json/);

  const licenseText = readFileSync(join(ROOT_DIR, 'LICENSE'), 'utf8');
  assert.match(licenseText, /MIT License/);

  const ciText = readFileSync(join(ROOT_DIR, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(ciText, /ubuntu-latest/);
  assert.match(ciText, /macos-latest/);
  assert.match(ciText, /windows-latest/);
  assert.match(ciText, /22/);
  assert.match(ciText, /24/);
  assert.match(ciText, /npm run check/);
  assert.match(ciText, /npm test/);

  if (process.platform !== 'win32') {
    for (const shRel of ['install.sh', 'uninstall.sh', 'scripts/launch-with-debug.sh']) {
      const mode = statSync(join(ROOT_DIR, shRel)).mode;
      assert.notEqual(mode & 0o111, 0, `${shRel} must be executable`);
    }
  }
});

test('install.sh and uninstall.sh manage runtime files and plugin_data safely in isolated HOME', {
  skip: process.platform === 'win32' ? 'POSIX shell script test runs on macOS/Linux' : false
}, () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'agy-bg-pkg-'));
  const defaultPluginDir = join(fakeHome, '.gemini', 'config', 'plugins', 'agy-canvas-bg');
  const defaultDataDir = join(fakeHome, '.gemini', 'antigravity', 'plugin_data', 'agy-canvas-bg');
  const customPluginsRoot = join(fakeHome, 'custom-plugins');
  const customPluginDir = join(customPluginsRoot, 'agy-canvas-bg');
  const envBase = {
    ...process.env,
    HOME: fakeHome
  };
  delete envBase.AGY_PLUGINS_DIR;
  delete envBase.AGY_CANVAS_BG_DATA_DIR;

  try {
    mkdirSync(defaultDataDir, { recursive: true });
    writeFileSync(join(defaultDataDir, 'settings.json'), '{"sentinel":true}\n', 'utf8');

    execFileSync('bash', [join(ROOT_DIR, 'install.sh')], {
      cwd: ROOT_DIR,
      env: envBase,
      stdio: 'pipe'
    });

    assert.ok(existsSync(join(defaultPluginDir, 'plugin.json')));
    assert.ok(existsSync(join(defaultPluginDir, 'package.json')));
    assert.ok(existsSync(join(defaultPluginDir, 'README.md')));
    assert.ok(existsSync(join(defaultPluginDir, 'assets', 'logo.svg')));
    assert.ok(existsSync(join(defaultPluginDir, 'lib', 'paths.mjs')));
    assert.ok(existsSync(join(defaultPluginDir, 'sidecars', 'wallpaper', 'sidecar.json')));
    assert.ok(existsSync(join(defaultPluginDir, 'skills', 'canvas-wallpaper', 'SKILL.md')));
    assert.equal(existsSync(join(defaultPluginDir, 'test')), false);
    assert.equal(existsSync(join(defaultPluginDir, '.git')), false);
    assert.equal(existsSync(join(defaultPluginDir, 'CHANGELOG.md')), false);
    assert.equal(readFileSync(join(defaultDataDir, 'settings.json'), 'utf8'), '{"sentinel":true}\n');

    execFileSync('bash', [join(ROOT_DIR, 'uninstall.sh')], {
      cwd: ROOT_DIR,
      env: envBase,
      stdio: 'pipe'
    });

    assert.equal(existsSync(defaultPluginDir), false);
    assert.equal(existsSync(join(defaultDataDir, 'settings.json')), true);

    execFileSync('bash', [join(ROOT_DIR, 'install.sh')], {
      cwd: ROOT_DIR,
      env: { ...envBase, AGY_PLUGINS_DIR: customPluginsRoot },
      stdio: 'pipe'
    });
    assert.ok(existsSync(join(customPluginDir, 'plugin.json')));

    execFileSync('bash', [join(ROOT_DIR, 'uninstall.sh'), '--purge-data'], {
      cwd: ROOT_DIR,
      env: { ...envBase, AGY_PLUGINS_DIR: customPluginsRoot },
      stdio: 'pipe'
    });

    assert.equal(existsSync(customPluginDir), false);
    assert.equal(existsSync(defaultDataDir), false);
  } finally {
    rmSync(fakeHome, { recursive: true, force: true });
  }
});

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

test('repository contains no personal home paths, stray temp files, or Boss Mode user docs', () => {
  const macHomeRe = new RegExp('(?<!/mnt/c)/Users/[A-Za-z0-9._-]+');
  const linuxHomeRe = /\/home\/[A-Za-z0-9._-]+/;
  const currentUser = basename(homedir());
  const escapedUser = currentUser.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const currentUserHomeRe = currentUser
    ? new RegExp(`(?:/Users/|/home/|\\\\Users\\\\)${escapedUser}(?:[/\\\\\\s"'\`]|$)`, 'i')
    : null;
  const docFiles = new Set(['README.md', 'README.zh-TW.md', 'CHANGELOG.md', 'docs/INSTALL_AGENT.md', 'skills/canvas-wallpaper/SKILL.md', 'plugin.json', 'sidecars/wallpaper/sidecar.json']);

  for (const fullPath of walkFiles(ROOT_DIR)) {
    const rel = fullPath.slice(ROOT_DIR.length + 1).replace(/\\/g, '/');
    assert.notEqual(rel.split('/').pop(), '.DS_Store', `Stray .DS_Store found: ${rel}`);
    assert.equal(/\.(?:tmp|bak)$/.test(rel), false, `Stray temp/backup file found: ${rel}`);

    const text = readFileSync(fullPath, 'utf8');
    assert.equal(macHomeRe.test(text), false, `Personal macOS home path found in ${rel}`);
    if (!rel.startsWith('test/')) {
      assert.equal(linuxHomeRe.test(text), false, `Personal Linux home path found in ${rel}`);
    }
    if (currentUserHomeRe && !['bob', 'alice', 'user', 'runner', 'test'].includes(currentUser.toLowerCase())) {
      assert.equal(currentUserHomeRe.test(text), false, `Current user home path found in ${rel}`);
    }
    if (docFiles.has(rel)) {
      assert.equal(/\b(?:bossKey|bossHidden|boss\s*mode)\b/i.test(text), false, `Removed Boss Mode reference found in ${rel}`);
      assert.equal(/\b(?:adaptiveDimming|emptyCanvasBoost)\b/i.test(text), false, `Removed Adaptive Dimming reference found in ${rel}`);
    }
  }
});

test('install.sh and uninstall.sh are idempotent, handle spaces in paths, and exclude junk files', {
  skip: process.platform === 'win32' ? 'POSIX shell script test runs on macOS/Linux' : false
}, () => {
  const tmpRoot = mkdtempSync(join(tmpdir(), 'agy bg spaces-'));
  const stagedSrc = join(tmpRoot, 'source repo');
  const pluginsDir = join(tmpRoot, 'my plugins');
  const destDir = join(pluginsDir, 'agy-canvas-bg');
  const dataDir = join(tmpRoot, 'plugin data');

  try {
    mkdirSync(stagedSrc, { recursive: true });
    for (const file of ['plugin.json', 'package.json', 'README.md', 'install.sh', 'uninstall.sh']) {
      writeFileSync(join(stagedSrc, file), readFileSync(join(ROOT_DIR, file)));
    }
    for (const dir of ['assets', 'lib', 'sidecars', 'skills']) {
      execFileSync('cp', ['-R', join(ROOT_DIR, dir), join(stagedSrc, dir)]);
    }
    writeFileSync(join(stagedSrc, 'lib', '.DS_Store'), 'junk', 'utf8');
    writeFileSync(join(stagedSrc, 'lib', 'leftover.tmp'), 'junk', 'utf8');
    mkdirSync(join(stagedSrc, 'lib', 'node_modules', 'fake'), { recursive: true });
    writeFileSync(join(stagedSrc, 'lib', 'node_modules', 'fake', 'index.js'), 'x', 'utf8');
    mkdirSync(join(stagedSrc, 'skills', 'scratch'), { recursive: true });
    writeFileSync(join(stagedSrc, 'skills', 'scratch', 'note.txt'), 'x', 'utf8');

    const env = { ...process.env, HOME: tmpRoot, AGY_PLUGINS_DIR: pluginsDir, AGY_CANVAS_BG_DATA_DIR: dataDir };

    // Idempotent double install
    execFileSync('bash', [join(stagedSrc, 'install.sh')], { cwd: stagedSrc, env, stdio: 'pipe' });
    execFileSync('bash', [join(stagedSrc, 'install.sh')], { cwd: stagedSrc, env, stdio: 'pipe' });

    assert.ok(existsSync(join(destDir, 'plugin.json')));
    assert.equal(existsSync(join(destDir, 'lib', '.DS_Store')), false);
    assert.equal(existsSync(join(destDir, 'lib', 'leftover.tmp')), false);
    assert.equal(existsSync(join(destDir, 'lib', 'node_modules')), false);
    assert.equal(existsSync(join(destDir, 'skills', 'scratch')), false);

    // Idempotent double uninstall
    execFileSync('bash', [join(stagedSrc, 'uninstall.sh')], { cwd: stagedSrc, env, stdio: 'pipe' });
    execFileSync('bash', [join(stagedSrc, 'uninstall.sh')], { cwd: stagedSrc, env, stdio: 'pipe' });
    assert.equal(existsSync(destDir), false);
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});
