"""从已解密的库里读消息与媒体（只读查询层）。

实测列位（QQ NT 9.9.35-52892）：

| 表 | 列 | 含义 |
| --- | --- | --- |
| `group_msg_table` / `c2c_msg_table` | `40001` | 消息 id |
| | `40010` | chatType（1 私聊 / 2 群聊 …） |
| | `40020` | 会话 uid（`u_…`） |
| | `40021` | 发送者 uid |
| | `40050` | 消息时间戳（epoch 秒） |
| | `40090` | 发送者显示名 |
| | `40800` | 消息体 protobuf（见 `msgbody`） |
| `recent_contact_v3_table` | `40021` | 会话 uid |
| | `40095` | 会话显示名 |
| | `40010` | 会话类型 |

媒体按 MD5 由 `media.MediaIndex` 落到本地文件；找不到就如实报 `found: false`。
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field
from pathlib import Path

from . import msgbody
from .media import MediaIndex, resolve_element

#: 消息表 → 是否群聊
TABLES = {"group_msg_table": True, "c2c_msg_table": False}

MEDIA_KINDS = ("image", "sticker", "video", "voice", "file")


@dataclass
class Message:
    msg_id: int
    is_group: bool
    conversation: str
    sender_uid: str
    sender_name: str
    timestamp: int
    elements: list = field(default_factory=list)

    @property
    def text(self) -> str:
        return msgbody.summarize(self.elements)["text"]

    def to_dict(self, index: MediaIndex | None = None) -> dict:
        media = [e for e in self.elements if e.kind in MEDIA_KINDS]
        payload = {
            "msgId": self.msg_id,
            "isGroup": self.is_group,
            "conversation": self.conversation,
            "senderUid": self.sender_uid,
            "senderName": self.sender_name,
            "timestamp": self.timestamp,
            "time": _iso(self.timestamp),
            "text": self.text,
            "elements": [e.to_dict() for e in self.elements],
        }
        if media:
            payload["media"] = [resolve_element(e, index) if index else e.to_dict() for e in media]
        return payload


def _iso(seconds: int | None) -> str | None:
    if not seconds:
        return None
    import datetime

    try:
        return datetime.datetime.fromtimestamp(seconds).strftime("%Y-%m-%d %H:%M:%S")
    except (OverflowError, OSError, ValueError):
        return None


def connect(db_path: str | Path) -> sqlite3.Connection:
    con = sqlite3.connect(f"file:{Path(db_path).as_posix()}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


def has_tables(db_path: str | Path) -> bool:
    try:
        con = connect(db_path)
        try:
            names = {r[0] for r in con.execute("select name from sqlite_master where type='table'")}
        finally:
            con.close()
        return "group_msg_table" in names or "c2c_msg_table" in names
    except Exception:
        return False


def load_conversations(db_path: str | Path, group_info_db: str | Path | None = None) -> dict:
    """会话名映射。返回 `{"byCode": {群号: …}, "byUid": {uid: …}}`。

    实测列义（踩过的坑，别再搞反）：

    * `group_msg_table`：`40020` = **发送者 uid**，`40021` = **群号**（整数）
    * `c2c_msg_table`  ：`40020` = 发送者 uid，`40021` = **对方 uid**（会话键）
    * `recent_contact_v3_table`：`40020`/`40021` 在私聊里都是对方 uid；
      群聊里 `40021` 是群号；名字在 `40094`（群名/备注），其次 `40095`（昵称）、`40093`（别名）

    所以群聊要按**群号**join、私聊按 **uid** join，不能混用同一列。
    """
    by_code: dict[str, dict] = {}
    by_uid: dict[str, dict] = {}
    con = connect(db_path)
    try:
        try:
            rows = con.execute(
                'select "40020","40021","40010","40094","40095","40093" from recent_contact_v3_table'
            ).fetchall()
        except sqlite3.Error:
            rows = []
        for row in rows:
            chat_type = row[2]
            name = next((str(v) for v in (row[3], row[4], row[5]) if v), "")
            entry = {
                "name": name,
                "chatType": chat_type,
                "kind": "group" if chat_type == 2 else ("friend" if chat_type == 1 else "other"),
            }
            if chat_type == 2 and row[1] is not None:
                by_code[str(row[1])] = {"code": str(row[1]), **entry}
            for uid in (row[0], row[1]):
                if isinstance(uid, str) and uid:
                    by_uid.setdefault(uid, {"uid": uid, **entry})
    finally:
        con.close()

    # 群名兜底：recent_contact 只保留最近若干会话，历史群名从 group_info.db 补
    # （实测 `group_list.60007` 才是群名；`60004` 是群主 uin，别取错）
    if group_info_db:
        try:
            gi = connect(group_info_db)
            try:
                for row in gi.execute('select "60001","60007","60004" from group_list'):
                    if row[0] is None:
                        continue
                    name = str(row[1] or "").strip()
                    if not name:
                        continue
                    by_code.setdefault(
                        str(row[0]),
                        {"code": str(row[0]), "name": name, "kind": "group", "chatType": 2, "owner": row[2]},
                    )
            finally:
                gi.close()
        except Exception:
            pass
    return {"byCode": by_code, "byUid": by_uid}


def resolve_conversation(maps: dict, key: str, is_group: bool) -> dict:
    """按群号（群聊）或 uid（私聊）取会话信息。"""
    if not maps:
        return {}
    table = maps.get("byCode" if is_group else "byUid") or {}
    entry = table.get(str(key))
    if entry:
        return entry
    other = maps.get("byUid" if is_group else "byCode") or {}
    return other.get(str(key), {})


def group_info_sibling(db_path: str | Path) -> Path | None:
    """找同目录下解密好的 `group_info_plain.db`（群名兜底用）。"""
    path = Path(db_path)
    candidate = path.with_name(path.name.replace("nt_msg_plain", "group_info_plain"))
    return candidate if candidate.is_file() else None


def load_member_names(group_info_db: str | Path | None) -> dict[str, dict[str, str]]:
    """群号 → {成员 uid: 群名片}。

    实测 `group_info.db.group_member3`：`1000` = 成员 uid、`64023` = 群名片/昵称、
    `1002` = QQ 号、`60001` = 群号。消息行里 `40090` 为空时用它补发送者名字。
    """
    out: dict[str, dict[str, str]] = {}
    if not group_info_db:
        return out
    try:
        con = connect(group_info_db)
    except Exception:
        return out
    try:
        for row in con.execute('select "60001","1000","64023","1002" from group_member3'):
            group, uid, card, uin = row[0], row[1], row[2], row[3]
            if not uid:
                continue
            name = str(card or "").strip() or (str(uin) if uin else "")
            if not name:
                continue
            out.setdefault(str(group), {})[str(uid)] = name
    except sqlite3.Error:
        pass
    finally:
        con.close()
    return out


def recent_messages(db_path: str | Path, limit: int = 20, tables: tuple[str, ...] = ("group_msg_table", "c2c_msg_table")) -> dict:
    """按时间倒序取最近的消息，带会话名与解析后的内容。

    只遍历两张消息表里各自最新的若干条再合并排序，避免把 3 万条全解一遍。
    """
    maps = load_conversations(db_path, group_info_db=group_info_sibling(db_path))
    members = load_member_names(group_info_sibling(db_path))
    collected: list[Message] = []
    for table in tables:
        if table not in TABLES:
            continue
        tail = list(iter_messages(db_path, table))
        collected.extend(tail[-max(limit, 1) * 3 :])
    collected.sort(key=lambda m: (m.timestamp, m.msg_id))
    chosen = collected[-max(limit, 1) :]

    items = []
    for message in reversed(chosen):  # 最新在前
        meta = resolve_conversation(maps, message.conversation, message.is_group)
        sender = message.sender_name or members.get(message.conversation, {}).get(message.sender_uid, "")
        items.append(
            {
                "msgId": message.msg_id,
                "isGroup": message.is_group,
                "conversation": message.conversation,
                "conversationName": meta.get("name") or ("群聊 " + message.conversation if message.is_group else message.conversation),
                "senderUid": message.sender_uid,
                "senderName": sender,
                "timestamp": message.timestamp,
                "time": _iso(message.timestamp),
                "text": message.text,
                "kinds": sorted({e.kind for e in message.elements}),
                "elements": [e.to_dict() for e in message.elements],
            }
        )
    return {
        "ok": True,
        "count": len(items),
        "conversationsKnown": len(maps.get("byCode", {})) + len(maps.get("byUid", {})),
        "messages": items,
    }


def counts(db_path: str | Path) -> dict:
    """各表条数（轻量体检用）。"""
    out: dict[str, int] = {}
    con = connect(db_path)
    try:
        for table in TABLES:
            try:
                out[table] = con.execute(f'select count(*) from "{table}"').fetchone()[0]
            except sqlite3.Error:
                out[table] = 0
    finally:
        con.close()
    return out


def iter_messages(
    db_path: str | Path,
    table: str,
    conversation: str | None = None,
    since: int | None = None,
    until: int | None = None,
    limit: int = 0,
    offset: int = 0,
):
    """按时间升序迭代消息。

    会话键统一取 `40021`：群聊是**群号**，私聊是**对方 uid**（`40020` 是发送者 uid，别搞反）。
    """
    if table not in TABLES:
        raise ValueError(f"未知消息表：{table}")
    is_group = TABLES[table]
    sql = f'select "40001","40021","40020","40090","40050","40800" from "{table}"'
    clauses: list[str] = []
    params: list = []
    if conversation:
        clauses.append('cast("40021" as text) = ?')
        params.append(str(conversation))
    if since:
        clauses.append('"40050" >= ?')
        params.append(int(since))
    if until:
        clauses.append('"40050" <= ?')
        params.append(int(until))
    if clauses:
        sql += " where " + " and ".join(clauses)
    sql += ' order by "40050" asc, "40001" asc'
    if limit > 0:
        sql += " limit ? offset ?"
        params += [int(limit), int(offset)]

    con = connect(db_path)
    try:
        for row in con.execute(sql, params):
            body = row[5]
            elements = msgbody.parse_body(body) if body else []
            yield Message(
                msg_id=row[0],
                is_group=is_group,
                conversation=str(row[1] or ""),
                sender_uid=str(row[2] or ""),
                sender_name=str(row[3] or ""),
                timestamp=int(row[4] or 0),
                elements=elements,
            )
    finally:
        con.close()


def collect_media(
    db_path: str | Path,
    index: MediaIndex | None = None,
    kinds: tuple[str, ...] = MEDIA_KINDS,
    conversation: str | None = None,
    limit: int = 200,
    offset: int = 0,
    only_found: bool = False,
    allowed: set[str] | None = None,
) -> dict:
    """收集消息里的媒体元素，并解析到本地文件。

    返回结构化结果：按种类计数、命中率、以及逐条明细（含本地路径）。

    `allowed` 不为 None 时只收这些会话里的媒体（任务授权边界）。
    """
    conversations = load_conversations(db_path, group_info_db=group_info_sibling(db_path))
    wanted = set(kinds)
    items: list[dict] = []
    scanned = 0
    stats: dict[str, dict] = {kind: {"total": 0, "found": 0} for kind in MEDIA_KINDS}
    truncated = False

    for table in TABLES:
        if len(items) >= limit and limit > 0:
            break
        for message in iter_messages(db_path, table, conversation=conversation):
            if allowed is not None and str(message.conversation) not in allowed:
                continue
            scanned += 1
            for element in message.elements:
                if element.kind not in wanted:
                    continue
                stats.setdefault(element.kind, {"total": 0, "found": 0})
                stats[element.kind]["total"] += 1
                resolved = resolve_element(element, index) if index else element.to_dict()
                found = bool(resolved.get("local", {}).get("found"))
                if found:
                    stats[element.kind]["found"] += 1
                if only_found and not found:
                    continue
                if offset > 0:
                    offset -= 1
                    continue
                if limit > 0 and len(items) >= limit:
                    truncated = True
                    break
                meta = resolve_conversation(conversations, message.conversation, message.is_group)
                items.append(
                    {
                        "conversation": message.conversation,
                        "conversationName": meta.get("name") or message.conversation,
                        "isGroup": message.is_group,
                        "senderName": message.sender_name,
                        "time": _iso(message.timestamp),
                        "timestamp": message.timestamp,
                        "msgId": message.msg_id,
                        **resolved,
                    }
                )
    return {
        "scannedMessages": scanned,
        "mediaItems": len(items),
        "truncated": truncated,
        "stats": stats,
        "conversationsKnown": len(conversations.get("byCode", {})) + len(conversations.get("byUid", {})),
        "items": items,
    }
