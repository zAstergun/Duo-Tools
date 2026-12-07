// ============================================================
// page-patch.js — Duo Tools (mundo MAIN / página)
//
// Roda no MAIN world ("world": "MAIN" no manifest).
// NÃO tem acesso ao chrome.* — usa window.postMessage para se
// comunicar com o content-script.js (mundo isolado).
//
// Integra:
//   • Modo Super (Unlimited-Hearts): intercepta scripts de chunk,
//     pede ao content-script para buscar versão patchada via background,
//     e executa o código patchado (ou original nativo se não houver
//     mudança), propagando load/error para os scripts do Webpack.
// ============================================================

(function () {
  'use strict';

  // ─── Estado ──────────────────────────────────────────────────
  let superModeEnabled = false;
  try {
    superModeEnabled = localStorage.getItem('duo_tools_super_mode') === 'true';
  } catch {}
  const CHUNK_RE = /(^|\/)(app([.-][^/]*|\b)|\d{3,5}(?:-[^/]*)?)\.js(\?.*)?$/i;
  function isPatchTargetUrl(url) {
    if (!url || typeof url !== 'string') return false;
    if (!/^https:\/\/d35aaqx5ub95lt\.cloudfront\.net\//i.test(url)) return false;
    return CHUNK_RE.test(url);
  }
  const processed = new Set();
  const executed = new Set();
  const codeMap = new Map(); // url -> string (patched) | null (use original CDN)
  const pendingNodes = new Map(); // url -> Array<HTMLScriptElement>
  const queue = [];
  let appReady = false;
  const APP_RE = /^app([.-].*|)\.js(\?.*|)?$/i;

  const seenTelemetry = new Set();
  function emitTelemetry(context, msg, level = 'warn', extraData = {}) {
    try {
      const key = `${context}|${msg}`;
      if (seenTelemetry.has(key) || seenTelemetry.size > 40) return;
      seenTelemetry.add(key);
      window.postMessage({
        source: 'duo-tools-telemetry',
        context,
        msg: String(msg),
        level,
        extraData: { url: location.href, ...(extraData || {}) }
      }, '*');
    } catch {}
  }

  // Captura erros globais, rejeições não tratadas e avisos de crash React (RedirectingErrorBoundary)
  if (!window.__DUO_TOOLS_ERR_HOOK__) {
    window.__DUO_TOOLS_ERR_HOOK__ = true;
    window.addEventListener('error', (ev) => {
      try {
        const msg = ev?.message || ev?.error?.message || 'Script/window error';
        if (!msg || msg === 'Script error.') return;
        emitTelemetry('page_error', msg, 'error', {
          filename: ev?.filename,
          lineno: ev?.lineno,
          colno: ev?.colno,
          stack: ev?.error?.stack ? String(ev.error.stack).split('\n').slice(0, 4).join('\n') : undefined
        });
      } catch {}
    }, true);

    window.addEventListener('unhandledrejection', (ev) => {
      try {
        const r = ev?.reason;
        const msg = r?.message || String(r || 'Unhandled promise rejection');
        emitTelemetry('page_unhandled_rejection', msg, 'error', {
          stack: r?.stack ? String(r.stack).split('\n').slice(0, 4).join('\n') : undefined
        });
      } catch {}
    });

    const origWarn = console.warn;
    const origError = console.error;
    const interestingRe = /(RedirectingErrorBoundary|ChunkLoadError|SpeechRecognition|Recognizer|app_crash|Maximum update depth|Minified React error|Duo Tools|UNMOUNT)/i;
    const wrapConsole = (origFn, level, ctx) => function (...args) {
      try {
        const text = args.map(a => {
          if (a instanceof Error) return `${a.name}: ${a.message}`;
          if (typeof a === 'object' && a !== null) {
            try { return JSON.stringify(a); } catch { return String(a); }
          }
          return String(a);
        }).join(' ');
        if (interestingRe.test(text) && !text.includes('[Duo Tools] Erro registrado')) {
          const errObj = args.find(a => a instanceof Error);
          emitTelemetry(ctx, text.slice(0, 300), level, {
            stack: errObj?.stack ? String(errObj.stack).split('\n').slice(0, 4).join('\n') : undefined
          });
        }
      } catch {}
      return origFn.apply(this, args);
    };
    console.warn = wrapConsole(origWarn, 'warn', 'page_console_warn');
    console.error = wrapConsole(origError, 'error', 'page_console_error');
  }

  function isInActiveSession() {
    const p = location.pathname || '';
    return /\/(lesson|practice|story|legendary|unit-test|checkpoint|placement|chess-match|chess-pvp)/i.test(p);
  }

  function recordPendingNode(url, node) {
    if (!url || !node) return;
    let list = pendingNodes.get(url);
    if (!list) {
      list = [];
      pendingNodes.set(url, list);
    }
    if (!list.includes(node)) list.push(node);
  }

  function notifyPendingNodes(url, eventType) {
    const list = pendingNodes.get(url);
    if (!list || list.length === 0) return;
    pendingNodes.delete(url);
    for (const origNode of list) {
      try {
        // dispatchEvent invoca inline onload/onerror e addEventListener com event.target === origNode
        origNode.dispatchEvent(new Event(eventType));
      } catch {}
    }
  }

  // ─── 1. Recebe estado e patches do content-script.js ─────────

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const d = event.data;
    if (!d) return;

    // Atualiza estado do Modo Super (vindo do content-script.js)
    if (d.source === 'duo-tools' && d.type === 'SETTINGS') {
      const nextSuper = !!d.settings.superModeEnabled;
      let prevStored = null;
      try {
        prevStored = localStorage.getItem('duo_tools_super_mode');
        localStorage.setItem('duo_tools_super_mode', String(nextSuper));
      } catch {}
      superModeEnabled = nextSuper;
      if (superModeEnabled) {
        const appAlreadyLoaded = performance.getEntriesByType('resource').some(r => isAppUrl(r.name));
        const appWasPatched = Array.from(executed).some(u => isAppUrl(u));
        // Só recarrega na transição inicial se estiver fora de lição/partida em andamento
        if (appAlreadyLoaded && prevStored !== 'true' && !appWasPatched && !isInActiveSession()) {
          emitTelemetry('page_patch', 'Reload inicial para aplicar Modo Super', 'info');
          location.reload();
          return;
        }
        if (appAlreadyLoaded) {
          appReady = true;
        }
        if (document.readyState === 'loading') {
          scan();
        }
        flushQueue();
      }
      return;
    }

    // Recebe código patchado do content-script.js
    if (d.source === 'duo-tools-patched' && d.url) {
      if (d.changed && d.patched) {
        codeMap.set(d.url, d.patched);
        if (isAppUrl(d.url)) {
          execPatched(d.url, d.patched);
        } else {
          flushQueue();
        }
      } else {
        // Sem alteração necessária ou falha no fetch: injeta original nativo
        codeMap.set(d.url, null);
        if (isAppUrl(d.url)) {
          injectOriginal(d.url);
        } else {
          flushQueue();
        }
      }
      return;
    }
  });

  // ─── 2. Page hook (intercepta adição de scripts de chunk) ────

  if (!window.__DUO_TOOLS_PAGE_HOOK__) {
    window.__DUO_TOOLS_PAGE_HOOK__ = true;

    const origAppend = Element.prototype.appendChild;
    const origInsertBefore = Element.prototype.insertBefore;

    function maybeBlock(node) {
      try {
        if (node?.tagName === 'SCRIPT' && node.src && !node.dataset?.duoToolsInjected && isPatchTargetUrl(node.src)) {
          if (!superModeEnabled) return false;
          if (executed.has(node.src)) return false;
          recordPendingNode(node.src, node);
          handleUrl(node.src);
          return true;
        }
      } catch {}
      return false;
    }

    Element.prototype.appendChild = function (child) {
      if (maybeBlock(child)) return child;
      return origAppend.call(this, child);
    };

    Element.prototype.insertBefore = function (child, ref) {
      if (maybeBlock(child)) return child;
      return origInsertBefore.call(this, child, ref);
    };
  }

  // ─── 3. Injection engine ──────────────────────────────────────

  function isAppUrl(url) {
    return APP_RE.test((url || '').split('/').pop() || '');
  }

  function injectOriginal(url) {
    if (executed.has(url)) {
      notifyPendingNodes(url, 'load');
      return;
    }
    const s = document.createElement('script');
    s.dataset.duoToolsInjected = '1';
    s.src = url;
    s.async = false;
    s.onload = () => {
      if (isAppUrl(url) && !appReady) {
        appReady = true;
        window.dispatchEvent(new Event('ext-app-ready'));
        flushQueue();
      }
      notifyPendingNodes(url, 'load');
    };
    s.onerror = () => {
      notifyPendingNodes(url, 'error');
    };
    (document.head || document.documentElement).appendChild(s);
    executed.add(url);
  }

  function execPatched(url, code) {
    if (executed.has(url)) {
      notifyPendingNodes(url, 'load');
      return true;
    }
    try {
      const blob = new Blob([code], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const s = document.createElement('script');
      s.dataset.duoToolsInjected = '1';
      s.src = blobUrl;
      s.async = false;
      s.onload = () => {
        try { URL.revokeObjectURL(blobUrl); } catch {}
        if (isAppUrl(url) && !appReady) {
          appReady = true;
          window.dispatchEvent(new Event('ext-app-ready'));
          flushQueue();
        }
        notifyPendingNodes(url, 'load');
      };
      s.onerror = () => {
        try { URL.revokeObjectURL(blobUrl); } catch {}
        emitTelemetry('page_patch', `Blob exec falhou, usando original: ${url.split('/').pop()}`, 'warn');
        // Se blob falhar (ex: bloqueio restrito do navegador), injeta original
        executed.delete(url);
        injectOriginal(url);
      };
      (document.head || document.documentElement).appendChild(s);
      executed.add(url);
      return true;
    } catch {
      try {
        (new Function(code + '\n//# sourceURL=patched-' + (url.split('/').pop() || 'chunk')))();
        executed.add(url);
        if (isAppUrl(url) && !appReady) {
          appReady = true;
          window.dispatchEvent(new Event('ext-app-ready'));
          flushQueue();
        }
        notifyPendingNodes(url, 'load');
        return true;
      } catch (e) {
        console.warn('[Duo Tools] exec patched failed, using original:', url, e);
        emitTelemetry('page_patch', `execPatched falhou para ${url.split('/').pop()}: ${e?.message || e}`, 'error');
        injectOriginal(url);
        return false;
      }
    }
  }

  function flushQueue() {
    if (!appReady) {
      const appPendingInQueue = queue.some(u => isAppUrl(u) && !executed.has(u));
      if (!appPendingInQueue && (document.readyState !== 'loading' || performance.getEntriesByType('resource').some(r => isAppUrl(r.name)))) {
        appReady = true;
      } else {
        return;
      }
    }
    for (const url of queue) {
      if (executed.has(url)) continue;
      if (!codeMap.has(url)) continue;
      const code = codeMap.get(url);
      if (code) {
        execPatched(url, code);
      } else {
        injectOriginal(url);
      }
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      if (executed.has(queue[i])) queue.splice(i, 1);
    }
  }

  function handleUrl(url) {
    if (!url || processed.has(url) || !isPatchTargetUrl(url)) return;
    if (!superModeEnabled) {
      injectOriginal(url);
      return;
    }

    processed.add(url);
    if (!queue.includes(url)) queue.push(url);

    // Timeout de segurança: se background demorar/falhar (ex: hibernação no Opera GX), injeta original para não travar a lição
    setTimeout(() => {
      if (!codeMap.has(url) && !executed.has(url)) {
        emitTelemetry('page_patch', `Timeout FETCH_AND_PATCH (6s) para ${url.split('/').pop()}`, 'warn');
        codeMap.set(url, null);
        flushQueue();
      }
    }, 6000);

    // Pede ao content-script.js (mundo isolado) para buscar o patch via background
    window.postMessage({
      source: 'duo-tools-request-patch',
      url: url
    }, '*');
  }

  window.addEventListener('ext-app-ready', flushQueue);

  // ─── 4. Scan de scripts já no DOM ───────────────────────────

  function scan() {
    if (!superModeEnabled) return;
    for (const sc of document.getElementsByTagName('script')) {
      if (sc.src && !sc.dataset?.duoToolsInjected && isPatchTargetUrl(sc.src) && !processed.has(sc.src)) {
        recordPendingNode(sc.src, sc);
        sc.remove();
        handleUrl(sc.src);
      }
    }
  }

  if (document.readyState === 'loading') {
    scan();
    document.addEventListener('DOMContentLoaded', scan, { once: true });
  } else {
    scan();
  }

  const mo = new MutationObserver(muts => {
    for (const m of muts) {
      for (const n of (m.addedNodes || [])) {
        if (n && n.tagName === 'SCRIPT' && n.src && !n.dataset?.duoToolsInjected && isPatchTargetUrl(n.src) && superModeEnabled) {
          recordPendingNode(n.src, n);
          n.remove();
          handleUrl(n.src);
        }
      }
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });

})();
