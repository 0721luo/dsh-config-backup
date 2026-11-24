---
name: ashare-factor-spec
description: "在本项目中新增或修改一个 A 股因子时的规范：基类接口、注册、命名、方向、lookback、纯函数约束、元数据与测试要求。"
---

# 因子编写规范

项目根目录：`D:\ds_work\ashare`。

## 接口

```python
class MyFactor(Factor):
    name = "xxx_20"          # 唯一，小写
    description = "一句话说明"
    direction = 1            # 1 = 值越大越好，-1 = 越小越好
    lookback = 20            # 需要多少天历史
    inputs = ("adj_close",)  # 依赖的 Panel 字段

    def compute(self, panel) -> pd.DataFrame:
        """返回 index=交易日, columns=股票代码 的宽表。"""
```

放在 `ashare/factors/library/` 下，导入即自动注册（`__init_subclass__`）。

## 五条硬约束

1. **纯函数**：不读文件、不查库、不取当前时间、不打印。输入 Panel，输出宽表。
2. **inputs 如实声明**：回测与体检会据此校验数据是否齐备。
3. **lookback 如实声明**：写小了会把前置空窗期当有效样本，写大了浪费数据。
4. **方向必须明确**：`direction` 决定分层排序与多空方向，写反会让整个体检结论反向。
5. **必须有经济逻辑**：在 `config/factors.yaml` 的 `rationale` 里写清「为什么它会有效」。没有逻辑的因子不进库。

## 命名

`{类别前三个字母}_{简称}_{窗口}`，全部小写：`mom_20`、`vol_20`、`ep_ttm`、`turn_20`。

## 元数据与状态机

因子定义写在 `config/factors.yaml`，状态由 CLI 维护：

```powershell
uv run python -m ashare.cli factors                              # 看所有因子及状态
uv run python -m ashare.cli factor-state mom_20 --to tested --ic 0.021 --t 2.8
uv run python -m ashare.cli factor-state mom_20 --to active
uv run python -m ashare.cli factor-state mom_20 --to retired --reason "IC 衰减至 0.005"
```

状态机：`draft` →（体检通过）→ `tested` →（样本外通过）→ `active` →（失效）→ `retired`

硬规则：
- 转 `tested` 必须提供 IC / t 值证据
- 退役必须写原因
- `draft` 不能直接跳 `active`（必须先体检）

## 测试要求

- 形状一致：输出与 `panel["adj_close"]` 同形
- 公式对照：与手写 pandas 表达式逐元素相等
- 边界：亏损股（PE<0）、停牌、全空字段的处理

新增因子后必须跑：`uv run pytest tests/test_factors.py`。

## 自检问题

- 这个因子用到了未来数据吗？（比如用了当天的收盘价去预测当天收益）
- 它在小市值股票上是否只是 size 的代理？做一次与 size 的相关性检查。
- 换成 RankIC 后结论还成立吗？
