"""任务级授权与审计（两个 QQ 插件共用）。

设计原则：

* **默认拒绝**：没有授权文件 = 什么都查不到。
* **授权不在模型手里**：模型工具只能*消费*授权，不能创建。授权由
  `D:\\ds_work\\dsh-qq\\scope\\grant.mjs` 这个独立命令行写出来，属于「人工动作」。
* **过期即失效**：每个授权带 `expiresAt`，到点自动作废，不需要手动撤销。
* **可审计**：每次真正读到数据都往 `qq-scope-audit.jsonl` 追加一行。

授权文件（默认 `~/.dsh/qq-scope.json`，可用 `QQ_SCOPE_FILE` 覆盖）：

    {
      "task": "下载量子力学群文件",
      "groups": ["930599350"],
      "conversations": ["u_xxx"],
      "createdAt": 1793890000,
      "expiresAt": 1793893600
    }
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path


def scope_path() -> Path:
    override = os.environ.get("QQ_SCOPE_FILE")
    if override:
        return Path(override)
    return Path.home() / ".dsh" / "qq-scope.json"


def audit_path() -> Path:
    return scope_path().parent / "qq-scope-audit.jsonl"


def load_scope() -> dict | None:
    """读当前授权。没有、坏了、过期了都返回 None（fail closed）。"""
    path = scope_path()
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(payload, dict):
        return None
    try:
        expires_at = int(payload.get("expiresAt") or 0)
    except (TypeError, ValueError):
        return None
    if expires_at <= int(time.time()):
        return None
    return payload


def describe() -> dict:
    """给工具回显用：当前授权是什么、还剩多久。"""
    payload = load_scope()
    if payload is None:
        return {
            "granted": False,
            "reason": "没有有效授权（或已过期）。用 qq-scope 的 grant 命令授权一次再查。",
            "scopeFile": str(scope_path()),
        }
    return {
        "granted": True,
        "task": payload.get("task", ""),
        "groups": [str(x) for x in payload.get("groups", [])],
        "conversations": [str(x) for x in payload.get("conversations", [])],
        "expiresAt": int(payload.get("expiresAt", 0)),
        "remainingSeconds": max(0, int(payload.get("expiresAt", 0)) - int(time.time())),
        "scopeFile": str(scope_path()),
    }


def discover_enabled() -> bool:
    """是否处于「仅发现」模式：只能看群名/会话名，**不能读消息内容**。"""
    payload = load_scope()
    if payload is None:
        return False
    return bool(payload.get("discover"))


def allowed_conversations() -> set[str]:
    """允许的会话集合。群聊是群号，私聊是对方 uid。"""
    payload = load_scope()
    if payload is None:
        return set()
    allowed = {str(x) for x in payload.get("groups", []) if str(x).strip()}
    allowed |= {str(x) for x in payload.get("conversations", []) if str(x).strip()}
    return allowed


def ensure_conversation(conversation: str) -> None:
    """会话不在授权范围内就抛错，错误信息要能指导下一步。"""
    allowed = allowed_conversations()
    if not allowed:
        raise PermissionError(
            "没有有效授权，已拒绝访问。先让人执行："
            "node D:\\ds_work\\dsh-qq\\scope\\grant.mjs --groups <群号> --minutes 30 --task \"本次任务\""
        )
    if str(conversation) not in allowed:
        raise PermissionError(
            f"会话 {conversation} 不在本次任务授权范围内（允许：{', '.join(sorted(allowed))}）。"
            "需要的话重新授权。"
        )


def audit(action: str, **fields) -> None:
    """追加一条审计记录。写失败不影响主流程。"""
    record = {"at": time.strftime("%Y-%m-%d %H:%M:%S"), "action": action}
    record.update({k: v for k, v in fields.items() if v is not None})
    try:
        path = audit_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    except OSError:
        pass


__all__ = [
    "allowed_conversations",
    "audit",
    "audit_path",
    "describe",
    "discover_enabled",
    "ensure_conversation",
    "load_scope",
    "scope_path",
]
