/* __ANTIGRAVITY_I18N_MAIN_START__ */
;(function __antigravityI18nMainBootstrap() {
  if (global.__ANTIGRAVITY_I18N_MAIN_LOADED__) return;
  global.__ANTIGRAVITY_I18N_MAIN_LOADED__ = true;

  try {
    const fs = require('fs');
    const path = require('path');
    const os = require('os');
    const electron = require('electron');

    const DATA_DIR = path.join(os.homedir(), '.gemini', 'antigravity-i18n');
    const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
    const DICT_PATH = path.join(DATA_DIR, 'dictionary.json');
    const CUSTOM_PATH = path.join(DATA_DIR, 'custom.json');
    const UNTRANSLATED_PATH = path.join(DATA_DIR, 'untranslated.json');

    const DEFAULT_CONFIG = {
      enabled: true,
      locale: 'zh-CN',
      captureUntranslated: false,
      translateMenus: true,
      showToasts: true,
    };

    const DEFAULT_MENU_ROLES = {
      filemenu: '文件(&F)',
      editmenu: '编辑(&E)',
      viewmenu: '视图(&V)',
      windowmenu: '窗口(&W)',
      help: '帮助(&H)',
      undo: '撤销',
      redo: '重做',
      cut: '剪切',
      copy: '复制',
      paste: '粘贴',
      pasteandmatchstyle: '粘贴并匹配样式',
      delete: '删除',
      selectall: '全选',
      reload: '重新加载',
      forcereload: '强制重新加载',
      toggledevtools: '切换开发者工具',
      resetzoom: '实际大小',
      zoomin: '放大',
      zoomout: '缩小',
      togglefullscreen: '切换全屏',
      minimize: '最小化',
      zoom: '缩放',
      front: '前置全部窗口',
      close: '关闭窗口',
      quit: '退出',
      hide: '隐藏',
      hideothers: '隐藏其他',
      unhide: '显示全部',
      about: '关于 Antigravity',
    };

    function ensureDataDir() {
      try {
        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
      } catch (_) {}
    }

    function readJsonSafe(filePath, fallback) {
      try {
        if (!fs.existsSync(filePath)) return fallback;
        const raw = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(raw);
      } catch (err) {
        console.warn('[antigravity-i18n] Failed to parse JSON:', filePath, err && err.message);
        return fallback;
      }
    }

    function writeJsonSafe(filePath, data) {
      try {
        ensureDataDir();
        const tmp = filePath + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
        fs.renameSync(tmp, filePath);
      } catch (err) {
        console.warn('[antigravity-i18n] Failed to write JSON:', filePath, err && err.message);
      }
    }

    function loadState() {
      ensureDataDir();
      const cfg = Object.assign({}, DEFAULT_CONFIG, readJsonSafe(CONFIG_PATH, {}));
      const baseDict = readJsonSafe(DICT_PATH, { exact: {}, patterns: [], menuRoles: {} });
      const customDict = readJsonSafe(CUSTOM_PATH, { exact: {}, patterns: [], ignore: [] });

      const exact = Object.assign({}, baseDict.exact || {}, customDict.exact || {});
      const patterns = []
        .concat(Array.isArray(customDict.patterns) ? customDict.patterns : [])
        .concat(Array.isArray(baseDict.patterns) ? baseDict.patterns : []);
      const ignore = Array.isArray(customDict.ignore) ? customDict.ignore : [];
      const menuRoles = Object.assign(
        {},
        DEFAULT_MENU_ROLES,
        baseDict.menuRoles || {},
        customDict.menuRoles || {}
      );

      return {
        config: cfg,
        exact,
        patterns,
        ignore,
        menuRoles,
        stats: {
          exactCount: Object.keys(exact).length,
          patternCount: patterns.length,
        },
      };
    }

    let state = loadState();
    let compiledPatterns = [];

    function compilePatterns(list) {
      const out = [];
      for (const item of list || []) {
        if (!item || typeof item.regex !== 'string' || typeof item.replace !== 'string') continue;
        try {
          out.push({
            re: new RegExp(item.regex, item.flags || ''),
            replace: item.replace,
          });
        } catch (_) {}
      }
      return out;
    }

    compiledPatterns = compilePatterns(state.patterns);

    function translateMenuText(text) {
      if (!state.config.enabled || !state.config.translateMenus) return text;
      if (typeof text !== 'string' || !text.trim()) return text;

      const raw = text.trim();
      const stripped = raw.replace(/&([A-Za-z0-9])/g, '$1');

      if (Object.prototype.hasOwnProperty.call(state.exact, raw)) {
        return state.exact[raw];
      }
      if (Object.prototype.hasOwnProperty.call(state.exact, stripped)) {
        const translated = state.exact[stripped];
        const ampMatch = raw.match(/&([A-Za-z0-9])/);
        if (ampMatch && !translated.includes('&')) {
          return `${translated}(&${ampMatch[1].toUpperCase()})`;
        }
        return translated;
      }
      for (const p of compiledPatterns) {
        if (p.re.test(stripped)) {
          return stripped.replace(p.re, p.replace);
        }
      }
      return text;
    }

    function translateMenuTemplate(template) {
      if (!Array.isArray(template)) return template;
      return template.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const next = Object.assign({}, item);
        if (typeof next.label === 'string') {
          next.label = translateMenuText(next.label);
        } else if (typeof next.role === 'string' && state.config.enabled && state.config.translateMenus) {
          const roleKey = next.role.toLowerCase();
          if (state.menuRoles[roleKey]) {
            next.label = state.menuRoles[roleKey];
          }
        }
        if (typeof next.sublabel === 'string') {
          next.sublabel = translateMenuText(next.sublabel);
        }
        if (typeof next.toolTip === 'string') {
          next.toolTip = translateMenuText(next.toolTip);
        }
        if (Array.isArray(next.submenu)) {
          next.submenu = translateMenuTemplate(next.submenu);
        }
        return next;
      });
    }

    // Wrap Electron Menu.buildFromTemplate so native app, context, and tray menus are localized.
    if (electron.Menu && typeof electron.Menu.buildFromTemplate === 'function') {
      const origBuildFromTemplate = electron.Menu.buildFromTemplate.bind(electron.Menu);
      electron.Menu.buildFromTemplate = function patchedBuildFromTemplate(template) {
        try {
          return origBuildFromTemplate(translateMenuTemplate(template));
        } catch (err) {
          console.warn('[antigravity-i18n] Menu translate error:', err && err.message);
          return origBuildFromTemplate(template);
        }
      };
    }

    // Track local MCP App / sidecar UI subframes (e.g., Swarm Board webview) so they also localize & hot-reload.
    const trackedPluginFrames = new Set();

    function isLocalUiPluginFrame(wc, url) {
      if (typeof url !== 'string' || !url) return false;
      if (url.startsWith('agy-mcp-app://a-')) return true;
      try {
        if (wc && typeof wc.getType === 'function' && wc.getType() === 'webview') {
          if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url)) return true;
        }
      } catch (_) {}
      return false;
    }

    const SUBFRAME_BOOTSTRAP_SCRIPT = `
      (function () {
        if (window.__AGY_I18N_SUBFRAME_INSTALLED__) return;
        window.__AGY_I18N_SUBFRAME_INSTALLED__ = true;
        const ATTRS = ['placeholder', 'title', 'aria-label', 'data-tooltip'];
        const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEXTAREA', 'INPUT']);
        const textRec = new WeakMap();
        const attrRec = new WeakMap();
        let cfg = { enabled: true };
        let exact = new Map();
        let lower = new Map();
        let ignore = new Set();
        let pats = [];
        let applying = false;
        let obs = null;

        function tr(raw) {
          if (typeof raw !== 'string' || !raw) return null;
          const m = raw.match(/^(\\s*)([\\s\\S]*?)(\\s*)$/);
          if (!m) return null;
          const core = m[2];
          if (!core || ignore.has(core)) return null;
          let hit = exact.get(core);
          if (hit === undefined && core.length >= 2) {
            const lk = core.toLowerCase();
            if (lower.has(lk) && (core === core.toUpperCase() || /^[A-Z][a-z\\s/-]+$/.test(core))) {
              hit = lower.get(lk);
            }
          }
          if (hit !== undefined) return m[1] + hit + m[3];
          for (const p of pats) {
            if (p.re.test(core)) {
              const r = core.replace(p.re, p.replace);
              if (r !== core) return m[1] + r + m[3];
            }
          }
          return null;
        }

        function doText(n) {
          const p = n.parentElement;
          if (!p || SKIP.has(p.tagName) || p.closest('[data-i18n-ignore], code, pre, [contenteditable="true"]')) return;
          const cur = n.nodeValue;
          if (!cur || !cur.trim()) return;
          const rec = textRec.get(n);
          if (!cfg.enabled) {
            if (rec && cur === rec.t && rec.o !== cur) n.nodeValue = rec.o;
            return;
          }
          const src = rec && cur === rec.t ? rec.o : cur;
          const out = tr(src);
          if (out !== null && out !== cur) {
            textRec.set(n, { o: src, t: out });
            n.nodeValue = out;
          } else if (out === null && rec && cur === rec.t) {
            n.nodeValue = rec.o;
            textRec.delete(n);
          }
        }

        function doAttrs(el) {
          if (!el || el.nodeType !== 1) return;
          let mp = attrRec.get(el);
          for (const a of ATTRS) {
            if (!el.hasAttribute(a)) continue;
            const cur = el.getAttribute(a);
            if (!cur || !cur.trim()) continue;
            const rec = mp && mp.get(a);
            if (!cfg.enabled) {
              if (rec && cur === rec.t && rec.o !== cur) el.setAttribute(a, rec.o);
              continue;
            }
            const src = rec && cur === rec.t ? rec.o : cur;
            const out = tr(src);
            if (out !== null && out !== cur) {
              if (!mp) { mp = new Map(); attrRec.set(el, mp); }
              mp.set(a, { o: src, t: out });
              el.setAttribute(a, out);
            } else if (out === null && rec && cur === rec.t) {
              el.setAttribute(a, rec.o);
              mp.delete(a);
            }
          }
        }

        function scan(root) {
          if (!root) return;
          applying = true;
          try {
            if (root.nodeType === 3) { doText(root); return; }
            if (root.nodeType === 1) doAttrs(root);
            const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
            let cur = w.nextNode();
            while (cur) {
              if (cur.nodeType === 3) doText(cur);
              else if (cur.nodeType === 1) doAttrs(cur);
              cur = w.nextNode();
            }
          } catch (_) {} finally { applying = false; }
        }

        function ensureObserver() {
          if (obs || !document.documentElement || typeof MutationObserver !== 'function') return;
          obs = new MutationObserver((muts) => {
            if (applying) return;
            for (const m of muts) {
              if (m.type === 'characterData' || m.type === 'attributes') scan(m.target);
              else if (m.type === 'childList') {
                for (const n of m.addedNodes) {
                  if (n.nodeType === 1 || n.nodeType === 3) scan(n);
                }
              }
            }
          });
          obs.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
        }

        window.__agyI18nSubframeApply = function (bundle) {
          cfg = bundle.config || { enabled: true };
          exact = new Map();
          lower = new Map();
          const raw = bundle.exact || {};
          for (const k of Object.keys(raw)) {
            if (typeof raw[k] === 'string' && raw[k]) {
              exact.set(k, raw[k]);
              const lk = k.toLowerCase();
              if (!lower.has(lk)) lower.set(lk, raw[k]);
            }
          }
          ignore = new Set(Array.isArray(bundle.ignore) ? bundle.ignore : []);
          pats = [];
          for (const item of bundle.patterns || []) {
            try { pats.push({ re: new RegExp(item.regex, item.flags || ''), replace: item.replace }); } catch (_) {}
          }
          ensureObserver();
          scan(document.documentElement);
        };
      })();
    `;

    function applyBundleToPluginFrame(frame, payload) {
      if (!frame || (typeof frame.isDestroyed === 'function' && frame.isDestroyed())) {
        trackedPluginFrames.delete(frame);
        return;
      }
      try {
        const js =
          SUBFRAME_BOOTSTRAP_SCRIPT +
          '\nwindow.__agyI18nSubframeApply && window.__agyI18nSubframeApply(' +
          JSON.stringify(payload) +
          ');';
        Promise.resolve(frame.executeJavaScript(js)).catch(() => {
          trackedPluginFrames.delete(frame);
        });
      } catch (_) {
        trackedPluginFrames.delete(frame);
      }
    }

    if (electron.app && typeof electron.app.on === 'function') {
      electron.app.on('web-contents-created', (_event, wc) => {
        try {
          wc.on('did-frame-finish-load', (_e, _isMainFrame, frameProcessId, frameRoutingId) => {
            try {
              const frame =
                electron.webFrameMain &&
                typeof electron.webFrameMain.fromId === 'function'
                  ? electron.webFrameMain.fromId(frameProcessId, frameRoutingId)
                  : null;
              if (!frame || !isLocalUiPluginFrame(wc, frame.url)) return;
              trackedPluginFrames.add(frame);
              applyBundleToPluginFrame(frame, {
                config: state.config,
                exact: state.exact,
                patterns: state.patterns,
                ignore: state.ignore,
              });
            } catch (_) {}
          });
          wc.on('destroyed', () => {
            for (const f of Array.from(trackedPluginFrames)) {
              try {
                if (!f || (typeof f.isDestroyed === 'function' && f.isDestroyed())) {
                  trackedPluginFrames.delete(f);
                }
              } catch (_) {
                trackedPluginFrames.delete(f);
              }
            }
          });
        } catch (_) {}
      });
    }

    function broadcastBundle(reason) {
      try {
        const payload = {
          config: state.config,
          exact: state.exact,
          patterns: state.patterns,
          ignore: state.ignore,
          stats: state.stats,
          reason: reason || 'reload',
        };
        const list = electron.webContents ? electron.webContents.getAllWebContents() : [];
        for (const wc of list) {
          try {
            if (!wc.isDestroyed()) {
              wc.send('agy-i18n:bundle-updated', payload);
            }
          } catch (_) {}
        }
        for (const frame of Array.from(trackedPluginFrames)) {
          applyBundleToPluginFrame(frame, payload);
        }
      } catch (_) {}
    }

    function reloadAndBroadcast(reason) {
      state = loadState();
      compiledPatterns = compilePatterns(state.patterns);
      broadcastBundle(reason);
      return {
        config: state.config,
        exact: state.exact,
        patterns: state.patterns,
        ignore: state.ignore,
        stats: state.stats,
      };
    }

    // Debounced untranslated capture writer
    let pendingUntranslated = new Set();
    let flushTimer = null;

    function flushUntranslated() {
      flushTimer = null;
      if (pendingUntranslated.size === 0) return;
      const batch = Array.from(pendingUntranslated);
      pendingUntranslated.clear();

      const existing = readJsonSafe(UNTRANSLATED_PATH, {});
      let changed = false;
      for (const s of batch) {
        if (
          typeof s === 'string' &&
          s.length >= 2 &&
          s.length <= 360 &&
          !Object.prototype.hasOwnProperty.call(state.exact, s) &&
          !Object.prototype.hasOwnProperty.call(existing, s)
        ) {
          existing[s] = '';
          changed = true;
        }
      }
      if (changed) {
        // Keep keys sorted for clean diffs
        const sorted = {};
        for (const k of Object.keys(existing).sort((a, b) => a.localeCompare(b))) {
          sorted[k] = existing[k];
        }
        writeJsonSafe(UNTRANSLATED_PATH, sorted);
      }
    }

    // Register IPC handlers
    if (electron.ipcMain && typeof electron.ipcMain.handle === 'function') {
      electron.ipcMain.handle('agy-i18n:get-bundle', () => ({
        config: state.config,
        exact: state.exact,
        patterns: state.patterns,
        ignore: state.ignore,
        stats: state.stats,
      }));

      electron.ipcMain.handle('agy-i18n:reload', () => reloadAndBroadcast('manual-reload'));

      electron.ipcMain.handle('agy-i18n:toggle', () => {
        const nextCfg = Object.assign({}, state.config, { enabled: !state.config.enabled });
        writeJsonSafe(CONFIG_PATH, nextCfg);
        return reloadAndBroadcast('toggle');
      });

      electron.ipcMain.handle('agy-i18n:toggle-capture', () => {
        const nextCfg = Object.assign({}, state.config, {
          captureUntranslated: !state.config.captureUntranslated,
        });
        writeJsonSafe(CONFIG_PATH, nextCfg);
        return reloadAndBroadcast('toggle-capture');
      });

      electron.ipcMain.handle('agy-i18n:record-untranslated', (_event, strings) => {
        if (!state.config.captureUntranslated || !Array.isArray(strings)) return 0;
        let added = 0;
        for (const s of strings) {
          if (typeof s === 'string' && !pendingUntranslated.has(s)) {
            pendingUntranslated.add(s);
            added++;
          }
        }
        if (added > 0 && !flushTimer) {
          flushTimer = setTimeout(flushUntranslated, 800);
        }
        return added;
      });
    }

    // Watch external dictionary/config files for instant live hot-reload
    let watchTimer = null;
    try {
      ensureDataDir();
      fs.watch(DATA_DIR, (_eventType, filename) => {
        if (!filename) return;
        const lower = String(filename).toLowerCase();
        if (lower === 'untranslated.json' || lower.endsWith('.tmp')) return;
        if (lower !== 'dictionary.json' && lower !== 'custom.json' && lower !== 'config.json') return;
        if (watchTimer) clearTimeout(watchTimer);
        watchTimer = setTimeout(() => {
          watchTimer = null;
          reloadAndBroadcast('file-watch');
        }, 250);
      });
    } catch (_) {}
  } catch (err) {
    console.error('[antigravity-i18n] Main bootstrap error:', err);
  }
})();
/* __ANTIGRAVITY_I18N_MAIN_END__ */
