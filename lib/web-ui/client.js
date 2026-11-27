(() => {
  const boot = window.__AGY_BOOTSTRAP__ || {};
  const limits = boot.limits || {
    safeCover: 60,
    safeWatermark: 75,
    unlockedCap: 100,
    maxLibraryItems: 24
  };

  const params = new URLSearchParams(location.search);
  const token = params.get('token') || '';
  const authUrl = path => path + (token ? (path.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token) : '');
  const authHeaders = (json = false) => {
    const h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (token) h['x-sidecar-token'] = token;
    return h;
  };

  let i18n = boot.i18n || { resolved: 'en', labels: {}, messages: {} };

  const ERROR_CODE_KEYS = {
    ERR_INVALID_SETTINGS: 'errInvalidSettings',
    ERR_UNSUPPORTED_FIELD: 'errUnsupportedField',
    ERR_INVALID_VALUE: 'errInvalidValue',
    ERR_UNKNOWN_PRESET: 'errUnknownPreset',
    ERR_INVALID_SLOT: 'errInvalidSlot',
    ERR_EMPTY_IMAGE: 'errEmptyImage',
    ERR_IMAGE_TOO_LARGE: 'errImageTooLarge',
    ERR_UNSUPPORTED_IMAGE_FORMAT: 'errUnsupportedImageFormat',
    ERR_LIBRARY_LIMIT: 'errLibraryLimit',
    ERR_LIBRARY_NOT_FOUND: 'errLibraryNotFound',
    ERR_INVALID_PACK: 'errInvalidPack',
    ERR_CDP_NO_PORT: 'errCdpNoPort',
    ERR_CDP_CONNECT_FAILED: 'errCdpConnectFailed',
    ERR_CDP_TIMEOUT: 'errCdpTimeout',
    ERR_CUSTOM_CSS_TOO_LARGE: 'errCustomCssTooLarge',
    ERR_PRESET_LIMIT: 'errPresetLimit',
    ERR_INVALID_PRESET_NAME: 'errInvalidPresetName',
    ERR_WORKSPACE_LIMIT: 'errWorkspaceLimit',
    ERR_AI_NO_IMAGE: 'errAiNoImage',
    ERR_AI_UNAVAILABLE: 'errAiUnavailable',
    ERR_AI_FAILED: 'errAiFailed'
  };

  const msg = (key, vars = {}) => {
    const tmpl = (i18n.messages && i18n.messages[key]) || key;
    return String(tmpl).replace(/\{([a-zA-Z0-9_]+)\}/g, (orig, k) => (
      Object.hasOwn(vars, k) ? String(vars[k]) : orig
    ));
  };

  const el = id => document.getElementById(id);
  let state = null;
  let editingTheme = 'dark';
  let pushTimer = 0;
  let pendingPatch = null;
  let activeWorkspaceUris = [];
  let focalDragging = false;
  let pollInFlight = false;
  let lastCustomPresetsSig = '';
  let lastLibrarySig = '';
  let lastWorkspacesSig = '';
  let lastSlotThumbSrc = '';
  let aiStarting = false;

  function applyTranslations() {
    document.documentElement.lang = i18n.resolved || 'en';
    document.title = msg('pageTitle');
    for (const node of document.querySelectorAll('[data-i18n]')) {
      node.textContent = msg(node.dataset.i18n);
    }
    for (const node of document.querySelectorAll('[data-i18n-placeholder]')) {
      node.setAttribute('placeholder', msg(node.dataset.i18nPlaceholder));
    }
    el('dropzone').setAttribute('aria-label', msg('dropzoneAria'));
    el('slot-thumb').setAttribute('alt', msg('thumbAlt'));
    el('focal-pad').setAttribute('aria-label', msg('focalPickerLabel'));
    el('unlock-unsafe-label').textContent = msg('unlockUnsafeLabel', {
      maxCover: limits.safeCover,
      maxWatermark: limits.safeWatermark,
      maxUnlocked: limits.unlockedCap
    });
    const autoOpt = el('lang-select').querySelector('option[value="auto"]');
    if (autoOpt) {
      autoOpt.textContent = msg('languageAuto', {
        detected: i18n.labels?.[i18n.resolved] || i18n.resolved
      });
    }
    renderControls();
  }

  function setMsg(text, isError = false) {
    const node = el('msg-line');
    node.textContent = text || '';
    node.dataset.error = String(Boolean(isError));
  }

  function activeSlotFor(theme) {
    if (!state?.settings) return 'shared';
    return state.settings.imagePairing === 'separate' ? theme : 'shared';
  }

  function buildPreviewAmbientCss(ambient, theme) {
    const a = ambient || {};
    const pattern = a.pattern || 'aurora-mesh';
    const scale = Math.max(50, Math.min(200, Number(a.scale) || 100));
    const useAccent = a.useThemeAccent !== false;
    const c1 = useAccent ? 'var(--bg-accent)' : (a.primaryColor || '#6366f1');
    const c2 = a.secondaryColor || '#ec4899';
    const isLight = theme === 'light';
    const s1 = isLight ? '22%' : '34%';
    const s2 = isLight ? '18%' : '28%';

    if (pattern === 'dot-matrix') {
      const step = Math.round((16 * scale) / 100);
      return {
        backgroundImage: 'radial-gradient(circle, color-mix(in oklab, ' + c1 + ' ' + s1 + ', transparent) 1.5px, transparent 1.5px)',
        backgroundSize: step + 'px ' + step + 'px',
        backgroundRepeat: 'repeat',
        backgroundPosition: '0 0'
      };
    }
    if (pattern === 'blueprint-grid') {
      const step = Math.round((28 * scale) / 100);
      return {
        backgroundImage:
          'linear-gradient(to right, color-mix(in oklab, ' + c1 + ' ' + s2 + ', transparent) 1px, transparent 1px),' +
          'linear-gradient(to bottom, color-mix(in oklab, ' + c1 + ' ' + s2 + ', transparent) 1px, transparent 1px)',
        backgroundSize: step + 'px ' + step + 'px',
        backgroundRepeat: 'repeat',
        backgroundPosition: '0 0'
      };
    }
    if (pattern === 'soft-grain') {
      const step = Math.round((80 * scale) / 100);
      return {
        backgroundImage:
          'radial-gradient(circle at 20% 30%, color-mix(in oklab, ' + c1 + ' 16%, transparent) 0, transparent 45%),' +
          'radial-gradient(circle at 80% 70%, color-mix(in oklab, ' + c2 + ' 14%, transparent) 0, transparent 45%)',
        backgroundSize: step + 'px ' + step + 'px',
        backgroundRepeat: 'repeat',
        backgroundPosition: '0 0'
      };
    }
    if (pattern === 'radial-glow') {
      const pct = Math.round((75 * scale) / 100);
      return {
        backgroundImage:
          'radial-gradient(ellipse ' + pct + '% ' + pct + '% at 50% 35%, color-mix(in oklab, ' + c1 + ' ' + s1 + ', transparent) 0%, color-mix(in oklab, ' + c2 + ' ' + s2 + ', transparent) 45%, transparent 80%)',
        backgroundSize: '100% 100%',
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'center'
      };
    }
    const blobPct = Math.round((65 * scale) / 100);
    return {
      backgroundImage:
        'radial-gradient(ellipse ' + blobPct + '% 60% at 18% 20%, color-mix(in oklab, ' + c1 + ' ' + s1 + ', transparent) 0%, transparent 70%),' +
        'radial-gradient(ellipse ' + blobPct + '% 55% at 84% 78%, color-mix(in oklab, ' + c2 + ' ' + s2 + ', transparent) 0%, transparent 72%)',
      backgroundSize: '100% 100%',
      backgroundRepeat: 'no-repeat',
      backgroundPosition: 'center'
    };
  }

  function applyPreviewSurface(stage, bubbleEl, replyEl, composerEl, s, prof, baseBg) {
    const mat = s.surfaceMaterial || {};
    const cardOpacity = Number.isFinite(Number(mat.cardOpacity)) ? Number(mat.cardOpacity) : 100;
    const cardBlur = Number.isFinite(Number(mat.cardBlur)) ? Number(mat.cardBlur) : 12;
    const readingStyle = mat.readingStyle || 'halo';
    const textShadow = mat.textShadow || 'subtle';

    const shadowCss = textShadow === 'off'
      ? 'none'
      : textShadow === 'crisp'
        ? '0 1px 3px color-mix(in oklab, ' + baseBg + ' 92%, transparent), 0 0 10px color-mix(in oklab, ' + baseBg + ' 88%, transparent)'
        : '0 0 8px color-mix(in oklab, ' + baseBg + ' 80%, transparent)';

    let replyBgCss = '';
    if (prof.readingBackdrop > 0 && readingStyle !== 'none') {
      if (readingStyle === 'card') {
        replyBgCss = 'background-color:color-mix(in oklab, ' + baseBg + ' ' + prof.readingBackdrop + '%, transparent);border:1px solid color-mix(in oklab, currentColor 14%, transparent);';
      } else {
        replyBgCss = 'background-color:color-mix(in oklab, ' + baseBg + ' ' + prof.readingBackdrop + '%, transparent);box-shadow:0 0 22px 10px color-mix(in oklab, ' + baseBg + ' ' + Math.round(prof.readingBackdrop * 0.7) + '%, transparent);';
      }
    }
    replyEl.style.cssText = replyBgCss + (shadowCss !== 'none' ? 'text-shadow:' + shadowCss + ';' : '');

    if (cardOpacity < 100) {
      const bubbleBg = editingTheme === 'dark' ? '#1e293b' : '#e2e8f0';
      const composerBg = editingTheme === 'dark' ? '#151c2c' : '#ffffff';
      const blurRule = cardBlur > 0 ? 'backdrop-filter:blur(' + cardBlur + 'px);' : '';
      bubbleEl.style.cssText = 'background-color:color-mix(in oklab, ' + bubbleBg + ' ' + cardOpacity + '%, transparent);' + blurRule;
      composerEl.style.cssText = 'background-color:color-mix(in oklab, ' + composerBg + ' ' + cardOpacity + '%, transparent);' + blurRule;
    } else {
      bubbleEl.style.cssText = '';
      composerEl.style.cssText = '';
    }
    stage.dataset.theme = editingTheme;
  }

  function renderPreview() {
    if (!state?.settings) return;
    const s = state.settings;
    const prof = s[editingTheme];
    const stage = el('preview-stage');
    const bgImg = el('preview-bg-img');
    const bgVeil = el('preview-bg-veil');
    const bubbleEl = el('preview-bubble');
    const replyEl = el('preview-reply');
    const composerEl = el('preview-composer');
    const baseBg = editingTheme === 'dark' ? '#0b0f17' : '#f8fafc';

    stage.dataset.theme = editingTheme;
    applyPreviewSurface(stage, bubbleEl, replyEl, composerEl, s, prof, baseBg);

    if (!s.enabled) {
      bgImg.style.cssText = 'display:none;';
      bgVeil.style.cssText = 'display:none;';
      return;
    }

    const mat = s.surfaceMaterial || {};
    const edgeVignette = Number(mat.edgeVignette) || 0;

    if (s.backgroundSource === 'ambient') {
      const amb = s.ambient || {};
      const css = buildPreviewAmbientCss(amb, editingTheme);
      const opacity = ((Number(amb.opacity) || 45) / 100).toFixed(3);
      bgImg.style.cssText =
        'display:block;position:absolute;inset:0;z-index:-2;pointer-events:none;' +
        'background-image:' + css.backgroundImage + ';' +
        'background-size:' + css.backgroundSize + ';' +
        'background-repeat:' + css.backgroundRepeat + ';' +
        'background-position:' + css.backgroundPosition + ';' +
        'opacity:' + opacity + ';';
      if (edgeVignette > 0) {
        bgVeil.style.cssText = 'display:block;position:absolute;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(ellipse 75% 75% at 50% 50%, transparent 45%, color-mix(in oklab, ' + baseBg + ' ' + edgeVignette + '%, transparent) 100%);';
      } else {
        bgVeil.style.cssText = 'display:none;';
      }
      return;
    }

    const slot = activeSlotFor(editingTheme);
    const meta = state.images?.slots?.[slot];
    if (!meta) {
      bgImg.style.cssText = 'display:none;';
      bgVeil.style.cssText = 'display:none;';
      return;
    }

    const imgUrl = authUrl('/api/image/' + slot) + (token ? '&' : '?') + 'rev=' + meta.revision;
    const opacity = (prof.visibility / 100).toFixed(3);
    const filter = 'blur(' + prof.blur + 'px) saturate(' + prof.saturate + '%) brightness(' + prof.brightness + '%) contrast(' + prof.contrast + '%)';
    const scaleFactor = ((Number(prof.scale) || 100) / 100).toFixed(2);
    const flipFactor = prof.flipX ? -1 : 1;
    const transformRule = (Number(prof.scale) > 100 || prof.flipX)
      ? 'transform:scale(' + (Number(scaleFactor) * flipFactor).toFixed(2) + ',' + scaleFactor + ');'
      : '';

    if (s.mode === 'watermark') {
      const solid = Math.max(10, Math.min(85, 100 - prof.watermarkFeather));
      if (prof.watermarkCorner === 'right-side' || prof.watermarkCorner === 'left-side') {
        const isRight = prof.watermarkCorner === 'right-side';
        const dir = isRight ? 'to left' : 'to right';
        const mask = 'linear-gradient(' + dir + ', #000 0%, #000 ' + solid + '%, transparent 100%)';
        bgImg.style.cssText = 'display:block;position:absolute;z-index:-2;pointer-events:none;inset-block:0;' + (isRight ? 'inset-inline-end:0;' : 'inset-inline-start:0;') + 'width:' + prof.watermarkSize + '%;height:100%;background-image:url("' + imgUrl + '");background-size:cover;background-repeat:no-repeat;background-position:' + prof.positionX + '% ' + prof.positionY + '%;opacity:' + opacity + ';mix-blend-mode:' + prof.blendMode + ';filter:' + filter + ';' + transformRule + '-webkit-mask-image:' + mask + ';mask-image:' + mask + ';';
      } else {
        const cornerMap = {
          'bottom-right': { inset: 'auto 8px 8px auto', pos: 'right bottom', origin: '100% 100%' },
          'bottom-left': { inset: 'auto auto 8px 8px', pos: 'left bottom', origin: '0% 100%' },
          'top-right': { inset: '8px 8px auto auto', pos: 'right top', origin: '100% 0%' },
          'top-left': { inset: '8px auto auto 8px', pos: 'left top', origin: '0% 0%' }
        };
        const c = cornerMap[prof.watermarkCorner] || cornerMap['bottom-right'];
        const mask = 'radial-gradient(ellipse 100% 100% at ' + c.origin + ', #000 0%, #000 ' + solid + '%, transparent 100%)';
        bgImg.style.cssText = 'display:block;position:absolute;z-index:-2;pointer-events:none;width:' + prof.watermarkSize + '%;height:' + prof.watermarkSize + '%;inset:' + c.inset + ';background-image:url("' + imgUrl + '");background-size:contain;background-repeat:no-repeat;background-position:' + c.pos + ';opacity:' + opacity + ';mix-blend-mode:' + prof.blendMode + ';filter:' + filter + ';' + transformRule + '-webkit-mask-image:' + mask + ';mask-image:' + mask + ';';
      }
      bgVeil.style.cssText = edgeVignette > 0
        ? 'display:block;position:absolute;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(ellipse 75% 75% at 50% 50%, transparent 45%, color-mix(in oklab, ' + baseBg + ' ' + edgeVignette + '%, transparent) 100%);'
        : 'display:none;';
    } else {
      const pad = Math.ceil(prof.blur * 2.2);
      bgImg.style.cssText = 'display:block;position:absolute;z-index:-2;pointer-events:none;inset:-' + pad + 'px;clip-path:inset(' + pad + 'px);background-image:url("' + imgUrl + '");background-size:cover;background-repeat:no-repeat;background-position:' + prof.positionX + '% ' + prof.positionY + '%;opacity:' + opacity + ';mix-blend-mode:' + prof.blendMode + ';filter:' + filter + ';' + transformRule;
      const veilLayers = [];
      if (prof.centerVeil > 0) {
        veilLayers.push('radial-gradient(ellipse 70% 84% at 50% 48%, color-mix(in oklab, ' + baseBg + ' ' + prof.centerVeil + '%, transparent) 0%, transparent 100%)');
      }
      if (edgeVignette > 0) {
        veilLayers.push('radial-gradient(ellipse 75% 75% at 50% 50%, transparent 45%, color-mix(in oklab, ' + baseBg + ' ' + edgeVignette + '%, transparent) 100%)');
      }
      bgVeil.style.cssText = veilLayers.length
        ? 'display:block;position:absolute;inset:0;z-index:-1;pointer-events:none;background:' + veilLayers.join(',') + ';'
        : 'display:none;';
    }
  }

  function renderCustomPresets() {
    const list = el('custom-presets-list');
    const presets = state?.settings?.customPresets || {};
    const entries = Object.entries(presets);
    const sig = (i18n.resolved || '') + '|' + entries.map(([id, p]) => id + ':' + (p?.name || '')).join('|');
    if (sig === lastCustomPresetsSig) return;
    lastCustomPresetsSig = sig;
    list.textContent = '';
    for (const [id, preset] of entries) {
      const row = document.createElement('div');
      row.className = 'preset-chip-row';

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn btn-sm preset-chip-name';
      applyBtn.textContent = preset?.name || id;
      applyBtn.addEventListener('click', async () => {
        try {
          const res = await api('/api/preset', { method: 'POST', body: JSON.stringify({ preset: id }) });
          state.settings = res.settings;
          state.cdp = res.cdp || state.cdp;
          renderControls();
          setMsg(msg('msgPresetApplied'));
        } catch (err) {
          setMsg(err.message, true);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm danger';
      delBtn.textContent = msg('deletePresetBtn');
      delBtn.addEventListener('click', async () => {
        try {
          const res = await api('/api/presets/custom/' + encodeURIComponent(id), { method: 'DELETE' });
          state.settings = res.settings;
          renderControls();
          setMsg(msg('msgPresetDeleted'));
        } catch (err) {
          setMsg(err.message, true);
        }
      });

      row.appendChild(applyBtn);
      row.appendChild(delBtn);
      list.appendChild(row);
    }
  }

  function renderLibrary() {
    const library = Array.isArray(state?.library) ? state.library : [];
    const sig = (i18n.resolved || '') + '|' + library.map(item => (
      item.id + ':' + (item.favorite ? '1' : '0') + ':' + (item.filename || '') + ':' + (item.updatedAt || '')
    )).join('|');
    if (sig === lastLibrarySig) return;
    lastLibrarySig = sig;
    const countEl = el('library-count');
    const emptyEl = el('library-empty');
    const grid = el('library-grid');
    countEl.textContent = msg('libraryCount', { count: library.length, max: limits.maxLibraryItems });
    emptyEl.hidden = library.length > 0;
    grid.hidden = library.length === 0;
    grid.textContent = '';

    for (const item of library) {
      const card = document.createElement('div');
      card.className = 'library-card';

      const img = document.createElement('img');
      img.className = 'library-thumb';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = item.filename || item.id;
      img.src = authUrl('/api/library/' + encodeURIComponent(item.id));

      const name = document.createElement('div');
      name.className = 'library-name';
      name.textContent = item.filename || item.id;

      const actions = document.createElement('div');
      actions.className = 'library-actions';

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn btn-sm';
      applyBtn.textContent = msg('libraryApplyBtn');
      applyBtn.addEventListener('click', async () => {
        const slot = activeSlotFor(editingTheme);
        try {
          const res = await api('/api/library/' + encodeURIComponent(item.id) + '/apply', {
            method: 'POST',
            body: JSON.stringify({ slot })
          });
          state.images = res.images;
          state.library = res.library || state.library;
          state.cdp = res.cdp || state.cdp;
          renderControls();
          setMsg(msg('msgLibraryApplied'));
        } catch (err) {
          setMsg(err.message, true);
        }
      });

      const favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = 'btn btn-sm' + (item.favorite ? ' active' : '');
      favBtn.setAttribute('aria-pressed', String(Boolean(item.favorite)));
      favBtn.setAttribute('aria-label', msg('libraryFavoriteBtn'));
      favBtn.textContent = item.favorite ? '★' : '☆';
      favBtn.addEventListener('click', async () => {
        try {
          const res = await api('/api/library/' + encodeURIComponent(item.id), {
            method: 'PATCH',
            body: JSON.stringify({ favorite: !item.favorite })
          });
          state.library = res.library || state.library;
          renderControls();
        } catch (err) {
          setMsg(err.message, true);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm danger';
      delBtn.setAttribute('aria-label', msg('libraryDeleteBtn'));
      delBtn.textContent = '×';
      delBtn.addEventListener('click', async () => {
        try {
          const res = await api('/api/library/' + encodeURIComponent(item.id), { method: 'DELETE' });
          state.library = res.library || state.library;
          renderControls();
          setMsg(msg('msgLibraryDeleted'));
        } catch (err) {
          setMsg(err.message, true);
        }
      });

      actions.appendChild(applyBtn);
      actions.appendChild(favBtn);
      actions.appendChild(delBtn);

      card.appendChild(img);
      card.appendChild(name);
      card.appendChild(actions);
      grid.appendChild(card);
    }
  }

  function formatWorkspaceLabel(uri) {
    try {
      const clean = String(uri || '').replace(/\/+$/, '');
      const parts = clean.split('/');
      return decodeURIComponent(parts[parts.length - 1] || clean);
    } catch {
      return String(uri || '');
    }
  }

  function renderWorkspaces() {
    const bindings = state?.settings?.workspaceBindings || {};
    const currentUri = activeWorkspaceUris[0] || '';
    const entries = Object.entries(bindings);
    const sig = (i18n.resolved || '') + '|' + currentUri + '|' + entries.map(([uri, b]) => (
      uri + ':' + (b?.label || '') + ':' + (b?.mode || '') + ':' + String(b?.patch?.enabled !== false)
    )).join('|');
    if (sig === lastWorkspacesSig) return;
    lastWorkspacesSig = sig;
    const curEl = el('workspace-current-uri');
    const boundBadge = el('workspace-bound-badge');
    const bindBtn = el('workspace-bind-current-btn');
    const disableBtn = el('workspace-disable-here-btn');
    const emptyEl = el('workspace-bindings-empty');
    const listEl = el('workspace-bindings-list');

    curEl.textContent = currentUri ? formatWorkspaceLabel(currentUri) : msg('workspaceNoneOpen');
    curEl.title = currentUri || '';
    bindBtn.disabled = !currentUri;
    disableBtn.disabled = !currentUri;
    const isBound = Boolean(currentUri && Object.hasOwn(bindings, currentUri));
    boundBadge.hidden = !isBound;

    emptyEl.hidden = entries.length > 0;
    listEl.hidden = entries.length === 0;
    listEl.textContent = '';

    for (const [uri, binding] of entries) {
      const row = document.createElement('div');
      row.className = 'workspace-item';

      const meta = document.createElement('div');
      meta.className = 'workspace-item-meta';
      meta.textContent = (binding?.label || formatWorkspaceLabel(uri)) + ((binding?.mode === 'disable' || binding?.patch?.enabled === false) ? ' · off' : '');
      meta.title = uri;

      const unbindBtn = document.createElement('button');
      unbindBtn.type = 'button';
      unbindBtn.className = 'btn btn-sm danger';
      unbindBtn.textContent = msg('workspaceUnbindBtn');
      unbindBtn.addEventListener('click', async () => {
        try {
          const res = await api('/api/workspace/bind', {
            method: 'DELETE',
            body: JSON.stringify({ workspaceUri: uri })
          });
          state.settings = res.settings;
          state.cdp = res.cdp || state.cdp;
          renderControls();
          setMsg(msg('msgWorkspaceUnbound'));
        } catch (err) {
          setMsg(err.message, true);
        }
      });

      row.appendChild(meta);
      row.appendChild(unbindBtn);
      listEl.appendChild(row);
    }
  }

  function renderDiagnostics() {
    const diagDetails = el('diag-details');
    if (!diagDetails?.open || !state) return;
    const cdp = state.cdp || {};
    const diag = cdp.diagnostics;
    el('diag-output').textContent = diag
      ? JSON.stringify({
          version: diag.version,
          activeTheme: diag.activeTheme,
          activeSlot: diag.activeSlot,
          imageSourceKind: diag.imageSourceKind,
          imageProbeState: diag.imageProbeState,
          rootOpacity: diag.rootOpacity,
          rootBlendMode: diag.rootBlendMode,
          hostCount: diag.hostCount,
          passthroughCount: diag.passthroughCount,
          animationPaused: diag.animationPaused,
          composerBandOverlays: diag.composerBandOverlays,
          hosts: diag.hosts
        }, null, 2)
      : (cdp.lastError || msg('diagEmpty'));
  }

  async function refreshAiPromptPreview() {
    const details = el('ai-prompt-details');
    if (!details?.open || !state?.settings) return;
    const out = el('ai-prompt-output');
    out.textContent = msg('diagLoading');
    try {
      const res = await api('/api/ai/prompt-preview?theme=' + encodeURIComponent(editingTheme));
      out.textContent = res.prompt || '';
    } catch (err) {
      out.textContent = err.message || '';
    }
  }

  function renderAiPanel(hasImage) {
    const panel = el('ai-tune-panel');
    if (!panel) return;
    const ai = state?.ai || null;
    const visible = Boolean(hasImage && ai);
    panel.hidden = !visible;
    if (!visible) return;

    const btn = el('ai-tune-btn');
    btn.disabled = aiStarting || !ai.available;
    btn.textContent = aiStarting ? msg('aiTuneStartingBtn') : msg('aiTuneBtn');
    el('ai-tune-hint').textContent = ai.available ? msg('aiTuneHint') : msg('aiUnavailableHint');
    el('ai-open-conv-btn').hidden = !ai.lastConversationId;
  }

  function renderControls() {
    if (!state) return;
    const cdp = state.cdp || {};
    const s = state.settings;
    const prof = s[editingTheme];

    const pill = el('status-pill');
    pill.dataset.connected = String(Boolean(cdp.connected));
    el('status-icon').textContent = cdp.connected ? '✓' : '!';
    const themeWord = cdp.activeTheme === 'light' ? msg('themeLight') : msg('themeDark');
    const disconnKey = cdp.lastErrorCode && ERROR_CODE_KEYS[cdp.lastErrorCode];
    el('status-text').textContent = cdp.connected
      ? msg('statusConnected', {
          windows: cdp.windowCount || 0,
          hosts: cdp.hostCount || 0,
          passthrough: cdp.passthroughCount || 0,
          theme: themeWord
        })
      : (disconnKey ? msg(disconnKey) : msg('statusDisconnected'));

    renderDiagnostics();

    el('disconnected-banner').hidden = Boolean(cdp.connected);
    el('launch-cmd').textContent = state.manualLaunchCommand || '';
    el('lang-select').value = s.language || 'auto';

    el('enable-switch').setAttribute('aria-checked', String(Boolean(s.enabled)));
    el('preview-dark-btn').classList.toggle('active', editingTheme === 'dark');
    el('preview-light-btn').classList.toggle('active', editingTheme === 'light');
    el('tuning-title').textContent = msg('tuningTitle', {
      themeLabel: editingTheme === 'dark' ? msg('editingDark') : msg('editingLight')
    });

    const source = s.backgroundSource || 'image';
    el('source-image-btn').classList.toggle('active', source === 'image');
    el('source-ambient-btn').classList.toggle('active', source === 'ambient');
    el('ambient-panel').hidden = source !== 'ambient';
    el('image-panel').hidden = source !== 'image';

    const amb = s.ambient || {};
    for (const btn of document.querySelectorAll('[data-ambient-pattern]')) {
      btn.classList.toggle('active', btn.dataset.ambientPattern === (amb.pattern || 'aurora-mesh'));
    }
    el('ambient-accent-switch').setAttribute('aria-checked', String(amb.useThemeAccent !== false));
    el('ambient-primary-color').value = amb.primaryColor || '#6366f1';
    el('ambient-secondary-color').value = amb.secondaryColor || '#ec4899';
    el('ambient-primary-color').disabled = amb.useThemeAccent !== false;
    el('slider-ambient-scale').value = String(amb.scale ?? 100);
    el('val-ambient-scale').textContent = (amb.scale ?? 100) + '%';
    el('slider-ambient-opacity').value = String(amb.opacity ?? 45);
    el('val-ambient-opacity').textContent = (amb.opacity ?? 45) + '%';

    el('pairing-shared-btn').classList.toggle('active', s.imagePairing === 'shared');
    el('pairing-separate-btn').classList.toggle('active', s.imagePairing === 'separate');
    el('slot-tabs').hidden = s.imagePairing !== 'separate';
    for (const btn of document.querySelectorAll('[data-slot-tab]')) {
      btn.classList.toggle('active', btn.dataset.slotTab === editingTheme);
    }

    const slot = activeSlotFor(editingTheme);
    const meta = state.images?.slots?.[slot];
    const thumbEl = el('slot-thumb');
    if (meta) {
      const nextSrc = authUrl('/api/image/' + slot) + (token ? '&' : '?') + 'rev=' + meta.revision;
      thumbEl.hidden = false;
      thumbEl.decoding = 'async';
      if (lastSlotThumbSrc !== nextSrc) {
        thumbEl.src = nextSrc;
        lastSlotThumbSrc = nextSrc;
      }
      el('slot-name').textContent = meta.filename;
      const kb = Math.round(meta.bytes / 1024);
      el('slot-sub').textContent = (meta.width && meta.height)
        ? msg('slotMetaWithDim', { width: meta.width, height: meta.height, kb, mime: meta.mime })
        : msg('slotMetaNoDim', { kb, mime: meta.mime });
      el('clear-slot-btn').hidden = false;
      el('auto-tone-row').hidden = false;
    } else {
      thumbEl.hidden = true;
      if (lastSlotThumbSrc || thumbEl.hasAttribute('src')) {
        thumbEl.removeAttribute('src');
        lastSlotThumbSrc = '';
      }
      el('slot-name').textContent = s.imagePairing === 'separate'
        ? (editingTheme === 'dark' ? msg('noImageDark') : msg('noImageLight'))
        : msg('noImageShared');
      el('slot-sub').textContent = msg('dropzoneHint');
      el('clear-slot-btn').hidden = true;
      el('auto-tone-row').hidden = true;
    }
    renderAiPanel(Boolean(meta) && source === 'image');

    const rot = s.rotation || {};
    el('rotation-mode-select').value = rot.mode || 'off';
    el('rotation-interval-row').hidden = rot.mode !== 'interval';
    el('slider-rotation-interval').value = String(rot.intervalMinutes ?? 30);
    el('val-rotation-interval').textContent = (rot.intervalMinutes ?? 30) + 'm';
    el('rotation-fav-switch').setAttribute('aria-checked', String(Boolean(rot.onlyFavorites)));

    el('mode-cover-btn').classList.toggle('active', s.mode === 'cover');
    el('mode-watermark-btn').classList.toggle('active', s.mode === 'watermark');
    el('cover-veil-row').hidden = s.mode !== 'cover';
    el('watermark-controls').hidden = s.mode !== 'watermark';
    const isSideArt = prof.watermarkCorner === 'right-side' || prof.watermarkCorner === 'left-side';
    el('focal-controls').hidden = s.mode === 'watermark' && !isSideArt;

    for (const btn of document.querySelectorAll('[data-blend]')) {
      btn.classList.toggle('active', btn.dataset.blend === prof.blendMode);
    }

    const maxCap = s.unlockUnsafeRange ? limits.unlockedCap : (s.mode === 'watermark' ? limits.safeWatermark : limits.safeCover);
    el('slider-visibility').max = String(maxCap);
    el('slider-visibility').value = String(prof.visibility);
    el('val-visibility').textContent = prof.visibility + '%';
    el('slider-reading-backdrop').value = String(prof.readingBackdrop);
    el('val-reading-backdrop').textContent = prof.readingBackdrop + '%';
    el('slider-brightness').value = String(prof.brightness);
    el('val-brightness').textContent = prof.brightness + '%';
    el('slider-contrast').value = String(prof.contrast);
    el('val-contrast').textContent = prof.contrast + '%';
    el('slider-saturate').value = String(prof.saturate);
    el('val-saturate').textContent = prof.saturate + '%';
    el('slider-blur').value = String(prof.blur);
    el('val-blur').textContent = prof.blur + 'px';
    el('slider-center-veil').value = String(prof.centerVeil);
    el('val-center-veil').textContent = prof.centerVeil + '%';
    el('slider-pos-x').value = String(prof.positionX);
    el('val-pos-x').textContent = prof.positionX + '%';
    el('slider-pos-y').value = String(prof.positionY);
    el('val-pos-y').textContent = prof.positionY + '%';
    el('focal-dot').style.left = prof.positionX + '%';
    el('focal-dot').style.top = prof.positionY + '%';
    el('slider-wm-size').value = String(prof.watermarkSize);
    el('val-wm-size').textContent = prof.watermarkSize + '%';
    el('slider-wm-feather').value = String(prof.watermarkFeather);
    el('val-wm-feather').textContent = prof.watermarkFeather + '%';
    el('slider-scale').value = String(prof.scale ?? 100);
    el('val-scale').textContent = (prof.scale ?? 100) + '%';
    el('flip-x-switch').setAttribute('aria-checked', String(Boolean(prof.flipX)));
    el('unlock-unsafe-check').checked = Boolean(s.unlockUnsafeRange);

    for (const btn of document.querySelectorAll('[data-corner]')) {
      btn.classList.toggle('active', btn.dataset.corner === prof.watermarkCorner);
    }

    const mat = s.surfaceMaterial || {};
    el('slider-card-opacity').value = String(mat.cardOpacity ?? 100);
    el('val-card-opacity').textContent = (mat.cardOpacity ?? 100) + '%';
    el('slider-card-blur').value = String(mat.cardBlur ?? 12);
    el('val-card-blur').textContent = (mat.cardBlur ?? 12) + 'px';
    el('slider-edge-vignette').value = String(mat.edgeVignette ?? 0);
    el('val-edge-vignette').textContent = (mat.edgeVignette ?? 0) + '%';
    for (const btn of document.querySelectorAll('[data-reading-style]')) {
      btn.classList.toggle('active', btn.dataset.readingStyle === (mat.readingStyle || 'halo'));
    }
    for (const btn of document.querySelectorAll('[data-text-shadow]')) {
      btn.classList.toggle('active', btn.dataset.textShadow === (mat.textShadow || 'subtle'));
    }

    const anim = s.animation || {};
    el('pause-blur-switch').setAttribute('aria-checked', String(anim.pauseOnBlur !== false));
    el('reduced-motion-switch').setAttribute('aria-checked', String(anim.respectReducedMotion !== false));

    const cssInput = el('custom-css-input');
    if (document.activeElement !== cssInput) {
      cssInput.value = s.customCss || '';
    }

    renderCustomPresets();
    renderLibrary();
    renderWorkspaces();
    renderPreview();
  }

  async function api(path, options = {}) {
    const res = await fetch(authUrl(path), {
      ...options,
      headers: authHeaders(Boolean(options.body))
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || msg('msgRequestFailed', { status: res.status }));
    return data;
  }

  function mergeLocalPatch(patch) {
    if (!state?.settings) return;
    const s = state.settings;
    for (const k of ['enabled', 'language', 'mode', 'imagePairing', 'unlockUnsafeRange', 'backgroundSource', 'customCss']) {
      if (k in patch) s[k] = patch[k];
    }
    if (patch.dark) Object.assign(s.dark, patch.dark);
    if (patch.light) Object.assign(s.light, patch.light);
    if (patch.ambient) s.ambient = { ...(s.ambient || {}), ...patch.ambient };
    if (patch.rotation) s.rotation = { ...(s.rotation || {}), ...patch.rotation };
    if (patch.surfaceMaterial) s.surfaceMaterial = { ...(s.surfaceMaterial || {}), ...patch.surfaceMaterial };
    if (patch.animation) s.animation = { ...(s.animation || {}), ...patch.animation };
  }

  function schedulePatch(patch, options = false) {
    const immediate = typeof options === 'object' ? Boolean(options?.immediate) : Boolean(options);
    const doneMessage = typeof options === 'object' && typeof options?.doneMessage === 'string'
      ? options.doneMessage
      : '';
    mergeLocalPatch(patch);
    renderControls();
    pendingPatch = pendingPatch || {};
    for (const nested of ['dark', 'light', 'ambient', 'rotation', 'surfaceMaterial', 'animation']) {
      if (patch[nested]) pendingPatch[nested] = { ...(pendingPatch[nested] || {}), ...patch[nested] };
    }
    for (const k of ['enabled', 'language', 'mode', 'imagePairing', 'unlockUnsafeRange', 'backgroundSource', 'customCss']) {
      if (k in patch) pendingPatch[k] = patch[k];
    }
    clearTimeout(pushTimer);
    const flush = async () => {
      const payload = pendingPatch;
      pendingPatch = null;
      if (!payload) return;
      try {
        const next = await api('/api/settings', { method: 'POST', body: JSON.stringify(payload) });
        state.settings = next.settings;
        state.cdp = next.cdp || state.cdp;
        renderControls();
        setMsg(doneMessage);
      } catch (err) {
        setMsg(err.message, true);
      }
    };
    if (immediate) void flush();
    else pushTimer = setTimeout(() => { void flush(); }, 60);
  }

  async function switchLanguage(nextLang) {
    try {
      const [pack, saved] = await Promise.all([
        api('/api/i18n?lang=' + encodeURIComponent(nextLang)),
        api('/api/settings', { method: 'POST', body: JSON.stringify({ language: nextLang }) })
      ]);
      if (state) {
        state.settings = saved.settings;
        state.cdp = saved.cdp || state.cdp;
      }
      i18n = {
        resolved: pack.resolved,
        labels: pack.labels,
        messages: pack.messages
      };
      applyTranslations();
      setMsg('');
    } catch (err) {
      setMsg(err.message, true);
    }
  }

  function analyzeImageTone(imgEl) {
    let canvas = null;
    try {
      const size = 64;
      canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(imgEl, 0, 0, size, size);
      const data = ctx.getImageData(0, 0, size, size).data;
      let totalLum = 0;
      let darkCount = 0;
      let brightCount = 0;
      const pixels = size * size;
      for (let i = 0; i < data.length; i += 4) {
        const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
        totalLum += lum;
        if (lum < 0.35) darkCount++;
        else if (lum > 0.75) brightCount++;
      }
      return {
        avgLuminance: Number((totalLum / pixels).toFixed(3)),
        darkRatio: Number((darkCount / pixels).toFixed(3)),
        lightRatio: Number((brightCount / pixels).toFixed(3))
      };
    } catch {
      return null;
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }

  function computeToneRecommendation(tone, theme) {
    const avg = tone?.avgLuminance ?? 0.5;
    const darkRatio = tone?.darkRatio ?? 0.3;
    if (theme === 'dark') {
      if (darkRatio >= 0.55 || avg < 0.35) {
        return { blendMode: 'screen', visibility: 50, brightness: 100, contrast: 108, readingBackdrop: 18 };
      }
      if (avg >= 0.6) {
        return { blendMode: 'normal', visibility: 36, brightness: 74, contrast: 104, readingBackdrop: 28 };
      }
      return { blendMode: 'normal', visibility: 42, brightness: 88, contrast: 106, readingBackdrop: 22 };
    }
    if (avg >= 0.6) {
      return { blendMode: 'multiply', visibility: 38, brightness: 100, contrast: 104, readingBackdrop: 18 };
    }
    if (avg < 0.35) {
      return { blendMode: 'normal', visibility: 26, brightness: 112, contrast: 100, readingBackdrop: 26 };
    }
    return { blendMode: 'multiply', visibility: 34, brightness: 102, contrast: 104, readingBackdrop: 20 };
  }

  async function processAndUploadFile(file) {
    if (!file) return;
    const slot = activeSlotFor(editingTheme);
    setMsg(msg('msgProcessingImage'));
    try {
      let width = 0;
      let height = 0;
      let autoTone = null;
      let uploadBlob = file;
      if (file.type !== 'image/gif') {
        const url = URL.createObjectURL(file);
        try {
          const img = await new Promise((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error(msg('msgImageDecodeFailed')));
            i.src = url;
          });
          width = img.naturalWidth || 0;
          height = img.naturalHeight || 0;
          autoTone = analyzeImageTone(img);
          const maxDim = 2560;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
            const canvas = document.createElement('canvas');
            try {
              canvas.width = width;
              canvas.height = height;
              canvas.getContext('2d').drawImage(img, 0, 0, width, height);
              uploadBlob = await new Promise(res => canvas.toBlob(res, 'image/webp', 0.9));
            } finally {
              canvas.width = 0;
              canvas.height = 0;
            }
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      const buf = await uploadBlob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const dataBase64 = btoa(bin);
      const res = await api('/api/image/' + slot, {
        method: 'POST',
        body: JSON.stringify({ dataBase64, filename: file.name, width, height, autoTone })
      });
      state.images = res.images;
      state.library = res.library || state.library;
      state.cdp = res.cdp || state.cdp;
      renderControls();
      setMsg(msg('msgImageApplied'));
    } catch (err) {
      setMsg(err.message, true);
    }
  }

  async function syncActiveWorkspaces(uris) {
    const clean = Array.isArray(uris) ? uris.map(u => String(u || '').trim()).filter(Boolean) : [];
    activeWorkspaceUris = clean;
    try {
      const res = await api('/api/workspace/active', {
        method: 'POST',
        body: JSON.stringify({ workspaceUris: clean })
      });
      if (state) {
        state.cdp = res.cdp || state.cdp;
        renderControls();
      }
    } catch {}
  }

  async function initWorkspaceBridge() {
    if (!window.sidecar) return;
    try {
      if (typeof window.sidecar.getWorkspaceUris === 'function') {
        const initial = await Promise.resolve(window.sidecar.getWorkspaceUris());
        await syncActiveWorkspaces(initial);
      }
      if (typeof window.sidecar.onWorkspaceChange === 'function') {
        window.sidecar.onWorkspaceChange(uris => { void syncActiveWorkspaces(uris); });
      }
    } catch {}
  }

  async function pollStatus(syncTheme = false, force = false) {
    if ((!force && document.hidden) || pollInFlight) return;
    pollInFlight = true;
    try {
      const data = await api('/api/status');
      if (pendingPatch || focalDragging) return;
      const firstLoad = !state;
      state = data;
      if ((firstLoad || syncTheme) && (data.cdp?.activeTheme === 'dark' || data.cdp?.activeTheme === 'light')) {
        editingTheme = data.cdp.activeTheme;
      }
      if (data.resolvedLanguage && data.resolvedLanguage !== i18n.resolved) {
        const pack = await api('/api/i18n?lang=' + encodeURIComponent(data.settings?.language || 'auto'));
        i18n = { resolved: pack.resolved, labels: pack.labels, messages: pack.messages };
        applyTranslations();
        return;
      }
      renderControls();
    } catch (err) {
      setMsg(err.message, true);
    } finally {
      pollInFlight = false;
    }
  }

  function downloadJson(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function updateFocalFromPointer(clientX, clientY) {
    const pad = el('focal-pad');
    const rect = pad.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((clientY - rect.top) / rect.height) * 100)));
    schedulePatch({ [editingTheme]: { positionX: x, positionY: y } }, false);
  }

  el('lang-select').addEventListener('change', e => {
    void switchLanguage(e.target.value);
  });

  el('enable-switch').addEventListener('click', () => {
    if (!state?.settings) return;
    schedulePatch({ enabled: !state.settings.enabled }, true);
  });

  el('preview-dark-btn').addEventListener('click', () => {
    editingTheme = 'dark';
    renderControls();
    if (el('ai-prompt-details').open) void refreshAiPromptPreview();
  });
  el('preview-light-btn').addEventListener('click', () => {
    editingTheme = 'light';
    renderControls();
    if (el('ai-prompt-details').open) void refreshAiPromptPreview();
  });

  el('source-image-btn').addEventListener('click', () => schedulePatch({ backgroundSource: 'image' }, true));
  el('source-ambient-btn').addEventListener('click', () => schedulePatch({ backgroundSource: 'ambient' }, true));

  for (const btn of document.querySelectorAll('[data-ambient-pattern]')) {
    btn.addEventListener('click', () => {
      schedulePatch({ ambient: { pattern: btn.dataset.ambientPattern } }, true);
    });
  }
  el('ambient-accent-switch').addEventListener('click', () => {
    const cur = state?.settings?.ambient?.useThemeAccent !== false;
    schedulePatch({ ambient: { useThemeAccent: !cur } }, true);
  });
  el('ambient-primary-color').addEventListener('input', e => {
    schedulePatch({ ambient: { primaryColor: e.target.value } }, false);
  });
  el('ambient-secondary-color').addEventListener('input', e => {
    schedulePatch({ ambient: { secondaryColor: e.target.value } }, false);
  });
  el('slider-ambient-scale').addEventListener('input', e => {
    schedulePatch({ ambient: { scale: Number(e.target.value) } }, false);
  });
  el('slider-ambient-opacity').addEventListener('input', e => {
    schedulePatch({ ambient: { opacity: Number(e.target.value) } }, false);
  });

  el('pairing-shared-btn').addEventListener('click', () => schedulePatch({ imagePairing: 'shared' }, true));
  el('pairing-separate-btn').addEventListener('click', () => schedulePatch({ imagePairing: 'separate' }, true));
  for (const btn of document.querySelectorAll('[data-slot-tab]')) {
    btn.addEventListener('click', () => {
      editingTheme = btn.dataset.slotTab;
      renderControls();
      if (el('ai-prompt-details').open) void refreshAiPromptPreview();
    });
  }

  el('auto-tone-btn').addEventListener('click', () => {
    if (!state?.settings) return;
    const slot = activeSlotFor(editingTheme);
    const meta = state.images?.slots?.[slot];
    let tone = meta?.autoTone || null;
    if (!tone) {
      const thumb = el('slot-thumb');
      if (thumb && !thumb.hidden && thumb.complete && thumb.naturalWidth > 0) {
        tone = analyzeImageTone(thumb);
      }
    }
    const rec = computeToneRecommendation(tone, editingTheme);
    schedulePatch({ [editingTheme]: rec }, { immediate: true, doneMessage: msg('msgAutoToneApplied') });
  });

  el('ai-tune-btn').addEventListener('click', async () => {
    if (!state?.settings || aiStarting) return;
    aiStarting = true;
    renderControls();
    try {
      const res = await api('/api/ai/tune', {
        method: 'POST',
        body: JSON.stringify({ theme: editingTheme })
      });
      if (res.ai) state.ai = res.ai;
      if (res.conversationId) {
        window.sidecar?.ui?.toggleConversation?.(res.conversationId);
      }
      setMsg(res.screenshotCaptured ? msg('msgAiConversationOpened') : msg('msgAiConversationCreatedNoShot'));
    } catch (err) {
      setMsg(err.message, true);
    } finally {
      aiStarting = false;
      renderControls();
    }
  });

  el('ai-open-conv-btn').addEventListener('click', () => {
    const convId = state?.ai?.lastConversationId;
    if (convId) window.sidecar?.ui?.toggleConversation?.(convId);
  });

  el('ai-prompt-details').addEventListener('toggle', () => {
    if (el('ai-prompt-details').open) void refreshAiPromptPreview();
  });

  el('rotation-mode-select').addEventListener('change', e => {
    schedulePatch({ rotation: { mode: e.target.value } }, true);
  });
  el('slider-rotation-interval').addEventListener('input', e => {
    schedulePatch({ rotation: { intervalMinutes: Number(e.target.value) } }, false);
  });
  el('rotation-fav-switch').addEventListener('click', () => {
    const cur = Boolean(state?.settings?.rotation?.onlyFavorites);
    schedulePatch({ rotation: { onlyFavorites: !cur } }, true);
  });
  el('shuffle-now-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/rotation/shuffle', { method: 'POST', body: '{}' });
      if (res.images) state.images = res.images;
      if (res.settings) state.settings = res.settings;
      state.cdp = res.cdp || state.cdp;
      renderControls();
      setMsg(msg('msgShuffled'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('mode-cover-btn').addEventListener('click', () => schedulePatch({ mode: 'cover' }, true));
  el('mode-watermark-btn').addEventListener('click', () => schedulePatch({ mode: 'watermark' }, true));

  for (const btn of document.querySelectorAll('[data-blend]')) {
    btn.addEventListener('click', () => {
      schedulePatch({ [editingTheme]: { blendMode: btn.dataset.blend } }, true);
    });
  }

  const bindProfileSlider = (id, key) => {
    el(id).addEventListener('input', e => {
      schedulePatch({ [editingTheme]: { [key]: Number(e.target.value) } }, false);
    });
  };
  bindProfileSlider('slider-visibility', 'visibility');
  bindProfileSlider('slider-reading-backdrop', 'readingBackdrop');
  bindProfileSlider('slider-brightness', 'brightness');
  bindProfileSlider('slider-contrast', 'contrast');
  bindProfileSlider('slider-saturate', 'saturate');
  bindProfileSlider('slider-blur', 'blur');
  bindProfileSlider('slider-center-veil', 'centerVeil');
  bindProfileSlider('slider-pos-x', 'positionX');
  bindProfileSlider('slider-pos-y', 'positionY');
  bindProfileSlider('slider-wm-size', 'watermarkSize');
  bindProfileSlider('slider-wm-feather', 'watermarkFeather');
  bindProfileSlider('slider-scale', 'scale');

  el('flip-x-switch').addEventListener('click', () => {
    if (!state?.settings) return;
    const cur = Boolean(state.settings[editingTheme]?.flipX);
    schedulePatch({ [editingTheme]: { flipX: !cur } }, true);
  });

  const focalPad = el('focal-pad');
  focalPad.addEventListener('pointerdown', e => {
    focalDragging = true;
    focalPad.setPointerCapture?.(e.pointerId);
    updateFocalFromPointer(e.clientX, e.clientY);
  });
  focalPad.addEventListener('pointermove', e => {
    if (!focalDragging) return;
    updateFocalFromPointer(e.clientX, e.clientY);
  });
  focalPad.addEventListener('pointerup', () => { focalDragging = false; });
  focalPad.addEventListener('pointercancel', () => { focalDragging = false; });
  focalPad.addEventListener('keydown', e => {
    if (!state?.settings) return;
    const step = e.shiftKey ? 5 : 2;
    const prof = state.settings[editingTheme];
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    schedulePatch({
      [editingTheme]: {
        positionX: Math.max(0, Math.min(100, prof.positionX + dx)),
        positionY: Math.max(0, Math.min(100, prof.positionY + dy))
      }
    }, true);
  });

  for (const btn of document.querySelectorAll('[data-corner]')) {
    btn.addEventListener('click', () => {
      schedulePatch({ [editingTheme]: { watermarkCorner: btn.dataset.corner } }, true);
    });
  }
  el('unlock-unsafe-check').addEventListener('change', e => {
    schedulePatch({ unlockUnsafeRange: Boolean(e.target.checked) }, true);
  });

  for (const btn of document.querySelectorAll('[data-preset]')) {
    btn.addEventListener('click', async () => {
      try {
        const res = await api('/api/preset', { method: 'POST', body: JSON.stringify({ preset: btn.dataset.preset }) });
        state.settings = res.settings;
        state.cdp = res.cdp || state.cdp;
        renderControls();
        setMsg(msg('msgPresetApplied'));
      } catch (err) {
        setMsg(err.message, true);
      }
    });
  }

  el('save-preset-btn').addEventListener('click', async () => {
    const input = el('custom-preset-name');
    const name = input.value.trim();
    try {
      const res = await api('/api/presets/custom', { method: 'POST', body: JSON.stringify({ name }) });
      state.settings = res.settings;
      input.value = '';
      renderControls();
      setMsg(msg('msgPresetSaved'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('export-settings-btn').addEventListener('click', async () => {
    try {
      const pack = await api('/api/export?includeImages=0');
      downloadJson('agy-canvas-bg-settings.json', pack);
      setMsg(msg('msgExported'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('export-pack-btn').addEventListener('click', async () => {
    try {
      const pack = await api('/api/export?includeImages=1');
      downloadJson('agy-canvas-bg-pack.json', pack);
      setMsg(msg('msgExported'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('import-pack-btn').addEventListener('click', () => el('import-file-input').click());
  el('import-file-input').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api('/api/import', { method: 'POST', body: JSON.stringify(parsed) });
      state.settings = res.settings;
      state.images = res.images || state.images;
      state.library = res.library || state.library;
      state.cdp = res.cdp || state.cdp;
      renderControls();
      setMsg(msg('msgImported'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('workspace-bind-current-btn').addEventListener('click', async () => {
    const uri = activeWorkspaceUris[0];
    if (!uri) return;
    try {
      const res = await api('/api/workspace/bind', {
        method: 'POST',
        body: JSON.stringify({ workspaceUri: uri, label: formatWorkspaceLabel(uri), mode: 'current' })
      });
      state.settings = res.settings;
      state.cdp = res.cdp || state.cdp;
      renderControls();
      setMsg(msg('msgWorkspaceBound'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('workspace-disable-here-btn').addEventListener('click', async () => {
    const uri = activeWorkspaceUris[0];
    if (!uri) return;
    try {
      const res = await api('/api/workspace/bind', {
        method: 'POST',
        body: JSON.stringify({ workspaceUri: uri, label: formatWorkspaceLabel(uri), mode: 'disable' })
      });
      state.settings = res.settings;
      state.cdp = res.cdp || state.cdp;
      renderControls();
      setMsg(msg('msgWorkspaceBound'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('slider-card-opacity').addEventListener('input', e => {
    schedulePatch({ surfaceMaterial: { cardOpacity: Number(e.target.value) } }, false);
  });
  el('slider-card-blur').addEventListener('input', e => {
    schedulePatch({ surfaceMaterial: { cardBlur: Number(e.target.value) } }, false);
  });
  el('slider-edge-vignette').addEventListener('input', e => {
    schedulePatch({ surfaceMaterial: { edgeVignette: Number(e.target.value) } }, false);
  });
  for (const btn of document.querySelectorAll('[data-reading-style]')) {
    btn.addEventListener('click', () => {
      schedulePatch({ surfaceMaterial: { readingStyle: btn.dataset.readingStyle } }, true);
    });
  }
  for (const btn of document.querySelectorAll('[data-text-shadow]')) {
    btn.addEventListener('click', () => {
      schedulePatch({ surfaceMaterial: { textShadow: btn.dataset.textShadow } }, true);
    });
  }

  el('pause-blur-switch').addEventListener('click', () => {
    const cur = state?.settings?.animation?.pauseOnBlur !== false;
    schedulePatch({ animation: { pauseOnBlur: !cur } }, true);
  });
  el('reduced-motion-switch').addEventListener('click', () => {
    const cur = state?.settings?.animation?.respectReducedMotion !== false;
    schedulePatch({ animation: { respectReducedMotion: !cur } }, true);
  });

  el('save-custom-css-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ customCss: el('custom-css-input').value })
      });
      state.settings = res.settings;
      state.cdp = res.cdp || state.cdp;
      renderControls();
      setMsg(msg('msgCustomCssSaved'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });
  el('clear-custom-css-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ customCss: '' })
      });
      state.settings = res.settings;
      state.cdp = res.cdp || state.cdp;
      el('custom-css-input').value = '';
      renderControls();
      setMsg(msg('msgCustomCssCleared'));
    } catch (err) {
      setMsg(err.message, true);
    }
  });

  el('reset-theme-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/reset', { method: 'POST', body: JSON.stringify({ scope: editingTheme }) });
      state.settings = res.settings;
      renderControls();
      setMsg(msg('msgThemeReset'));
    } catch (err) { setMsg(err.message, true); }
  });

  el('reset-all-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/reset', { method: 'POST', body: JSON.stringify({ scope: 'all' }) });
      state.settings = res.settings;
      renderControls();
      setMsg(msg('msgAllReset'));
    } catch (err) { setMsg(err.message, true); }
  });

  el('pick-file-btn').addEventListener('click', e => { e.stopPropagation(); el('file-input').click(); });
  el('dropzone').addEventListener('click', () => el('file-input').click());
  el('dropzone').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el('file-input').click(); }
  });
  el('dropzone').addEventListener('dragover', e => { e.preventDefault(); el('dropzone').dataset.dragging = 'true'; });
  el('dropzone').addEventListener('dragleave', () => { delete el('dropzone').dataset.dragging; });
  el('dropzone').addEventListener('drop', e => {
    e.preventDefault();
    delete el('dropzone').dataset.dragging;
    const f = e.dataTransfer?.files?.[0];
    if (f) void processAndUploadFile(f);
  });
  el('file-input').addEventListener('change', e => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) void processAndUploadFile(f);
  });
  el('clear-slot-btn').addEventListener('click', async e => {
    e.stopPropagation();
    const slot = activeSlotFor(editingTheme);
    try {
      const res = await api('/api/image/' + slot, { method: 'DELETE' });
      state.images = res.images;
      state.cdp = res.cdp || state.cdp;
      renderControls();
      setMsg(msg('msgImageCleared'));
    } catch (err) { setMsg(err.message, true); }
  });

  el('copy-cmd-btn').addEventListener('click', async () => {
    if (!state?.manualLaunchCommand) return;
    try {
      await navigator.clipboard.writeText(state.manualLaunchCommand);
      setMsg(msg('msgCmdCopied'));
    } catch {}
  });
  el('reconnect-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/reconnect', { method: 'POST', body: '{}' });
      state.cdp = res.cdp;
      renderControls();
      setMsg(res.cdp?.connected ? msg('msgConnected') : msg('msgStillDisconnected'));
    } catch (err) { setMsg(err.message, true); }
  });

  el('diag-details').addEventListener('toggle', () => {
    if (el('diag-details').open) renderDiagnostics();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void pollStatus(false, true);
  });

  void initWorkspaceBridge();
  void pollStatus(true, true);
  setInterval(() => { void pollStatus(false); }, 8000);
})();
