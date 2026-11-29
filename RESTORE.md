# 恢复步骤（换机 / 重装系统）

> 目标：把本仓库恢复成一台可用的 DSH Web 环境。预计 20–40 分钟，取决于依赖下载速度。

## 0. 准备

- Windows 10/11，Node.js **26.13.1+**（24.x 系需 24.22.3+）。当前基线：DSH 0.2.2-rc.5 + Node 26.12.1；升到 0.2.3 前必须先升 Node。
- 安装 DSH（版本以 `VERSION.json` 为准）：
  ```powershell
  $v = (Get-Content .\VERSION.json -Raw | ConvertFrom-Json).dshVersion
  npm install -g "@deepseek-ai/dsh@$v"
  ```
  版本以 `VERSION.json` 的 `dshVersion` 为准；升级前先读 `docs/UPGRADE-CHECKLIST-0.2.3.md`。

## 1. 放回插件源码（`link:` 依赖需要绝对路径）

`config/profile-package.json` 里的本地插件是 `link:` 绝对路径，恢复时二选一：

**A. 保持原路径（最简单）**：把 `plugins/` 下各目录复制到：

| 仓库内 | 恢复到 |
|---|---|
| `plugins/dsh-ai-tips` | `D:\ds_work\dsh-ai-tips` |
| `plugins/dsh-quality-bar` | `D:\ds_work\dsh-quality-bar` |
| `plugins/dsh-config-autobackup` | `D:\ds_work\dsh-config-autobackup` |
| `plugins/dsh-model-sidebar` | `D:\ds_work\dsh-model-sidebar` |
| `plugins/dsh-archive-toggle` | `D:\ds_work\dsh-archive-toggle` |
| `plugins/ashare-mode` | `D:\ds_work\ashare-mode` |
| `plugins/mcu-mode` | `D:\ds_byside\mcu-mode` |
| `plugins/qq-plugin-message` | `D:\ds_work\dsh-qq\plugin-message` |
| `plugins/qq-plugin-files` | `D:\ds_work\dsh-qq\plugin-files` |
| `plugins/dsh-memory` | `D:\ds_work\dsh-memory` |
| `plugins/dsh-post-task-tests` | `D:\ds_work\dsh-post-task-tests` |
| `plugins/dsh-quota-sidebar` | `D:\ds_work\dsh-quota-sidebar` |
| `plugins/dsh-gpt-review` | `D:\ds_work\dsh-gpt-review` |

> 注意：`dsh-gpt-review` 不在 `package.json` 的 `link:` 依赖里，而是靠 `cordis.patch.yml` 末尾 `gpt-review-contract` 的**绝对路径**（`D:\ds_work\dsh-gpt-review\index.js`）加载。换路径必须同时改这一处，否则条款静默不生效，且不会报错。

**B. 换路径**：改 `config/profile-package.json` 里对应 `link:` 值，指向新位置。

## 2. 恢复基础配置

```powershell
$src = "D:\path\to\dsh-config-backup"
$dst = "$HOME\.dsh"
$prof = "$dst\profiles\web"
New-Item -ItemType Directory -Force -Path $prof | Out-Null

Copy-Item "$src\config\profile-package.json"       "$prof\package.json" -Force
Copy-Item "$src\config\profile-cordis.patch.yml"   "$prof\cordis.patch.yml" -Force
Copy-Item "$src\config\profile-compatibility.json" "$prof\compatibility.json" -Force
Copy-Item "$src\config\profile-cordis.yml"         "$prof\cordis.yml" -Force
Copy-Item "$src\config\profile-pnpm-lock.yaml"     "$prof\pnpm-lock.yaml" -Force
Copy-Item "$src\config\profile-pnpm-workspace.yaml" "$prof\pnpm-workspace.yaml" -Force
Copy-Item "$src\config\home-cordis.patch.yml"      "$dst\cordis.patch.yml" -Force
robocopy "$src\skills" "$dst\skills" /E
```

## 3. 填写被脱敏的凭据

打开 `~/.dsh/profiles/web/cordis.patch.yml`，把下面两个占位符换成真实值：

- QQ 只读插件的 `token:` → 你自己的 NapCat OneBot token
- 其余 `<已脱敏>` 字段（如有）

> 不要从旧电脑复制 `.credentials.yaml`：模型账号凭据请在本机重新登录生成。

## 4. 安装 profile 依赖

```powershell
cd "$HOME\.dsh\profiles\web"
pnpm install
```

（这一步把 `link:` 本地插件与 npm 插件解析到 `node_modules`。若没有 pnpm：`npm i -g pnpm`。）

## 5. 启动与验证

```powershell
dsh web
```

检查清单：

- [ ] 页面能打开，`设置 → 插件` 里能看到 `@local/dsh-ai-tips`、`@local/dsh-quality-bar`、`@local/dsh-config-autobackup` 以及原有插件。
- [ ] 右栏出现“AI 技巧”入口（若没有，刷新一次页面）。
- [ ] 新建一个“创造模式”会话，`D:\ds_work\dsh-config-backup\snapshots` 下出现新快照（自动备份生效）。
- [ ] 让模型回答一句话，检查输出为简体中文（quality-bar 生效）。
- [ ] 需要模型账号时，在设置里重新登录 DeepSeek。

## 6. 已知限制

- 会话历史、日志、存储不在备份内，无法恢复对话记录。
- QQ/MCP 的授权令牌、`qq-scope.json` 不在备份内，需要重新授权。
- DSH 升级后插件签名/版本要求可能变化；升级前先跑 `node D:\ds_work\dsh-config-kit\build-repo.mjs`，再 `git push` 并记下远端 HEAD 作为回滚点。
- 仓库是**生成物**：`README.md` / `RESTORE.md` / `VERSION.json` / `config/` 都由 `build-repo.mjs` 重建，直接改仓库副本会在下次运行被覆盖。改文档请改 `D:\ds_work\dsh-config-kit\docs\` 下的源文件。
