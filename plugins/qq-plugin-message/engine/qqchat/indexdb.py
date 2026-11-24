"""把解密后的 `nt_msg.db` 摘成**可查询的本地索引**。

为什么要有这一层：`nt_msg.db` 里的正文是 `40800` protobuf，SQL 没法直接按文字检索；
每次查询都全表解析 25 万条要十几秒。所以一次性把「文本 + 元数据」摘出来放进一个独立
SQLite，之后搜索只查这个索引，毫秒级。

约束（与整个插件一致）：

* **只读**：源库用 `mode=ro` 打开；索引本身写在自己的 workdir 里；
* **不联网**：这里没有任何网络调用；
* **可重建**：删掉索引文件重跑 `sync` 即可，不丢任何源数据。

索引结构：

    messages(msg_id, is_group, conv, sender_uid, sender_name, ts, text, kinds)
    conversations(conv, is_group, name, last_ts, count)
    meta(key, value)

`conv` 对群聊是**群号**，对私聊是**对方 uid**（与 `store.iter_messages` 的 `40021` 一致）。
"""

from __future__ import annotations

import datetime
import json
import sqlite3
from pathlib import Path

from . import store

#: 增量同步时向前多扫一点，接住「晚到/被编辑」的消息
OVERLAP_SECONDS = 3600

#: 单次返回上限，防止模型一次要一万条把上下文撑爆
MAX_LIMIT = 200

SCHEMA = """
create table if not exists messages(
  msg_id      integer not null,
  is_group    integer not null,
  conv        text    not null,
  sender_uid  text,
  sender_name text,
  ts          integer not null,
  text        text,
  kinds       text,
  primary key (msg_id, is_group)
);
create index if not exists messages_ts      on messages(ts);
create index if not exists messages_conv_ts on messages(conv, ts);
create index if not exists messages_group   on messages(is_group, ts);

create table if not exists conversations(
  conv     text    not null,
  is_group integer not null,
  name     text,
  last_ts  integer,
  count    integer,
  primary key (conv, is_group)
);

create table if not exists meta(key text primary key, value text);
"""


def index_path(workdir: str | Path, uin: str) -> Path:
    """索引文件位置：`<workdir>/index/<uin>.sqlite`。"""
    return Path(workdir) / "index" / f"{uin}.sqlite"


def _iso(seconds: int | None) -> str | None:
    if not seconds:
        return None
    try:
        return datetime.datetime.fromtimestamp(int(seconds)).strftime("%Y-%m-%d %H:%M:%S")
    except (OverflowError, OSError, ValueError):
        return None


def open_index(path: str | Path) -> sqlite3.Connection:
    """打开（必要时建好）索引库。"""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    return con


def _meta(con: sqlite3.Connection, key: str) -> str | None:
    row = con.execute("select value from meta where key = ?", (key,)).fetchone()
    return None if row is None else str(row[0])


def _set_meta(con: sqlite3.Connection, key: str, value: str) -> None:
    con.execute(
        "insert into meta(key, value) values(?, ?) on conflict(key) do update set value = excluded.value",
        (key, value),
    )


def _has_table(db_path: str | Path, table: str) -> bool:
    """解密库里有没有这张表（不同 QQ 版本表名可能缺）。"""
    try:
        con = store.connect(db_path)
    except sqlite3.Error:
        return False
    try:
        row = con.execute(
            "select 1 from sqlite_master where type = 'table' and name = ? limit 1", (table,)
        ).fetchone()
        return row is not None
    finally:
        con.close()


def sync(
    db_path: str | Path,
    path: str | Path,
    uin: str,
    full: bool = False,
) -> dict:
    """把解密库摘进索引。默认增量：只补 `meta.last_ts` 之后的消息。

    返回统计：解析了多少条、写入/更新了多少条、耗时、索引里现在总共有多少。
    """
    started = datetime.datetime.now()
    con = open_index(path)
    try:
        since = None
        if not full:
            last = _meta(con, "last_ts")
            if last is not None:
                since = max(0, int(last) - OVERLAP_SECONDS)

        maps = store.load_conversations(db_path, group_info_db=store.group_info_sibling(db_path))
        members = store.load_member_names(store.group_info_sibling(db_path))

        parsed = 0
        batch: list[tuple] = []
        max_ts = int(_meta(con, "last_ts") or 0)

        def flush() -> None:
            if not batch:
                return
            con.executemany(
                "insert or replace into messages(msg_id, is_group, conv, sender_uid, sender_name, ts, text, kinds)"
                " values(?,?,?,?,?,?,?,?)",
                batch,
            )
            batch.clear()

        for table, is_group in (("group_msg_table", True), ("c2c_msg_table", False)):
            if not _has_table(db_path, table):
                continue
            for message in store.iter_messages(db_path, table, since=since):
                parsed += 1
                sender = message.sender_name or members.get(message.conversation, {}).get(
                    message.sender_uid, ""
                )
                kinds = sorted({element.kind for element in message.elements})
                batch.append(
                    (
                        int(message.msg_id),
                        1 if is_group else 0,
                        str(message.conversation or ""),
                        str(message.sender_uid or ""),
                        str(sender or ""),
                        int(message.timestamp or 0),
                        message.text,
                        ",".join(kinds),
                    )
                )
                if message.timestamp and int(message.timestamp) > max_ts:
                    max_ts = int(message.timestamp)
                if len(batch) >= 5000:
                    flush()

        flush()

        # 会话汇总表整表重建：几十行到几百行，比增量维护简单也更不容易错
        con.execute("delete from conversations")
        con.execute(
            "insert into conversations(conv, is_group, last_ts, count)"
            " select conv, is_group, max(ts), count(*) from messages group by conv, is_group"
        )
        summaries = con.execute(
            "select conv, is_group, count(*) as count, max(ts) as last_ts from messages group by conv, is_group"
        ).fetchall()
        names = []
        for row in summaries:
            conv = str(row["conv"])
            is_group = bool(row["is_group"])
            name = (store.resolve_conversation(maps, conv, is_group) or {}).get("name")
            names.append((name or (("群 " + conv) if is_group else ("私聊 " + conv)), conv, int(is_group)))
        con.executemany("update conversations set name = ? where conv = ? and is_group = ?", names)

        _set_meta(con, "last_ts", str(max_ts))
        _set_meta(con, "uin", str(uin))
        _set_meta(con, "source", str(db_path))
        _set_meta(con, "synced_at", started.strftime("%Y-%m-%d %H:%M:%S"))
        con.commit()

        total = con.execute("select count(*) from messages").fetchone()[0]
        return {
            "ok": True,
            "indexPath": str(Path(path)),
            "mode": "full" if full else ("full(首次)" if since is None else "incremental"),
            "since": _iso(since) if since else None,
            "parsed": parsed,
            "messages": int(total),
            "conversations": con.execute("select count(*) from conversations").fetchone()[0],
            "lastTs": max_ts,
            "lastTime": _iso(max_ts),
            "elapsedMs": int((datetime.datetime.now() - started).total_seconds() * 1000),
        }
    finally:
        con.close()


def _parse_time(value) -> int | None:
    """接受 epoch 秒、`YYYY-MM-DD`、`YYYY-MM-DD HH:MM`、ISO。"""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return int(value)
    text = str(value).strip()
    if text.isdigit():
        return int(text)
    for pattern in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d", "%Y/%m/%d %H:%M", "%Y/%m/%d"):
        try:
            return int(datetime.datetime.strptime(text, pattern).timestamp())
        except ValueError:
            continue
    try:
        return int(datetime.datetime.fromisoformat(text).timestamp())
    except ValueError:
        return None


#: 公开别名：时间参数既接受 epoch 秒，也接受常见日期写法
parse_time = _parse_time


def conversations(
    path: str | Path,
    query: str | None = None,
    limit: int = 60,
    group_only: bool | None = None,
    allowed: set[str] | None = None,
) -> dict:
    """列出会话（按最近活跃排序），带名字、条数、最后一条时间。

    `allowed` 不为 None 时只返回其中的会话（任务授权边界）。
    """
    con = open_index(path)
    try:
        sql = "select conv, is_group, name, last_ts, count from conversations"
        clauses: list[str] = []
        params: list = []
        if allowed is not None:
            if not allowed:
                return {"ok": True, "count": 0, "conversations": []}
            clauses.append("cast(conv as text) in (" + ",".join("?" * len(allowed)) + ")")
            params.extend(sorted(allowed))
        if query:
            clauses.append("name like ? escape '\\'")
            params.append(f"%{_escape_like(query)}%")
        if group_only is True:
            clauses.append("is_group = 1")
        elif group_only is False:
            clauses.append("is_group = 0")
        if clauses:
            sql += " where " + " and ".join(clauses)
        sql += " order by last_ts desc limit ?"
        params.append(max(1, min(int(limit), MAX_LIMIT)))
        rows = con.execute(sql, params).fetchall()
        items = [
            {
                "conversation": str(row["conv"]),
                "isGroup": bool(row["is_group"]),
                "name": row["name"] or "",
                "count": int(row["count"] or 0),
                "lastTs": int(row["last_ts"] or 0),
                "lastTime": _iso(row["last_ts"]),
            }
            for row in rows
        ]
        return {"ok": True, "count": len(items), "conversations": items}
    finally:
        con.close()


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search(
    path: str | Path,
    keyword: str,
    conversation: str | None = None,
    since: int | None = None,
    until: int | None = None,
    limit: int = 30,
    offset: int = 0,
    group_only: bool | None = None,
    allowed: set[str] | None = None,
) -> dict:
    """按关键词搜消息正文。多个词用空格分隔 → **全部命中**（AND），不区分大小写。

    `allowed` 不为 None 时只在其中的会话里搜（任务授权边界）。
    """
    terms = [term for term in str(keyword or "").split() if term]
    if not terms:
        raise ValueError("keyword 不能为空")
    con = open_index(path)
    try:
        clauses = ["m.text like ? escape '\\'"] * len(terms)
        params: list = [f"%{_escape_like(term)}%" for term in terms]
        if allowed is not None:
            if not allowed:
                return {"ok": True, "keyword": keyword, "total": 0, "count": 0, "messages": []}
            clauses.append("cast(m.conv as text) in (" + ",".join("?" * len(allowed)) + ")")
            params.extend(sorted(allowed))
        if conversation:
            clauses.append("m.conv = ?")
            params.append(str(conversation))
        if since:
            clauses.append("m.ts >= ?")
            params.append(int(since))
        if until:
            clauses.append("m.ts <= ?")
            params.append(int(until))
        if group_only is True:
            clauses.append("m.is_group = 1")
        elif group_only is False:
            clauses.append("m.is_group = 0")
        where = " where " + " and ".join(clauses)
        total = con.execute(f"select count(*) from messages m{where}", params).fetchone()[0]
        sql = (
            "select m.msg_id, m.is_group, m.conv, m.sender_uid, m.sender_name, m.ts, m.text, m.kinds,"
            " c.name as conv_name,"
            " case when m.is_group = 0 and m.sender_uid <> m.conv then 1 else 0 end as is_self"
            " from messages m"
            " left join conversations c on c.conv = m.conv and c.is_group = m.is_group"
            f"{where} order by m.ts desc limit ? offset ?"
        )
        rows = con.execute(sql, params + [max(1, min(int(limit), MAX_LIMIT)), max(0, int(offset))]).fetchall()
        items = []
        for row in rows:
            conv_name = row["conv_name"] or (
                "群 " + str(row["conv"]) if row["is_group"] else "私聊 " + str(row["conv"])
            )
            sender = row["sender_name"] or ("我" if row["is_self"] else conv_name)
            items.append(
                {
                    # msgId 是 64 位整数，超过 JS 的 Number 精度上限（2^53），所以**一律输出字符串**
                    "msgId": str(row["msg_id"]),
                    "isGroup": bool(row["is_group"]),
                    "isSelf": bool(row["is_self"]),
                    "conversation": str(row["conv"]),
                    "conversationName": conv_name,
                    "senderName": sender,
                    "timestamp": int(row["ts"] or 0),
                    "time": _iso(row["ts"]),
                    "text": row["text"] or "",
                    "kinds": [kind for kind in str(row["kinds"] or "").split(",") if kind],
                }
            )
        return {"ok": True, "keyword": keyword, "total": int(total), "count": len(items), "messages": items}
    finally:
        con.close()


def context(
    path: str | Path,
    conversation: str,
    msg_id: int | None = None,
    before: int = 5,
    after: int = 5,
) -> dict:
    """取某条消息前后的上下文（按同一会话内的时间窗口）。"""
    con = open_index(path)
    try:
        anchor = None
        if msg_id is not None:
            anchor = con.execute(
                "select msg_id, is_group, conv, sender_uid, sender_name, ts, text, kinds"
                " from messages where msg_id = ? and conv = ? limit 1",
                (int(msg_id), str(conversation)),
            ).fetchone()
        if anchor is None:
            anchor = con.execute(
                "select msg_id, is_group, conv, sender_uid, sender_name, ts, text, kinds"
                " from messages where conv = ? order by ts desc limit 1",
                (str(conversation),),
            ).fetchone()
        if anchor is None:
            return {"ok": False, "error": f"会话 {conversation} 里没有消息，或 msgId 不属于该会话"}

        anchor_ts = int(anchor["ts"] or 0)
        is_group = int(anchor["is_group"])
        name_row = con.execute(
            "select name from conversations where conv = ? and is_group = ?", (str(conversation), is_group)
        ).fetchone()
        name = (name_row["name"] if name_row else None) or (("群 " + str(conversation)) if is_group else ("私聊 " + str(conversation)))

        def fetch(desc: bool, limit: int) -> list:
            order = "desc" if desc else "asc"
            comparator = "<=" if desc else ">="
            return con.execute(
                "select msg_id, is_group, conv, sender_uid, sender_name, ts, text, kinds from messages"
                f" where conv = ? and ts {comparator} ? order by ts {order} limit ?",
                (str(conversation), anchor_ts, int(limit) + 1),
            ).fetchall()

        rows = list(reversed(fetch(True, max(0, before)))) + fetch(False, max(0, after))
        seen: set = set()
        items = []
        for row in rows:
            key = (int(row["msg_id"]), int(row["is_group"]))
            if key in seen:
                continue
            seen.add(key)
            is_self = (not row["is_group"]) and str(row["sender_uid"] or "") != str(row["conv"])
            items.append(
                {
                    "msgId": str(row["msg_id"]),
                    "isGroup": bool(row["is_group"]),
                    "isSelf": bool(is_self),
                    "conversation": str(row["conv"]),
                    "conversationName": name,
                    "senderName": row["sender_name"] or ("我" if is_self else name),
                    "timestamp": int(row["ts"] or 0),
                    "time": _iso(row["ts"]),
                    "text": row["text"] or "",
                    "kinds": [kind for kind in str(row["kinds"] or "").split(",") if kind],
                    "isAnchor": int(row["msg_id"]) == int(anchor["msg_id"]),
                }
            )
        return {"ok": True, "conversation": str(conversation), "name": name, "count": len(items), "messages": items}
    finally:
        con.close()


def stats(path: str | Path) -> dict:
    """索引概览：有没有、多大、覆盖时间范围。"""
    path = Path(path)
    if not path.is_file():
        return {"ok": False, "error": "索引还没建，先跑 qq_sync", "indexPath": str(path)}
    con = open_index(path)
    try:
        row = con.execute("select count(*) as n, min(ts) as lo, max(ts) as hi from messages").fetchone()
        convs = con.execute("select count(*) from conversations").fetchone()[0]
        synced = _meta(con, "synced_at")
        source = _meta(con, "source")
        return {
            "ok": True,
            "indexPath": str(path),
            "messages": int(row["n"] or 0),
            "conversations": int(convs or 0),
            "firstTs": int(row["lo"] or 0),
            "firstTime": _iso(row["lo"]),
            "lastTs": int(row["hi"] or 0),
            "lastTime": _iso(row["hi"]),
            "syncedAt": synced,
            "source": source,
            "sizeBytes": path.stat().st_size,
        }
    finally:
        con.close()


def export_jsonl(path: str | Path, conversation: str, limit: int = 1000) -> str:
    """把一个会话的消息按时间正序导成 JSONL 文本（给模型当长上下文用）。"""
    con = open_index(path)
    try:
        rows = con.execute(
            "select msg_id, is_group, conv, sender_uid, sender_name, ts, text, kinds from messages"
            " where conv = ? order by ts asc limit ?",
            (str(conversation), max(1, min(int(limit), 5000))),
        ).fetchall()
        lines = [
            json.dumps(
                {
                    "msgId": str(row["msg_id"]),
                    "time": _iso(row["ts"]),
                    "sender": row["sender_name"] or row["sender_uid"] or "",
                    "text": row["text"] or "",
                    "kinds": [kind for kind in str(row["kinds"] or "").split(",") if kind],
                },
                ensure_ascii=False,
            )
            for row in rows
        ]
        return "\n".join(lines)
    finally:
        con.close()


__all__ = [
    "MAX_LIMIT",
    "context",
    "conversations",
    "export_jsonl",
    "index_path",
    "open_index",
    "parse_time",
    "search",
    "stats",
    "sync",
]
