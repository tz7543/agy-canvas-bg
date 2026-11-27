# Canvas Wallpaper (`agy-canvas-bg`)

> **為 Antigravity 2.0 主對話畫布提供「零遮擋、不搶戲」的自訂桌布與程式化氛圍背景。**

[English README](README.md) · [Agent 安裝指令](docs/INSTALL_AGENT.md) · [更新日誌](CHANGELOG.md) · [MIT 授權](LICENSE)

**Canvas Wallpaper**（`agy-canvas-bg`）是一個零第三方 npm 相依套件的 Node.js ESM 外掛，專為 **Antigravity 2.0** 設計。它能為主對話畫布加上自訂點陣桌布或程式化氛圍背景，同時確保文字可讀性、互動元件完整與 `agy-powertools` 的相容性。

---

## v1.0.0 核心功能

### 1. 零遮擋堆疊架構
- **僅作用於主對話畫布**：只掛載於 `[data-testid="conversation-view"]`（與空白新對話畫布），左側導覽欄、標題列與右側輔助面板維持原廠實底。
- **安全圖層隔離**：在 `[data-agy-canvas-bg-host="true"]` 建立 `isolation: isolate` 且**絕不設定 `overflow: hidden`**，完整保留 `agy-powertools` 光環與流光特效；背景圖層與中心柔化遮罩位於 `z-index: -2` / `-1` 且 `pointer-events: none`。
- **互動元件保護**：輸入框（`agent-input-box`）、使用者氣泡（`user-message-bubble`）、`pre`/`code` 區塊、工具摺疊列、`.xterm` 終端機、選單與彈窗皆保持在背景之上。
- **輸入框頂部漸層條清理**：自動偵測並清理輸入框正上方的多餘漸層／空條與向上陰影，停用或卸載時會完整還原原始行內樣式。

### 2. 背景來源、帶圖問 AI 調校與智慧調色
- **自訂圖片**：支援 PNG、JPEG、WebP、GIF、AVIF（上限 8 MB，嚴格檢查 Binary Magic Bytes 並阻擋 SVG/HTML）。支援**共用（Shared）**或**深淺色分離（Separate）**槽位、瀏覽器端自動縮放（`<= 2560px`）與一鍵**智慧調色（Auto-Tune）**。
- **帶截圖問 AI 調校**：當畫布套用自訂背景圖片時，可一鍵透過 CDP 擷取目前對話畫布截圖，並帶上背景原圖與預設好的 Prompt 直接開啟 Antigravity 新對話，讓 AI 直接幫你檢視並調整畫面參數。
- **程式化氛圍背景（Ambient Themes）**：免圖片的純 CSS 與幾何 SVG Data-URI 背景（`aurora-mesh`、`dot-matrix`、`blueprint-grid`、`soft-grain`、`radial-glow`），支援跟隨主題強調色、自訂雙色、縮放比例（`50–200%`）與透明度（`0–100%`）。

### 3. 視覺微調、表面材質與省電守護
- **滿版 Cover 與側邊／角落立繪（Watermark）**：支援滿版填滿或 6 個角落／側邊錨點（`right-side`、`left-side`、`bottom-right`、`bottom-left`、`top-right`、`top-left`）、大小（`18–75%`）與柔邊羽化（`15–85%`）。
- **深／淺色獨立調校**：可讀性安全上限（Cover 預設最高 `60%`、Watermark `75%`，可手動解鎖至 `100%`）、模糊、飽和度、亮度、對比、混合模式（`normal`、`screen`、`multiply`、`soft-light`）、中心柔化遮罩、閱讀襯底、**2D 焦點十字準星**（`positionX`/`positionY`）、**縮放**（`100–200%`）與**水平翻轉（Flip X）**。
- **表面材質與邊緣暗角**：可選開啟的卡片微透材質（`cardOpacity` `75–100%`、`cardBlur` `0–24px`，僅套用於輸入框、使用者氣泡與概覽面板，並在 `forced-colors: active` 自動停用），搭配 `readingStyle`、`textShadow` 與 `edgeVignette`。
- **動態桌布省電守護**：自動擷取動態 GIF/WebP 首幀，於視窗失焦、分頁隱藏或系統開啟減少動態效果（`prefers-reduced-motion`）時自動暫停動畫。
- **作用域自訂 CSS**：最高 8 KB 的自訂 CSS（自動過濾 `</style`），停用背景時會立即移除。

### 4. 桌布圖庫、輪播與工作區綁定
- **桌布圖庫與自動輪播**：最多儲存 24 張桌布，支援收藏、一鍵套用／刪除、**立即隨機切換（Shuffle Now）**，以及按**每次對話（conversation）**、**定時（interval）**、**每日（daily）**自動輪播。
- **預設風格與主題包匯出／匯入**：內建 4 種風格（`anime-dark`、`anime-bright`、`side-art`、`subtle`）、最多 20 組自訂風格，並支援設定檔 JSON 與含圖主題包（`agy-canvas-bg-pack`）匯出／匯入。
- **工作區專屬綁定**：最多為 30 個工作區綁定獨立風格、指定桌布或暫停背景。
- **9 種介面語言**：支援 `auto` 自動偵測及繁體中文、简体中文、English、日本語、한국어、Français、Deutsch、Español、Русский。

### 5. 低開銷執行設計
- **檔案中繼資料快取**：`settings.json`、`images/meta.json` 與 `images/library.json` 皆透過 `statSync`（`mtimeMs`、`size`、`ino`）快取讀取結果，檔案未異動時可略過重複讀檔與 JSON 解析，同時回傳獨立複本防止外部污染。
- **防抖與剪枝的 DOM 掃描**：渲染腳本使用 `250ms` 尾隨防抖、略過串流回應／程式碼／終端機子樹異動、在 `TreeWalker` 掃描時剪枝跳過受保護元件、快取 `parseRgb` 解析結果（上限 256 筆）、節流堆疊探針，並在預設中性值時輸出 `filter: none`。
- **條件式圖檔快取與背景節流**：Aux Pane 伺服器在讀取圖片位元組前先依檔案中繼資料計算 `ETag`（支援 `304 Not Modified`）；前端則於分頁隱藏時暫停輪詢、操作滑桿／焦點時避免覆寫控制項，並透過簽章比對略過未變動的 DOM 重繪。
- **閒置 CDP 跳過機制**：當設定與狀態未變更時，CDP 主機略過重複的 `setSettings` 注入與未變動的 `diagnostics.json` 寫入，並在未偵測到除錯埠時套用緩和退避。

---

## 安裝與解除安裝

- 需求環境：**Antigravity 2.0**、**Node.js 22+**（無需安裝任何 npm 套件）

### 方式 A：Antigravity CLI 一鍵安裝（推薦）
```bash
agy plugin install https://github.com/tz7543/agy-canvas-bg
```
若要解除安裝，可執行 `agy plugin uninstall agy-canvas-bg`。

### 方式 B：安裝腳本（macOS / Linux / WSL2）
```bash
git clone https://github.com/tz7543/agy-canvas-bg agy-canvas-bg
cd agy-canvas-bg
./install.sh
```
解除安裝：`./uninstall.sh`（預設保留使用者圖片與設定；加上 `--purge-data` 才會一併清除）。

### Windows (PowerShell)
```powershell
git clone https://github.com/tz7543/agy-canvas-bg agy-canvas-bg
cd agy-canvas-bg
.\install.ps1
```
解除安裝：`.\uninstall.ps1`（預設保留資料；加上 `-PurgeData` 才會一併清除）。

### 透過 Antigravity Agent 安裝
可將 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md) 中的提示詞直接貼給 Antigravity Agent 協助安裝與檢查。

---

## 被動式 CDP 連線與跨平台設定

`agy-canvas-bg` **不會**修改 Antigravity 應用程式檔案、**不會**編輯 `~/.gemini/config/config.json`，也**不會**強制關閉或重啟 Antigravity。它僅透過 `DevToolsActivePort` 被動連接本機除錯埠，與 `agy-powertools` 完全隔離共存。

若 Antigravity 啟動時未開啟除錯埠，請手動加上 `--remote-debugging-port=0` 啟動，或執行選用的輔助腳本：
- **macOS / Linux**：`./scripts/launch-with-debug.sh`
- **Windows**：`.\scripts\launch-with-debug.ps1`
- **WSL2**：在 Windows 端以 `--remote-debugging-port=0` 啟動 Antigravity 後，若 Linux 路徑無 `DevToolsActivePort`，`agy-canvas-bg` 會自動偵測 `/mnt/c/Users/<winUser>/AppData/Roaming/Antigravity/DevToolsActivePort`。

### 與 `agy-powertools` 共存
`agy-canvas-bg` 與 `agy-powertools` 完全隔離共存：
- 各自獨立的外掛目錄、專屬 `plugin_data` 資料夾與獨立的 Sidecar 連接埠。
- `agy-canvas-bg` 會排除 `/powertools`、`/customizations`、`/automations` 與 `/settings` 路由，保護 `[data-agy-powertools-root]`、`.pt-tip-pop` 與 `[data-testid^="agy-"]`，且不在主容器設定 `overflow: hidden`，讓 `agy-powertools` 的光環與流光特效不被裁切。

---

## Agent Skill

內建 Skill `skills/canvas-wallpaper/SKILL.md`（`canvas-wallpaper`）可讓 Antigravity Agent 協助開啟 `[Canvas Wallpaper](sidecar://agy-canvas-bg/wallpaper/)`、檢視 `diagnostics.json`、安全調整設定或切換預設風格，同時嚴格遵守不改動 `config.json` 與程式本體的安全邊界。

---

## 隱私與安全邊界

- **100% 本機運行**：零遙測、零分析追蹤，也不會使用外部 API 金鑰或連向第三方端點。**帶截圖問 AI 調校**僅呼叫 Antigravity 本機的 `ConversationService`（`ANTIGRAVITY_LS_ADDRESS`）在現有 Antigravity 工作階段中開啟新對話，並以 `0600` 權限將 `ai-snapshots/canvas-latest.png` 寫入本機資料夾。
- **Token 驗證本機介面**：Aux Pane API 僅監聽 `127.0.0.1` 並要求對應的存取權杖。
- **嚴格格式與路徑防護**：圖片與主題包僅接受點陣圖檔（拒絕 SVG/HTML），設定匯入阻擋原型鏈污染（`__proto__`、`constructor`、`prototype`），圖庫 ID 嚴格過濾以防路徑穿越，資料檔案採 `0600` 權限儲存於獨立的 `plugin_data` 目錄。

---

## 開發測試

```bash
npm run check
npm test
agy plugin validate --strict .
```
