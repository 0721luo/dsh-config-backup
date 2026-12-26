# 恢复步骤（DSH 0.3.0-rc.2）

> 适用于本仓库 2026-12-26 的快照。恢复会写入 `%USERPROFILE%\.dsh` 和若干本地插件路径；先在目标机器备份现有目录，或使用测试 Windows 账户。

## 0. 准备

- Windows 10/11。
- Node.js 满足 DSH 0.3.0-rc.2 的引擎要求：`^24.22.3 || >=26.13.1`；并安装 pnpm。
- 安装 DSH 0.3.0-rc.2：`npm install -g @deepseek-ai/dsh@0.3.0-rc.2`，随后 `dsh --version` 应输出 `0.3.0-rc.2`。
- 将本仓库克隆或下载到本机，例如 `D:\dsh-config-backup`。

## 1. 放回插件源码

`config/profile-package.json` 的 `link:` 依赖和 `config/profile-cordis.patch.yml` 的两处 QQ 插件路径都是绝对路径。使用下表中的目标路径时无需修改配置；若目标路径不同，要同步修改这两个文件。

| `plugins/` 内目录 | 恢复目标 |
|---|---|
| `dsh-ai-tips` | `D:\ds_work\dsh-ai-tips` |
| `dsh-config-autobackup` | `D:\ds_work\dsh-config-autobackup` |
| `dsh-gpt-review` | `D:\ds_work\dsh-gpt-review` |
| `dsh-memory` | `D:\ds_work\dsh-memory` |
| `dsh-post-task-tests` | `D:\ds_work\dsh-post-task-tests` |
| `dsh-quality-bar` | `D:\ds_work\dsh-quality-bar` |
| `dsh-quota-sidebar` | `D:\ds_work\dsh-quota-sidebar` |
| `qq-plugin-files` | `D:\ds_work\dsh-qq\plugin-files` |
| `qq-plugin-message` | `D:\ds_work\dsh-qq\plugin-message` |

```powershell
$repo = 'D:\dsh-config-backup'
$src = Join-Path $repo 'plugins'

robocopy "$src\dsh-ai-tips"          'D:\ds_work\dsh-ai-tips'          /E
robocopy "$src\dsh-config-autobackup" 'D:\ds_work\dsh-config-autobackup' /E
robocopy "$src\dsh-gpt-review"        'D:\ds_work\dsh-gpt-review'        /E
robocopy "$src\dsh-memory"            'D:\ds_work\dsh-memory'            /E
robocopy "$src\dsh-post-task-tests"   'D:\ds_work\dsh-post-task-tests'   /E
robocopy "$src\dsh-quality-bar"       'D:\ds_work\dsh-quality-bar'       /E
robocopy "$src\dsh-quota-sidebar"     'D:\ds_work\dsh-quota-sidebar'     /E
robocopy "$src\qq-plugin-files"       'D:\ds_work\dsh-qq\plugin-files'   /E
robocopy "$src\qq-plugin-message"     'D:\ds_work\dsh-qq\plugin-message' /E
```

`robocopy` 退出码 1 表示已复制文件，属于正常结果。

## 2. 放回基础配置

```powershell
$repo = 'D:\dsh-config-backup'
$dsh  = Join-Path $HOME '.dsh'
$prof = Join-Path $dsh 'profiles\web'
New-Item -ItemType Directory -Force -Path $prof | Out-Null

Copy-Item "$repo\config\profile-package.json"        "$prof\package.json"         -Force
Copy-Item "$repo\config\profile-cordis.patch.yml"    "$prof\cordis.patch.yml"     -Force
Copy-Item "$repo\config\profile-compatibility.json"  "$prof\compatibility.json"   -Force
Copy-Item "$repo\config\profile-cordis.yml"          "$prof\cordis.yml"           -Force
Copy-Item "$repo\config\profile-pnpm-lock.yaml"      "$prof\pnpm-lock.yaml"       -Force
Copy-Item "$repo\config\profile-pnpm-workspace.yaml" "$prof\pnpm-workspace.yaml"  -Force
Copy-Item "$repo\config\home-cordis.patch.yml"       "$dsh\cordis.patch.yml"      -Force
robocopy "$repo\skills" "$dsh\skills" /E
```

## 3. 填写被替换的敏感值

打开 `%USERPROFILE%\.dsh\profiles\web\cordis.patch.yml`：

- 若使用 QQ 群文件只读插件，把 `<请在此填写你的 OneBot token>` 换成自己的 NapCat OneBot token；
- 若还有其他 `<已脱敏>` 字段，换成对应值。

不要从其他机器复制 `.credentials.yaml`；模型账号在 DSH 设置中重新登录。

## 4. 安装 Profile 依赖

```powershell
Set-Location "$HOME\.dsh\profiles\web"
pnpm install
```

若没有 pnpm，先安装（例如 `npm install -g pnpm`）。`link:` 依赖要求第 1 步的插件目录已经存在。

## 5. 启动与核对

```powershell
dsh web
```

- 在“设置 → 插件”中核对已加载：`@local/dsh-ai-tips`、`@local/dsh-config-autobackup`、`@local/dsh-gpt-review`、`@local/dsh-memory`、`@local/dsh-post-task-tests`、`@local/dsh-quality-bar`、`dsh-quota-sidebar`，以及配置中挂载的 QQ 只读插件。
- 发一条测试消息；若启用 QQ 群文件工具，确认 token 已填写且任务授权有效。
- 模型账号与 API 凭据需在恢复后的环境中重新配置。

## 6. 已知限制

- 不含会话历史、日志、存储、长期记忆和凭据，无法恢复这些数据。
- 插件仅备份运行时源码，不含测试、开发文档、任务日志和备份目录。
- 本文是静态恢复清单，未在全新机器上实际启动验证；恢复后需按第 5 步做本机冒烟测试。
- `docs/`、`prompts/`、`task-logs/`、`scripts/`、`PUBLISH.md` 属于历史资料，不适用于当前版本。
