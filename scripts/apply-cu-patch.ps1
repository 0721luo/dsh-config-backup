# 重新应用 Computer Use token 优化补丁（重装/升级插件后使用）
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File D:\ds_work\dsh-config-kit\apply-cu-patch.ps1
#
# 行为：
#   - 补丁方向：原始文件 -> 优化文件（相对路径、LF 原样）。
#   - 当前文件是原始版：正向应用，并先备份为 *.bak-before-apply-<时间>。
#   - 当前文件已是优化版：检测为已应用，跳过。
#   - 版本不匹配（插件升级过）：不做修改，提示手工比对。
#   - 应用后需要重载 MCP 才生效（禁用/启用 include:mcp-dsh-computer-use-win，或重启 DSH）。
param(
  [string]$PackageDir = "$HOME\.dsh\profiles\web\node_modules\dsh-computer-use-win"
)

$ErrorActionPreference = 'Stop'
$kit = 'D:\ds_work\dsh-config-kit\patches'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'

$jobs = @(
  @{ Name = 'server.mjs';        Dir = Join-Path $PackageDir 'mcp';     Patch = 'cu-server-relative.patch' },
  @{ Name = 'windows-uia.ps1';   Dir = Join-Path $PackageDir 'scripts'; Patch = 'cu-uia-relative.patch' }
)

if (-not (Test-Path $PackageDir)) { throw "插件目录不存在：$PackageDir（先安装 dsh-computer-use-win）" }

foreach ($job in $jobs) {
  $patch = Join-Path $kit $job.Patch
  if (-not (Test-Path $patch)) { throw "补丁不存在：$patch" }
  Push-Location $job.Dir
  try {
    git apply --check -p0 $patch 2>$null
    if ($LASTEXITCODE -eq 0) {
      Copy-Item $job.Name "$($job.Name).bak-before-apply-$stamp" -Force
      git apply -p0 $patch
      if ($LASTEXITCODE -ne 0) { throw "应用失败：$($job.Name)" }
      Write-Host "已应用：$($job.Name)（原文件备份为 *.bak-before-apply-$stamp）"
      continue
    }
    git apply --check -R -p0 $patch 2>$null
    if ($LASTEXITCODE -eq 0) {
      Write-Host "已是最新（跳过）：$($job.Name)"
      continue
    }
    Write-Host "版本不匹配，未修改：$($job.Name)。请手工比对 $patch 与当前文件。"
  } finally {
    Pop-Location
  }
}

Write-Host ''
Write-Host '完成。重载 MCP 后生效：'
Write-Host '  1) DSH 设置 → 插件 → 停用再启用“Computer Use”；或'
Write-Host '  2) 完全退出 DSH（含托盘）后重新打开。'
