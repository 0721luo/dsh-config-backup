"""`msgbody` / `media` 的回归测试（合成数据，不依赖用户本机）。

字段号来自本机实测：45002 元素类型、45101 文本、45402 文件名、45405 大小、
45406 MD5、45411/45412 宽高、45418 原图、45815 显示文本、80900/80903 商城表情、
47705/47713 引用。
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from qqchat import media, msgbody  # noqa: E402


def varint(value: int) -> bytes:
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def tag(field: int, wire: int) -> bytes:
    return varint((field << 3) | wire)


def vint(field: int, value: int) -> bytes:
    return tag(field, 0) + varint(value)


def blob(field: int, payload: bytes) -> bytes:
    return tag(field, 2) + varint(len(payload)) + payload


def element(*parts: bytes) -> bytes:
    """一个元素容器（就是 40800 的内容）。"""
    return b"".join(parts)


def body(*elements: bytes) -> bytes:
    """把若干元素包成 40800 列的值。"""
    return b"".join(blob(40800, item) for item in elements)


class MsgBodyTest(unittest.TestCase):
    def test_text_element(self) -> None:
        data = body(element(vint(45001, 123), vint(45002, 1), blob(45101, "你好，世界".encode())))
        parsed = msgbody.parse_body(data)
        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0].kind, "text")
        self.assertEqual(parsed[0].text, "你好，世界")
        self.assertEqual(parsed[0].display, "你好，世界")

    def test_image_element(self) -> None:
        digest = bytes(range(16))
        data = body(
            element(
                vint(45001, 1),
                vint(45002, 2),
                blob(45402, b"A30641A418810454FCEC937AA3EEAF44.png"),
                vint(45405, 3102610),
                blob(45406, digest),
                vint(45411, 3024),
                vint(45412, 4032),
                vint(45418, 1),
                blob(45815, "[图片]".encode()),
            )
        )
        item = msgbody.parse_body(data)[0]
        self.assertEqual(item.kind, "image")
        self.assertEqual(item.md5, digest.hex())
        self.assertEqual(item.size, 3102610)
        self.assertEqual((item.width, item.height), (3024, 4032))
        self.assertTrue(item.original)
        self.assertEqual(item.display, "[图片]")
        self.assertEqual(item.ext, "png")

    def test_md5_falls_back_to_filename(self) -> None:
        data = body(element(vint(45002, 2), blob(45402, b"AB12CD34EF56AB12CD34EF56AB12CD34.jpg"), vint(45411, 800), vint(45412, 600)))
        item = msgbody.parse_body(data)[0]
        self.assertEqual(item.md5, "ab12cd34ef56ab12cd34ef56ab12cd34")

    def test_small_image_is_sticker(self) -> None:
        data = body(element(vint(45002, 2), vint(45411, 44), vint(45412, 44), blob(45815, "[动画表情]".encode())))
        self.assertEqual(msgbody.parse_body(data)[0].kind, "sticker")

    def test_marketface_is_sticker_with_summary(self) -> None:
        data = body(element(vint(45002, 11), vint(80810, 234672), blob(80900, "[举杯]".encode()), blob(80903, bytes(range(16)))))
        item = msgbody.parse_body(data)[0]
        self.assertEqual(item.kind, "sticker")
        self.assertEqual(item.summary, "[举杯]")
        self.assertEqual(item.display, "[举杯]")
        self.assertIsNotNone(item.md5)

    def test_face_type_is_sticker(self) -> None:
        data = body(element(vint(45002, 6), vint(47601, 424)))
        self.assertEqual(msgbody.parse_body(data)[0].kind, "sticker")

    def test_video_element(self) -> None:
        data = body(element(vint(45002, 5), blob(45402, b"99a063ede85deb332e02abd581007772.mp4"), vint(45411, 640), vint(45412, 1138)))
        item = msgbody.parse_body(data)[0]
        self.assertEqual(item.kind, "video")
        self.assertEqual(item.ext, "mp4")

    def test_reply_keeps_quoted_fields(self) -> None:
        data = body(
            element(
                vint(45002, 8),
                blob(47705, "【浪狮座·Le0- UN017】".encode()),
                blob(47713, "因为有错别字。".encode()),
            )
        )
        item = msgbody.parse_body(data)[0]
        self.assertEqual(item.kind, "reply")
        self.assertEqual(item.extras.get("replySender"), "【浪狮座·Le0- UN017】")
        self.assertEqual(item.extras.get("replyText"), "因为有错别字。")

    def test_multiple_elements_in_one_message(self) -> None:
        data = body(
            element(vint(45002, 1), blob(45101, "看这个".encode())),
            element(vint(45002, 2), blob(45402, b"AB12CD34EF56AB12CD34EF56AB12CD34.png"), vint(45411, 900), vint(45412, 700)),
        )
        parsed = msgbody.parse_body(data)
        self.assertEqual([e.kind for e in parsed], ["text", "image"])
        summary = msgbody.summarize(parsed)
        self.assertIn("看这个", summary["text"])
        self.assertEqual(len(summary["media"]), 1)

    def test_garbage_does_not_raise(self) -> None:
        self.assertEqual(msgbody.parse_body(b"\xff\xff\xff\xff\xff"), [])
        self.assertEqual(msgbody.parse_body(None), [])
        self.assertEqual(msgbody.parse_body(b""), [])


class MediaIndexTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        md5 = "a30641a418810454fcec937aa3eeaf44"
        self.md5 = md5
        for relative in (
            f"Pic/2026-09/Ori/{md5}.png",
            f"Pic/2026-09/Thumb/{md5}_0.png",
            f"Pic/2026-09/Thumb/{md5}_720.png",
            "Video/2026-09/Thumb/99a063ede85deb332e02abd581007772_0.png",
            "Ptt/2026-09/Ori/99a4d1601ffebf2f1830f48b53ea0222.amr",
            f"Emoji/emoji-recv/2026-10/Ori/{md5}.png",
        ):
            path = self.root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"x" * 10)
        (self.root / "Pic" / "2026-09" / "Ori" / "not-a-hash.png").write_bytes(b"y")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_index_and_lookup(self) -> None:
        index = media.MediaIndex.build(self.root)
        stats = index.stats()
        self.assertEqual(stats["distinctMd5"], 3, stats)
        self.assertFalse(stats["truncated"])
        files = index.lookup(self.md5)
        self.assertEqual(len(files), 4)
        # 同一个 MD5 可以既出现在 Pic（图片）又出现在 Emoji（表情）——
        # 这正是"按 MD5 建索引"的用处；具体是哪种由 prefer_kind 决定。
        self.assertEqual({f.container for f in files}, {"image", "sticker"})
        self.assertTrue(files[0].is_original, "排序应当把原图/原片排在缩略图前面")

    def test_pick_prefers_original(self) -> None:
        index = media.MediaIndex.build(self.root)
        picked = index.pick(self.md5)
        self.assertTrue(picked["found"])
        self.assertTrue(picked["isOriginal"])
        self.assertEqual(len(picked["thumbnails"]), 2)

    def test_pick_prefers_matching_kind(self) -> None:
        index = media.MediaIndex.build(self.root)
        picked = index.pick(self.md5, prefer_kind="sticker")
        self.assertEqual(picked["kind"], "sticker")
        self.assertIn("Emoji", picked["path"])

    def test_missing_media_reports_not_found(self) -> None:
        index = media.MediaIndex.build(self.root)
        picked = index.pick("0" * 32)
        self.assertIsNone(picked)

    def test_missing_root_is_empty_not_error(self) -> None:
        index = media.MediaIndex.build(self.root / "nope")
        self.assertEqual(index.stats()["indexedFiles"], 0)

    def test_resolve_element_marks_not_found(self) -> None:
        index = media.MediaIndex.build(self.root)
        item = msgbody.Element(kind="image", md5="0" * 32, file_name="0" * 32 + ".png")
        resolved = media.resolve_element(item, index)
        self.assertFalse(resolved["local"]["found"])
        self.assertIn("reason", resolved["local"])
        found = media.resolve_element(msgbody.Element(kind="image", md5=self.md5), index)
        self.assertTrue(found["local"]["found"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
