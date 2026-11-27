[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$SrcDir = (Resolve-Path $PSScriptRoot).Path
$PluginsDir = if ($env:AGY_PLUGINS_DIR) { $env:AGY_PLUGINS_DIR } else { Join-Path $HOME '.gemini\config\plugins' }
$DestDir = Join-Path $PluginsDir 'agy-canvas-bg'

$RuntimeFiles = @('plugin.json', 'package.json', 'README.md')
$RuntimeDirs = @('assets', 'lib', 'sidecars', 'skills')

foreach ($item in ($RuntimeFiles + $RuntimeDirs)) {
  if (-not (Test-Path (Join-Path $SrcDir $item))) {
    throw "Missing required runtime item '$item' in $SrcDir"
  }
}

New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null

if (Test-Path $DestDir) {
  $ResolvedDest = (Resolve-Path $DestDir).Path
  if ($ResolvedDest.TrimEnd('\', '/') -ieq $SrcDir.TrimEnd('\', '/')) {
    Write-Host "agy-canvas-bg is already located at $DestDir; nothing to copy."
    exit 0
  }
}

New-Item -ItemType Directory -Force -Path $DestDir | Out-Null

foreach ($file in $RuntimeFiles) {
  Copy-Item -Path (Join-Path $SrcDir $file) -Destination (Join-Path $DestDir $file) -Force
}

foreach ($dir in $RuntimeDirs) {
  $TargetSubdir = Join-Path $DestDir $dir
  if (Test-Path $TargetSubdir) {
    Remove-Item -Path $TargetSubdir -Recurse -Force
  }
  Copy-Item -Path (Join-Path $SrcDir $dir) -Destination $TargetSubdir -Recurse -Force
  Get-ChildItem -Path $TargetSubdir -Recurse -Force -Include '.DS_Store', '*.tmp', '*.bak', '.git*', 'node_modules', 'scratch' |
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}

$DataDir = if ($env:AGY_CANVAS_BG_DATA_DIR) { $env:AGY_CANVAS_BG_DATA_DIR } else { Join-Path $HOME '.gemini\antigravity\plugin_data\agy-canvas-bg' }
Write-Host "Installed agy-canvas-bg to $DestDir"
Write-Host "User data directory (untouched): $DataDir"
Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Enable Canvas Wallpaper in Antigravity Customizations (customization://agy-canvas-bg)"
Write-Host "  2. Open settings in the Aux Pane: sidecar://agy-canvas-bg/wallpaper/"
Write-Host "  3. If Antigravity was not started with a debug port, launch manually with --remote-debugging-port=0"
