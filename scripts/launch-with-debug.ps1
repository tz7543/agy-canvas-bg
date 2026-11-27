[CmdletBinding()]
param(
  [switch]$DryRun,
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs
)

# Opt-in manual helper to launch Antigravity with a local CDP debug port.
# agy-canvas-bg never auto-restarts Antigravity or modifies its binaries.

$ErrorActionPreference = 'Stop'

$Candidates = @(
  $env:ANTIGRAVITY_EXE,
  (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\Antigravity.exe')
) | Where-Object { $_ -and (Test-Path $_) }

$ExePath = $Candidates | Select-Object -First 1
if (-not $ExePath) {
  $Cmd = Get-Command antigravity -ErrorAction SilentlyContinue
  if ($Cmd) { $ExePath = $Cmd.Source }
}

$LaunchArgs = @('--remote-debugging-port=0')
if ($ExtraArgs) { $LaunchArgs += $ExtraArgs }

if ($DryRun) {
  $DisplayExe = if ($ExePath) { $ExePath } else { '"%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe"' }
  Write-Host "$DisplayExe $($LaunchArgs -join ' ')"
  exit 0
}

if (-not $ExePath) {
  throw 'Antigravity executable not found. Set $env:ANTIGRAVITY_EXE to Antigravity.exe.'
}

Write-Host "Launching $ExePath $($LaunchArgs -join ' ')..."
Start-Process -FilePath $ExePath -ArgumentList $LaunchArgs
