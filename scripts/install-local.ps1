# Builds Robs AI Cockpit (release) and updates the installed app of the current user:
#   %LOCALAPPDATA%\Robs AI Cockpit\RobsAICockpit.exe   (NSIS per-user location, preferred)
#   %LOCALAPPDATA%\Programs\Robs AI Cockpit\RobsAICockpit.exe   (older script location)
# A Pro build (pro\src exists) needs the license server address: -LicenseUrl or $env:ROBS_LICENSE_URL.
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\install-local.ps1 [-LicenseUrl <url>] [-NoBuild] [-Desktop]
param([string]$LicenseUrl, [switch]$NoBuild, [switch]$Desktop)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$pro = Test-Path (Join-Path $root "pro\src")

# Installation: the real one if present, else the old location, else create the real one.
$perUser = Join-Path $env:LOCALAPPDATA "Robs AI Cockpit"
$legacy = Join-Path $env:LOCALAPPDATA "Programs\Robs AI Cockpit"
if (Test-Path (Join-Path $perUser "RobsAICockpit.exe")) { $installDir = $perUser }
elseif (Test-Path (Join-Path $legacy "RobsAICockpit.exe")) { $installDir = $legacy }
else { $installDir = $perUser }
$exe = Join-Path $installDir "RobsAICockpit.exe"

$built = "not built (-NoBuild)"
if (-not $NoBuild) {
  if ($LicenseUrl) { $env:ROBS_LICENSE_URL = $LicenseUrl }
  if ($pro -and -not $env:ROBS_LICENSE_URL) {
    throw "A Pro build needs the license server address: pass -LicenseUrl <url> or set ROBS_LICENSE_URL. Nothing was built or changed."
  }
  $features = if ($pro) { "--features pro" } else { "" }
  Push-Location $root
  try {
    cmd /c "pnpm tauri build --no-bundle $features 2>&1"
    if ($LASTEXITCODE -ne 0) { throw "Build failed" }
  } finally { Pop-Location }
  $built = if ($pro) { "release build with Pro features" } else { "release build without Pro features" }
}
# Release build: the custom target dir from docs/DEVELOPMENT.md, else the default src-tauri\target.
$target = @(
  (Join-Path $env:USERPROFILE ".cache\ai-cockpit-target\release\RobsAICockpit.exe"),
  (Join-Path $root "src-tauri\target\release\RobsAICockpit.exe")
) | Where-Object { Test-Path $_ } | Sort-Object { (Get-Item $_).LastWriteTime } -Descending | Select-Object -First 1
if (-not $target) { throw "Release build not found (src-tauri\target\release or ~\.cache\ai-cockpit-target\release)" }

# Safety copy of the database before anything is replaced.
$db = Join-Path $env:USERPROFILE ".ai-cockpit\cockpit.db"
$backup = $null
if (Test-Path $db) {
  $bdir = Join-Path $env:USERPROFILE ".ai-cockpit\backups"
  New-Item -ItemType Directory -Force $bdir | Out-Null
  $backup = Join-Path $bdir ("cockpit-before-install-{0:yyyyMMdd-HHmmss}.db" -f (Get-Date))
  Copy-Item -LiteralPath $db -Destination $backup -Force
}

New-Item -ItemType Directory -Force $installDir | Out-Null
# A running exe cannot be overwritten, but it can be renamed: move it aside, so open windows keep
# working and the next start uses the new build. Older timestamped set-aside copies are removed when
# free; other files (e.g. version backups) stay.
Get-ChildItem $installDir -Filter "RobsAICockpit.previous-2*.exe" -ErrorAction SilentlyContinue | ForEach-Object { try { Remove-Item $_.FullName -Force } catch {} }
$restart = $false
$running = Get-Process -Name "RobsAICockpit" -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
if ($running -and (Test-Path $exe)) {
  $aside = Join-Path $installDir ("RobsAICockpit.previous-{0:yyyyMMdd-HHmmss}.exe" -f (Get-Date))
  Rename-Item -LiteralPath $exe -NewName (Split-Path $aside -Leaf)
  $restart = $true
}
Copy-Item $target $exe -Force
Copy-Item (Join-Path $root "src-tauri\icons\icon.ico") (Join-Path $installDir "RobsAICockpit.ico") -Force

# Shortcuts: update existing ones; the Start menu one is created when missing.
$shell = New-Object -ComObject WScript.Shell
$startMenu = Join-Path ([Environment]::GetFolderPath("Programs")) "Robs AI Cockpit.lnk"
$places = @($startMenu)
$desktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "Robs AI Cockpit.lnk"
if ($Desktop -or (Test-Path $desktopLnk)) { $places += $desktopLnk }
foreach ($lnk in $places) {
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = $exe
  $s.WorkingDirectory = $installDir
  $s.IconLocation = "$exe,0"
  $s.Description = "Robs AI Cockpit - Claude Code & Codex sessions side by side"
  $s.Save()
}

""
"Summary"
"  Built:      $built"
"  Installed:  $exe"
if ($backup) { "  DB backup:  $backup" } else { "  DB backup:  none (no cockpit.db found)" }
"  Shortcuts:  " + ($places -join "; ")
if ($restart) { "  Restart needed: yes - the running instance was kept; restart Robs AI Cockpit to use the new version." }
else { "  Restart needed: no (the app was not running)" }
