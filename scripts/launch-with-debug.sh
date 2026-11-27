#!/usr/bin/env bash
set -euo pipefail

# Opt-in manual helper to launch Antigravity with a local CDP debug port.
# agy-canvas-bg never auto-restarts Antigravity or modifies its binaries.

DRY_RUN=0
EXTRA_ARGS=()
for arg in "$@"; do
  if [[ "${arg}" == "--dry-run" ]]; then
    DRY_RUN=1
  else
    EXTRA_ARGS+=("${arg}")
  fi
done

OS_NAME="$(uname -s)"
DEBUG_FLAG="--remote-debugging-port=0"

if [[ "${OS_NAME}" == "Darwin" ]]; then
  APP_PATH="${ANTIGRAVITY_APP_PATH:-/Applications/Antigravity.app}"
  if [[ "${DRY_RUN}" -eq 1 ]]; then
    echo "open -n -a \"${APP_PATH}\" --args ${DEBUG_FLAG}${EXTRA_ARGS[*]:+ ${EXTRA_ARGS[*]}}"
    exit 0
  fi
  if [[ ! -d "${APP_PATH}" ]]; then
    echo "Error: Antigravity app not found at ${APP_PATH}. Set ANTIGRAVITY_APP_PATH if installed elsewhere." >&2
    exit 1
  fi
  echo "Launching Antigravity with ${DEBUG_FLAG}..."
  exec open -n -a "${APP_PATH}" --args "${DEBUG_FLAG}" ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}
fi

BIN_PATH="${ANTIGRAVITY_BIN:-antigravity}"
if [[ "${DRY_RUN}" -eq 1 ]]; then
  echo "${BIN_PATH} ${DEBUG_FLAG}${EXTRA_ARGS[*]:+ ${EXTRA_ARGS[*]}}"
  exit 0
fi

if ! command -v "${BIN_PATH}" >/dev/null 2>&1; then
  if grep -qi microsoft /proc/version 2>/dev/null; then
    echo "WSL2 detected: launch Antigravity on Windows using scripts/launch-with-debug.ps1" >&2
    echo "agy-canvas-bg automatically detects /mnt/c/Users/<user>/AppData/Roaming/Antigravity/DevToolsActivePort." >&2
  else
    echo "Error: '${BIN_PATH}' command not found. Set ANTIGRAVITY_BIN to the Antigravity executable." >&2
  fi
  exit 1
fi

echo "Launching Antigravity with ${DEBUG_FLAG}..."
exec "${BIN_PATH}" "${DEBUG_FLAG}" ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}
