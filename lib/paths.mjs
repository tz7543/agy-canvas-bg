import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, posix, win32 } from 'node:path';

const WSL_SKIP_USERS = new Set(['public', 'default', 'default user', 'all users', 'defaultapppool', 'desktop.ini']);

/**
 * Detect whether the current Linux runtime is Windows Subsystem for Linux (WSL/WSL2).
 */
export function isWsl({ platform = process.platform, env = process.env, readFile = readFileSync } = {}) {
  if (platform !== 'linux') return false;
  if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return true;
  try {
    const procVersion = String(readFile('/proc/version', 'utf8') || '');
    return /microsoft|wsl/i.test(procVersion);
  } catch {
    return false;
  }
}

/**
 * Enumerate candidate Windows-host DevToolsActivePort paths reachable from WSL2 (/mnt/c/Users).
 */
export function wslDevToolsPortCandidates({ env = process.env, exists = existsSync, readdir = readdirSync } = {}) {
  const usersRoot = '/mnt/c/Users';
  const seen = new Set();
  const candidates = [];

  const addUser = raw => {
    const name = String(raw || '').trim();
    if (!name || name.startsWith('.') || WSL_SKIP_USERS.has(name.toLowerCase())) return;
    const candidate = posix.join(usersRoot, name, 'AppData', 'Roaming', 'Antigravity', 'DevToolsActivePort');
    if (!seen.has(candidate)) {
      seen.add(candidate);
      candidates.push(candidate);
    }
  };

  if (env.USERPROFILE) {
    const winBasename = String(env.USERPROFILE).split(/[\\/]/).filter(Boolean).pop();
    if (winBasename) addUser(winBasename);
  }
  if (env.WIN_USER) addUser(env.WIN_USER);
  if (env.USERNAME) addUser(env.USERNAME);

  if (exists(usersRoot)) {
    try {
      for (const entry of readdir(usersRoot) || []) {
        const name = typeof entry === 'string' ? entry : entry?.name;
        addUser(name);
      }
    } catch {
      // Ignore unreadable /mnt/c/Users directory.
    }
    return candidates;
  }
  return candidates.filter(candidate => exists(candidate));
}

/**
 * Resolve the platform-specific Antigravity desktop user data directory.
 */
export function antigravityUserDataDir({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (env.ANTIGRAVITY_USER_DATA_DIR) return env.ANTIGRAVITY_USER_DATA_DIR;
  const pathImpl = platform === 'win32' ? win32 : posix;
  if (platform === 'win32') {
    return pathImpl.join(env.APPDATA || pathImpl.join(home, 'AppData', 'Roaming'), 'Antigravity');
  }
  if (platform === 'darwin') {
    return pathImpl.join(home, 'Library', 'Application Support', 'Antigravity');
  }
  return pathImpl.join(env.XDG_CONFIG_HOME || pathImpl.join(home, '.config'), 'Antigravity');
}

/**
 * Locate Electron's DevToolsActivePort file for passive CDP attachment.
 */
export function devToolsPortFile(options = {}) {
  const env = options.env || process.env;
  if (options.portFile) return options.portFile;
  if (env.ANTIGRAVITY_CDP_PORT_FILE) return env.ANTIGRAVITY_CDP_PORT_FILE;
  if (env.AGY_BROWSER_ACTIVE_PORT_FILE) return env.AGY_BROWSER_ACTIVE_PORT_FILE;
  const platform = options.platform || process.platform;
  const exists = options.exists || existsSync;
  const pathImpl = platform === 'win32' ? win32 : posix;
  const defaultPath = pathImpl.join(antigravityUserDataDir(options), 'DevToolsActivePort');
  if (platform === 'linux' && !exists(defaultPath) && isWsl(options)) {
    const wslHit = wslDevToolsPortCandidates(options).find(candidate => exists(candidate));
    if (wslHit) return wslHit;
  }
  return defaultPath;
}

/**
 * Resolve persistent plugin data directory outside the plugin install folder.
 */
export function pluginDataDir({ env = process.env, home = homedir() } = {}) {
  if (env.AGY_CANVAS_BG_DATA_DIR) return env.AGY_CANVAS_BG_DATA_DIR;
  return join(home, '.gemini', 'antigravity', 'plugin_data', 'agy-canvas-bg');
}

/**
 * Return the manual CLI command to launch Antigravity with a local debug port.
 */
export function manualLaunchCommand({ platform = process.platform } = {}) {
  const flag = '--remote-debugging-port=0';
  if (platform === 'darwin') {
    return `open -n -a "/Applications/Antigravity.app" --args ${flag}`;
  }
  if (platform === 'win32') {
    return `"%LOCALAPPDATA%\\Programs\\Antigravity\\Antigravity.exe" ${flag}`;
  }
  return `antigravity ${flag}`;
}

/**
 * Read Antigravity's sidecar_sdk preload script so the Aux Pane receives theme-change events.
 */
export function findPreloadJs(env = process.env, home = homedir()) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(home, '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      return readFileSync(candidate, 'utf8');
    } catch {
      // Ignore unreadable candidate and fall through.
    }
  }
  return '';
}
