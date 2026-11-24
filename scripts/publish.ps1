# 一键把本地备份仓库推送到 GitHub（交互式，不把 PAT 写进配置）
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File D:\ds_work\dsh-config-kit\publish.ps1
#   （也可先传 -User 与 -Repo，避免重复输入）
#
# 说明：
#   - 需要先在 GitHub 网页新建私有仓库（什么都不要勾），并准备一个有 Contents 读写权限的 PAT。
#   - PAT 输入不回显；只通过一个临时 GIT_ASKPASS 脚本传给 git，推送后立即删除。
#   - remote URL 只保存用户名，不保存 token。
param(
  [string]$User,
  [string]$Repo
)

$ErrorActionPreference = 'Stop'
$dir = 'D:\ds_work\dsh-config-backup\repo'
if (-not (Test-Path (Join-Path $dir '.git'))) { throw "本地仓库不存在：$dir" }

if (-not $User) { $User = (Read-Host 'GitHub 用户名').Trim() }
if (-not $Repo) { $Repo = (Read-Host '仓库（owner/repo，例如 luoyi/dsh-config-backup）').Trim() }
if (-not $User -or -not $Repo) { throw '用户名或仓库为空' }

Write-Host '在 GitHub → Settings → Developer settings → Fine-grained tokens 生成 PAT（只勾该仓库 Contents: Read and write）。'
$secure = Read-Host '粘贴 PAT（输入不回显）' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if ([string]::IsNullOrWhiteSpace($token)) { throw 'PAT 为空' }

$askpass = Join-Path $env:TEMP ("git-askpass-" + [guid]::NewGuid().ToString('N') + '.cmd')
Set-Content -Path $askpass -Value "@echo off`r`necho $token" -Encoding ascii
try {
  git -C $dir remote remove origin 2>$null
  git -C $dir remote add origin ("https://{0}@github.com/{1}.git" -f $User, $Repo)
  $env:GIT_ASKPASS = $askpass
  $env:GIT_TERMINAL_PROMPT = '0'
  Write-Host "推送 $Repo ..."
  git -C $dir push -u origin main
  if ($LASTEXITCODE -ne 0) { throw "git push 失败（退出码 $LASTEXITCODE）。检查仓库名、PAT 权限与网络。" }
  Write-Host '推送成功。远程分支：'
  git -C $dir ls-remote --heads origin
  Write-Host ("仓库地址：https://github.com/{0}/{1}" -f $User, $Repo)
} finally {
  Remove-Item $askpass -Force -ErrorAction SilentlyContinue
  Remove-Item Env:GIT_ASKPASS -ErrorAction SilentlyContinue
  Write-Host '临时凭据文件已删除。'
}
