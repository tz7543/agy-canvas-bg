import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_LIBRARY_ITEMS } from '../images.mjs';
import { SAFE_VISIBILITY_CAP, UNLOCKED_VISIBILITY_CAP } from '../settings.mjs';
import {
  LANGUAGE_LABELS,
  LANGUAGE_OPTIONS,
  SUPPORTED_LANGUAGES,
  formatMessage,
  getMessages
} from '../locales/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const STYLES_CSS = readFileSync(join(HERE, 'styles.css'), 'utf8');
const CLIENT_JS = readFileSync(join(HERE, 'client.js'), 'utf8');

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function safeJsonScript(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

function tMsg(messages, key, vars) {
  const tmpl = Object.hasOwn(messages, key) ? messages[key] : key;
  return vars ? formatMessage(tmpl, vars) : String(tmpl);
}

/**
 * Render the self-contained Aux Pane HTML document with inlined CSS, client JS, and localized SSR text.
 */
export function renderAuxPaneHtml({
  initialLang = 'en',
  selectedLanguage = 'auto',
  initialMessages = getMessages(initialLang)
} = {}) {
  const m = initialMessages;
  const safeLang = SUPPORTED_LANGUAGES.includes(initialLang) ? initialLang : 'en';
  const safeSelected = LANGUAGE_OPTIONS.includes(selectedLanguage) ? selectedLanguage : 'auto';
  const autoOptionLabel = tMsg(m, 'languageAuto', {
    detected: LANGUAGE_LABELS[safeLang] || safeLang
  });
  const langOptionsHtml = [
    `<option value="auto"${safeSelected === 'auto' ? ' selected' : ''}>${escapeHtml(autoOptionLabel)}</option>`,
    ...SUPPORTED_LANGUAGES.map(code => (
      `<option value="${code}"${safeSelected === code ? ' selected' : ''}>${escapeHtml(LANGUAGE_LABELS[code])}</option>`
    ))
  ].join('');

  const bootstrapPayload = {
    i18n: {
      resolved: safeLang,
      labels: LANGUAGE_LABELS,
      messages: m
    },
    limits: {
      safeCover: SAFE_VISIBILITY_CAP.cover,
      safeWatermark: SAFE_VISIBILITY_CAP.watermark,
      unlockedCap: UNLOCKED_VISIBILITY_CAP,
      maxLibraryItems: MAX_LIBRARY_ITEMS
    }
  };

  return `<!doctype html>
<html lang="${escapeHtml(safeLang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(tMsg(m, 'pageTitle'))}</title>
  <script src="/preload.js"></script>
  <style>
${STYLES_CSS}
  </style>
</head>
<body>
  <main class="shell">
    <section class="card">
      <div class="header-row">
        <div class="status-wrap">
          <div class="status-pill" id="status-pill" data-connected="false">
            <span class="status-dot" aria-hidden="true"></span>
            <span id="status-icon" aria-hidden="true">…</span>
            <span id="status-text">${escapeHtml(tMsg(m, 'statusChecking'))}</span>
          </div>
        </div>
        <div class="header-actions">
          <div class="switch-wrap">
            <span id="enable-label" data-i18n="enableLabel">${escapeHtml(tMsg(m, 'enableLabel'))}</span>
            <button type="button" class="switch-btn" id="enable-switch" role="switch" aria-checked="true" aria-labelledby="enable-label">
              <span class="switch-thumb" aria-hidden="true"></span>
            </button>
          </div>
        </div>
      </div>

      <div class="lang-row">
        <label for="lang-select" data-i18n="languageLabel">${escapeHtml(tMsg(m, 'languageLabel'))}</label>
        <select class="lang-select" id="lang-select">${langOptionsHtml}</select>
      </div>

      <div class="banner" id="disconnected-banner" hidden>
        <div data-i18n="disconnectedHint">${escapeHtml(tMsg(m, 'disconnectedHint'))}</div>
        <div class="cmd-box" id="launch-cmd"></div>
        <div class="btn-row">
          <button type="button" class="btn" id="copy-cmd-btn" data-i18n="copyLaunchCmd">${escapeHtml(tMsg(m, 'copyLaunchCmd'))}</button>
          <button type="button" class="btn primary" id="reconnect-btn" data-i18n="reconnectBtn">${escapeHtml(tMsg(m, 'reconnectBtn'))}</button>
        </div>
      </div>

      <details class="diag-box" id="diag-details">
        <summary data-i18n="diagSummary">${escapeHtml(tMsg(m, 'diagSummary'))}</summary>
        <pre class="diag-pre" id="diag-output">${escapeHtml(tMsg(m, 'diagLoading'))}</pre>
      </details>
    </section>

    <section class="card">
      <div class="section-title">
        <span data-i18n="previewTitle">${escapeHtml(tMsg(m, 'previewTitle'))}</span>
        <div class="btn-row">
          <button type="button" class="btn active" id="preview-dark-btn" data-i18n="themeDark">${escapeHtml(tMsg(m, 'themeDark'))}</button>
          <button type="button" class="btn" id="preview-light-btn" data-i18n="themeLight">${escapeHtml(tMsg(m, 'themeLight'))}</button>
        </div>
      </div>

      <div class="preview-stage" id="preview-stage" data-theme="dark">
        <div class="preview-bg-img" id="preview-bg-img"></div>
        <div class="preview-bg-veil" id="preview-bg-veil"></div>
        <div class="preview-bubble" id="preview-bubble" data-i18n="previewBubble">${escapeHtml(tMsg(m, 'previewBubble'))}</div>
        <div class="preview-reply" id="preview-reply">
          <span data-i18n="previewReplyBefore">${escapeHtml(tMsg(m, 'previewReplyBefore'))}</span><span class="preview-code">code-block</span><span data-i18n="previewReplyAfter">${escapeHtml(tMsg(m, 'previewReplyAfter'))}</span>
        </div>
        <div class="preview-composer" id="preview-composer" data-i18n="previewComposer">${escapeHtml(tMsg(m, 'previewComposer'))}</div>
      </div>

      <div class="btn-row">
        <button type="button" class="btn" data-preset="anime-dark" data-i18n="presetAnimeDark">${escapeHtml(tMsg(m, 'presetAnimeDark'))}</button>
        <button type="button" class="btn" data-preset="anime-bright" data-i18n="presetAnimeBright">${escapeHtml(tMsg(m, 'presetAnimeBright'))}</button>
        <button type="button" class="btn" data-preset="side-art" data-i18n="presetSideArt">${escapeHtml(tMsg(m, 'presetSideArt'))}</button>
        <button type="button" class="btn" data-preset="subtle" data-i18n="presetSubtle">${escapeHtml(tMsg(m, 'presetSubtle'))}</button>
      </div>

      <div class="sub-block">
        <div class="section-title">
          <span data-i18n="customPresetsTitle">${escapeHtml(tMsg(m, 'customPresetsTitle'))}</span>
        </div>
        <div class="input-row">
          <input type="text" class="text-input" id="custom-preset-name" maxlength="48" data-i18n-placeholder="savePresetPlaceholder" placeholder="${escapeHtml(tMsg(m, 'savePresetPlaceholder'))}" />
          <button type="button" class="btn" id="save-preset-btn" data-i18n="savePresetBtn">${escapeHtml(tMsg(m, 'savePresetBtn'))}</button>
        </div>
        <div class="custom-presets-list" id="custom-presets-list"></div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm" id="export-settings-btn" data-i18n="exportSettingsBtn">${escapeHtml(tMsg(m, 'exportSettingsBtn'))}</button>
          <button type="button" class="btn btn-sm" id="export-pack-btn" data-i18n="exportPackBtn">${escapeHtml(tMsg(m, 'exportPackBtn'))}</button>
          <button type="button" class="btn btn-sm" id="import-pack-btn" data-i18n="importBtn">${escapeHtml(tMsg(m, 'importBtn'))}</button>
          <input type="file" id="import-file-input" accept="application/json,.json" hidden />
        </div>
      </div>
    </section>

    <section class="card">
      <div class="section-title">
        <span data-i18n="sourceTitle">${escapeHtml(tMsg(m, 'sourceTitle'))}</span>
        <div class="btn-row">
          <button type="button" class="btn active" id="source-image-btn" data-i18n="sourceImage">${escapeHtml(tMsg(m, 'sourceImage'))}</button>
          <button type="button" class="btn" id="source-ambient-btn" data-i18n="sourceAmbient">${escapeHtml(tMsg(m, 'sourceAmbient'))}</button>
        </div>
      </div>

      <div id="ambient-panel" hidden>
        <div class="sub-block">
          <div class="section-title"><span data-i18n="ambientPatternTitle">${escapeHtml(tMsg(m, 'ambientPatternTitle'))}</span></div>
          <div class="btn-row">
            <button type="button" class="btn active" data-ambient-pattern="aurora-mesh" data-i18n="ambientAuroraMesh">${escapeHtml(tMsg(m, 'ambientAuroraMesh'))}</button>
            <button type="button" class="btn" data-ambient-pattern="dot-matrix" data-i18n="ambientDotMatrix">${escapeHtml(tMsg(m, 'ambientDotMatrix'))}</button>
            <button type="button" class="btn" data-ambient-pattern="blueprint-grid" data-i18n="ambientBlueprintGrid">${escapeHtml(tMsg(m, 'ambientBlueprintGrid'))}</button>
            <button type="button" class="btn" data-ambient-pattern="soft-grain" data-i18n="ambientSoftGrain">${escapeHtml(tMsg(m, 'ambientSoftGrain'))}</button>
            <button type="button" class="btn" data-ambient-pattern="radial-glow" data-i18n="ambientRadialGlow">${escapeHtml(tMsg(m, 'ambientRadialGlow'))}</button>
          </div>
          <div class="switch-row">
            <span id="ambient-accent-label" data-i18n="ambientUseThemeAccent">${escapeHtml(tMsg(m, 'ambientUseThemeAccent'))}</span>
            <button type="button" class="switch-btn" id="ambient-accent-switch" role="switch" aria-checked="true" aria-labelledby="ambient-accent-label">
              <span class="switch-thumb" aria-hidden="true"></span>
            </button>
          </div>
          <div class="color-row" id="ambient-colors-row">
            <label class="color-field">
              <span data-i18n="ambientPrimaryColor">${escapeHtml(tMsg(m, 'ambientPrimaryColor'))}</span>
              <input type="color" id="ambient-primary-color" value="#6366f1" />
            </label>
            <label class="color-field">
              <span data-i18n="ambientSecondaryColor">${escapeHtml(tMsg(m, 'ambientSecondaryColor'))}</span>
              <input type="color" id="ambient-secondary-color" value="#ec4899" />
            </label>
          </div>
          <div class="slider-group">
            <div class="slider-head"><label for="slider-ambient-scale" data-i18n="ambientScale">${escapeHtml(tMsg(m, 'ambientScale'))}</label><span class="slider-val" id="val-ambient-scale">100%</span></div>
            <input type="range" id="slider-ambient-scale" min="50" max="200" value="100" />
          </div>
          <div class="slider-group">
            <div class="slider-head"><label for="slider-ambient-opacity" data-i18n="ambientOpacity">${escapeHtml(tMsg(m, 'ambientOpacity'))}</label><span class="slider-val" id="val-ambient-opacity">45%</span></div>
            <input type="range" id="slider-ambient-opacity" min="0" max="100" value="45" />
          </div>
          <div class="hint-text" data-i18n="ambientReadyHint">${escapeHtml(tMsg(m, 'ambientReadyHint'))}</div>
        </div>
      </div>

      <div id="image-panel">
        <div class="sub-block">
          <div class="section-title">
            <span data-i18n="imageSectionTitle">${escapeHtml(tMsg(m, 'imageSectionTitle'))}</span>
            <div class="btn-row">
              <button type="button" class="btn active" id="pairing-shared-btn" data-i18n="pairingShared">${escapeHtml(tMsg(m, 'pairingShared'))}</button>
              <button type="button" class="btn" id="pairing-separate-btn" data-i18n="pairingSeparate">${escapeHtml(tMsg(m, 'pairingSeparate'))}</button>
            </div>
          </div>

          <div class="btn-row" id="slot-tabs" hidden>
            <button type="button" class="btn active" data-slot-tab="dark" data-i18n="slotDark">${escapeHtml(tMsg(m, 'slotDark'))}</button>
            <button type="button" class="btn" data-slot-tab="light" data-i18n="slotLight">${escapeHtml(tMsg(m, 'slotLight'))}</button>
          </div>

          <div class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="${escapeHtml(tMsg(m, 'dropzoneAria'))}">
            <div class="thumb-wrap">
              <img class="thumb-img" id="slot-thumb" alt="${escapeHtml(tMsg(m, 'thumbAlt'))}" hidden />
              <div class="thumb-meta">
                <span class="thumb-name" id="slot-name">${escapeHtml(tMsg(m, 'noImageShared'))}</span>
                <span class="thumb-sub" id="slot-sub">${escapeHtml(tMsg(m, 'dropzoneHint'))}</span>
              </div>
            </div>
            <div class="btn-row">
              <button type="button" class="btn primary" id="pick-file-btn" data-i18n="pickImageBtn">${escapeHtml(tMsg(m, 'pickImageBtn'))}</button>
              <button type="button" class="btn danger" id="clear-slot-btn" data-i18n="clearImageBtn" hidden>${escapeHtml(tMsg(m, 'clearImageBtn'))}</button>
            </div>
          </div>
          <input type="file" id="file-input" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden />

          <div class="row-between" id="auto-tone-row" hidden>
            <span class="hint-text" id="auto-tone-hint" data-i18n="autoToneHint">${escapeHtml(tMsg(m, 'autoToneHint'))}</span>
            <button type="button" class="btn btn-sm" id="auto-tone-btn" data-i18n="autoToneBtn">${escapeHtml(tMsg(m, 'autoToneBtn'))}</button>
          </div>

          <div class="sub-block ai-panel" id="ai-tune-panel" hidden>
            <div class="section-title">
              <span data-i18n="aiTuneTitle">${escapeHtml(tMsg(m, 'aiTuneTitle'))}</span>
            </div>
            <div class="hint-text" id="ai-tune-hint" data-i18n="aiTuneHint">${escapeHtml(tMsg(m, 'aiTuneHint'))}</div>
            <div class="btn-row">
              <button type="button" class="btn primary" id="ai-tune-btn" data-i18n="aiTuneBtn">${escapeHtml(tMsg(m, 'aiTuneBtn'))}</button>
              <button type="button" class="btn btn-sm" id="ai-open-conv-btn" data-i18n="aiOpenConvBtn" hidden>${escapeHtml(tMsg(m, 'aiOpenConvBtn'))}</button>
            </div>
            <details class="diag-box" id="ai-prompt-details">
              <summary data-i18n="aiPromptPreviewSummary">${escapeHtml(tMsg(m, 'aiPromptPreviewSummary'))}</summary>
              <pre class="diag-pre" id="ai-prompt-output">${escapeHtml(tMsg(m, 'diagLoading'))}</pre>
            </details>
          </div>
        </div>

        <div class="sub-block">
          <div class="section-title">
            <span data-i18n="libraryTitle">${escapeHtml(tMsg(m, 'libraryTitle'))}</span>
            <span class="badge" id="library-count">${escapeHtml(tMsg(m, 'libraryCount', { count: 0, max: MAX_LIBRARY_ITEMS }))}</span>
          </div>
          <div class="hint-text" id="library-empty" data-i18n="libraryEmpty">${escapeHtml(tMsg(m, 'libraryEmpty'))}</div>
          <div class="library-grid" id="library-grid" hidden></div>

          <div class="control-row">
            <label for="rotation-mode-select" data-i18n="rotationLabel">${escapeHtml(tMsg(m, 'rotationLabel'))}</label>
            <select class="control-select" id="rotation-mode-select">
              <option value="off" data-i18n="rotationOff">${escapeHtml(tMsg(m, 'rotationOff'))}</option>
              <option value="conversation" data-i18n="rotationConversation">${escapeHtml(tMsg(m, 'rotationConversation'))}</option>
              <option value="interval" data-i18n="rotationInterval">${escapeHtml(tMsg(m, 'rotationInterval'))}</option>
              <option value="daily" data-i18n="rotationDaily">${escapeHtml(tMsg(m, 'rotationDaily'))}</option>
            </select>
          </div>

          <div class="slider-group" id="rotation-interval-row" hidden>
            <div class="slider-head"><label for="slider-rotation-interval" data-i18n="rotationIntervalSlider">${escapeHtml(tMsg(m, 'rotationIntervalSlider'))}</label><span class="slider-val" id="val-rotation-interval">30m</span></div>
            <input type="range" id="slider-rotation-interval" min="5" max="1440" step="5" value="30" />
          </div>

          <div class="row-between">
            <div class="switch-wrap">
              <span id="rotation-fav-label" data-i18n="rotationOnlyFavorites">${escapeHtml(tMsg(m, 'rotationOnlyFavorites'))}</span>
              <button type="button" class="switch-btn" id="rotation-fav-switch" role="switch" aria-checked="false" aria-labelledby="rotation-fav-label">
                <span class="switch-thumb" aria-hidden="true"></span>
              </button>
            </div>
            <button type="button" class="btn btn-sm" id="shuffle-now-btn" data-i18n="shuffleNowBtn">${escapeHtml(tMsg(m, 'shuffleNowBtn'))}</button>
          </div>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="section-title">
        <span id="tuning-title">${escapeHtml(tMsg(m, 'tuningTitle', { themeLabel: tMsg(m, 'editingDark') }))}</span>
        <div class="btn-row">
          <button type="button" class="btn active" id="mode-cover-btn" data-i18n="modeCover">${escapeHtml(tMsg(m, 'modeCover'))}</button>
          <button type="button" class="btn" id="mode-watermark-btn" data-i18n="modeWatermark">${escapeHtml(tMsg(m, 'modeWatermark'))}</button>
        </div>
      </div>

      <div>
        <div class="section-title"><span data-i18n="blendModeTitle">${escapeHtml(tMsg(m, 'blendModeTitle'))}</span></div>
        <div class="btn-row">
          <button type="button" class="btn active" data-blend="normal" data-i18n="blendNormal">${escapeHtml(tMsg(m, 'blendNormal'))}</button>
          <button type="button" class="btn" data-blend="screen" data-i18n="blendScreen">${escapeHtml(tMsg(m, 'blendScreen'))}</button>
          <button type="button" class="btn" data-blend="multiply" data-i18n="blendMultiply">${escapeHtml(tMsg(m, 'blendMultiply'))}</button>
          <button type="button" class="btn" data-blend="soft-light" data-i18n="blendSoftLight">${escapeHtml(tMsg(m, 'blendSoftLight'))}</button>
        </div>
        <div class="hint-text" data-i18n="blendHint">${escapeHtml(tMsg(m, 'blendHint'))}</div>
      </div>

      <div class="slider-group">
        <div class="slider-head"><label for="slider-visibility" data-i18n="sliderVisibility">${escapeHtml(tMsg(m, 'sliderVisibility'))}</label><span class="slider-val" id="val-visibility">42%</span></div>
        <input type="range" id="slider-visibility" min="0" max="60" value="42" />
      </div>
      <div class="slider-group">
        <div class="slider-head"><label for="slider-reading-backdrop" data-i18n="sliderReadingBackdrop">${escapeHtml(tMsg(m, 'sliderReadingBackdrop'))}</label><span class="slider-val" id="val-reading-backdrop">18%</span></div>
        <input type="range" id="slider-reading-backdrop" min="0" max="85" value="18" />
      </div>
      <div class="slider-group">
        <div class="slider-head"><label for="slider-brightness" data-i18n="sliderBrightness">${escapeHtml(tMsg(m, 'sliderBrightness'))}</label><span class="slider-val" id="val-brightness">95%</span></div>
        <input type="range" id="slider-brightness" min="40" max="130" value="95" />
      </div>
      <div class="slider-group">
        <div class="slider-head"><label for="slider-contrast" data-i18n="sliderContrast">${escapeHtml(tMsg(m, 'sliderContrast'))}</label><span class="slider-val" id="val-contrast">106%</span></div>
        <input type="range" id="slider-contrast" min="80" max="135" value="106" />
      </div>
      <div class="slider-group">
        <div class="slider-head"><label for="slider-saturate" data-i18n="sliderSaturate">${escapeHtml(tMsg(m, 'sliderSaturate'))}</label><span class="slider-val" id="val-saturate">100%</span></div>
        <input type="range" id="slider-saturate" min="0" max="120" value="100" />
      </div>
      <div class="slider-group">
        <div class="slider-head"><label for="slider-blur" data-i18n="sliderBlur">${escapeHtml(tMsg(m, 'sliderBlur'))}</label><span class="slider-val" id="val-blur">0px</span></div>
        <input type="range" id="slider-blur" min="0" max="24" value="0" />
      </div>

      <div id="cover-veil-row" class="slider-group">
        <div class="slider-head"><label for="slider-center-veil" data-i18n="sliderCenterVeil">${escapeHtml(tMsg(m, 'sliderCenterVeil'))}</label><span class="slider-val" id="val-center-veil">0%</span></div>
        <input type="range" id="slider-center-veil" min="0" max="60" value="0" />
      </div>

      <div id="watermark-controls" hidden>
        <div class="btn-row">
          <button type="button" class="btn active" data-corner="right-side" data-i18n="cornerRightSide">${escapeHtml(tMsg(m, 'cornerRightSide'))}</button>
          <button type="button" class="btn" data-corner="left-side" data-i18n="cornerLeftSide">${escapeHtml(tMsg(m, 'cornerLeftSide'))}</button>
          <button type="button" class="btn" data-corner="bottom-right" data-i18n="cornerBottomRight">${escapeHtml(tMsg(m, 'cornerBottomRight'))}</button>
          <button type="button" class="btn" data-corner="bottom-left" data-i18n="cornerBottomLeft">${escapeHtml(tMsg(m, 'cornerBottomLeft'))}</button>
          <button type="button" class="btn" data-corner="top-right" data-i18n="cornerTopRight">${escapeHtml(tMsg(m, 'cornerTopRight'))}</button>
          <button type="button" class="btn" data-corner="top-left" data-i18n="cornerTopLeft">${escapeHtml(tMsg(m, 'cornerTopLeft'))}</button>
        </div>
        <div class="slider-group">
          <div class="slider-head"><label for="slider-wm-size" data-i18n="sliderWmSize">${escapeHtml(tMsg(m, 'sliderWmSize'))}</label><span class="slider-val" id="val-wm-size">54%</span></div>
          <input type="range" id="slider-wm-size" min="18" max="75" value="54" />
        </div>
        <div class="slider-group">
          <div class="slider-head"><label for="slider-wm-feather" data-i18n="sliderWmFeather">${escapeHtml(tMsg(m, 'sliderWmFeather'))}</label><span class="slider-val" id="val-wm-feather">40%</span></div>
          <input type="range" id="slider-wm-feather" min="15" max="85" value="40" />
        </div>
      </div>

      <div id="focal-controls" class="focal-wrap">
        <div class="section-title">
          <span data-i18n="focalPickerLabel">${escapeHtml(tMsg(m, 'focalPickerLabel'))}</span>
          <span class="hint-text" data-i18n="focalPickerHint">${escapeHtml(tMsg(m, 'focalPickerHint'))}</span>
        </div>
        <div class="focal-pad" id="focal-pad" tabindex="0" role="application" aria-label="${escapeHtml(tMsg(m, 'focalPickerLabel'))}">
          <div class="focal-dot" id="focal-dot" style="left: 50%; top: 35%;"></div>
        </div>
        <div class="slider-group">
          <div class="slider-head"><label for="slider-pos-x" data-i18n="sliderPosX">${escapeHtml(tMsg(m, 'sliderPosX'))}</label><span class="slider-val" id="val-pos-x">50%</span></div>
          <input type="range" id="slider-pos-x" min="0" max="100" value="50" />
        </div>
        <div class="slider-group">
          <div class="slider-head"><label for="slider-pos-y" data-i18n="sliderPosY">${escapeHtml(tMsg(m, 'sliderPosY'))}</label><span class="slider-val" id="val-pos-y">35%</span></div>
          <input type="range" id="slider-pos-y" min="0" max="100" value="35" />
        </div>
      </div>

      <div class="slider-group">
        <div class="slider-head"><label for="slider-scale" data-i18n="sliderScale">${escapeHtml(tMsg(m, 'sliderScale'))}</label><span class="slider-val" id="val-scale">100%</span></div>
        <input type="range" id="slider-scale" min="100" max="200" value="100" />
      </div>
      <div class="switch-row">
        <span id="flip-x-label" data-i18n="flipXLabel">${escapeHtml(tMsg(m, 'flipXLabel'))}</span>
        <button type="button" class="switch-btn" id="flip-x-switch" role="switch" aria-checked="false" aria-labelledby="flip-x-label">
          <span class="switch-thumb" aria-hidden="true"></span>
        </button>
      </div>

      <label class="check-row">
        <input type="checkbox" id="unlock-unsafe-check" />
        <span id="unlock-unsafe-label">${escapeHtml(tMsg(m, 'unlockUnsafeLabel', {
          maxCover: SAFE_VISIBILITY_CAP.cover,
          maxWatermark: SAFE_VISIBILITY_CAP.watermark,
          maxUnlocked: UNLOCKED_VISIBILITY_CAP
        }))}</span>
      </label>

      <div class="header-row">
        <span class="msg-line" id="msg-line"></span>
        <div class="btn-row">
          <button type="button" class="btn" id="reset-theme-btn" data-i18n="resetThemeBtn">${escapeHtml(tMsg(m, 'resetThemeBtn'))}</button>
          <button type="button" class="btn" id="reset-all-btn" data-i18n="resetAllBtn">${escapeHtml(tMsg(m, 'resetAllBtn'))}</button>
        </div>
      </div>
    </section>

    <section class="card">
      <div class="section-title">
        <span data-i18n="workspaceTitle">${escapeHtml(tMsg(m, 'workspaceTitle'))}</span>
        <span class="badge accent" id="workspace-bound-badge" data-i18n="workspaceBoundBadge" hidden>${escapeHtml(tMsg(m, 'workspaceBoundBadge'))}</span>
      </div>
      <div class="control-row">
        <span data-i18n="workspaceCurrentLabel">${escapeHtml(tMsg(m, 'workspaceCurrentLabel'))}</span>
        <span class="hint-text" id="workspace-current-uri" data-i18n="workspaceNoneOpen">${escapeHtml(tMsg(m, 'workspaceNoneOpen'))}</span>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-sm" id="workspace-bind-current-btn" data-i18n="workspaceBindCurrentBtn">${escapeHtml(tMsg(m, 'workspaceBindCurrentBtn'))}</button>
        <button type="button" class="btn btn-sm" id="workspace-disable-here-btn" data-i18n="workspaceDisableHereBtn">${escapeHtml(tMsg(m, 'workspaceDisableHereBtn'))}</button>
      </div>
      <div class="hint-text" id="workspace-bindings-empty" data-i18n="workspaceBindingsEmpty">${escapeHtml(tMsg(m, 'workspaceBindingsEmpty'))}</div>
      <div class="workspace-list" id="workspace-bindings-list" hidden></div>
    </section>

    <section class="card">
      <details class="advanced-box" id="advanced-details">
        <summary data-i18n="advancedSummary">${escapeHtml(tMsg(m, 'advancedSummary'))}</summary>
        <div class="advanced-body">
          <div class="section-title"><span data-i18n="materialTitle">${escapeHtml(tMsg(m, 'materialTitle'))}</span></div>
          <div class="slider-group">
            <div class="slider-head"><label for="slider-card-opacity" data-i18n="sliderCardOpacity">${escapeHtml(tMsg(m, 'sliderCardOpacity'))}</label><span class="slider-val" id="val-card-opacity">100%</span></div>
            <input type="range" id="slider-card-opacity" min="75" max="100" value="100" />
          </div>
          <div class="slider-group">
            <div class="slider-head"><label for="slider-card-blur" data-i18n="sliderCardBlur">${escapeHtml(tMsg(m, 'sliderCardBlur'))}</label><span class="slider-val" id="val-card-blur">12px</span></div>
            <input type="range" id="slider-card-blur" min="0" max="24" value="12" />
          </div>
          <div class="slider-group">
            <div class="slider-head"><label for="slider-edge-vignette" data-i18n="sliderEdgeVignette">${escapeHtml(tMsg(m, 'sliderEdgeVignette'))}</label><span class="slider-val" id="val-edge-vignette">0%</span></div>
            <input type="range" id="slider-edge-vignette" min="0" max="60" value="0" />
          </div>
          <div>
            <div class="section-title"><span data-i18n="readingStyleLabel">${escapeHtml(tMsg(m, 'readingStyleLabel'))}</span></div>
            <div class="btn-row">
              <button type="button" class="btn active" data-reading-style="halo" data-i18n="readingStyleHalo">${escapeHtml(tMsg(m, 'readingStyleHalo'))}</button>
              <button type="button" class="btn" data-reading-style="card" data-i18n="readingStyleCard">${escapeHtml(tMsg(m, 'readingStyleCard'))}</button>
              <button type="button" class="btn" data-reading-style="none" data-i18n="readingStyleNone">${escapeHtml(tMsg(m, 'readingStyleNone'))}</button>
            </div>
          </div>
          <div>
            <div class="section-title"><span data-i18n="textShadowLabel">${escapeHtml(tMsg(m, 'textShadowLabel'))}</span></div>
            <div class="btn-row">
              <button type="button" class="btn" data-text-shadow="off" data-i18n="textShadowOff">${escapeHtml(tMsg(m, 'textShadowOff'))}</button>
              <button type="button" class="btn active" data-text-shadow="subtle" data-i18n="textShadowSubtle">${escapeHtml(tMsg(m, 'textShadowSubtle'))}</button>
              <button type="button" class="btn" data-text-shadow="crisp" data-i18n="textShadowCrisp">${escapeHtml(tMsg(m, 'textShadowCrisp'))}</button>
            </div>
          </div>
          <div class="hint-text" data-i18n="materialHint">${escapeHtml(tMsg(m, 'materialHint'))}</div>

          <div class="sub-block">
            <div class="section-title"><span data-i18n="animationTitle">${escapeHtml(tMsg(m, 'animationTitle'))}</span></div>
            <div class="switch-row">
              <span id="pause-blur-label" data-i18n="pauseOnBlurLabel">${escapeHtml(tMsg(m, 'pauseOnBlurLabel'))}</span>
              <button type="button" class="switch-btn" id="pause-blur-switch" role="switch" aria-checked="true" aria-labelledby="pause-blur-label">
                <span class="switch-thumb" aria-hidden="true"></span>
              </button>
            </div>
            <div class="switch-row">
              <span id="reduced-motion-label" data-i18n="respectReducedMotionLabel">${escapeHtml(tMsg(m, 'respectReducedMotionLabel'))}</span>
              <button type="button" class="switch-btn" id="reduced-motion-switch" role="switch" aria-checked="true" aria-labelledby="reduced-motion-label">
                <span class="switch-thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>

          <div class="sub-block">
            <div class="section-title"><span data-i18n="customCssTitle">${escapeHtml(tMsg(m, 'customCssTitle'))}</span></div>
            <textarea class="code-textarea" id="custom-css-input" data-i18n-placeholder="customCssPlaceholder" placeholder="${escapeHtml(tMsg(m, 'customCssPlaceholder'))}"></textarea>
            <div class="hint-text" data-i18n="customCssWarning">${escapeHtml(tMsg(m, 'customCssWarning'))}</div>
            <div class="btn-row">
              <button type="button" class="btn btn-sm primary" id="save-custom-css-btn" data-i18n="customCssSaveBtn">${escapeHtml(tMsg(m, 'customCssSaveBtn'))}</button>
              <button type="button" class="btn btn-sm danger" id="clear-custom-css-btn" data-i18n="customCssClearBtn">${escapeHtml(tMsg(m, 'customCssClearBtn'))}</button>
            </div>
          </div>
        </div>
      </details>
    </section>
  </main>

  <script>window.__AGY_BOOTSTRAP__ = ${safeJsonScript(bootstrapPayload)};</script>
  <script>
${CLIENT_JS}
  </script>
</body>
</html>`;
}
