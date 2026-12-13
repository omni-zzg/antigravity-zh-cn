/* __ANTIGRAVITY_I18N_PRELOAD_START__ */
;(function __antigravityI18nPreloadBootstrap() {
  if (globalThis.__ANTIGRAVITY_I18N_PRELOAD_LOADED__) return;
  globalThis.__ANTIGRAVITY_I18N_PRELOAD_LOADED__ = true;

  try {
    const { ipcRenderer } = require('electron');
    if (!ipcRenderer || typeof ipcRenderer.invoke !== 'function') return;

    const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label', 'data-tooltip'];
    const SKIP_TAGS = new Set([
      'SCRIPT',
      'STYLE',
      'NOSCRIPT',
      'CODE',
      'PRE',
      'KBD',
      'SAMP',
      'TEXTAREA',
      'INPUT',
      'MATH',
      'CANVAS',
      'IFRAME',
      'OBJECT',
      'EMBED',
    ]);
    const EDITOR_SKIP_SELECTOR =
      '[data-i18n-ignore], #agy-i18n-toast-host, [contenteditable="true"], .monaco-editor, .xterm, .cm-editor, .CodeMirror, .hljs, .shiki';
    const PROSE_SELECTOR =
      '.prose, .markdown-body, [data-message-content], [data-testid*="markdown"], [data-testid*="message-content"]';
    const UI_CHROME_SELECTOR =
      'button, [role="button"], [role="menuitem"], [role="tab"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"], [role="dialog"], [role="tabpanel"], [role="region"], form, section, main, label, nav, aside, header, th, td, dt, dd, li, p, summary, legend, h1, h2, h3, h4, h5, h6';

    let config = {
      enabled: true,
      captureUntranslated: false,
      showToasts: true,
    };
    let exactMap = new Map();
    let lowerMap = new Map();
    let ignoreSet = new Set();
    let compiledPatterns = [];
    let originalDocTitle = null;

    const textRecords = new WeakMap(); // Text -> { orig: string, trans: string }
    const attrRecords = new WeakMap(); // Element -> Map<string, { orig: string, trans: string }>
    const observedRoots = new WeakSet();
    const touchedTextNodes = new Set(); // WeakRef<Text> would be cleaner; use periodic cleanup
    const capturedThisSession = new Set();

    let pendingCapture = new Set();
    let captureTimer = null;
    let pendingRoots = new Set();
    let rafHandle = null;
    let isApplying = false;

    function compileBundle(bundle) {
      config = Object.assign({ enabled: true, captureUntranslated: false, showToasts: true }, bundle.config || {});
      exactMap = new Map();
      lowerMap = new Map();
      const rawExact = bundle.exact || {};
      for (const k of Object.keys(rawExact)) {
        const v = rawExact[k];
        if (typeof v === 'string' && v.length > 0) {
          exactMap.set(k, v);
          const lk = k.toLowerCase();
          if (!lowerMap.has(lk)) lowerMap.set(lk, v);
        }
      }
      ignoreSet = new Set(Array.isArray(bundle.ignore) ? bundle.ignore : []);
      compiledPatterns = [];
      for (const item of bundle.patterns || []) {
        if (!item || typeof item.regex !== 'string' || typeof item.replace !== 'string') continue;
        try {
          compiledPatterns.push({
            re: new RegExp(item.regex, item.flags || ''),
            replace: item.replace,
          });
        } catch (_) {}
      }
    }

    function showToast(message) {
      if (!config.showToasts || !document || !document.body) return;
      try {
        let host = document.getElementById('agy-i18n-toast-host');
        if (!host) {
          host = document.createElement('div');
          host.id = 'agy-i18n-toast-host';
          host.setAttribute('data-i18n-ignore', 'true');
          host.style.cssText =
            'position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;';
          const shadow = host.attachShadow({ mode: 'open' });
          const box = document.createElement('div');
          box.id = 'box';
          box.style.cssText =
            'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;' +
            'font-size:12px;line-height:1.4;color:#f8fafc;background:rgba(15,23,42,0.92);' +
            'border:1px solid rgba(148,163,184,0.28);border-radius:8px;padding:8px 12px;' +
            'box-shadow:0 8px 24px rgba(0,0,0,0.32);backdrop-filter:blur(8px);' +
            'opacity:0;transform:translateY(6px);transition:opacity .18s ease,transform .18s ease;';
          shadow.appendChild(box);
          document.body.appendChild(host);
        }
        const box = host.shadowRoot && host.shadowRoot.getElementById('box');
        if (!box) return;
        box.textContent = message;
        box.style.opacity = '1';
        box.style.transform = 'translateY(0)';
        if (host.__hideTimer) clearTimeout(host.__hideTimer);
        host.__hideTimer = setTimeout(() => {
          box.style.opacity = '0';
          box.style.transform = 'translateY(6px)';
        }, 2600);
      } catch (_) {}
    }

    function looksLikeCapturableEnglishUi(core) {
      if (!core || core.length < 2 || core.length > 350) return false;
      if (!/[A-Za-z]{2,}/.test(core)) return false;
      // Skip paths, URLs, emails, hex/IDs, numbers, code-like strings
      if (/^(https?:\/\/|file:\/\/|[A-Za-z]:\\|\/[\w.-]+|\w+@\w+\.)/i.test(core)) return false;
      if (/^[0-9a-f]{8,}$/i.test(core)) return false;
      if (/[{}<>`\\;=]|::|\$\(/.test(core)) return false;
      // Skip strings that already contain CJK characters
      if (/[\u4e00-\u9fff]/.test(core)) return false;
      return true;
    }

    function enqueueUntranslated(core) {
      if (!config.captureUntranslated) return;
      if (capturedThisSession.has(core)) return;
      if (!looksLikeCapturableEnglishUi(core)) return;
      capturedThisSession.add(core);
      pendingCapture.add(core);
      if (!captureTimer) {
        captureTimer = setTimeout(() => {
          captureTimer = null;
          if (pendingCapture.size === 0) return;
          const batch = Array.from(pendingCapture);
          pendingCapture.clear();
          ipcRenderer.invoke('agy-i18n:record-untranslated', batch).catch(() => {});
        }, 1000);
      }
    }

    function translateTextValue(raw, allowCapture) {
      if (typeof raw !== 'string' || !raw) return null;
      const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!m) return null;
      const leading = m[1];
      const core = m[2];
      const trailing = m[3];
      if (!core || ignoreSet.has(core)) return null;

      let hit = exactMap.get(core);
      if (hit === undefined && core.length >= 2) {
        // Case-insensitive match for exact UI entries (e.g., uppercase section headings)
        const lk = core.toLowerCase();
        if (lowerMap.has(lk) && (core === core.toUpperCase() || /^[A-Z][a-z\s/-]+$/.test(core))) {
          hit = lowerMap.get(lk);
        }
      }
      if (hit !== undefined) {
        return leading + hit + trailing;
      }

      for (const p of compiledPatterns) {
        if (p.re.test(core)) {
          const replaced = core.replace(p.re, p.replace);
          if (replaced !== core) {
            return leading + replaced + trailing;
          }
        }
      }

      if (allowCapture) {
        enqueueUntranslated(core);
      }
      return null;
    }

    function isSkippedElementForText(el) {
      if (!el || el.nodeType !== 1) return true;
      if (SKIP_TAGS.has(el.tagName)) return true;
      try {
        if (el.closest(EDITOR_SKIP_SELECTOR)) return true;
        // Protect chat/markdown prose unless it's explicitly an interactive UI control inside it
        if (el.closest(PROSE_SELECTOR) && !el.closest('button, [role="button"], [role="menuitem"], [role="tab"]')) {
          return true;
        }
      } catch (_) {}
      return false;
    }

    function isUiChromeElement(el) {
      if (!el || el.nodeType !== 1) return false;
      try {
        return Boolean(el.closest(UI_CHROME_SELECTOR));
      } catch (_) {
        return false;
      }
    }

    function processTextNode(node) {
      if (!node || node.nodeType !== 3) return;
      const parent = node.parentElement;
      if (!parent || isSkippedElementForText(parent)) return;

      const current = node.nodeValue;
      if (!current || !current.trim()) return;

      const rec = textRecords.get(node);

      if (!config.enabled) {
        if (rec && current === rec.trans && rec.orig !== current) {
          node.nodeValue = rec.orig;
        }
        return;
      }

      let sourceText = current;
      if (rec) {
        if (current === rec.trans) {
          // Already translated; check if dictionary changed since last pass
          sourceText = rec.orig;
        } else {
          // React updated this text node to new content
          sourceText = current;
        }
      }

      const allowCapture = config.captureUntranslated && isUiChromeElement(parent);
      const translated = translateTextValue(sourceText, allowCapture);
      if (translated !== null && translated !== current) {
        textRecords.set(node, { orig: sourceText, trans: translated });
        if (typeof WeakRef === 'function') {
          touchedTextNodes.add(new WeakRef(node));
        }
        node.nodeValue = translated;
      } else if (translated === null && rec && current === rec.trans) {
        // Dictionary entry was removed/ignored; restore original
        node.nodeValue = rec.orig;
        textRecords.delete(node);
      }
    }

    function processElementAttrs(el) {
      if (!el || el.nodeType !== 1) return;
      if (el.id === 'agy-i18n-toast-host' || el.hasAttribute('data-i18n-ignore')) return;

      let map = attrRecords.get(el);
      for (const attr of TRANSLATABLE_ATTRS) {
        if (!el.hasAttribute(attr)) continue;
        const current = el.getAttribute(attr);
        if (!current || !current.trim()) continue;

        const rec = map && map.get(attr);
        if (!config.enabled) {
          if (rec && current === rec.trans && rec.orig !== current) {
            el.setAttribute(attr, rec.orig);
          }
          continue;
        }

        const sourceText = rec && current === rec.trans ? rec.orig : current;
        const translated = translateTextValue(sourceText, config.captureUntranslated);
        if (translated !== null && translated !== current) {
          if (!map) {
            map = new Map();
            attrRecords.set(el, map);
          }
          map.set(attr, { orig: sourceText, trans: translated });
          el.setAttribute(attr, translated);
        } else if (translated === null && rec && current === rec.trans) {
          el.setAttribute(attr, rec.orig);
          map.delete(attr);
        }
      }
    }

    function processDocumentTitle() {
      if (!document || typeof document.title !== 'string') return;
      if (originalDocTitle === null) originalDocTitle = document.title;
      if (!config.enabled) {
        if (originalDocTitle && document.title !== originalDocTitle) {
          document.title = originalDocTitle;
        }
        return;
      }
      const base = document.title;
      const translated = translateTextValue(base, false);
      if (translated && translated !== base) {
        originalDocTitle = base;
        document.title = translated;
      }
    }

    function scanTree(root) {
      if (!root) return;
      isApplying = true;
      try {
        if (root.nodeType === 3) {
          processTextNode(root);
          return;
        }
        if (root.nodeType === 1) {
          processElementAttrs(root);
          if (root.shadowRoot && root.id !== 'agy-i18n-toast-host') {
            observeRoot(root.shadowRoot);
            scanTree(root.shadowRoot);
          }
        }
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        let cur = walker.nextNode();
        while (cur) {
          if (cur.nodeType === 3) {
            processTextNode(cur);
          } else if (cur.nodeType === 1) {
            processElementAttrs(cur);
            if (cur.shadowRoot && cur.id !== 'agy-i18n-toast-host') {
              observeRoot(cur.shadowRoot);
              scanTree(cur.shadowRoot);
            }
          }
          cur = walker.nextNode();
        }
      } catch (_) {
      } finally {
        isApplying = false;
      }
    }

    function scheduleScan(node) {
      if (!node) return;
      pendingRoots.add(node);
      if (rafHandle !== null) return;
      rafHandle = requestAnimationFrame(() => {
        rafHandle = null;
        const batch = Array.from(pendingRoots);
        pendingRoots.clear();
        for (const target of batch) {
          if (target === document || (target.isConnected !== false)) {
            scanTree(target);
          }
        }
        processDocumentTitle();
      });
    }

    function observeRoot(root) {
      if (!root || observedRoots.has(root) || typeof MutationObserver !== 'function') return;
      observedRoots.add(root);
      const observer = new MutationObserver((mutations) => {
        if (isApplying) return;
        for (const m of mutations) {
          if (m.type === 'characterData') {
            scheduleScan(m.target);
          } else if (m.type === 'attributes') {
            scheduleScan(m.target);
          } else if (m.type === 'childList') {
            for (const added of m.addedNodes) {
              if (added.nodeType === 1 || added.nodeType === 3) {
                scheduleScan(added);
              }
            }
          }
        }
      });
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: TRANSLATABLE_ATTRS,
      });
    }

    function applyFullPass() {
      if (!document || !document.documentElement) return;
      observeRoot(document.documentElement);
      scanTree(document.documentElement);
      processDocumentTitle();
    }

    // Listen for live updates from main process (hot-reload / hotkey toggle)
    ipcRenderer.on('agy-i18n:bundle-updated', (_event, bundle) => {
      compileBundle(bundle);
      applyFullPass();
      if (bundle.reason === 'toggle') {
        showToast(config.enabled ? 'Antigravity 界面已切换为中文 (Ctrl+Alt+L)' : 'Switched UI to English (Ctrl+Alt+L)');
      } else if (bundle.reason === 'toggle-capture') {
        showToast(
          config.captureUntranslated
            ? '缺词自动采集已开启 — 点击界面各处即可记录未翻译英文'
            : '缺词自动采集已关闭 — 结果已保存至 untranslated.json'
        );
      } else if (bundle.reason === 'manual-reload' || bundle.reason === 'file-watch') {
        const count = (bundle.stats && bundle.stats.exactCount) || exactMap.size;
        showToast(`中文词典已热重载（${count} 条词条）`);
      }
    });

    // Global hotkeys
    window.addEventListener(
      'keydown',
      (e) => {
        if (!e.ctrlKey || !e.altKey || e.metaKey) return;
        const key = (e.key || '').toLowerCase();
        if (!e.shiftKey && key === 'l') {
          e.preventDefault();
          e.stopPropagation();
          ipcRenderer.invoke('agy-i18n:toggle').catch(() => {});
        } else if (!e.shiftKey && key === 'r') {
          e.preventDefault();
          e.stopPropagation();
          ipcRenderer.invoke('agy-i18n:reload').catch(() => {});
        } else if (e.shiftKey && key === 'c') {
          e.preventDefault();
          e.stopPropagation();
          ipcRenderer.invoke('agy-i18n:toggle-capture').catch(() => {});
        }
      },
      true
    );

    // Bootstrap
    ipcRenderer
      .invoke('agy-i18n:get-bundle')
      .then((bundle) => {
        compileBundle(bundle);
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', applyFullPass, { once: true });
        } else {
          applyFullPass();
        }
        window.addEventListener('load', applyFullPass, { once: true });
        // Catch late-hydrated SPA panels
        setTimeout(applyFullPass, 600);
        setTimeout(applyFullPass, 1800);
      })
      .catch(() => {});
  } catch (_) {}
})();
/* __ANTIGRAVITY_I18N_PRELOAD_END__ */
