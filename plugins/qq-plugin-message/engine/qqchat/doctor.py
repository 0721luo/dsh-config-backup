"""`doctor`：环境体检。

目标（照抄 atuowexin 的经验）：**任何一步读不到数据时，先跑它**，它会说清
"现在能不能读、走哪条路、下一步做什么"，而不是抛一句异常。
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from . import __version__
from .config import resolve_out_dir, resolve_workdir
from .paths import (
    Account,
    default_config_path,
    discover_accounts,
    media_dir_summary,
    qq_install_dirs,
    qq_is_running,
    qq_version,
    user_home,
)
from .qqnt import DECRYPT_PARAMS, detect_kind, parse_container_header, scan_db_dir

MESSAGE_DB = "nt_msg.db"
MEDIA_DB = "files_in_chat.db"


def _check(name: str, ok: bool, detail: str, hint: str | None = None, level: str | None = None) -> dict:
    if level is None:
        level = "ok" if ok else "error"
    return {"name": name, "ok": ok, "level": level, "detail": detail, "hint": hint}


def pick_account(accounts: list[Account], wanted: str | None) -> tuple[Account | None, list[str]]:
    """挑一个账号：显式指定 > 唯一有消息库的 > 第一个。返回 (账号, 问题列表)。"""
    problems: list[str] = []
    if not accounts:
        return None, ["没有发现任何 QQ 账号数据目录"]
    if wanted:
        for account in accounts:
            if account.uin == wanted:
                return account, problems
        return None, [f"配置指定的账号 {wanted} 未找到，现有账号：{[a.uin for a in accounts]}"]
    with_db = [a for a in accounts if a.has_message_db]
    if len(with_db) == 1:
        return with_db[0], problems
    if len(with_db) > 1:
        problems.append(
            f"发现多个有消息库的账号 {[a.uin for a in with_db]}，请在配置里用 qq.account 指定"
        )
        return with_db[0], problems
    return accounts[0], problems


def run_doctor(config: dict, workdir_override: str | Path | None = None, config_path: str | Path | None = None) -> dict:
    checks: list[dict] = []

    # 1) 运行环境
    checks.append(
        _check(
            "运行环境",
            True,
            f"Python {sys.version.split()[0]} / {sys.platform} / qqchat {__version__}",
        )
    )

    # 2) QQ 安装与版本
    installs = [p for p in qq_install_dirs() if p.is_dir()]
    configured_install = (config.get("qq") or {}).get("installDir")
    if configured_install and Path(configured_install).is_dir():
        installs = [Path(configured_install), *installs]
    version, version_source = qq_version()
    if installs or version:
        checks.append(
            _check(
                "QQ 安装",
                True,
                f"版本 {version or '未知'}（来源：{version_source}）；安装目录：{[str(p) for p in installs] or '未定位'}",
            )
        )
    else:
        checks.append(
            _check(
                "QQ 安装",
                False,
                "没有找到 QQ NT 安装目录",
                "确认装了 QQ NT，或在配置里设置 qq.installDir",
            )
        )

    # 3) QQ 是否在运行（决定口令能不能取）
    running = qq_is_running()
    if running:
        checks.append(_check("QQ 进程", True, f"正在运行：{running}"))
    else:
        checks.append(
            _check(
                "QQ 进程",
                False,
                "QQ 未运行 —— 数据库口令只存在于 QQ 进程内存里",
                "需要取口令时：登录 QQ（保持运行），再调用 qq_find_key / qq_decrypt",
                level="warn",
            )
        )

    # 4) 数据目录发现
    extra_roots = list((config.get("qq") or {}).get("dataRoots") or [])
    accounts, trail = discover_accounts(extra_roots)
    searched = "；".join(f"{t['path']}{'' if t['exists'] else '（不存在）'}" for t in trail)
    if accounts:
        checks.append(
            _check("数据目录", True, f"发现 {len(accounts)} 个账号：{[a.uin for a in accounts]}；搜索轨迹：{searched}")
        )
    else:
        checks.append(
            _check(
                "数据目录",
                False,
                f"没有发现 QQ 账号数据；搜索轨迹：{searched}",
                "若你把“文档”挪到了别的盘，在配置的 qq.dataRoots 里加上实际的 Tencent Files 路径",
            )
        )

    # 5) 选定账号
    wanted = (config.get("qq") or {}).get("account")
    account, problems = pick_account(accounts, wanted)
    for problem in problems:
        checks.append(_check("账号选择", False, problem, "在配置里设置 qq.account"))

    db_dir = account.db_dir if account else None
    dbs = scan_db_dir(db_dir) if db_dir else []

    # 6) 消息库
    msg_db = next((d for d in dbs if d["name"] == MESSAGE_DB), None)
    if msg_db:
        checks.append(
            _check(
                "消息库",
                True,
                f"{msg_db['path']}（{msg_db['size']} 字节，形态={msg_db['kind']}）",
            )
        )
    else:
        checks.append(
            _check(
                "消息库",
                False,
                f"没找到 {MESSAGE_DB}",
                "确认 QQ 在该账号下登录过一次；QQ 未登录过则本机没有聊天记录",
            )
        )

    # 7) 容器格式与页算术
    if msg_db and msg_db["kind"] == "container":
        parsed = parse_container_header(msg_db["path"])
        detail = (
            f"容器格式 {parsed.format_version} / {parsed.hmac_algorithm} / "
            f"页大小 4096 / {parsed.pages} 页（载荷 {parsed.payload_size} 字节，余 {parsed.remainder}）"
        )
        checks.append(_check("容器格式", not parsed.issues, detail if not parsed.issues else f"{detail}；问题：{parsed.issues}"))
    elif msg_db and msg_db["kind"] == "plain_sqlite":
        checks.append(
            _check(
                "容器格式",
                True,
                "是**已解密的明文 SQLite**（用户自备库模式），可直接只读查询",
            )
        )
    elif msg_db:
        checks.append(
            _check("容器格式", False, f"无法识别的库形态：{msg_db['kind']}", "文件可能损坏，或不是 QQ NT 的库")
        )

    # 8) 解密参数与口令状态
    key_ready = False
    key_detail = "口令尚未获取"
    key_hint = "登录 QQ 后调用 qq_find_key（只读内存扫描：OpenProcess + ReadProcessMemory，不注入、不 hook）"
    checks.append(
        _check(
            "解密参数",
            True,
            "已确认参数集：" + "，".join(f"{k}={v}" for k, v in DECRYPT_PARAMS.items()),
        )
    )
    if msg_db and msg_db["kind"] == "plain_sqlite":
        key_ready = True
        key_detail = "无需口令（数据已是明文 SQLite）"
        key_hint = None
    checks.append(_check("数据库口令", key_ready, key_detail, key_hint, level="ok" if key_ready else "warn"))

    # 9) 媒体
    if account:
        media = media_dir_summary(account)
        present = bool(media["entries"])
        checks.append(
            _check(
                "媒体目录",
                present,
                f"{media['path']}：" + "，".join(f"{e['name']}({e['files']})" for e in media["entries"][:8]),
                None if present else "没有 nt_data 目录；图片/语音/文件将只有引用没有本地文件",
                level="ok" if present else "warn",
            )
        )
        files_db = next((d for d in dbs if d["name"] == MEDIA_DB), None)
        checks.append(
            _check(
                "媒体映射表",
                bool(files_db),
                f"{files_db['path']}（{files_db['size']} 字节）" if files_db else f"没有 {MEDIA_DB}",
                None if files_db else "媒体路径关联会退化为按消息 id 猜测",
                level="ok" if files_db else "warn",
            )
        )

    # 10) 工作目录
    workdir = resolve_workdir(config, workdir_override)
    try:
        workdir.mkdir(parents=True, exist_ok=True)
        probe = workdir / ".write-probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        checks.append(_check("工作目录", True, f"{workdir}（可写）"))
    except Exception as exc:
        checks.append(_check("工作目录", False, f"{workdir} 不可写：{exc}", "检查磁盘权限或换一个目录"))

    out_dir = resolve_out_dir(config, workdir)
    checks.append(_check("解密产物目录", True, str(out_dir)))

    # 11) 后端
    checks.append(
        _check(
            "读取后端",
            True,
            "已确认路线：纯离线读文件（不做 OneBot/注入，不登录第二个账号）",
        )
    )

    # 12) 配置来源
    cfg_path = Path(config_path) if config_path else default_config_path()
    checks.append(
        _check("配置文件", True, f"{cfg_path}" + ("" if cfg_path.is_file() else "（不存在，使用默认值）"))
    )

    errors = [c for c in checks if not c["ok"] and c["level"] == "error"]
    ok = not errors

    # 下一步：永远只给一条最该做的
    if not accounts:
        next_action = "先在配置里补上 qq.dataRoots（Tencent Files 的实际路径），再跑一次 doctor"
    elif not msg_db:
        next_action = "用该账号登录一次 QQ，让本机生成 nt_msg.db，再跑一次 doctor"
    elif msg_db["kind"] == "plain_sqlite":
        next_action = "数据已是明文，可直接进入摘录（P2 实现 qq_sync）"
    elif not running:
        next_action = "登录 QQ 并保持运行，然后调用 qq_find_key 取口令（只读扫描，几秒）"
    else:
        next_action = "QQ 正在运行，可以取口令了：调用 qq_find_key"

    return {
        "ok": ok,
        "engine": "qqchat",
        "version": __version__,
        "checks": checks,
        "account": account.to_dict() if account else None,
        "accounts": [a.to_dict() for a in accounts],
        "databases": dbs,
        "qq": {"version": version, "versionSource": version_source, "installDirs": [str(p) for p in installs], "running": running},
        "decryptParams": DECRYPT_PARAMS,
        "workdir": str(workdir),
        "keyReady": key_ready,
        "nextAction": next_action,
        "home": str(user_home()),
    }
