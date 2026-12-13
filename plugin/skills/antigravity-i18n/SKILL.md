---
name: antigravity-i18n
description: 管理 Antigravity 2.x（Electron 桌面端）界面中文化补丁与外部词典：检查补丁状态、自动翻译并合并 untranslated.json 缺词采集结果、自定义或排除特定界面翻译词条，以及指导版本升级后的重打补丁或一键还原。
---

# Antigravity 桌面端界面中文化管理 (`antigravity-i18n`)

本技能用于管理 Antigravity 2.x Electron 桌面端的中文界面本地化工具包与外部词典。

## 外部词典与运行时配置目录

默认位于 `%USERPROFILE%\.gemini\antigravity-i18n\`：

- `config.json`：运行开关（`enabled`、`captureUntranslated`、`translateMenus`、`showToasts`）
- `dictionary.json`：随工具分发的内置基础词典（`exact` + `patterns` + `menuRoles`）
- `custom.json`：用户的个人覆盖/补充词典（优先级高于 `dictionary.json`，升级保留；支持 `exact`、`patterns`、`ignore`）
- `untranslated.json`：开启缺词采集模式（`Ctrl+Alt+Shift+C`）后自动记录的未翻译英文 UI 词条

## 常用工作流

### 1. 自动翻译并合并 `untranslated.json`
当用户开启缺词采集模式浏览界面，并要求补齐翻译时：
1. 读取 `%USERPROFILE%\.gemini\antigravity-i18n\untranslated.json`。
2. 逐条审查其中的 key：
   - **保留并翻译**真正的 UI 预设英文（按钮、菜单、设置项、占位符、弹窗标题、说明文案等），译文需简洁自然、符合中文软件界面习惯。
   - **跳过**意外采入的个人项目名、文件名、模型 ID、代码片段、版本号或专有名词。
3. 将整理好的 `{"English": "中文"}` 映射合并进 `%USERPROFILE%\.gemini\antigravity-i18n\custom.json` 的 `exact` 对象中，并从 `untranslated.json` 中移除已翻译的 key（或使用仓库中的 `python antigravity_i18n.py merge <json文件>`）。
4. 保存后，运行中的 Antigravity 会通过文件监听**自动热重载词典并即时生效**，无需重启（也可按 `Ctrl + Alt + R` 手动刷新）。

### 2. 自定义或排除某条界面文字
- 修改特定翻译：编辑 `%USERPROFILE%\.gemini\antigravity-i18n\custom.json` 中的 `exact`（精确匹配）或 `patterns`（正则模板）。
- 不希望翻译某个英文词条：将该英文原文添加到 `custom.json` 的 `ignore` 数组中。
- 保存后即时热生效。

### 3. 安装补丁 / 升级后重打补丁 / 还原原版
- **重要安全约束**：不要在 Antigravity 正在运行时强行覆盖被占用的 `app.asar`。
- 引导用户在**完全关闭 Antigravity（含系统托盘）**后，在仓库目录运行：
  - 安装 / 升级后重打补丁：`.\install.ps1`
  - 一键还原原版英文：`.\uninstall.ps1`
