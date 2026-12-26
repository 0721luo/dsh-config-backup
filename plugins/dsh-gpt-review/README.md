# @local/dsh-gpt-review

把独立审查检查点契约作为独立系统提示词段落注入，紧跟在 `@local/dsh-quality-bar`
的第 1–10 条质量契约之后（order 110），形成第 11 条。2026-12-22 起作为 profile bundle
`@local/dsh-gpt-review` 安装，不再依赖 profile `cordis.patch.yml` 的绝对路径挂载。

## 为什么单独一个插件

- 与质量契约解耦：可单独关闭、单独改措辞，不碰现有 10 条。
- 可单独关闭/重载；回滚可停用 bundle 或恢复旧 profile 挂载（见下）。
- 细则不在提示词里：审查者简报、输入包、通道命令、日志字段放在技能
  `~/.dsh/skills/gpt-collab-review/SKILL.md`，按需加载，不占每轮 token。

## 接入方式（本机现状）

本目录是 DSH bundle（`package.json` 的 `dsh.bundle.patch` 指向 `./cordis.patch.yml`）。
`cordis.patch.yml` 插入 `gpt-review-bundle` 行，`name: '@local/dsh-gpt-review'` 由 profile
的本地 link 依赖解析，不再使用绝对路径 `index.js`。安装/更新通过 DSH plugin manager
（`install_bundle` 指向本目录）或 `dsh plugin --profile web add link:D:/ds_work/dsh-gpt-review`
完成；profile 的 `cordis.patch.yml` 不再保留旧的 `gpt-review-contract` 绝对路径块。

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `clause` | 内置第 11 条 | 整段替换文本；空白串回退默认 |

## 验证

```powershell
node --test D:\ds_work\dsh-gpt-review\tests\
```

单元测试校验段落注册与关键词；运行时用 `dsh --profile web --dump-config` 的白名单探针
确认 `gpt-review-bundle` 来自 `@local/dsh-gpt-review` 且没有旧绝对路径挂载，并看当前或新会话
是否收到第 11 条替换通知。

## 回滚

1. 停用/卸载 `@local/dsh-gpt-review` bundle（或以旧 profile `cordis.patch.yml` 备份恢复绝对路径挂载）；
2. 需要时删除本目录与技能目录 `~/.dsh/skills/gpt-collab-review`；回滚备份在
   `D:\ds_work\dsh-audit-2026-12-22\implementation\backup\20261222-153909\`（含旧 package/README/index 与 profile 配置）。

安装/热重载后生效：本插件注册了 `replacement`/`retirement`，已打开会话在下次组装收到通知并按新文本执行（2026-12-22 本会话已收到替换通知）。
