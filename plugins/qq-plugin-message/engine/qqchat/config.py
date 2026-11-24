"""配置加载：默认值 + 用户配置覆盖。

配置里**不含任何口令或密钥**（口令只在运行时从内存读、用完即弃）。
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .paths import default_config_path, default_workdir

DEFAULTS: dict[str, Any] = {
    "qq": {
        # QQ 数据根目录候选的额外项（用户把“文档”挪到别的盘时用）
        "dataRoots": [],
        # 只看某个 QQ 号；None = 全部
        "account": None,
        # QQ 安装目录；None = 自动探测
        "installDir": None,
    },
    "decrypt": {
        # 实测的非标准 SQLCipher 参数（见 qqnt.DECRYPT_PARAMS）
        "cipherPageSize": 4096,
        "kdfIter": 4000,
        "hmacAlgorithm": "HMAC_SHA1",
        "kdfAlgorithm": "PBKDF2_HMAC_SHA512",
        # 解密产物目录；None = <workdir>/decrypted
        "outDir": None,
    },
    "extract": {
        # 0 = 不限（“完整摘录”）
        "maxMessagesPerConversation": 0,
        "writeWorkspaceJsonl": True,
        "includeMedia": True,
    },
    "privacy": {
        "redactPhone": True,
        "redactIdCard": True,
        "redactBankCard": True,
    },
}


def _merge(base: dict, override: dict) -> dict:
    result = dict(base)
    for key, value in (override or {}).items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = _merge(result[key], value)
        else:
            result[key] = value
    return result


def load_config(path: str | Path | None = None) -> tuple[dict, str | None]:
    """返回 (配置, 配置文件路径或 None)。文件缺失不算错误。"""
    target = Path(path) if path else default_config_path()
    if not target.is_file():
        return _merge(DEFAULTS, {}), None
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except Exception as exc:  # 配置坏了要吵，不能静默用默认值
        raise ValueError(f"配置文件无法解析：{target}：{exc}") from exc
    return _merge(DEFAULTS, raw if isinstance(raw, dict) else {}), str(target)


def resolve_workdir(config: dict, override: str | Path | None = None) -> Path:
    if override:
        return Path(override)
    return default_workdir()


def resolve_out_dir(config: dict, workdir: Path) -> Path:
    configured = (config.get("decrypt") or {}).get("outDir")
    return Path(configured) if configured else workdir / "decrypted"
