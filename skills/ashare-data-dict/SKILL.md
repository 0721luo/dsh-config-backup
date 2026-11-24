---
name: ashare-data-dict
description: "A 股量化项目的数据字典与取数规范。当需要知道有哪些数据表、字段含义、PIT 口径、如何正确取数或更新数据时使用。"
---

# A 股数据字典与取数规范

项目根目录：`D:\ds_work\ashare`。所有命令都在该目录下执行。

## 表清单

| 表 | 主键 | 粒度 | 用途 |
|---|---|---|---|
| `trade_cal` | (exchange, cal_date) | 日 | 交易日历，`is_open=1` 为交易日 |
| `stock_basic` | ts_code | 股票 | 上市/退市/暂停三态，`list_status` 区分 |
| `namechange` | (ts_code, start_date) | 事件 | 更名历史，**ST 判定的唯一可靠来源** |
| `daily` | (ts_code, trade_date) | 日 | 原始行情（未复权） |
| `adj_factor` | (ts_code, trade_date) | 日 | 复权因子 |
| `daily_basic` | (ts_code, trade_date) | 日 | 市值、PE、PB、换手率 |
| `stk_limit` | (ts_code, trade_date) | 日 | 当日涨跌停价 |
| `suspend` | (ts_code, trade_date) | 日 | 停复牌记录 |
| `income` / `balancesheet` / `cashflow` | (ts_code, end_date, report_type) | 季 | 财务三表 |
| `fina_indicator` | (ts_code, end_date) | 季 | 财务指标（roe 等） |
| `index_daily` | (ts_code, trade_date) | 日 | 指数日线 |
| `index_weight` | (index_code, con_code, trade_date) | 月 | 指数成分快照 |
| `status` | (ts_code, trade_date) | 日 | 合成状态：停牌/ST/涨跌停/可交易 |

## 三条铁律

1. **财务按公告日**：取用财务数据必须走 `finance.pit_snapshot(df, as_of)`，它只返回 `ann_date <= as_of` 的记录。绝不能用 `end_date` 直接对齐——那是未来函数。
2. **复权价现算**：`前复权价 = close × 当日 adj_factor / 最新 adj_factor`。库里没有、也不允许存前复权价。
3. **状态用状态表**：停牌、ST、涨跌停一律读 `status` 表，不要自己用 `daily` 拼接判断。

## 常用操作

```powershell
uv run python -m ashare.cli info                 # 看配置、token、路径
uv run python -m ashare.cli sync --only meta     # 先拉元数据，验证权限
uv run python -m ashare.cli sync                 # 增量同步全部
uv run python -m ashare.cli check                # 质量门禁，必须全 PASS
uv run python -m ashare.cli verify               # P0 验收
```

## 数据质量门禁

`check` 不通过时，**不要基于当前数据下任何结论**。六项检查：主键唯一、关键字段缺失率、日期与交易日历一致、复权因子连续性、财务公告日完整率、价格合理性。

## 代码位置

- 数据出口：`ashare/io/tushare_client.py`（限流、重试、缓存）
- 各数据集：`ashare/datasets/*.py`
- 面板加载：`ashare/panel_loader.py`
