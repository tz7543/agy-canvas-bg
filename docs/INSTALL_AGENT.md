# Install Canvas Wallpaper (`agy-canvas-bg`) via Antigravity Agent

Copy and paste one of the prompts below into an **Antigravity 2.0** conversation.

---

## Prompt (English)

```text
Please install the Canvas Wallpaper (agy-canvas-bg) plugin from https://github.com/tz7543/agy-canvas-bg:
1. Either run `agy plugin install https://github.com/tz7543/agy-canvas-bg` directly, or clone the repository in a temporary/workspace directory (do NOT modify ~/.gemini/config/config.json or any Antigravity application binaries), run `npm run check && npm test`, and run `./install.sh` (macOS/Linux/WSL2) or `.\install.ps1` (Windows PowerShell) so only runtime files are installed to `${AGY_PLUGINS_DIR:-~/.gemini/config/plugins}/agy-canvas-bg` without modifying `plugin_data`.
2. Give me the clickable links to enable the plugin (`customization://agy-canvas-bg`) and open the Aux Pane (`sidecar://agy-canvas-bg/wallpaper/`), and remind me how to launch Antigravity manually with `--remote-debugging-port=0` if `diagnostics.json` reports `ERR_CDP_NO_PORT`.
```

---

## 提示詞（繁體中文）

```text
請幫我安裝 Canvas Wallpaper（agy-canvas-bg）外掛，來源為 https://github.com/tz7543/agy-canvas-bg：
1. 可直接使用 `agy plugin install https://github.com/tz7543/agy-canvas-bg` 安裝；或取得原始碼後先執行 `npm run check && npm test` 驗證（嚴禁手動編輯 ~/.gemini/config/config.json 或修改 Antigravity 程式本體），再執行 `./install.sh`（macOS/Linux/WSL2）或 `.\install.ps1`（Windows PowerShell），將執行期檔案乾淨安裝到 `${AGY_PLUGINS_DIR:-~/.gemini/config/plugins}/agy-canvas-bg` 並保留現有 `plugin_data`。
2. 安裝完成後，請提供可點擊的連結讓我啟用外掛（customization://agy-canvas-bg）與開啟設定面板（sidecar://agy-canvas-bg/wallpaper/）；若 `diagnostics.json` 顯示 `ERR_CDP_NO_PORT`，請提醒我如何手動加上 `--remote-debugging-port=0` 啟動 Antigravity。
```
