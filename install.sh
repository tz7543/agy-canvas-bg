#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
PLUGINS_DIR="${AGY_PLUGINS_DIR:-${HOME}/.gemini/config/plugins}"
DEST_DIR="${PLUGINS_DIR}/agy-canvas-bg"

RUNTIME_FILES=("plugin.json" "package.json" "README.md")
RUNTIME_DIRS=("assets" "lib" "sidecars" "skills")

for item in "${RUNTIME_FILES[@]}" "${RUNTIME_DIRS[@]}"; do
  if [[ ! -e "${SRC_DIR}/${item}" ]]; then
    echo "Error: missing required runtime item '${item}' in ${SRC_DIR}" >&2
    exit 1
  fi
done

mkdir -p "${PLUGINS_DIR}"

if [[ -d "${DEST_DIR}" ]]; then
  RESOLVED_DEST="$(cd "${DEST_DIR}" && pwd -P)"
  if [[ "${RESOLVED_DEST}" == "${SRC_DIR}" ]]; then
    echo "agy-canvas-bg is already located at ${DEST_DIR}; nothing to copy."
    exit 0
  fi
fi

mkdir -p "${DEST_DIR}"

for file in "${RUNTIME_FILES[@]}"; do
  cp "${SRC_DIR}/${file}" "${DEST_DIR}/${file}"
done

for dir in "${RUNTIME_DIRS[@]}"; do
  rm -rf "${DEST_DIR:?}/${dir}"
  cp -R "${SRC_DIR}/${dir}" "${DEST_DIR}/${dir}"
  find "${DEST_DIR}/${dir}" \( -name '.DS_Store' -o -name '*.tmp' -o -name '*.bak' -o -name '.git*' -o -name 'node_modules' -o -name 'scratch' \) -prune -exec rm -rf {} +
done

echo "Installed agy-canvas-bg to ${DEST_DIR}"
echo "User data directory (untouched): ${AGY_CANVAS_BG_DATA_DIR:-${HOME}/.gemini/antigravity/plugin_data/agy-canvas-bg}"
echo ""
echo "Next steps:"
echo "  1. Enable Canvas Wallpaper in Antigravity Customizations (customization://agy-canvas-bg)"
echo "  2. Open settings in the Aux Pane: sidecar://agy-canvas-bg/wallpaper/"
echo "  3. If Antigravity was not started with a debug port, launch manually with --remote-debugging-port=0"
