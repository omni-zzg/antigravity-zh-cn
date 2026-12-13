param(
  [switch]$Kill,
  [string]$AppDir = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PyScript = Join-Path $ScriptDir "antigravity_i18n.py"

$pyArgs = @($PyScript)
if ($AppDir) { $pyArgs += @("--app-dir", $AppDir) }
$pyArgs += "restore"
if ($Kill) { $pyArgs += "--kill" }

python @pyArgs
exit $LASTEXITCODE
