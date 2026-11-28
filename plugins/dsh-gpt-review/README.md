# @local/dsh-gpt-review

把「与 GPT 协作审查」作为独立系统提示词段落注入，紧跟在 `@local/dsh-quality-bar`
的第 1–10 条质量契约之后（order 110），形成第 11 条。

## 为什么单独一个插件

- 与质量契约解耦：可单独关闭、单独改措辞，不碰现有 10 条。
- 回滚一步完成：从 profile 的 `cordis.patch.yml` 删掉 insert 块即可。
- 细则不在提示词里：审查者简报、输入包、通道命令、日志字段放在技能
  `~/.dsh/skills/gpt-collab-review/SKILL.md`，按需加载，不占每轮 token。

## 接入方式（本机现状）

profile `C:\Users\luoyi\.dsh\profiles\web\cordis.patch.yml` 末尾：

```yaml
- insert:
    - id: gpt-review-contract
      name: 'D:\ds_work\dsh-gpt-review\index.js'
```

不使用 npm link，避免改 profile `package.json` 与 `pnpm install`；加载器直接按路径加载。

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `clause` | 内置第 11 条 | 整段替换文本；空白串回退默认 |

## 验证

```powershell
node --test D:\ds_work\dsh-gpt-review\tests\
```

单元测试只校验段落注册与关键词；是否被运行中的 Host 加载，用
`cordis_inspect_list` / `cordis_inspect_query`（platform=host, provider=Config）确认
`gpt-review-contract` 条目存在，并在新会话的首轮提示词里确认第 11 条出现。

## 回滚

1. 删除 `cordis.patch.yml` 里的 `gpt-review-contract` insert 块；
2. 需要时删除本目录与技能目录 `~/.dsh/skills/gpt-collab-review`。

新会话生效；已打开的会话保持旧提示词到会话结束。
