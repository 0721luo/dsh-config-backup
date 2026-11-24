"""QQ NT 数据库容器格式：识别、结构解析与页算术。

本模块只做**只读识别与校验**，不做解密（解密在 `decrypt.py`，P0/P5 落地）。

已在本机 21 个库上实测确认的结构（QQ NT 9.9.35-52892）：

```
offset  0-15  : "SQLite header 3\\0"      假 SQLite 魔数（真魔数是 "SQLite format 3"）
offset 32-39  : "QQ_NT DB"               容器魔数
offset 44     : 12 80 01                 protobuf-ish: field2, LEN=128
offset 47..174: 128 个 ASCII hex 字符     64 字节全局指纹（21 个库完全相同，**不是密钥**）
             : 1a 07 "1.1.0.1"           格式版本
             : 22 09 "HMAC_SHA1"          MAC 算法
             : 28 <varint>                创建时间戳
[0, 1024)     : 明文头页（其余为零）
[1024, EOF)   : SQLCipher 加密区，页大小 4096；载荷前 16 字节 = 每库独立的 salt
```

判据 `(size - 1024) % 4096 == 0` 在本机 21/21 全部成立。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

#: 自定义明文头的长度。
HEADER_SIZE = 1024

#: SQLCipher 真实页大小（1024 只是头长度，不要混淆）。
PAGE_SIZE = 4096

#: SQLCipher 在文件开头放的 salt 长度。
SALT_SIZE = 16

#: 假魔数：让工具以为这是 SQLite，但 sqlite3 会报 "file is not a database"。
FAKE_SQLITE_MAGIC = b"SQLite header 3\x00"

#: 真 SQLite 魔数（用户自备已解密库时会出现）。
SQLITE_MAGIC = b"SQLite format 3\x00"

#: 容器魔数。
CONTAINER_MAGIC = b"QQ_NT DB"

#: 已实测的解密参数集（非标准 SQLCipher）。
DECRYPT_PARAMS = {
    "cipher_page_size": PAGE_SIZE,
    "kdf_iter": 4000,
    "cipher_hmac_algorithm": "HMAC_SHA1",
    "cipher_kdf_algorithm": "PBKDF2_HMAC_SHA512",
    "key_form": "16-byte ASCII passphrase",
}

_TAG_FINGERPRINT = b"\x12\x80\x01"          # field2, LEN=128
_TAG_VERSION = b"\x1a\x07"                   # field3, LEN=7
_TAG_HMAC = b"\x22\x09"                      # field4, LEN=9


def _read_varint(data: bytes, offset: int) -> tuple[int | None, int]:
    """读 protobuf varint，返回 (值, 新偏移)。"""
    value = 0
    shift = 0
    index = offset
    while index < len(data) and shift < 64:
        byte = data[index]
        value |= (byte & 0x7F) << shift
        index += 1
        if not byte & 0x80:
            return value, index
        shift += 7
    return None, offset


@dataclass
class ContainerHeader:
    """容器明文头的解析结果。"""

    path: str
    size: int
    is_container: bool = False
    fingerprint_hex: str | None = None
    format_version: str | None = None
    hmac_algorithm: str | None = None
    created_at: int | None = None
    salt_hex: str | None = None
    payload_size: int = 0
    pages: int = 0
    remainder: int = 0
    issues: list[str] = field(default_factory=list)

    @property
    def empty(self) -> bool:
        """只有头、没有数据页（本机的 rdelivery.db 等就是这种）。"""
        return self.is_container and self.payload_size == 0

    def to_dict(self) -> dict:
        return {
            "path": self.path,
            "size": self.size,
            "is_container": self.is_container,
            "fingerprint_hex": self.fingerprint_hex,
            "format_version": self.format_version,
            "hmac_algorithm": self.hmac_algorithm,
            "created_at": self.created_at,
            "salt_hex": self.salt_hex,
            "payload_size": self.payload_size,
            "page_size": PAGE_SIZE,
            "pages": self.pages,
            "remainder": self.remainder,
            "empty": self.empty,
            "issues": list(self.issues),
        }


def detect_kind(path: str | Path) -> str:
    """判断一个文件属于哪种形态：container / plain_sqlite / unknown / missing。"""
    path = Path(path)
    if not path.is_file():
        return "missing"
    try:
        with path.open("rb") as handle:
            head = handle.read(64)
    except OSError:
        return "unknown"
    if head.startswith(FAKE_SQLITE_MAGIC) and CONTAINER_MAGIC in head:
        return "container"
    if head.startswith(SQLITE_MAGIC):
        return "plain_sqlite"
    return "unknown"


def parse_container_header(path: str | Path) -> ContainerHeader:
    """解析 QQ_NT 容器头。任何一项对不上都会写进 `issues`，绝不静默通过。"""
    path = Path(path)
    header = ContainerHeader(path=str(path), size=path.stat().st_size if path.is_file() else 0)
    if not path.is_file():
        header.issues.append("文件不存在")
        return header

    with path.open("rb") as handle:
        head = handle.read(HEADER_SIZE)

    if not head.startswith(FAKE_SQLITE_MAGIC):
        header.issues.append(f"开头不是 QQ 假魔数 {FAKE_SQLITE_MAGIC!r}")
    if CONTAINER_MAGIC not in head:
        header.issues.append(f"头 1024 字节内没有容器魔数 {CONTAINER_MAGIC!r}")
    if header.issues:
        return header

    header.is_container = True

    index = head.find(_TAG_FINGERPRINT)
    if index >= 0:
        start = index + len(_TAG_FINGERPRINT)
        raw = head[start : start + 128]
        if len(raw) == 128 and re.fullmatch(rb"[0-9a-f]{128}", raw):
            header.fingerprint_hex = raw.decode("ascii")
        else:
            header.issues.append("指纹字段不是 128 个十六进制字符")
    else:
        header.issues.append("找不到指纹字段 12 80 01")

    index = head.find(_TAG_VERSION)
    if index >= 0:
        raw = head[index + len(_TAG_VERSION) : index + len(_TAG_VERSION) + 7]
        header.format_version = raw.decode("ascii", "replace")
    else:
        header.issues.append("找不到格式版本字段 1a 07")

    index = head.find(_TAG_HMAC)
    if index >= 0:
        raw = head[index + len(_TAG_HMAC) : index + len(_TAG_HMAC) + 9]
        header.hmac_algorithm = raw.decode("ascii", "replace")
    else:
        header.issues.append("找不到 MAC 算法字段 22 09")

    hmac_index = head.find(_TAG_HMAC)
    if hmac_index >= 0:
        # 时间戳字段紧跟 HMAC 字段：0x28 后接 varint
        index = hmac_index + len(_TAG_HMAC) + 9
        if index < len(head) and head[index] == 0x28:
            value, _ = _read_varint(head, index + 1)
            header.created_at = value
        else:
            header.issues.append("时间戳字段 28 不在预期的位置")

    header.payload_size = max(0, header.size - HEADER_SIZE)
    header.pages, header.remainder = divmod(header.payload_size, PAGE_SIZE)
    if header.remainder != 0:
        header.issues.append(
            f"载荷长度 {header.payload_size} 不是 {PAGE_SIZE} 的整数倍（余 {header.remainder}）"
        )

    if header.payload_size >= SALT_SIZE:
        with path.open("rb") as handle:
            handle.seek(HEADER_SIZE)
            header.salt_hex = handle.read(SALT_SIZE).hex()

    return header


def scan_db_dir(db_dir: str | Path) -> list[dict]:
    """扫描一个 nt_db 目录，返回每个库的识别结果。"""
    db_dir = Path(db_dir)
    results: list[dict] = []
    if not db_dir.is_dir():
        return results
    for entry in sorted(db_dir.iterdir()):
        if not entry.is_file() or entry.suffix.lower() != ".db":
            continue
        kind = detect_kind(entry)
        item: dict = {"name": entry.name, "path": str(entry), "kind": kind, "size": entry.stat().st_size}
        if kind == "container":
            parsed = parse_container_header(entry)
            item.update(
                {
                    "pages": parsed.pages,
                    "empty": parsed.empty,
                    "format_version": parsed.format_version,
                    "hmac_algorithm": parsed.hmac_algorithm,
                    "created_at": parsed.created_at,
                    "salt_hex": parsed.salt_hex,
                    "issues": parsed.issues,
                }
            )
        results.append(item)
    return results
