# DSH 配置备份（本机 DeepSeek Harness）

本仓库由 `D:\ds_work\dsh-config-kit\build-repo.mjs` 从本机自动整理，用于**换机 / 重装系统 / 插件误删**后的快速恢复，也用于审阅提示词与自建插件。

## 目录

| 路径 | 内容 |
|---|---|
| `config/` | Web profile 的配置：`profile-package.json`（插件依赖与 bundle 列表）、`profile-cordis.patch.yml`（profile 补丁，已脱敏）、`home-cordis.patch.yml`（DSH_HOME 级 MCP 补丁）、锁文件等 |
| `skills/` | 用户技能目录（35 个技能 + 本机新增的 `vague-requirement-sop`） |
| `plugins/` | 自建插件源码：`dsh-ai-tips`（右侧 AI 技巧面板）、`dsh-quality-bar`（默认质量契约提示词）、`dsh-config-autobackup`（创造模式自动备份）、`dsh-model-sidebar`、`dsh-archive-toggle`、`ashare-mode`、`mcu-mode`、QQ 只读插件 |
| `prompts/` | 提示词增强说明（`PROMPTS.md`）、贴士内容（`TIPS.md`）、模糊需求 SOP（`SOP.md`） |
| `docs/` | 本机 DSH 审查报告与 Computer Use 优化方案 |
| `scripts/` | `backup.mjs`（快照）、`build-repo.mjs`（生成仓库）、`publish.ps1`（推送 GitHub）、`verify-backup.mjs`（一致性校验）、`export-prompt.mjs`（导出系统提示词）、`apply-cu-patch.ps1`（重放 CU 补丁）、`make-patches.mjs`（生成补丁） |
| `RESTORE.md` | 恢复步骤（**先读这个**） |
| `PUBLISH.md` | 首次上传到 GitHub 的步骤（网页建仓库 + PAT） |

## 不包含什么（重要）

- **不含** `.credentials.yaml`、OneBot/NapCat token、API key、审批账本；`config/profile-cordis.patch.yml` 中的 token 已替换为占位符，恢复时需自己填写。
- **不含** `sessions/`、`logs/`、`storages/`、`qq-scope` 授权文件、QQ 下载文件。
- 不含 `node_modules`：依赖按 `profile-package.json` 重新安装。
- 构建脚本会额外排除 `token.txt`、`.env*`、`*.key/.pem`、`__pycache__`、`.bootstrap-state.json`，并对复制的插件源码做一次 token 脱敏（包括测试脚本里的硬编码）。本次导出后做过敏感模式扫描：0 命中。

## 快速开始

1. 恢复：按 [RESTORE.md](RESTORE.md)。
2. 上传：按 [PUBLISH.md](PUBLISH.md)。
3. 重新生成：`node D:\ds_work\dsh-config-kit\build-repo.mjs`（会覆盖本目录内容并 git commit）。
4. 手动快照：`node D:\ds_work\dsh-config-kit\backup.mjs --reason manual`（输出到 `D:\ds_work\dsh-config-backup\snapshots`，保留最近 10 份）。

## 环境快照

见 `VERSION.json`：DSH 版本、Node 版本、导出时间。默认恢复目标是当时的 DSH 版本，升级前先备份。
