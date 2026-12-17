# Antigravity 2.x 桌面端全界面中文化工具 (`antigravity-zh-cn`)

专为 **Google Antigravity 2.x（Electron 独立桌面端，已实测适配 v2.40.0 / v2.41.1+）** 打造的**非破坏性、可逆、支持热重载**的中文界面本地化工具与词典项目。

> **说明**：本项目适用于独立桌面版 **Antigravity 2.x（Electron 客户端）**，而非基于 VS Code 的 Antigravity IDE。由于官方 2.x 桌面端尚未内置多语言切换，且官方 Plugin 系统暂未开放修改宿主 UI 的接口，本项目通过轻量、可逆的外部词典机制实现界面全量中文化。

---

## 核心特性

- **零依赖纯 Python 补丁器**：无需安装 Node.js、npm 或 `@electron/asar`，仅需系统自带的 Python 3 即可完成 ASAR 精准修补，完整保留所有 `unpacked` 原生模块与 SHA-256 块校验哈希。
- **自动备份、一键无损还原**：首次安装自动备份原版 `app.asar` 为 `app.asar.i18n.bak`，随时可一键恢复为字节级完全一致的原版英文客户端。
- **内置 1,620+ 条高覆盖中文词典**：覆盖常规设置、界面布局、权限与沙盒全套说明、85+ 项快捷键动作与分组、全部确认/删除弹窗与空状态提示、Swarm 智能体集群面板（MCP App 子帧）、外观、通知、语音与听写、浏览器与 Cookie 管理、桌面操控（Computer Use）、模型与配额、账户、自定义配置（Skills / Rules / Plugins / Hooks / MCP）、远程控制、WSL 及 Windows 原生菜单与托盘。
- **外部词典实时热重载**：词典保存在 `%USERPROFILE%\.gemini\antigravity-i18n\`，修改或补充翻译保存后**无需重启 Antigravity 即时生效**。
- **防误翻保护机制**：基于 React 安全的原地 `TextNode` 与属性（`placeholder` / `title` / `aria-label` / `data-tooltip`）替换，严格跳过代码块、终端输出、输入框正文及 AI 对话正文，绝不破坏代码或对话内容。
- **缺词自动采集闭环**：内置采集模式快捷键，遇到新版本或冷门页面残留英文时一键开启采集，自动导出到 `untranslated.json`，配合附带的 Antigravity 插件可让 AI 一键补全翻译并热生效。
- **支持中英文秒切**：在 Antigravity 窗口内按 `Ctrl + Alt + L` 即可随时无损切换中文/英文。

---

## 目录结构

```text
antigravity-zh-cn/
├── antigravity_i18n.py          # 核心 CLI 工具（安装 / 还原 / 状态 / 同步词典 / 合并翻译）
├── install.ps1                  # Windows PowerShell 一键安装脚本
├── uninstall.ps1                # Windows PowerShell 一键还原脚本
├── repatch_and_restart.bat      # 双击一键关闭、重打补丁并重启 Antigravity（升级后最省事）
├── hooks/
│   ├── i18n_main.js             # Electron 主进程钩子（外部词典热监听 + 原生菜单汉化 + IPC）
│   └── i18n_preload.js          # Electron Preload 钩子（兼容 sandbox: true，安全 DOM 替换 + 快捷键）
├── dict/
│   └── dictionary.zh-CN.json    # 内置简体中文基础词典（精确词条 + 动态正则模板 + 原生菜单角色）
└── plugin/                      # （可选）配套 Antigravity 管理插件，用于对话中自动管理词典
    ├── plugin.json
    ├── README.md
    └── skills/antigravity-i18n/SKILL.md
```

---

## 环境要求

- **操作系统**：Windows 10 / 11
- **客户端**：Antigravity 2.x 独立桌面端（默认安装路径 `%LOCALAPPDATA%\Programs\Antigravity`，也支持自定义路径）
- **运行环境**：Python 3.8+（无第三方依赖）

---

## 快速开始

### 1. 获取代码

```powershell
git clone git@github.com:omni-zzg/antigravity-zh-cn.git
cd antigravity-zh-cn
```

### 2. 安装中文界面补丁

> **注意**：安装前请先**完全退出 Antigravity**（检查右下角系统托盘，确保没有后台驻留进程占用 `app.asar`）。

```powershell
.\install.ps1
```

如果希望脚本自动结束正在运行的 `Antigravity.exe` 后再安装，可附加 `-Kill` 参数：

```powershell
.\install.ps1 -Kill
```

如果 Antigravity 安装在非默认路径，可通过 `-AppDir` 指定：

```powershell
.\install.ps1 -AppDir "D:\Apps\Antigravity"
```

安装完成后，重新打开 Antigravity 即可看到中文界面。

### 3. （可选）安装配套 Antigravity 管理插件

安装此插件后，你可以直接在 Antigravity 对话框里让 AI 帮你自动翻译采集到的漏网词条或定制文案：

```powershell
Copy-Item -Recurse -Force .\plugin "$env:USERPROFILE\.gemini\config\plugins\antigravity-i18n"
```

---

## 实时快捷键（在 Antigravity 窗口内使用）

| 快捷键 | 功能说明 |
| :--- | :--- |
| `Ctrl + Alt + L` | 实时切换 **中文 / 英文** 界面（无损还原原文，无需重启） |
| `Ctrl + Alt + R` | 手动立即热重载外部词典（无需重启） |
| `Ctrl + Alt + Shift + C` | 开启 / 关闭 **缺词自动采集模式** |

---

## 词典管理与自定义文案

安装后，运行时配置和词典均存放在：

```text
%USERPROFILE%\.gemini\antigravity-i18n\
├── config.json         # 功能开关（enabled / translateMenus / captureUntranslated / showToasts）
├── dictionary.json     # 内置基础词典（运行 install 或 sync-dict 时更新）
├── custom.json         # 个人自定义覆盖词典（最高优先级，升级永不覆盖）
└── untranslated.json   # 开启缺词采集模式后自动记录的未翻译英文词条
```

### 自定义某条翻译或屏蔽翻译

直接编辑 `%USERPROFILE%\.gemini\antigravity-i18n\custom.json`，**保存后立即在运行中的 Antigravity 生效**：

```json
{
  "exact": {
    "Knowledge Work": "轻量化工作模式",
    "Software Engineering": "软件工程模式"
  },
  "patterns": [
    {
      "regex": "^Step (\\d+) of (\\d+)$",
      "flags": "i",
      "replace": "进度 $1 / $2"
    }
  ],
  "ignore": [
    "Turbo"
  ]
}
```

- `exact`：精确匹配替换，优先级高于 `dictionary.json`。
- `patterns`：正则表达式模板匹配，支持 `$1`、`$2` 捕获组。
- `ignore`：屏蔽列表，写在这里的英文原文将保持不翻译。

### 补齐冷门页面或新版本漏网英文（缺词采集闭环）

1. 在 Antigravity 窗口中按 `Ctrl + Alt + Shift + C` 开启采集模式（右下角会出现提示）。
2. 点开你想补充汉化的设置子页、弹窗或菜单，未命中的英文 UI 文案会自动写入 `%USERPROFILE%\.gemini\antigravity-i18n\untranslated.json`。
3. 再按一次 `Ctrl + Alt + Shift + C` 关闭采集模式。
4. 将 `untranslated.json` 中需要翻译的词条填好中文（或直接让安装了配套插件的 Antigravity 帮你翻译），然后执行合并命令：

```powershell
python antigravity_i18n.py merge "$env:USERPROFILE\.gemini\antigravity-i18n\untranslated.json"
```

合并后会自动写入 `custom.json`、清理已翻译项，并触发 Antigravity **即时热重载**。

---

## 常用 CLI 命令

```powershell
# 查看当前安装状态、客户端版本与词典条目统计
python antigravity_i18n.py status

# 拉取仓库最新词典并热同步到运行中的 Antigravity（无需重启，不修改 app.asar）
python antigravity_i18n.py sync-dict

# 将翻译好的 JSON 合并到个人 custom.json 并即时热生效
python antigravity_i18n.py merge path\to\translated.json

# 安装或刷新补丁（需先关闭 Antigravity，或加 --kill）
python antigravity_i18n.py install

# 从备份恢复原版 app.asar（需先关闭 Antigravity，或加 --kill）
python antigravity_i18n.py restore
```

---

## 客户端升级与一键还原

### Antigravity 官方更新新版本后

官方自动更新会覆盖新的 `app.asar`，此时界面会暂时恢复为英文。你的个人词典 `custom.json` 保存在用户目录下**不会丢失**，只需：

- **最省事**：直接双击仓库中的 `repatch_and_restart.bat`（自动关闭客户端 → 备份新版 `app.asar` → 重打补丁 → 自动重启）。
- **或手动执行**：完全退出 Antigravity，在本仓库目录重新执行 `.\install.ps1`，再重新启动即可。

### 彻底还原为原版英文界面

1. 完全退出 Antigravity。
2. 运行还原脚本：

```powershell
.\uninstall.ps1
```

---

## 常见问题（FAQ）

**Q：运行 `.\install.ps1` 提示 `Antigravity.exe 正在运行`？**
A：Windows 下运行中的程序会锁定 `app.asar`。请右键点击任务栏右下角系统托盘中的 Antigravity 图标选择退出，再重新运行 `.\install.ps1`（或直接运行 `.\install.ps1 -Kill` 自动关闭后安装）。

**Q：修改了 `custom.json` 或同步词典后界面没立刻变化？**
A：主进程会自动监听文件变更并推送热重载；若个别页面尚未刷新，在 Antigravity 窗口内按 `Ctrl + Alt + R` 手动触发一次全页重扫即可。

**Q：会误翻我的聊天记录、代码片段或终端输出吗？**
A：不会。脚本采用精确整句匹配（而非模糊子串替换），且显式跳过了 `<pre>`、`<code>`、`<textarea>`、`<input>`、`[contenteditable]`、终端组件、代码编辑器以及 Markdown 对话正文区域。

---

## 免责声明

本项目为社区自制本地化辅助工具，仅用于改善个人本地客户端的中文阅读体验，不涉及任何账号、网络请求或服务端逻辑修改。请在使用前确认已保留自动生成的 `app.asar.i18n.bak` 备份，如遇官方大版本变更导致界面异常，随时可运行 `.\uninstall.ps1` 一键恢复原版。
