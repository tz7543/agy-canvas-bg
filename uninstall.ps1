[CmdletBinding()]
param(
  [switch]$PurgeData
)

$ErrorActionPreference = 'Stop'

$PluginsDir = if ($env:AGY_PLUGINS_DIR) { $env:AGY_PLUGINS_DIR } else { Join-Path $HOME '.gemini\config\plugins' }
$DestDir = Join-Path $PluginsDir 'agy-canvas-bg'
$DataDir = if ($env:AGY_CANVAS_BG_DATA_DIR) { $env:AGY_CANVAS_BG_DATA_DIR } else { Join-Path $HOME '.gemini\antigravity\plugin_data\agy-canvas-bg' }

if (Test-Path $DestDir) {
  Remove-Item -Path $DestDir -Recurse -Force
  Write-Host "Removed plugin directory: $DestDir"
} else {
  Write-Host "Plugin directory not found (already removed): $DestDir"
}

if ($PurgeData) {
  if (Test-Path $DataDir) {
    Remove-Item -Path $DataDir -Recurse -Force
    Write-Host "Purged plugin data directory: $DataDir"
  } else {
    Write-Host "Plugin data directory not found: $DataDir"
  }
} else {
  Write-Host "Preserved user data directory: $DataDir (pass -PurgeData to remove)"
}
