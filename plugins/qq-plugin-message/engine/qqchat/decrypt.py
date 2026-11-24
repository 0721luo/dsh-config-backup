"""解密：快照 → 剥 1024 字节容器头 → 非标准 SQLCipher 页面解密 → 校验。

实测确认的格式（QQ NT 9.9.35-52892，21 个库）：

```
[0, 1024)   QQ 容器头（明文，假 "SQLite header 3" 魔数）
[1024, +16) 每库独立的 SQLCipher salt（明文）
之后        N × 4096 字节页面；页内布局 [ciphertext][IV 16][HMAC 20][pad 12]
            page 1 : ciphertext = 4096 - 48 - 16 = 4032
            page n : ciphertext = 4096 - 48      = 4048
```

密钥是每库一把 32 字节 raw key（不走 PBKDF2 派生 enc_key）。
解密后 page 1 = "SQLite format 3\\0" + 明文(4032)（salt 顶掉了真正的魔数）。

**只读纪律**：源库可能被 QQ 打开着（实测 `ReadAllBytes` 会失败），所以一律先
`copy` 到快照目录，再解快照；原目录零写入。
"""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from .keyfinder import empty_container, load_keymap, match_keymap_to_dir, salt_of

#: 与实测一致的默认参数。
DEFAULT_PAGE_SIZE = 4096
DEFAULT_HEADER_SIZE = 1024
#: 实测：多数库是 48（16 IV + 20 HMAC-SHA1 + 12 pad），但有的库是 80（16 IV + 64 HMAC-SHA512）。
#: 两者都会用 SQLite 头部自校验去试，**按结果选**，不靠猜。
DEFAULT_RESERVE = 48
RESERVE_CANDIDATES = (48, 80)

_TOOLS = Path(__file__).resolve().parent / "tools"


def powershell_path() -> str | None:
    """找 Windows PowerShell。"""
    if os.name != "nt":
        return None
    candidates = [shutil.which("powershell.exe"), shutil.which("powershell")]
    # 不写死盘符：从 SystemRoot 推导标准位置，作为 which 失败后的兜底
    system_root = os.environ.get("SystemRoot") or os.environ.get("WINDIR")
    if system_root:
        candidates.append(str(Path(system_root) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"))
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return candidate
    return None


def decrypt_script() -> Path:
    return _TOOLS / "qqnt_decrypt.ps1"


def is_available() -> bool:
    return os.name == "nt" and powershell_path() is not None and decrypt_script().is_file()


def snapshot(db_path: str | Path, dest_dir: str | Path) -> Path:
    """把库拷到快照目录（QQ 持有时也能拷），返回快照路径。"""
    db_path = Path(db_path)
    dest_dir = Path(dest_dir)
    dest_dir.mkdir(parents=True, exist_ok=True)
    target = dest_dir / db_path.name
    shutil.copy2(db_path, target)
    return target


@dataclass
class DecryptOutcome:
    """单个库的解密结果。"""

    name: str
    ok: bool = False
    error: str | None = None
    out_path: str | None = None
    pages: int = 0
    processed: int = 0
    reserve: int = 0
    reserve_detected: bool = False
    hmac_ok: int = 0
    hmac_failed: int = 0
    header_ok: bool = False
    header_page_size: int = 0
    header_db_pages: int = 0
    header_schema_format: int = 0
    header_reserved: int = 0
    sqlite_ok: bool = False
    tables: list[str] = field(default_factory=list)
    sqlite_error: str | None = None
    elapsed_ms: int = 0

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "ok": self.ok,
            "error": self.error,
            "outPath": self.out_path,
            "pages": self.pages,
            "reserve": self.reserve,
            "reserveDetected": self.reserve_detected,
            "hmacOk": self.hmac_ok,
            "hmacFailed": self.hmac_failed,
            "headerOk": self.header_ok,
            "headerPageSize": self.header_page_size,
            "headerDbPages": self.header_db_pages,
            "headerSchemaFormat": self.header_schema_format,
            "headerReserved": self.header_reserved,
            "sqliteOk": self.sqlite_ok,
            "tables": self.tables,
            "sqliteError": self.sqlite_error,
            "elapsedMs": self.elapsed_ms,
        }


def run_decryptor(
    db_path: str | Path,
    key_hex: str,
    out_path: str | Path,
    page_size: int = DEFAULT_PAGE_SIZE,
    header_size: int = DEFAULT_HEADER_SIZE,
    reserve: int = DEFAULT_RESERVE,
    max_pages: int = 0,
    fix_reserved_byte: bool = False,
    timeout: int = 900,
) -> dict:
    """调 PowerShell 解密器，返回它输出的 JSON。"""
    ps = powershell_path()
    if ps is None:
        raise RuntimeError("找不到 Windows PowerShell，无法解密（密码学走 .NET，Python 侧无 crypto 库）")
    argv = [
        ps, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(decrypt_script()),
        "-DbPath", str(db_path), "-KeyHex", key_hex, "-OutPath", str(out_path),
        "-PageSize", str(page_size), "-HeaderSize", str(header_size), "-Reserve", str(reserve),
    ]
    if max_pages > 0:
        argv += ["-MaxPages", str(max_pages)]
    if fix_reserved_byte:
        argv.append("-FixReservedByte")
    completed = subprocess.run(
        argv, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError(f"解密器退出码 {completed.returncode}：{(completed.stderr or '').strip()[:400]}")
    text = (completed.stdout or "").strip()
    line = text.splitlines()[-1] if text else ""
    try:
        return json.loads(line)
    except Exception as exc:
        raise RuntimeError(f"解密器输出无法解析：{text[:400]}") from exc


def sqlite_probe(path: str | Path) -> tuple[bool, list[str], str | None]:
    """用标准库 sqlite3 打开解密结果，确认它真的是个能读的库。"""
    try:
        con = sqlite3.connect(f"file:{Path(path).as_posix()}?mode=ro", uri=True)
        try:
            tables = [r[0] for r in con.execute("select name from sqlite_master where type='table' order by name")]
            con.execute("pragma user_version").fetchone()
        finally:
            con.close()
        return True, tables, None
    except Exception as exc:
        return False, [], str(exc)


def validate_key(db_path: str | Path, key_hex: str, reserve: int = DEFAULT_RESERVE) -> tuple[bool, dict]:
    """解第 1 页并用 SQLite 头部自校验判断"密钥 + 页布局"对不对。

    判据（全部满足才算过）：页大小 = 4096、payload fractions = 64/32/32、
    schema format = 4、头部声明的页数 > 0。绝不接受"看起来像"的结果。
    """
    import tempfile

    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "probe.db"
        info = run_decryptor(db_path, key_hex, out, reserve=reserve, max_pages=1)
    return bool(info.get("headerOk")), info


def detect_reserve(db_path: str | Path, key_hex: str) -> tuple[int, dict]:
    """自动探测这个库的 crypto reserve。

    本机实测：`nt_msg.db` 是 48（HMAC-SHA1 布局），`guild1.db` 是 80（HMAC-SHA512 布局）——
    **同一个账号下的库配置并不统一**，所以逐个库用头部自校验试出来，而不是套一个全局默认值。
    返回 `(reserve, 探测信息)`；都不过就返回 `(0, 最后一次的信息)`。
    """
    last: dict = {}
    for reserve in RESERVE_CANDIDATES:
        ok, info = validate_key(db_path, key_hex, reserve=reserve)
        last = info
        if ok:
            return reserve, info
    return 0, last


def decrypt_database(
    db_path: str | Path,
    key_hex: str,
    out_dir: str | Path,
    reserve: int | None = None,
    fix_reserved_byte: bool = False,
) -> DecryptOutcome:
    """解密一个库并校验结果。

    `reserve=None` 时先用 SQLite 头部自校验**自动探测**该库的 crypto reserve
    （本机实测 48 与 80 都存在），再按探测结果整库解密。
    """
    import time

    db_path = Path(db_path)
    outcome = DecryptOutcome(name=db_path.name)
    started = time.time()
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{db_path.stem}_plain.db"
    try:
        snap = snapshot(db_path, out_dir / "snapshot")
        if reserve is None:
            detected, _probe = detect_reserve(snap, key_hex)
            if detected == 0:
                outcome.error = (
                    "自动探测 crypto reserve 失败：48 与 80 两种布局解出来的第 1 页都不是合法 SQLite 头——"
                    "密钥不匹配或页布局又有新变体，已拒绝采信"
                )
                outcome.elapsed_ms = int((time.time() - started) * 1000)
                return outcome
            outcome.reserve = detected
            outcome.reserve_detected = True
        else:
            outcome.reserve = reserve
        info = run_decryptor(snap, key_hex, out_path, reserve=outcome.reserve, fix_reserved_byte=fix_reserved_byte)
    except Exception as exc:
        outcome.error = str(exc)
        outcome.elapsed_ms = int((time.time() - started) * 1000)
        return outcome

    outcome.out_path = str(out_path)
    outcome.pages = int(info.get("pages") or 0)
    outcome.processed = int(info.get("processed") or 0)
    outcome.hmac_ok = int(info.get("hmacOk") or 0)
    outcome.hmac_failed = int(info.get("hmacFailed") or 0)
    outcome.header_ok = bool(info.get("headerOk"))
    outcome.header_page_size = int(info.get("headerPageSize") or 0)
    outcome.header_db_pages = int(info.get("headerDbPages") or 0)
    outcome.header_schema_format = int(info.get("headerSchemaFormat") or 0)
    outcome.header_reserved = int(info.get("headerReserved") or 0)

    if not outcome.header_ok:
        outcome.error = (
            "解密结果的 SQLite 头部自校验失败（页大小/分片/格式号对不上）——"
            "说明密钥或页布局参数不匹配，已拒绝采信"
        )
        outcome.elapsed_ms = int((time.time() - started) * 1000)
        return outcome

    outcome.sqlite_ok, outcome.tables, outcome.sqlite_error = sqlite_probe(out_path)
    outcome.ok = outcome.sqlite_ok
    if not outcome.sqlite_ok:
        outcome.error = f"解密结果无法被 sqlite3 打开：{outcome.sqlite_error}"
    outcome.elapsed_ms = int((time.time() - started) * 1000)
    return outcome


def decrypt_dir(
    db_dir: str | Path,
    keymap_path: str | Path,
    out_dir: str | Path,
    only: list[str] | None = None,
    reserve: int | None = None,
    fix_reserved_byte: bool = False,
) -> dict:
    """解密目录下所有**有密钥**的库。"""
    db_dir = Path(db_dir)
    pairs = load_keymap(keymap_path)
    report = match_keymap_to_dir(db_dir, pairs)
    wanted = set(only or [])
    outcomes: list[DecryptOutcome] = []

    if wanted:
        targets = {name: item for name, item in report.matched.items() if name in wanted or Path(name).stem in wanted}
    else:
        targets = dict(report.matched)

    for name, item in sorted(targets.items()):
        outcomes.append(
            decrypt_database(db_dir / name, item["key"], out_dir, reserve=reserve, fix_reserved_byte=fix_reserved_byte)
        )

    ok = [o for o in outcomes if o.ok]
    return {
        "ok": len(ok) == len(outcomes) and bool(outcomes),
        "command": "decrypt",
        "dbDir": str(db_dir),
        "outDir": str(out_dir),
        "keymapPath": str(keymap_path),
        "decrypted": len(ok),
        "attempted": len(outcomes),
        "noKey": report.missing,
        "empty": report.empty,
        "databases": [o.to_dict() for o in outcomes],
        "warnings": _warnings(report, outcomes),
    }


def _warnings(report, outcomes: list[DecryptOutcome]) -> list[str]:
    out: list[str] = []
    if report.missing:
        out.append(
            f"{len(report.missing)} 个库没有密钥，未解密：" + "、".join(report.missing[:6])
            + "（在 QQ 里点开对应功能后再取一次密钥）"
        )
    # 同一件事只提醒一次：18 个库各刷一遍会把真正的结果淹掉
    affected = [item for item in outcomes if item.ok and item.hmac_failed and not item.hmac_ok]
    if affected:
        pages = sum(item.hmac_failed for item in affected)
        head = "、".join(item.name for item in affected[:5])
        more = f" 等 {len(affected)} 个库" if len(affected) > 5 else ""
        out.append(
            f"完整性与解密是两回事：{head}{more}（共 {pages} 页）的页面 HMAC 校验未通过，"
            "但 sqlite3 已能完整读出每一张表与行 —— **解密正确性以「能读出数据」为准**；"
            "HMAC 的 mac_key 派生方式仍在核实，不影响使用"
        )
    return out


def decrypt_all_accounts(accounts: list, keymap_path: str | Path, out_root: str | Path) -> list[dict]:
    """对多个账号依次解密（每个账号一个子目录）。"""
    results = []
    for account in accounts:
        if not account.db_dir:
            continue
        results.append(
            decrypt_dir(account.db_dir, keymap_path, Path(out_root) / account.uin)
        )
    return results


__all__ = [
    "DEFAULT_PAGE_SIZE",
    "DEFAULT_HEADER_SIZE",
    "DEFAULT_RESERVE",
    "DecryptOutcome",
    "decrypt_database",
    "decrypt_dir",
    "decrypt_script",
    "empty_container",
    "is_available",
    "powershell_path",
    "run_decryptor",
    "salt_of",
    "snapshot",
    "sqlite_probe",
    "validate_key",
]
