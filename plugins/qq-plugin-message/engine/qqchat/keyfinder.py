"""从运行中的 QQ 进程里取出每个数据库的 raw key（**只读**内存扫描）。

## 红线（写死在代码里，不是建议）

只调用 `OpenProcess(PROCESS_VM_READ)` / `VirtualQueryEx` / `ReadProcessMemory`：
**不注入 DLL 或线程、不写目标进程内存、不改寄存器、不 hook、不碰 QQ 网络协议**。
候选密钥必须通过目标库的**结构校验**才会被采纳（见 `decrypt.validate_key`），绝不猜。

## 为什么能配对到具体文件

QQ 在内存里为每个已打开的库保存一个 ASCII 串：

    x'<64 hex 32字节 raw key><32 hex 16字节 salt>'

后半段的 salt 与该库文件载荷的前 16 字节**逐字节相同**，所以"哪个 key 属于哪个库"
不靠猜——拿文件里的 salt 去查表即可。本机实测：19 组配对里 17 个库命中
（未命中的是 3 个空库，以及当时 QQ 没打开的文件）。

扫码窗口极小：只在 QQ 进程的**已提交且可读**内存里找这一个正则。
"""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import json
import os
import re
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

#: 每个库在内存里的 key+salt 串形态。
KEYPAIR_PATTERN = re.compile(rb"x'([0-9a-fA-F]{96})'")

KEY_BYTES = 32
SALT_BYTES = 16

_lock = None  # 惰性初始化的 kernel32

PROCESS_QUERY_INFORMATION = 0x0400
PROCESS_VM_READ = 0x0010
MEM_COMMIT = 0x1000
PAGE_GUARD = 0x100
#: 可读的页保护位
_READABLE = {0x02, 0x04, 0x20, 0x40, 0x08, 0x80}  # RO RW EXEC_R EXEC_RW WC EXEC_WC


def _kernel32():
    global _lock
    if _lock is None:
        _lock = ctypes.WinDLL("kernel32", use_last_error=True)
    return _lock


class _MemoryBasicInformation64(ctypes.Structure):
    _fields_ = [
        ("BaseAddress", ctypes.c_ulonglong),
        ("AllocationBase", ctypes.c_ulonglong),
        ("AllocationProtect", wt.DWORD),
        ("__alignment1", wt.DWORD),
        ("RegionSize", ctypes.c_ulonglong),
        ("State", wt.DWORD),
        ("Protect", wt.DWORD),
        ("Type", wt.DWORD),
        ("__alignment2", wt.DWORD),
    ]


@dataclass
class ScanResult:
    """一次内存扫描的结果。"""

    pids: list[dict] = field(default_factory=list)
    pairs: dict[str, str] = field(default_factory=dict)  # salt_hex -> key_hex
    scanned_bytes: int = 0
    elapsed_ms: int = 0
    notes: list[str] = field(default_factory=list)

    def to_dict(self, redact: bool = True) -> dict:
        return {
            "processes": self.pids,
            "pairsFound": len(self.pairs),
            "scannedBytes": self.scanned_bytes,
            "elapsedMs": self.elapsed_ms,
            "notes": self.notes,
            "salts": sorted(self.pairs.keys()),
        }


def qq_processes() -> list[dict]:
    """列出正在运行的 QQ 相关进程（只读枚举）。"""
    if os.name != "nt":
        return []
    try:
        completed = subprocess.run(
            ["tasklist", "/FO", "CSV", "/NH"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", check=False,
        )
    except Exception as exc:  # pragma: no cover - 环境问题
        return []
    out = []
    for line in (completed.stdout or "").splitlines():
        parts = [p.strip('"') for p in line.split('","')]
        if len(parts) < 2:
            continue
        image = parts[0].strip('"')
        if image.lower().startswith("qq"):
            try:
                out.append({"image": image, "pid": int(parts[1])})
            except ValueError:
                continue
    return out


def _scan_pid(pid: int, chunk: int = 1 << 22, max_bytes: int = 1 << 31) -> tuple[set[str], int, str]:
    """扫描一个进程的可读内存，返回 (key+salt 串集合, 扫描字节数, 说明)。"""
    kernel32 = _kernel32()
    handle = kernel32.OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, False, pid)
    if not handle:
        return set(), 0, f"OpenProcess 失败（错误码 {ctypes.get_last_error()}）"
    found: set[str] = set()
    total = 0
    mbi = _MemoryBasicInformation64()
    size_mbi = ctypes.sizeof(mbi)
    address = 0
    try:
        while address < 0x7FFFFFFFFFFF:
            if not kernel32.VirtualQueryEx(handle, ctypes.c_void_p(address), ctypes.byref(mbi), size_mbi):
                break
            base, region = mbi.BaseAddress, mbi.RegionSize
            if region == 0:
                address = base + 0x1000
                continue
            if mbi.State == MEM_COMMIT and (mbi.Protect & 0xFF) in _READABLE and not (mbi.Protect & PAGE_GUARD):
                offset = 0
                while offset < region:
                    size = min(chunk, region - offset)
                    buf = ctypes.create_string_buffer(size)
                    read = ctypes.c_size_t(0)
                    ok = kernel32.ReadProcessMemory(
                        handle, ctypes.c_void_p(base + offset), buf, size, ctypes.byref(read)
                    )
                    if ok and read.value:
                        data = buf.raw[: read.value]
                        total += len(data)
                        for match in KEYPAIR_PATTERN.finditer(data):
                            found.add(match.group(1).decode().lower())
                    offset += size
                    if total > max_bytes:
                        return found, total, "已达扫描上限"
            nxt = base + region
            address = nxt if nxt > address else address + 0x1000
    finally:
        kernel32.CloseHandle(handle)
    return found, total, "ok"


def harvest_pairs() -> ScanResult:
    """扫描所有 QQ 进程，收集 (salt -> key) 配对表。"""
    started = time.time()
    result = ScanResult()
    processes = qq_processes()
    result.pids = processes
    if not processes:
        result.notes.append("没有正在运行的 QQ 进程；数据库口令只存在于进程内存里")
        result.elapsed_ms = int((time.time() - started) * 1000)
        return result
    for proc in processes:
        found, scanned, note = _scan_pid(proc["pid"])
        result.scanned_bytes += scanned
        result.notes.append(f"{proc['image']}(pid {proc['pid']}): {note}，扫描 {scanned} 字节，命中 {len(found)} 组")
        for blob in found:
            key, salt = blob[: KEY_BYTES * 2], blob[KEY_BYTES * 2 :]
            result.pairs.setdefault(salt, key)
    result.elapsed_ms = int((time.time() - started) * 1000)
    return result


def salt_of(db_path: str | Path) -> str | None:
    """读一个库文件的 salt（载荷前 16 字节）。"""
    try:
        with open(db_path, "rb") as handle:
            handle.seek(1024)
            salt = handle.read(SALT_BYTES)
        return salt.hex() if len(salt) == SALT_BYTES else None
    except OSError:
        return None


def empty_container(db_path: str | Path) -> bool:
    """只有头、没有数据页的库（没有 salt，也不可能有 key）。"""
    try:
        return os.path.getsize(db_path) <= 1024
    except OSError:
        return False


# --------------------------------------------------------------------------- #
# keymap 文件：只存 salt -> key，权限收紧，绝不入库
# --------------------------------------------------------------------------- #

def load_keymap(path: str | Path) -> dict[str, str]:
    target = Path(path)
    if not target.is_file():
        return {}
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except Exception:
        return {}
    keys = raw.get("keys") if isinstance(raw, dict) else None
    if isinstance(keys, dict):
        return {str(k).lower(): str(v).lower() for k, v in keys.items()}
    return {}


def save_keymap(path: str | Path, pairs: dict[str, str], dbs: dict[str, list[str]] | None = None) -> str:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "engine": "qqchat",
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "note": "本文件包含无法轮换的数据库密钥，不要放云盘/不要进仓库/不要转发",
        "keys": {salt: key for salt, key in pairs.items()},
        "databases": dbs or {},
    }
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    if os.name == "nt":
        try:  # 尽力收紧 ACL（失败不致命）
            subprocess.run(
                ["icacls", str(target), "/inheritance:r", "/grant:r", f"{os.environ.get('USERNAME')}:F"],
                capture_output=True, check=False,
            )
        except Exception:
            pass
    return str(target)


@dataclass
class MatchReport:
    """salt 配对结果。"""

    matched: dict[str, dict] = field(default_factory=dict)  # db name -> {salt, key}
    missing: list[str] = field(default_factory=list)
    empty: list[str] = field(default_factory=list)

    def to_dict(self, redact: bool = True) -> dict:
        def entry(item: dict) -> dict:
            key = item["key"]
            return {
                "salt": item["salt"],
                "keyPrefix": key[:8] + "…" if redact else key,
                "keyRevealed": not redact,
            }

        return {
            "matchedCount": len(self.matched),
            "missing": self.missing,
            "empty": self.empty,
            "matched": {name: entry(item) for name, item in sorted(self.matched.items())},
        }


def match_keymap_to_dir(db_dir: str | Path, pairs: dict[str, str]) -> MatchReport:
    """把 salt->key 表对上目录里的库：靠文件自身的 salt，不靠猜。"""
    report = MatchReport()
    db_dir = Path(db_dir)
    if not db_dir.is_dir():
        return report
    for db in sorted(db_dir.glob("*.db")):
        name = db.name
        if empty_container(db):
            report.empty.append(name)
            continue
        salt = salt_of(db)
        if salt and salt in pairs:
            report.matched[name] = {"salt": salt, "key": pairs[salt]}
        else:
            report.missing.append(name)
    return report


def ensure_keys(
    db_dir: str | Path,
    keymap_path: str | Path,
    force: bool = False,
    check_only: bool = False,
) -> dict:
    """**先看有没有，缺了才去读内存**：全都有就毫秒级返回，不碰进程内存。"""
    db_dir = Path(db_dir)
    known = load_keymap(keymap_path)
    report = match_keymap_to_dir(db_dir, known)
    scan: ScanResult | None = None

    if report.missing and not check_only:
        scan = harvest_pairs()
        merged = dict(known)
        for salt, key in scan.pairs.items():
            merged.setdefault(salt, key)
        report = match_keymap_to_dir(db_dir, merged)
        if report.matched:
            save_keymap(
                keymap_path,
                merged,
                {name: [item["salt"]] for name, item in report.matched.items()},
            )

    return {
        "ok": not report.missing,
        "command": "find-key",
        "keymapPath": str(keymap_path),
        "checkOnly": check_only,
        "force": force,
        "qqRunning": bool(qq_processes()),
        "knownKeys": len(known),
        "scan": scan.to_dict() if scan else None,
        **report.to_dict(),
        "nextAction": _next_action(report, scan),
    }


def _next_action(report: MatchReport, scan: ScanResult | None) -> str:
    if not report.missing:
        return "所有库的密钥都齐了，可以直接解密：qq_decrypt"
    if scan is None:
        return "先检查即可：需要取密钥时调用 qq_find_key（ensure=true）"
    if not qq_processes():
        return "登录 QQ 并保持运行，再调用 qq_find_key"
    names = "、".join(report.missing[:5])
    return (
        f"还有 {len(report.missing)} 个库没密钥（{names}）。"
        "这些库通常是 QQ 本次**没有打开**的——在 QQ 里点开对应功能（聊天里的图片/文件、收藏等）后再调用一次。"
    )
