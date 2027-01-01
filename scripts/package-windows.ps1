# Builds Dispatch's Windows installer: the Tauri window in web/ and
# dispatch-core beside it, installed for one person without administrator rights.
#
#   powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1
#
# Needs Rust, Node with pnpm, and the Microsoft C++ Build Tools. It is not
# signed: SmartScreen asks before it runs on another computer.
#
# Environment:
#   DISPATCH_CORE_REPO      the dispatch-core checkout (default ..\dispatch-core)
#   DISPATCH_CORE_PREBUILT  a dispatch-core.exe to use instead of building one
#
# Output: dist\Dispatch_<version>_x64-setup.exe
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$tauri = Join-Path $root 'web\src-tauri'
function Invoke-Checked([string]$What, [scriptblock]$Do) {
    Write-Host "==> $What"
    & $Do
    if ($LASTEXITCODE -ne 0) { throw "package-windows: $What failed ($LASTEXITCODE)" }
}

$core = $env:DISPATCH_CORE_PREBUILT
if (-not $core) {
    $repo = $env:DISPATCH_CORE_REPO
    if (-not $repo) { $repo = Join-Path (Split-Path -Parent $root) 'dispatch-core' }
    Push-Location $repo
    try { Invoke-Checked 'building dispatch-core' { cargo build --release --locked -p dispatch-core } } finally { Pop-Location }
    $core = Join-Path $repo 'target\release\dispatch-core.exe'
}
$binaries = Join-Path $tauri 'binaries'
New-Item -ItemType Directory -Force $binaries | Out-Null
Copy-Item -LiteralPath $core -Destination (Join-Path $binaries 'dispatch-core-x86_64-pc-windows-msvc.exe') -Force

Push-Location (Join-Path $root 'web')
try {
    Invoke-Checked 'installing web packages' { pnpm install --frozen-lockfile }
    Invoke-Checked 'building the app and its installer' { pnpm tauri build --bundles nsis }
} finally { Pop-Location }
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$setup = Get-ChildItem (Join-Path $tauri 'target\release\bundle\nsis\*-setup.exe') | Sort-Object LastWriteTime | Select-Object -Last 1
Copy-Item -LiteralPath $setup.FullName -Destination $dist -Force
Write-Host "==> done: $(Join-Path $dist $setup.Name)"
