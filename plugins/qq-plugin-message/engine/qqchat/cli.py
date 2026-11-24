"""命令行入口。

契约（插件侧依赖它，务必保持）：
* `--json` 时 **stdout 上只有一个 JSON 对象**，别的一律不许出现；
* 人类可读的日志走 stderr；
* 结构化错误也走 stdout 的 JSON：`{"ok": false, "error": "..."}`，进程退出码非 0。
"""

from __future__ import annotations

import argparse
import datetime
import json
import sys
from pathlib import Path

from . import __version__, decrypt, indexdb, keyfinder, media, scope, store
from .config import load_config, resolve_workdir
from .doctor import pick_account, run_doctor
from .paths import default_config_path, discover_accounts, qqchat_home

#: 尚未落地的子命令 → 明确告诉调用方"还没做"，不假装成功。
PLANNED = {
    "export": "P5：导出 jsonl/csv/md",
}

DEFAULT_KEYMAP = "keymap.json"


def _force_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
        except Exception:
            pass


def _emit(payload: dict, as_json: bool) -> None:
    indent = None if as_json else 2
    sys.stdout.write(json.dumps(payload, ensure_ascii=False, indent=indent) + "\n")
    sys.stdout.flush()


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="qqchat", description="只读 QQ 聊天记录获取引擎")
    parser.add_argument("--json", action="store_true", help="stdout 只输出一个 JSON 对象")
    parser.add_argument("--config", default=None, help="配置文件路径")
    parser.add_argument("--workdir", default=None, help="摘录产物目录")
    parser.add_argument("--version", action="version", version=f"qqchat {__version__}")
    sub = parser.add_subparsers(dest="command")

    sub.add_parser("doctor", help="环境体检（第一步永远跑它）")

    fk = sub.add_parser("find-key", help="确保数据库口令就绪（先看有没有，缺了才读内存）")
    fk.add_argument("--check-only", action="store_true", help="只检查，不扫描内存")
    fk.add_argument("--force", action="store_true", help="无条件扫描一次")
    fk.add_argument("--out", default=None, help="keymap.json 路径")
    fk.add_argument("--account", default=None, help="只看某个 QQ 号")

    dec = sub.add_parser("decrypt", help="解密数据库到可读 SQLite 快照")
    dec.add_argument("--db", default=None, help="只解某个库（文件名或主干名）")
    dec.add_argument("--fix-reserved", action="store_true", help="把头部保留字节改成与真实可用页一致")
    dec.add_argument("--account", default=None, help="只看某个 QQ 号")

    med = sub.add_parser("media", help="列出消息里的图片/视频/表情等媒体并解析到本地文件")
    med.add_argument("--kinds", default="image,sticker,video,voice,file", help="逗号分隔的种类")
    med.add_argument("--conversation", default=None, help="只看向某个会话 uid")
    med.add_argument("--limit", type=int, default=100, help="最多返回多少条（默认 100）")
    med.add_argument("--offset", type=int, default=0)
    med.add_argument("--only-found", action="store_true", help="只要本地真有文件的")
    med.add_argument("--account", default=None, help="只看某个 QQ 号")

    sy = sub.add_parser("sync", help="把解密库摘进可查询索引（默认增量，只补新消息）")
    sy.add_argument("--full", action="store_true", help="全量重建索引（默认增量）")
    sy.add_argument("--refresh", action="store_true", help="先重新解密 nt_msg.db 再同步（读取最新消息）")
    sy.add_argument("--account", default=None, help="只看某个 QQ 号")

    cv = sub.add_parser("conversations", help="列出会话（名字、条数、最后一条时间）")
    cv.add_argument("--query", default=None, help="按会话名过滤")
    cv.add_argument("--limit", type=int, default=60)
    cv.add_argument("--group-only", action="store_true", help="只看群聊")
    cv.add_argument("--friends-only", action="store_true", help="只看私聊")
    cv.add_argument("--account", default=None, help="只看某个 QQ 号")

    se = sub.add_parser("search", help="按关键词搜消息正文（多个词 = 全部命中）")
    se.add_argument("--keyword", required=True, help="关键词，空格分隔多个词（AND）")
    se.add_argument("--conversation", default=None, help="限定会话（群号 或 私聊对方 uid）")
    se.add_argument("--since", default=None, help="起始时间：epoch 秒 或 2026-01-01 / 2026-01-01 08:00")
    se.add_argument("--until", default=None, help="结束时间，格式同 --since")
    se.add_argument("--limit", type=int, default=30)
    se.add_argument("--offset", type=int, default=0)
    se.add_argument("--group-only", action="store_true", help="只看群聊")
    se.add_argument("--friends-only", action="store_true", help="只看私聊")
    se.add_argument("--account", default=None, help="只看某个 QQ 号")

    cx = sub.add_parser("context", help="取某条消息前后的上下文")
    cx.add_argument("--conversation", required=True, help="会话（群号 或 私聊对方 uid）")
    cx.add_argument("--msg-id", type=int, default=None, help="锚点消息 id；省略则取该会话最后一条")
    cx.add_argument("--before", type=int, default=5)
    cx.add_argument("--after", type=int, default=5)
    cx.add_argument("--account", default=None, help="只看某个 QQ 号")

    for name in PLANNED:
        sub.add_parser(name)
    return parser


def _keymap_path(config: dict, override: str | None) -> Path:
    if override:
        return Path(override)
    configured = (config.get("keymapPath") if isinstance(config, dict) else None) or None
    return Path(configured) if configured else qqchat_home() / DEFAULT_KEYMAP


def _resolve_account(config: dict, override: str | None):
    """按 账号参数 > 配置 qq.account > 自动选择 的顺序挑账号。"""
    extra = list((config.get("qq") or {}).get("dataRoots") or [])
    accounts, trail = discover_accounts(extra)
    wanted = override or (config.get("qq") or {}).get("account")
    account, problems = pick_account(accounts, wanted)
    return account, accounts, problems, trail


def _decrypted_db(account, workdir: Path, name: str = "nt_msg_plain.db") -> Path:
    return Path(workdir) / "decrypted" / account.uin / name


def main(argv: list[str] | None = None) -> int:
    _force_utf8()
    parser = _build_parser()
    args = parser.parse_args(argv)
    if not args.command:
        parser.print_help(sys.stderr)
        return 2

    try:
        config, config_path = load_config(args.config)
    except ValueError as exc:
        _emit({"ok": False, "command": args.command, "error": str(exc)}, args.json)
        return 1

    if args.command == "doctor":
        report = run_doctor(config, workdir_override=args.workdir, config_path=args.config)
        _emit(report, args.json)
        return 0 if report.get("ok") else 1

    if args.command in PLANNED:
        _emit(
            {
                "ok": False,
                "command": args.command,
                "error": f"尚未实现：{PLANNED[args.command]}",
                "stage": PLANNED[args.command].split("：")[0],
            },
            args.json,
        )
        return 1

    workdir = resolve_workdir(config, args.workdir)
    account, accounts, problems, trail = _resolve_account(config, getattr(args, "account", None))
    if account is None:
        _emit(
            {
                "ok": False,
                "command": args.command,
                "error": "没有找到可用的 QQ 账号数据目录",
                "accounts": [a.uin for a in accounts],
                "problems": problems,
                "searched": trail,
                "nextAction": "若你把“文档”挪到了别的盘，请在配置里补 qq.dataRoots",
            },
            args.json,
        )
        return 1

    try:
        if args.command == "find-key":
            if not account.db_dir:
                raise RuntimeError(f"账号 {account.uin} 下没有 nt_db 目录")
            keymap = _keymap_path(config, args.out)
            report = keyfinder.ensure_keys(
                account.db_dir, keymap, force=args.force, check_only=args.check_only
            )
            report["account"] = account.uin
            report["dbDir"] = str(account.db_dir)
            _emit(report, args.json)
            return 0 if report.get("ok") else 1

        if args.command == "decrypt":
            if not account.db_dir:
                raise RuntimeError(f"账号 {account.uin} 下没有 nt_db 目录")
            keymap = _keymap_path(config, None)
            only = [args.db] if args.db else None
            report = decrypt.decrypt_dir(
                account.db_dir, keymap, workdir / "decrypted" / account.uin,
                only=only, fix_reserved_byte=args.fix_reserved,
            )
            report["account"] = account.uin
            report["nextAction"] = (
                "可以列媒体了：qq_media" if report.get("decrypted") else "先取密钥：qq_find_key"
            )
            _emit(report, args.json)
            return 0 if report.get("ok") else 1

        index_file = indexdb.index_path(workdir, account.uin)

        if args.command == "sync":
            db_path = _decrypted_db(account, workdir)
            if args.refresh or not db_path.is_file():
                if not account.db_dir:
                    raise RuntimeError(f"账号 {account.uin} 下没有 nt_db 目录")
                if not db_path.is_file():
                    raise RuntimeError(
                        f"还没有解密好的库：{db_path}。刷新需要先有密钥：跑 qq_find_key"
                    )
                decrypt.decrypt_dir(
                    account.db_dir,
                    _keymap_path(config, None),
                    workdir / "decrypted" / account.uin,
                    only=["nt_msg"],
                )
            report = indexdb.sync(db_path, index_file, account.uin, full=bool(args.full))
            source_db = Path(account.db_dir or "") / "nt_msg.db"
            if source_db.is_file():
                stale = int(source_db.stat().st_mtime - db_path.stat().st_mtime)
                report["sourceUpdatedAt"] = datetime.datetime.fromtimestamp(
                    source_db.stat().st_mtime
                ).strftime("%Y-%m-%d %H:%M:%S")
                report["snapshotAt"] = datetime.datetime.fromtimestamp(
                    db_path.stat().st_mtime
                ).strftime("%Y-%m-%d %H:%M:%S")
                report["staleSeconds"] = max(0, stale)
            report.update({"command": "sync", "account": account.uin})
            _emit(report, args.json)
            return 0

        if args.command in {"conversations", "search", "context"}:
            if not Path(index_file).is_file():
                _emit(
                    {
                        "ok": False,
                        "command": args.command,
                        "error": "索引还没建，没有可查的内容",
                        "indexPath": str(index_file),
                        "nextAction": "先跑 qq_sync（首次约半分钟，之后每次只补新消息）",
                    },
                    args.json,
                )
                return 1
            group_only = True if getattr(args, "group_only", False) else (
                False if getattr(args, "friends_only", False) else None
            )
            # —— 任务级授权：没有授权文件就一条都不给看（fail closed）——
            allowed = scope.allowed_conversations()
            discovering = scope.discover_enabled()
            if not allowed and not discovering:
                _emit(
                    {
                        "ok": False,
                        "command": args.command,
                        "error": "没有有效的任务授权，已拒绝访问",
                        "scope": scope.describe(),
                        "nextAction": (
                            "先让使用者授权一次：node D:\\ds_work\\dsh-qq\\scope\\grant.mjs "
                            "--groups <群号> --minutes 30 --task \"本次任务\""
                        ),
                    },
                    args.json,
                )
                return 1
            if args.command == "conversations":
                report = indexdb.conversations(
                    index_file,
                    query=args.query,
                    limit=args.limit,
                    group_only=group_only,
                    # 仅发现模式：可以看名字清单，但下面读正文的命令仍然要显式群号
                    allowed=None if discovering else allowed,
                )
            elif args.command == "search":
                if not allowed:
                    _emit(
                        {
                            "ok": False,
                            "command": "search",
                            "error": "当前只有「仅发现」授权，不能读消息正文",
                            "scope": scope.describe(),
                            "nextAction": "确认群号后用 --groups <群号> 重新授权",
                        },
                        args.json,
                    )
                    return 1
                if args.conversation:
                    scope.ensure_conversation(args.conversation)
                report = indexdb.search(
                    index_file,
                    args.keyword,
                    conversation=args.conversation,
                    since=indexdb.parse_time(args.since),
                    until=indexdb.parse_time(args.until),
                    limit=args.limit,
                    offset=args.offset,
                    group_only=group_only,
                    allowed=allowed,
                )
            else:
                scope.ensure_conversation(args.conversation)
                report = indexdb.context(
                    index_file,
                    args.conversation,
                    msg_id=args.msg_id,
                    before=args.before,
                    after=args.after,
                )
            report.update({"command": args.command, "account": account.uin, "indexPath": str(index_file)})
            scope.audit(
                f"qqchat.{args.command}",
                account=account.uin,
                keyword=getattr(args, "keyword", None),
                conversation=getattr(args, "conversation", None),
                count=report.get("count"),
                total=report.get("total"),
            )
            _emit(report, args.json)
            return 0 if report.get("ok") else 1

        if args.command == "media":
            db_path = _decrypted_db(account, workdir)
            if not db_path.is_file():
                _emit(
                    {
                        "ok": False,
                        "command": "media",
                        "error": f"还没有解密好的库：{db_path}",
                        "nextAction": "先跑 qq_find_key 取密钥，再跑 qq_decrypt",
                    },
                    args.json,
                )
                return 1
            index = media.index_for_account(account)
            kinds = tuple(k.strip() for k in str(args.kinds).split(",") if k.strip())
            allowed = scope.allowed_conversations()
            if not allowed:
                _emit(
                    {
                        "ok": False,
                        "command": "media",
                        "error": "没有有效的任务授权，已拒绝访问",
                        "scope": scope.describe(),
                        "nextAction": (
                            "先让使用者授权一次：node D:\\ds_work\\dsh-qq\\scope\\grant.mjs "
                            "--groups <群号> --minutes 30 --task \"本次任务\""
                        ),
                    },
                    args.json,
                )
                return 1
            if args.conversation:
                scope.ensure_conversation(args.conversation)
            result = store.collect_media(
                db_path, index=index, kinds=kinds, conversation=args.conversation,
                limit=max(0, int(args.limit)), offset=max(0, int(args.offset)),
                only_found=bool(args.only_found), allowed=allowed,
            )
            scope.audit(
                "qqchat.media",
                account=account.uin,
                conversation=args.conversation,
                count=result.get("mediaItems"),
            )
            _emit(
                {
                    "ok": True,
                    "command": "media",
                    "account": account.uin,
                    "dbPath": str(db_path),
                    "kinds": list(kinds),
                    "mediaIndex": index.stats(),
                    **result,
                },
                args.json,
            )
            return 0

    except Exception as exc:  # 引擎错误原样透传，不吞
        _emit({"ok": False, "command": args.command, "error": str(exc)}, args.json)
        return 1

    _emit({"ok": False, "command": args.command, "error": f"未知子命令：{args.command}"}, args.json)
    return 2


__all__ = ["main", "DEFAULT_KEYMAP", "default_config_path"]
