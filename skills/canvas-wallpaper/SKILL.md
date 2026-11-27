---
name: canvas-wallpaper
description: Help users configure, inspect, and troubleshoot Canvas Wallpaper (agy-canvas-bg) for Antigravity 2.0 — open the Canvas Wallpaper aux pane, inspect diagnostics.json, adjust settings.json safely, or switch presets and ambient themes.
---

# Canvas Wallpaper (`agy-canvas-bg`)

Use this skill when the user asks to configure, troubleshoot, inspect, or switch presets for **Canvas Wallpaper** (`agy-canvas-bg`).

## Quick Links

- **Open the settings panel (Aux Pane)**: `[Canvas Wallpaper](sidecar://agy-canvas-bg/wallpaper/)`
- **Enable or disable the plugin**: `[Canvas Wallpaper](customization://agy-canvas-bg)`

## Data & Diagnostics Locations

Persistent user data is stored outside the plugin installation folder so plugin updates and normal uninstalls preserve user wallpapers and settings:

- **Data directory**: `${AGY_CANVAS_BG_DATA_DIR:-~/.gemini/antigravity/plugin_data/agy-canvas-bg}`
- **Diagnostics snapshot**: `<data-dir>/diagnostics.json`
- **Settings (Schema v3)**: `<data-dir>/settings.json`
- **Slot metadata**: `<data-dir>/images/meta.json`
- **Library metadata**: `<data-dir>/images/library.json`
- **AI canvas screenshot**: `<data-dir>/ai-snapshots/canvas-latest.png`

## Common Tasks

### 1. Open the Settings UI or Toggle the Plugin
- Provide the clickable link `[Canvas Wallpaper](sidecar://agy-canvas-bg/wallpaper/)` when the user wants to upload wallpapers, adjust sliders, pick a 2D focal point, manage workspace bindings, or export/import Theme Packs.
- Provide `[Canvas Wallpaper](customization://agy-canvas-bg)` if the plugin is disabled or the user wants to toggle/uninstall it via the Customizations page.

### 2. Inspect `diagnostics.json`
Read `<data-dir>/diagnostics.json` to troubleshoot connection or rendering issues:
- `connected`, `windowCount`, `debugPort`, `lastError`, `lastErrorCode`:
  - `ERR_CDP_NO_PORT`: Antigravity was not launched with `--remote-debugging-port=0` (so `DevToolsActivePort` does not exist). Give the user the opt-in manual launch command or point them to `scripts/launch-with-debug.sh` / `scripts/launch-with-debug.ps1`.
  - On **WSL2**, `agy-canvas-bg` automatically falls back to `/mnt/c/Users/<winUser>/AppData/Roaming/Antigravity/DevToolsActivePort` when the Linux port file is missing.
- `activeTheme`, `hostCount`, `passthroughCount`, `hasActiveImage`: verifies the conversation canvas host (`[data-testid="conversation-view"]`) is attached.
- `animationPaused`, `composerBandOverlays`, `currentRoutePath`, `windows`: explains why wallpaper playback or canvas state changed.

### 3. Adjust `settings.json` or Switch Presets Safely
- The running Canvas Wallpaper sidecar watches `<data-dir>/settings.json` via `statSync` and syncs changes live to Antigravity within ~4 seconds (no restart needed). **Do NOT read plugin source code or `diagnostics.json` just to verify syncing.**
- For visual parameter tweaks, directly update only the changed fields in `<data-dir>/settings.json` with `edit_file` (preserving `schemaVersion: 3`, `unlockUnsafeRange`, and all unrelated user fields like `dark`, `light`, `customPresets`, `workspaceBindings`, `customCss`).
- Prefer directing the user to `[Canvas Wallpaper](sidecar://agy-canvas-bg/wallpaper/)` for interactive slider tuning.
- Built-in presets (`anime-dark`, `anime-bright`, `side-art`, `subtle`) set `mode` (`cover` or `watermark`) and dark/light readability profiles.
- `backgroundSource` can be `'image'` or `'ambient'` (`ambient.pattern`: `'aurora-mesh'`, `'dot-matrix'`, `'blueprint-grid'`, `'soft-grain'`, `'radial-glow'`).
- Keep `unlockUnsafeRange: false` unless the user explicitly asks to exceed the safe visibility caps (`cover`: 60%, `watermark`: 75%).

### 4. Ask AI with Screenshot (`ai-snapshots/`)
- When a custom wallpaper image is active (`backgroundSource === 'image'`), clicking **Open AI Tune Chat** in the Aux Pane captures `<data-dir>/ai-snapshots/canvas-latest.png` via CDP (`Page.captureScreenshot`) and opens a new Antigravity conversation prefilled with the fast-path prompt, screenshot path, wallpaper path, and current settings snapshot.

## Strict Safety & Security Boundaries

- **NEVER edit `~/.gemini/config/config.json`**: Bypassing the language server risks clobbering concurrent user settings or permission grants. Always use `[Canvas Wallpaper](customization://agy-canvas-bg)` for enabling/disabling plugins.
- **NEVER modify Antigravity application binaries**: Never patch `/Applications/Antigravity.app`, `%LOCALAPPDATA%\Programs\Antigravity`, or Linux `/usr/share/antigravity` files.
- **NEVER force-kill or silently restart Antigravity**: `agy-canvas-bg` attaches passively to `DevToolsActivePort`. If a debug port is missing, tell the user how to launch manually with `--remote-debugging-port=0`.
- **NEVER place untrusted SVG/HTML payloads into image slots or packs**: Only PNG, JPEG, WebP, GIF, and AVIF raster images are supported.
- **NEVER alter `agy-powertools` files or settings**: `agy-canvas-bg` is strictly isolated from `agy-powertools`.
