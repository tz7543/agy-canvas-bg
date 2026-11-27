#!/usr/bin/env bash
set -euo pipefail

PURGE_DATA=0
for arg in "$@"; do
  case "${arg}" in
    --purge-data)
      PURGE_DATA=1
      ;;
    -h|--help)
      echo "Usage: $0 [--purge-data]"
      echo "  Removes agy-canvas-bg from AGY_PLUGINS_DIR while preserving plugin_data by default."
      echo "  --purge-data  Also delete settings, diagnostics, and wallpaper images."
      exit 0
      ;;
    *)
      echo "Error: unknown option '${arg}'" >&2
      echo "Usage: $0 [--purge-data]" >&2
      exit 1
      ;;
  esac
done

PLUGINS_DIR="${AGY_PLUGINS_DIR:-${HOME}/.gemini/config/plugins}"
DEST_DIR="${PLUGINS_DIR}/agy-canvas-bg"
DATA_DIR="${AGY_CANVAS_BG_DATA_DIR:-${HOME}/.gemini/antigravity/plugin_data/agy-canvas-bg}"

if [[ -e "${DEST_DIR}" ]]; then
  rm -rf "${DEST_DIR}"
  echo "Removed plugin directory: ${DEST_DIR}"
else
  echo "Plugin directory not found (already removed): ${DEST_DIR}"
fi

if [[ "${PURGE_DATA}" -eq 1 ]]; then
  if [[ -e "${DATA_DIR}" ]]; then
    rm -rf "${DATA_DIR}"
    echo "Purged plugin data directory: ${DATA_DIR}"
  else
    echo "Plugin data directory not found: ${DATA_DIR}"
  fi
else
  echo "Preserved user data directory: ${DATA_DIR} (pass --purge-data to remove)"
fi
