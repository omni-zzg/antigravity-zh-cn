# antigravity-i18n 配套插件

Antigravity 2.x 桌面端中文界面本地化工具包的配套管理插件。

安装方式（PowerShell）：

```powershell
Copy-Item -Recurse -Force .\plugin "$env:USERPROFILE\.gemini\config\plugins\antigravity-i18n"
```

安装后即可在 Antigravity 对话中直接让 Agent：
- 自动翻译 `untranslated.json` 中采集到的漏网英文 UI 词条并即时热生效
- 自定义任意界面文字或排除不需要翻译的词条
