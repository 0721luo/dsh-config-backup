"""媒体定位：把消息里的 MD5 引用解析成磁盘上的真实文件（图片 / 视频 / 表情 / 语音 / 文件）。

## 实测的磁盘布局（Windows，QQ NT 9.9.35）

```
nt_data\\Pic\\<YYYY-MM>\\Ori\\<md5>.<ext>          原图
nt_data\\Pic\\<YYYY-MM>\\Thumb\\<md5>_0.png       缩略图
nt_data\\Pic\\<YYYY-MM>\\Thumb\\<md5>_720.png
nt_data\\Video\\<YYYY-MM>\\Thumb\\<md5>_0.png     视频封面（原片通常没落盘）
nt_data\\Ptt\\<YYYY-MM>\\Ori\\<md5>.amr           语音
nt_data\\File\\Thumb\\<md5>_750.jpg              文件缩略图
nt_data\\Emoji\\emoji-recv\\<YYYY-MM>\\Ori\\<md5>.jpg   收到的表情
nt_data\\Emoji\\marketface\\<包id>\\<md5>[_aio.png]    商城表情
nt_data\\Emoji\\BaseEmojiSyastems\\EmojiSystermResource\\<id>\\{png,apng}\\<id>.png  系统表情
```

要点：
* 文件名主体就是**小写 MD5**（与消息里的大写 MD5 对应），缩略图带 `_0` / `_720` / `_750` 后缀；
* 消息侧只给 MD5 + 原始文件名，所以**按 MD5 建索引再查**是最稳的路子——
  实测 `30641A418810454FCEC937AA3EEAF44.png` 精确命中 `Pic\\2026-09\\Ori\\a30641a418810454fcec937aa3eeaf44.png`；
* 找不到就**如实报不存在**，不猜路径（安卓那套 CRC64/`Cache_` 命名在 Windows 上不适用）。
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path

#: `<32位hex>[_<变体>].<ext>`
STEM_RE = re.compile(r"^([0-9a-fA-F]{32})(?:_([A-Za-z0-9]+))?\.([A-Za-z0-9]{1,6})$")

#: 目录 → 容器语义
CONTAINERS = {
    "pic": "image",
    "video": "video",
    "ptt": "voice",
    "file": "file",
    "emoji": "sticker",
}

#: 原图/原片所在目录名
ORIGINAL_DIRS = {"ori", "orig", "original"}


@dataclass
class MediaFile:
    path: str
    container: str
    variant: str | None
    ext: str
    size: int
    is_original: bool = False
    is_thumbnail: bool = False

    def to_dict(self) -> dict:
        return {
            "path": self.path,
            "container": self.container,
            "variant": self.variant,
            "ext": self.ext,
            "size": self.size,
            "isOriginal": self.is_original,
            "isThumbnail": self.is_thumbnail,
        }


@dataclass
class MediaIndex:
    """`nt_data` 的一次性索引：MD5 → 本地文件列表。"""

    root: str
    by_md5: dict[str, list[MediaFile]] = field(default_factory=dict)
    file_count: int = 0
    skipped: int = 0
    truncated: bool = False

    @classmethod
    def build(cls, nt_data_dir: str | Path, max_files: int = 400_000) -> "MediaIndex":
        root = Path(nt_data_dir)
        index = cls(root=str(root))
        if not root.is_dir():
            return index
        for dirpath, _dirnames, filenames in os.walk(root):
            kind = _container_of(Path(dirpath), root)
            for name in filenames:
                if index.file_count >= max_files:
                    index.truncated = True
                    return index
                match = STEM_RE.match(name)
                if not match:
                    continue
                digest, variant, ext = match.group(1).lower(), match.group(2), match.group(3).lower()
                try:
                    size = os.path.getsize(os.path.join(dirpath, name))
                except OSError:
                    index.skipped += 1
                    continue
                index.file_count += 1
                index.by_md5.setdefault(digest, []).append(
                    MediaFile(
                        path=os.path.join(dirpath, name),
                        container=kind,
                        variant=variant,
                        ext=ext,
                        size=size,
                        is_original=variant is None,
                        is_thumbnail=variant is not None,
                    )
                )
        for files in index.by_md5.values():
            files.sort(key=lambda f: (not f.is_original, f.variant or "", f.path))
        return index

    def lookup(self, md5: str | None) -> list[MediaFile]:
        if not md5:
            return []
        return self.by_md5.get(md5.lower(), [])

    def pick(self, md5: str | None, prefer_kind: str | None = None) -> dict | None:
        """挑一个最合适的本地文件：优先原图/原片，其次缩略图；能对上语义类型更好。"""
        files = self.lookup(md5)
        if not files:
            return None
        if prefer_kind:
            same = [f for f in files if f.container == prefer_kind]
            if same:
                files = same
        original = next((f for f in files if f.is_original), None)
        chosen = original or files[0]
        thumbs = [f for f in files if f.is_thumbnail]
        return {
            "md5": md5.lower() if md5 else None,
            "found": True,
            "kind": chosen.container,
            "path": chosen.path,
            "size": chosen.size,
            "ext": chosen.ext,
            "isOriginal": chosen.is_original,
            "thumbnails": [t.path for t in thumbs],
            "all": [f.to_dict() for f in files],
        }

    def stats(self) -> dict:
        by_container: dict[str, int] = {}
        for files in self.by_md5.values():
            for item in files:
                by_container[item.container] = by_container.get(item.container, 0) + 1
        return {
            "root": self.root,
            "indexedFiles": self.file_count,
            "distinctMd5": len(self.by_md5),
            "byContainer": by_container,
            "skipped": self.skipped,
            "truncated": self.truncated,
        }


def _container_of(directory: Path, root: Path) -> str:
    try:
        relative = directory.relative_to(root)
    except ValueError:
        return "other"
    parts = [p.lower() for p in relative.parts]
    for part in parts:
        if part in CONTAINERS:
            return CONTAINERS[part]
    for part in parts:
        if part in ORIGINAL_DIRS:
            return "other"
    return "other"


def resolve_element(element, index: MediaIndex) -> dict:
    """给一个 `msgbody.Element` 补上本地文件信息。"""
    info = index.pick(element.md5, prefer_kind=element.kind if element.kind != "sticker" else None)
    base = element.to_dict()
    base["local"] = info or {
        "md5": element.md5,
        "found": False,
        "reason": "本地没有这个 MD5 对应的文件（对方发的媒体可能没下载/已被清理）",
    }
    return base


def index_for_account(account) -> MediaIndex:
    """按账号建媒体索引（没有 nt_data 时返回空索引，不报错）。"""
    if account is None or not account.media_dir:
        return MediaIndex(root="")
    return MediaIndex.build(account.media_dir)
