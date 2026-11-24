"""解析 `40800` 列（消息体 protobuf）→ 结构化元素。

实测确认的字段（QQ NT 9.9.35-52892，本机 33k+ 条消息）：

```
45001  元素 id（大整数）
45002  元素类型：1=文本 2=图片/表情 3=视频 4=语音 5=视频(文件) 7=@ 8=引用
45101  文本内容
45102  文本标志位
45402  文件名（如 'A30641A418810454FCEC937AA3EEAF44.png'）
45405  文件大小（字节）
45406  原始 MD5（16 字节二进制）
45408  另一摘要（20 字节）
45411  宽
45412  高
45418  是否原图（0/1）
45804  下载路径
45815  显示文本（如 '[动画表情]'、'[图片]'）
45505  时间戳
```

本模块**只解析，不判定业务语义**；媒体落地由 `media.py` 负责。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

#: 元素类型 → 语义名（本机实测推导）。
ELEMENT_TYPES: dict[int, str] = {
    1: "text",
    2: "image",
    3: "video",
    4: "voice",
    5: "video",
    6: "face",        # 系统表情（476xx 字段）
    7: "mention",
    8: "reply",       # 引用：477xx 里带被引用人的昵称与原文
    9: "unknown",
    10: "ark",        # 小程序/卡片（47901 是 JSON）
    11: "marketface",  # 商城表情：80900 名字、80903 MD5
    14: "unknown",
    16: "unknown",
    17: "unknown",
    21: "unknown",
}

#: 类型名 → 中文占位符（没有显示文本时兜底，保证"不丢消息"）。
PLACEHOLDERS: dict[str, str] = {
    "text": "",
    "image": "[图片]",
    "sticker": "[表情]",
    "face": "[表情]",
    "marketface": "[表情]",
    "video": "[视频]",
    "voice": "[语音]",
    "file": "[文件]",
    "mention": "[@]",
    "reply": "[引用]",
    "ark": "[卡片]",
    "unknown": "[未知元素]",
}

_IMAGE_EXT = {"jpg", "jpeg", "png", "webp", "bmp", "heic", "tif", "tiff"}
_VIDEO_EXT = {"mp4", "mov", "mkv", "avi", "wmv", "flv", "m4v"}
_VOICE_EXT = {"amr", "silk", "mp3", "m4a", "wav", "ogg"}
_STICKER_EXT = {"gif", "apng", "webp"}
_FILE_EXT = {"pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "zip", "rar", "7z", "txt", "suf", "apk", "exe"}

#: 文件名里嵌的 `<大写 MD5>.<ext>`
FILENAME_RE = re.compile(r"^([0-9A-Fa-f]{32})\.([A-Za-z0-9]{1,6})$")


def read_varint(data: bytes, offset: int) -> tuple[int, int]:
    """读一个 protobuf varint。"""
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
    raise ValueError("varint 越界")


def direct_fields(data: bytes) -> dict[int, list]:
    """只解**顶层**字段：field -> [int | bytes]。子消息原样返回字节。"""
    out: dict[int, list] = {}
    index = 0
    while index < len(data):
        try:
            tag, index = read_varint(data, index)
        except ValueError:
            break
        number, wire = tag >> 3, tag & 7
        if number == 0:
            break
        if wire == 0:
            try:
                value, index = read_varint(data, index)
            except ValueError:
                break
            out.setdefault(number, []).append(value)
        elif wire == 2:
            try:
                length, index = read_varint(data, index)
            except ValueError:
                break
            if length < 0 or index + length > len(data):
                break
            out.setdefault(number, []).append(data[index : index + length])
            index += length
        elif wire == 5:
            index += 4
        elif wire == 1:
            index += 8
        else:
            break
    return out


def _text(value) -> str | None:
    if not isinstance(value, (bytes, bytearray)):
        return None
    try:
        return bytes(value).decode("utf-8")
    except UnicodeDecodeError:
        return None


@dataclass
class Element:
    """消息里的一个元素。"""

    type_code: int = 0
    kind: str = "unknown"
    element_id: int | None = None
    text: str | None = None
    file_name: str | None = None
    md5: str | None = None
    digest: str | None = None
    size: int | None = None
    width: int | None = None
    height: int | None = None
    original: bool | None = None
    summary: str | None = None
    url_path: str | None = None
    timestamp: int | None = None
    extras: dict = field(default_factory=dict)

    @property
    def ext(self) -> str | None:
        if not self.file_name or "." not in self.file_name:
            return None
        return self.file_name.rsplit(".", 1)[-1].lower()

    @property
    def display(self) -> str:
        """这个元素在文本里应该长什么样。"""
        if self.kind == "text" and self.text:
            return self.text
        if self.summary:
            return self.summary
        if self.kind == "text":
            return ""
        return PLACEHOLDERS.get(self.kind, "[未知元素]")

    def to_dict(self) -> dict:
        return {
            "kind": self.kind,
            "typeCode": self.type_code,
            "elementId": self.element_id,
            "text": self.text,
            "fileName": self.file_name,
            "md5": self.md5,
            "size": self.size,
            "width": self.width,
            "height": self.height,
            "original": self.original,
            "summary": self.summary,
            "urlPath": self.url_path,
            "ext": self.ext,
            "display": self.display,
        }


def classify(type_code: int, file_name: str | None, width: int | None, height: int | None, summary: str | None) -> str:
    """把 (类型码, 文件名, 尺寸, 显示文本) 判成具体种类。

    图片与表情在 QQ 里同为类型 2，只能靠尺寸/扩展名/显示文本区分——这里如实处理，
    不假装有更权威的字段。
    """
    base = ELEMENT_TYPES.get(type_code, "unknown")
    ext = None
    if file_name and "." in file_name:
        ext = file_name.rsplit(".", 1)[-1].lower()

    if base == "image":
        small = width is not None and height is not None and width <= 200 and height <= 200
        if summary and "表情" in summary:
            return "sticker"
        if ext in _STICKER_EXT:
            return "sticker"
        if small:
            return "sticker"
        return "image"
    if base in ("face", "marketface"):
        return "sticker"
    if base == "video":
        # QQ 把「以文件形式发送的附件」也塞进 typeCode 3/5（实测：群里的 PDF 讲义），
        # 光看类型码会把 PDF 当成视频。扩展名说是文档/压缩包，就按文件算。
        if ext in _FILE_EXT:
            return "file"
        return "video"
    if base == "voice":
        return "voice"
    if base == "text":
        return "text"
    if base in ("mention", "reply", "ark"):
        return base
    if ext:
        if ext in _VIDEO_EXT:
            return "video"
        if ext in _VOICE_EXT:
            return "voice"
        if ext in _IMAGE_EXT:
            return "image"
        if ext in _STICKER_EXT:
            return "sticker"
        if ext in _FILE_EXT:
            return "file"
    return "unknown"


def parse_element(container: bytes) -> Element:
    """把一个元素容器（`40800` 的内容）解成 `Element`。"""
    fields = direct_fields(container)
    element = Element()

    ids = fields.get(45001) or []
    if ids and isinstance(ids[0], int):
        element.element_id = ids[0]

    types = fields.get(45002) or []
    if types and isinstance(types[0], int):
        element.type_code = types[0]

    texts = [t for t in (_text(v) for v in (fields.get(45101) or [])) if t is not None]
    if texts:
        element.text = "".join(texts)

    names = [t for t in (_text(v) for v in (fields.get(45402) or [])) if t]
    if names:
        element.file_name = names[0]

    # MD5：优先 45406（图片/视频/语音/文件），其次 80903（商城表情），
    # 最后回退到文件名里嵌的 32 位 hex（图片文件名就是大写 MD5）。
    for key in (45406, 80903):
        for value in fields.get(key) or []:
            if isinstance(value, (bytes, bytearray)) and len(value) == 16:
                element.md5 = bytes(value).hex()
                break
        if element.md5 is not None:
            break
    if element.md5 is None and element.file_name:
        match = FILENAME_RE.match(element.file_name)
        if match:
            element.md5 = match.group(1).lower()

    digests = fields.get(45408) or []
    for value in digests:
        if isinstance(value, (bytes, bytearray)) and len(value) == 20:
            element.digest = bytes(value).hex()
            break

    for key, attr in (
        (45405, "size"),
        (45411, "width"),
        (45412, "height"),
        (45505, "timestamp"),
        (80909, "width"),
        (80910, "height"),
    ):
        values = fields.get(key) or []
        if values and isinstance(values[0], int) and getattr(element, attr) is None:
            setattr(element, attr, values[0])

    originals = fields.get(45418) or []
    if originals and isinstance(originals[0], int):
        element.original = bool(originals[0])

    # 显示文本：45815（媒体占位如 '[图片]'）→ 80900（商城表情名如 '[举杯]'）→ 47602（系统表情）
    for key in (45815, 80900, 47602):
        candidates = [t for t in (_text(v) for v in (fields.get(key) or [])) if t]
        if candidates:
            element.summary = candidates[0]
            break

    urls = [t for t in (_text(v) for v in (fields.get(45804) or [])) if t]
    if urls:
        element.url_path = urls[0]

    # 引用 / 卡片等附加信息原样保留（不丢信息，也不假装是结构化字段）
    for key, name in ((47705, "replySender"), (47713, "replyText"), (47714, "replySenderAlt"), (47703, "replyUid")):
        values = [t for t in (_text(v) for v in (fields.get(key) or [])) if t]
        if values:
            element.extras[name] = values[0]
    ark = fields.get(47901) or []
    if ark:
        text = _text(ark[0])
        if text:
            element.extras["ark"] = text[:500]

    element.kind = classify(element.type_code, element.file_name, element.width, element.height, element.summary)
    return element


def parse_body(blob: bytes | memoryview | None) -> list[Element]:
    """解析 `40800` 列 → 元素列表。

    列值本身是一个以 40800 为字段号的包装（一条消息里可能有多个），也兼容
    "直接把元素字段放在顶层"的形态。
    """
    if not blob:
        return []
    data = bytes(blob)
    if not data:
        return []
    fields = direct_fields(data)
    containers = [v for v in (fields.get(40800) or []) if isinstance(v, (bytes, bytearray))]
    if containers:
        return [parse_element(bytes(item)) for item in containers]
    if 45002 in fields or 45101 in fields or 45402 in fields:
        return [parse_element(data)]
    return []


def summarize(elements: list[Element]) -> dict:
    """给一条消息算个概览：文本 + 媒体 + 种类计数。"""
    texts: list[str] = []
    media: list[Element] = []
    for element in elements:
        if element.kind == "text":
            if element.text:
                texts.append(element.text)
        elif element.kind in ("image", "sticker", "video", "voice", "file"):
            media.append(element)
            placeholder = element.display
            if placeholder:
                texts.append(placeholder)
        elif element.kind in ("mention", "reply") and element.text:
            texts.append(element.text)
    return {
        "text": "".join(texts).strip(),
        "media": media,
        "kinds": {e.kind: sum(1 for x in elements if x.kind == e.kind) for e in elements},
    }
