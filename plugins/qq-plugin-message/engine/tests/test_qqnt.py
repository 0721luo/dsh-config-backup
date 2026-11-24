"""qqnt 容器解析的回归测试。

用**合成容器**做断言（不依赖用户真实数据），再在本机存在真实 QQ 库时加一层
"真实数据冒烟"。所有判据都来自实测：`(size - 1024) % 4096 == 0`、每库独立 salt、
空库只有头页。
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from qqchat import qqnt  # noqa: E402
from qqchat.paths import discover_accounts  # noqa: E402


def _varint(value: int) -> bytes:
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def build_container(pages: int = 3, version: str = "1.1.0.1", hmac: str = "HMAC_SHA1", salt: bytes | None = None) -> bytes:
    """按实测结构合成一个 QQ_NT 容器。"""
    salt = salt if salt is not None else bytes(range(16))
    header = bytearray(qqnt.HEADER_SIZE)
    header[0:16] = qqnt.FAKE_SQLITE_MAGIC
    header[16:18] = (1024).to_bytes(2, "big")
    header[32:40] = qqnt.CONTAINER_MAGIC
    fingerprint = b"a" * 128
    header[44 : 44 + 3] = b"\x12\x80\x01"
    header[47 : 47 + 128] = fingerprint
    cursor = 175
    header[cursor : cursor + 2] = b"\x1a\x07"
    header[cursor + 2 : cursor + 9] = version.encode("ascii")
    cursor += 9
    header[cursor : cursor + 2] = b"\x22\x09"
    header[cursor + 2 : cursor + 11] = hmac.encode("ascii")
    cursor += 11
    header[cursor] = 0x28
    payload = _varint(1790179766)
    header[cursor + 1 : cursor + 1 + len(payload)] = payload
    body = bytes(salt) + bytes((i * 7 + 3) % 251 for i in range(qqnt.PAGE_SIZE - len(salt)))
    return bytes(header) + body * pages


class ContainerParsingTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def _write(self, name: str, data: bytes) -> Path:
        path = self.tmp / name
        path.write_bytes(data)
        return path

    def test_kind_detection(self) -> None:
        self.assertEqual(qqnt.detect_kind(self._write("qq.db", build_container())), "container")
        self.assertEqual(qqnt.detect_kind(self._write("plain.db", qqnt.SQLITE_MAGIC + b"\x00" * 100)), "plain_sqlite")
        self.assertEqual(qqnt.detect_kind(self._write("junk.db", b"nope" * 40)), "unknown")
        self.assertEqual(qqnt.detect_kind(self.tmp / "missing.db"), "missing")

    def test_header_fields(self) -> None:
        path = self._write("nt_msg.db", build_container(pages=3, salt=bytes(range(16))))
        parsed = qqnt.parse_container_header(path)
        self.assertTrue(parsed.is_container)
        self.assertEqual(parsed.issues, [])
        self.assertEqual(parsed.format_version, "1.1.0.1")
        self.assertEqual(parsed.hmac_algorithm, "HMAC_SHA1")
        self.assertEqual(parsed.fingerprint_hex, "a" * 128)
        self.assertEqual(parsed.created_at, 1790179766)
        self.assertEqual(parsed.pages, 3)
        self.assertEqual(parsed.remainder, 0)
        self.assertFalse(parsed.empty)
        self.assertEqual(parsed.salt_hex, bytes(range(16)).hex())

    def test_page_arithmetic_property(self) -> None:
        """实测不变量：载荷长度永远是 4096 的整数倍。"""
        for pages in (0, 1, 4, 22):
            path = self._write(f"p{pages}.db", build_container(pages=pages))
            parsed = qqnt.parse_container_header(path)
            self.assertEqual(parsed.issues, [], f"pages={pages}")
            self.assertEqual(parsed.pages, pages)
            self.assertEqual(parsed.remainder, 0)

    def test_empty_container(self) -> None:
        """本机的 rdelivery.db / yffm.db 就是这种：只有头、0 页、没有 salt。"""
        path = self._write("rdelivery.db", build_container(pages=0))
        parsed = qqnt.parse_container_header(path)
        self.assertTrue(parsed.is_container)
        self.assertTrue(parsed.empty)
        self.assertEqual(parsed.pages, 0)
        self.assertIsNone(parsed.salt_hex)

    def test_salt_differs_per_file(self) -> None:
        """salt 是每库独立的 —— 这是“头部那 128 个 hex 不是密钥”的关键旁证。"""
        a = qqnt.parse_container_header(self._write("a.db", build_container(salt=bytes(range(16)))))
        b = qqnt.parse_container_header(self._write("b.db", build_container(salt=b"\xff" * 16)))
        self.assertNotEqual(a.salt_hex, b.salt_hex)

    def test_truncated_payload_is_reported(self) -> None:
        """载荷不是 4096 整数倍时必须报出来，不能静默取整。"""
        data = build_container(pages=2)
        path = self._write("torn.db", data + b"\x01\x02\x03")
        parsed = qqnt.parse_container_header(path)
        self.assertNotEqual(parsed.remainder, 0)
        self.assertTrue(any("整数倍" in issue for issue in parsed.issues))

    def test_plain_sqlite_is_not_mistaken_for_container(self) -> None:
        path = self._write("plain.db", qqnt.SQLITE_MAGIC + b"\x00" * 8192)
        parsed = qqnt.parse_container_header(path)
        self.assertFalse(parsed.is_container)

    def test_scan_db_dir(self) -> None:
        self._write("nt_msg.db", build_container(pages=5))
        self._write("settings.db", build_container(pages=4))
        self._write("notes.txt", b"ignore me")
        results = qqnt.scan_db_dir(self.tmp)
        self.assertEqual([item["name"] for item in results], ["nt_msg.db", "settings.db"])
        self.assertTrue(all(item["kind"] == "container" for item in results))
        self.assertEqual(results[0]["pages"], 5)


class RealDataSmokeTest(unittest.TestCase):
    """本机有真实 QQ 数据时才有意义；没有就跳过。"""

    @classmethod
    def setUpClass(cls) -> None:
        accounts, _ = discover_accounts()
        cls.db_dir = next((a.db_dir for a in accounts if a.has_message_db), None)
        if cls.db_dir is None:
            raise unittest.SkipTest("本机没有 QQ 数据，跳过真实数据冒烟")

    def test_real_databases_are_containers_with_whole_pages(self) -> None:
        results = qqnt.scan_db_dir(self.db_dir)
        self.assertGreater(len(results), 0)
        containers = [item for item in results if item["kind"] == "container"]
        self.assertEqual(len(containers), len(results), "所有 .db 都应是 QQ_NT 容器")
        for item in containers:
            self.assertEqual(item["issues"], [], f"{item['name']} 有问题：{item['issues']}")
            self.assertEqual(item.get("format_version"), "1.1.0.1")
            self.assertEqual(item.get("hmac_algorithm"), "HMAC_SHA1")

    def test_real_salts_are_unique_per_database(self) -> None:
        results = [item for item in qqnt.scan_db_dir(self.db_dir) if not item.get("empty")]
        salts = [item["salt_hex"] for item in results]
        self.assertEqual(len(salts), len(set(salts)), "每库 salt 应当互不相同")

    def test_real_message_db_has_plausible_page_count(self) -> None:
        item = next(i for i in qqnt.scan_db_dir(self.db_dir) if i["name"] == "nt_msg.db")
        self.assertGreater(item["pages"], 100)
        self.assertEqual(item["empty"], False)


if __name__ == "__main__":
    unittest.main(verbosity=2)
