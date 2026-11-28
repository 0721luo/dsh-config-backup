# 任务日志：交付后整理（本次新建文件）写入 SOP 与默认契约

## 任务

- 名称：sop-cleanup
- 发起时间：2026-11-29 07:44（Asia/Shanghai）
- 目标：把“工作完成后整理项目文件”固化进 SOP 与默认质量契约，整理流程参考 GitHub 上的提示词仓库。
- 成功标准：
  1. SOP 有一个可执行的整理阶段（触发、范围、步骤、删除规则、验收）；
  2. 默认契约在交付前能提醒整理，不与其他 10 条冲突；
  3. 有可追溯的方法来源；
  4. 可回滚。
- 边界：不引入工具/依赖；不重排既有目录；不动用户既有文件。
- 用户澄清（2026-11-29 08:0x）：**整理只针对本次任务新建或改动的文件**，不是全仓库整理。已按此收窄。

## 改动

1. `~/.dsh/skills/vague-requirement-sop/SKILL.md`
   - 新增 **S6.8 交付后整理（本次新建的文件）**，插在 S6.5 与 S7 之间：
     - 范围：本次新建/改动的文件（脚本、报告、截图、数据、中间产物、日志），不重排既有目录；
     - 四步：清点 → 归位 → 命名与引用 → 去重；
     - 删除规则：先列清单、确认没被引用、不确定标「待确认」、批量/不可逆先备份；
     - 验收：跑一次测试或打开产物，任务日志记清单与去向。
   - 反模式补两条（把临时产物留在项目里；未经确认批量删）；
   - 任务日志“交付前补全”增加整理记录；
   - frontmatter description 增加整理触发词。
2. `D:\ds_work\dsh-quality-bar\index.js` 第 5 条扩写：
   “5. 克制范围与收尾：…交付前整理**本次任务新建的文件**：归类归位、命名与引用一致、临时文件清掉或收进 `tmp/`；删除前列清单，用途不明的不删。”

## 方法来源（2026-11-29 查阅）

- [repo-cleanup](https://skills.rest/skill/repo-cleanup)：结构/命名/文档/产物/配置卫生 + 可分批执行的安全清单；
- [rxdb generic prompts](https://raw.githubusercontent.com/pubkey/rxdb/refs/heads/master/docs-src/docs/articles/generic-prompts.md)：删未用依赖前先证明核心与测试都不用，补 CHANGELOG；
- [Claude Code /cleanup](https://www.claudepluginhub.com/commands/mwguerra-code-code/commands/cleanup)：提交前清调试日志、已解决 TODO、开发产物；
- [cleanup skill](https://skills.rest/skill/cleanup-vm-wylbur)：证据驱动删除、去重、留决策记录。

只取方法，不装工具、不加依赖。

## GPT 审查

- 免审，理由：文档/流程文本改动，无代码、无依赖、完全可回滚；用户在过程中直接给定并纠正了范围（只整理新建文件），争议点已由需求本身消解；先前一版（全仓库口径）的审查在范围澄清后中止，未采信其结论。若需要，可后续补一次复审。

## 验证

- `node --test D:\ds_work\dsh-gpt-review\tests\`：pass 3 / fail 0（确认改动未破坏现有插件测试）。
- `node -e "import('file:///D:/ds_work/dsh-quality-bar/index.js')"`：ok（语法与模块解析通过）。
- SOP 文本人工复核：S6.8 位于 S6.5 之后、S7 之前，与 S6/S6.5 无重复；第 5 条与第 6/10 条无冲突。

## 生效条件

- SOP 技能：按需加载，下一次调用即为新文本；技能目录已在会话中刷新。
- 质量契约：属于已加载插件，运行中的 Host 仍是旧文本，需重启 dsh web 后生效（与第 11 条 v3 同批）。

## 回滚

- SOP：删除 S6.8 整节、两条反模式、任务日志那半句、description 里的整理触发词。
- 契约：把第 5 条恢复为“克制范围：只改与目标相关的部分，不顺手重构、不新增无关依赖；改动前先确认可回滚。”

## 遗留

- 用户重启后确认第 5 条与第 11 条 v3 同时生效。
- 若整理步骤在真实任务中显得太重，可把“四步”压成“清点 + 归位 + 验收”三步。
