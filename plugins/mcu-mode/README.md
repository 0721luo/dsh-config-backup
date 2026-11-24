# 单片机产品开发模式（preset `mcu`）

给 DeepSeek Harness 加的一个 Agent 预设：从想法到量产的硬件 + 固件开发模式。

- **preset id**：`mcu`
- **显示名**：单片机开发
- **声明文件**：`cordis.patch.yml`
- **内置技能**：`skills/` 下 6 个，技能目录用绝对路径挂在 `customSkillDirs`
- **安装方式**：作为本地 bundle 安装（`link:`），改本目录文件立即生效，无需重装

## 安装

在 DSH 里（任意会话）让 Agent 执行，或直接在终端：

```
dsh plugin install "D:\ds_byside\mcu-mode"
```

等价于 Agent 工具 `plugin_manager`：

```json
{ "action": "install_bundle", "target": "D:\\ds_byside\\mcu-mode" }
```

安装后用 `plugin_manager` → `list_bundles` 应看到 `@local/dsh-mcu-preset`，`list_plugins` 应看到 `preset-mcu` 已激活。**新建会话**时在模式选择里选「单片机开发」；已有会话沿用启动时的预设。

## 内置技能

| 技能 | 覆盖阶段 | 内容 |
|---|---|---|
| `mcu-product-process` | 全程 | G0–G6 门禁、工序骨架、项目五问、目录、排期、风险表 |
| `mcu-hardware-design` | G1–G3 | 框图、选型、电源、最小系统、接口保护、原理图评审、PCB 规则、DFM/DFT、下单文件 |
| `mcu-firmware-bringup` | G4+ | 工程结构、编码规范、驱动顺序、烧录接线、上电 12 步、故障树 |
| `mcu-test-validation` | G4–G6 | 测试计划模板、电气/功能/环境/可靠性、EMC、EVT/DVT/PVT、认证清单 |
| `mcu-manufacturing` | G5–G6 | 打样贴片、首件、产测治具、试产、良率、工艺文件、成本 |
| `mcu-toolchain-env` | 全程 | 软件清单、仪器三档预算、电脑配置、生产设备、新手路径 |

## 改这个模式

- 改角色与门禁：编辑 `cordis.patch.yml` 里 `persona.config.prefix`。
- 改技能：直接改 `skills/<name>/SKILL.md`，会话里的技能目录会自动刷新（文件监视），新开会话即可见。
- 加技能：在 `skills/` 下新建 `<name>/SKILL.md`，带 `name` / `description` 前置元数据即可。
- 改工具集：编辑 `plugins` 列表。可用插件名见 DSH 的 `references/packages.md`。

## 卸载

`plugin_manager` → `remove_bundle`，target 为 `@local/dsh-mcu-preset`。
