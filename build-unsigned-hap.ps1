<#
.SYNOPSIS
  一键编译打包未签名的 Orca HarmonyOS NEXT (.hap) 安装包。
  支持自动识别已安装的 DevEco Studio、已解压的 Command Line Tools，或自动解压下载目录中的 commandline-tools-windows-x64-*.zip。

.EXAMPLE
  .\build-unsigned-hap.ps1
  .\build-unsigned-hap.ps1 -ToolsPath "D:\huawei\command-line-tools"
  .\build-unsigned-hap.ps1 -ToolsZip "$env:USERPROFILE\Downloads\commandline-tools-windows-x64-5.0.5.310.zip"
#>
param(
  [string]$ToolsPath = '',
  [string]$ToolsZip = '',
  [ValidateSet('debug', 'release')]
  [string]$BuildMode = 'debug'
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$HarmonyDir = Join-Path $ProjectRoot 'harmony-app'
$OutDir = Join-Path $ProjectRoot 'dist'

function Find-ToolsRoot {
  if ($ToolsPath -and (Test-Path (Join-Path $ToolsPath 'bin\hvigorw.bat'))) {
    return (Resolve-Path $ToolsPath).Path
  }
  if ($ToolsPath -and (Test-Path (Join-Path $ToolsPath 'command-line-tools\bin\hvigorw.bat'))) {
    return (Resolve-Path (Join-Path $ToolsPath 'command-line-tools')).Path
  }

  $candidates = @(
    (Join-Path $ProjectRoot 'tools\command-line-tools'),
    'C:\Program Files\Huawei\DevEco Studio\tools',
    'D:\Program Files\Huawei\DevEco Studio\tools',
    "$env:LOCALAPPDATA\Huawei\command-line-tools",
    'C:\Huawei\command-line-tools',
    'D:\Huawei\command-line-tools'
  )
  foreach ($dir in $candidates) {
    if (Test-Path (Join-Path $dir 'bin\hvigorw.bat')) {
      return (Resolve-Path $dir).Path
    }
    if (Test-Path (Join-Path $dir 'hvigor\bin\hvigorw.bat')) {
      return (Resolve-Path $dir).Path
    }
  }

  # 检查 Downloads 中是否已下载官方 commandline-tools zip
  $zipCandidate = $ToolsZip
  if (-not $zipCandidate) {
    $foundZip = Get-ChildItem "$env:USERPROFILE\Downloads" -Filter 'commandline-tools-windows-*.zip' -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if ($foundZip) {
      $zipCandidate = $foundZip.FullName
    }
  }

  if ($zipCandidate -and (Test-Path $zipCandidate)) {
    $extractRoot = Join-Path $ProjectRoot 'tools'
    Write-Host "[1/4] 检测到工具包 $zipCandidate，正在解压至 $extractRoot ..." -ForegroundColor Cyan
    New-Item -ItemType Directory -Force -Path $extractRoot | Out-Null
    tar.exe -xf $zipCandidate -C $extractRoot
    $extracted = Join-Path $extractRoot 'command-line-tools'
    if (Test-Path (Join-Path $extracted 'bin\hvigorw.bat')) {
      return $extracted
    }
    $nested = Get-ChildItem $extractRoot -Recurse -Filter 'hvigorw.bat' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($nested) {
      return Split-Path -Parent (Split-Path -Parent $nested.FullName)
    }
  }

  return $null
}

$toolsRoot = Find-ToolsRoot
if (-not $toolsRoot) {
  Write-Error @"
未检测到 HarmonyOS Command Line Tools 或 DevEco Studio。
请先登录华为开发者联盟下载中心（https://developer.huawei.com/consumer/cn/download/）下载：
  Command Line Tools for HarmonyOS (Windows x64) -> commandline-tools-windows-x64-*.zip
将压缩包放入 $env:USERPROFILE\Downloads 后重新运行本脚本，或使用参数：
  .\build-unsigned-hap.ps1 -ToolsZip "<压缩包路径>"
"@
  exit 1
}

Write-Host "[1/4] 使用 HarmonyOS 工具链: $toolsRoot" -ForegroundColor Green

$binDir = Join-Path $toolsRoot 'bin'
$sdkDir = Join-Path $toolsRoot 'sdk'
if (-not (Test-Path $sdkDir)) {
  $altSdk = Join-Path (Split-Path -Parent $toolsRoot) 'sdk'
  if (Test-Path $altSdk) { $sdkDir = $altSdk }
}

$env:DEVECO_SDK_HOME = $sdkDir
$env:PATH = "$binDir;$env:PATH"

$ohpmCmd = Join-Path $binDir 'ohpm.bat'
$hvigorCmd = Join-Path $binDir 'hvigorw.bat'
if (-not (Test-Path $hvigorCmd)) {
  $hvigorCmd = Join-Path $toolsRoot 'hvigor\bin\hvigorw.bat'
}

Push-Location $HarmonyDir
try {
  if (Test-Path $ohpmCmd) {
    Write-Host "[2/4] 安装 OHPM 依赖..." -ForegroundColor Cyan
    & $ohpmCmd install --all
    if ($LASTEXITCODE -ne 0) { throw "ohpm install 失败 (exit $LASTEXITCODE)" }
  }

  Write-Host "[3/4] 正在编译打包未签名 HAP (buildMode=$BuildMode)..." -ForegroundColor Cyan
  & $hvigorCmd clean --no-daemon
  & $hvigorCmd assembleHap --mode module -p module=entry@default -p product=default -p buildMode=$BuildMode --no-daemon
  if ($LASTEXITCODE -ne 0) { throw "hvigorw assembleHap 失败 (exit $LASTEXITCODE)" }
} finally {
  Pop-Location
}

$hapSource = Get-ChildItem (Join-Path $HarmonyDir 'entry\build\default\outputs\default') -Filter '*unsigned.hap' -ErrorAction SilentlyContinue |
  Select-Object -First 1

if (-not $hapSource) {
  Write-Error "编译完成但未找到 *unsigned.hap 输出，请检查 harmony-app/entry/build/default/outputs/default/"
  exit 1
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$targetHap = Join-Path $OutDir "orca-harmony-$BuildMode-unsigned.hap"
Copy-Item -Force $hapSource.FullName $targetHap

Write-Host "[4/4] 打包成功！" -ForegroundColor Green
Write-Host "未签名 HAP 输出路径: $targetHap" -ForegroundColor Yellow
Write-Host "文件大小: $([math]::Round((Get-Item $targetHap).Length / 1MB, 2)) MB"
