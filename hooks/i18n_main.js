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
