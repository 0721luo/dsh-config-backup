# DSH 配置备份

本仓库保存本机 DeepSeek Harness（DSH）的可恢复配置副本。最近同步：2026-12-26，对应 DSH 0.3.0-rc.2。

## 本次快照包含什么

| 路径 | 内容 |
|---|---|
| `config/` | Web Profile 的 6 个配置文件和 `~/.dsh/cordis.patch.yml`；敏感值已替换为占位符 |
| `skills/` | 当前用户技能目录（14 个技能） |
| `plugins/` | 9 个自建插件的运行时源码：`dsh-ai-tips`、`dsh-config-autobackup`、`dsh-gpt-review`、`dsh-memory`、`dsh-post-task-tests`、`dsh-quality-bar`、`dsh-quota-sidebar`、`qq-plugin-files`、`qq-plugin-message` |
| `README.md` / `RESTORE.md` | 本次同步说明与恢复步骤 |
| `VERSION.json` | DSH 版本、导出时间与范围 |

`plugins/` 中的 7 个插件由 `config/profile-package.json` 的 `link:` 依赖加载，另 2 个 QQ 只读插件由 `config/profile-cordis.patch.yml` 中的绝对路径加载。

## 本次不包含

- 凭据、`.env`、token 文件、`.credentials.yaml` 及其备份；模型账号请在恢复后的机器上重新登录。
- `sessions/`、`logs/`、`storages/`、QQ 授权、下载文件、长期记忆和会话数据库。
- `node_modules/`（恢复时由 `pnpm install` 重建）。
- 插件目录中的测试、开发文档、任务日志与备份；以及不属于本次公开备份范围的个性化预设和技能。

## 历史资料

`docs/`、`prompts/`、`task-logs/`、`scripts/`、`PUBLISH.md` 是早期备份留下的历史资料，未随本次同步更新。其中的脚本针对旧版 DSH，**不要作为当前恢复或升级步骤使用**。以本 README、RESTORE.md、VERSION.json 和当前 `config/`、`skills/`、`plugins/` 为准。

## 恢复

见 [RESTORE.md](RESTORE.md)。恢复前先备份目标机器现有的 `~/.dsh` 与插件目录。
