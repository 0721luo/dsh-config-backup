"""路径解析与 QQ 数据目录发现。

原则（来自调研）：**绝不硬编码 Documents**。QQ 的存储位置用户可改，
所以按"显式配置 > 注册表/安装目录 > 常见候选目录"的顺序发现，并把
"我找过哪些地方"原样报给用户，而不是猜。
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

#: QQ 数据根目录的常见候选（相对用户目录）。
TENCENT_FILES_NAMES = ("Tencent Files", "Tencent Files-1", "Tencent Files (1)")


def user_home() -> Path:
    return Path(os.environ.get("USERPROFILE") or Path.home())


def qqchat_home() -> Path:
    """插件自身的家目录（配置与口令缓存）。"""
    override = os.environ.get("QQCHAT_HOME")
    if override:
        return Path(override)
    return user_home() / ".qqchat"


def default_workdir() -> Path:
    """摘录产物目录。"""
    override = os.environ.get("QQCHAT_WORKDIR")
    if override:
        return Path(override)
    return qqchat_home() / "data"


def default_config_path() -> Path:
    return qqchat_home() / "config.json"


def qq_install_dirs() -> list[Path]:
    """QQ 安装目录候选。"""
    candidates: list[Path] = []
    for env in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"):
        base = os.environ.get(env)
        if base:
            candidates.append(Path(base) / "Tencent" / "QQNT")
    local = os.environ.get("LOCALAPPDATA")
    if local:
        candidates.append(Path(local) / "Programs" / "Tencent" / "QQNT")
    seen: set[str] = set()
    unique: list[Path] = []
    for item in candidates:
        key = str(item).lower()
        if key not in seen:
            seen.add(key)
            unique.append(item)
    return unique


def qq_version_from_registry() -> str | None:
    """从 HKCU\\Software\\Tencent\\QQNT 读版本号。"""
    if os.name != "nt":
        return None
    try:
        import winreg  # noqa: PLC0415  (Windows-only, 延迟导入)
    except Exception:
        return None
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Tencent\QQNT") as key:
            value, _ = winreg.QueryValueEx(key, "version")
            return str(value)
    except Exception:
        return None


def qq_version_from_versions_dir(install: Path) -> list[str]:
    """从 `<install>/versions/<版本目录>` 读版本（registry 缺失时的兜底）。"""
    versions = install / "versions"
    if not versions.is_dir():
        return []
    names = []
    for entry in versions.iterdir():
        if entry.is_dir() and not entry.name.startswith("."):
            names.append(entry.name)
    return sorted(names)


def qq_version() -> tuple[str | None, str]:
    """返回 (版本号, 来源说明)。"""
    registry = qq_version_from_registry()
    if registry:
        return registry, "HKCU\\Software\\Tencent\\QQNT"
    for install in qq_install_dirs():
        names = qq_version_from_versions_dir(install)
        if names:
            return names[-1], f"{install}\\versions"
    return None, "未找到"


def tencent_files_roots(extra: list[str] | None = None) -> list[Path]:
    """QQ 数据根目录候选（`<root>\\<QQ号>\\nt_qq\\nt_db`）。"""
    seen: set[str] = set()
    roots: list[Path] = []

    def add(path: Path) -> None:
        key = str(path).lower()
        if key not in seen:
            seen.add(key)
            roots.append(path)

    for item in extra or []:
        if item:
            add(Path(item))
    for name in TENCENT_FILES_NAMES:
        add(user_home() / "Documents" / name)
    # 有些用户的“文档”被重定向到别的盘符
    for env in ("OneDrive", "OneDriveConsumer"):
        base = os.environ.get(env)
        if base:
            add(Path(base) / "Documents" / TENCENT_FILES_NAMES[0])
    return roots


@dataclass
class Account:
    """一个 QQ 号的本机数据。"""

    uin: str
    tencent_files: Path
    nt_qq: Path
    db_dir: Path | None = None
    media_dir: Path | None = None
    global_db_dir: Path | None = None

    @property
    def has_message_db(self) -> bool:
        return self.db_dir is not None and (self.db_dir / "nt_msg.db").is_file()

    def to_dict(self) -> dict:
        return {
            "uin": self.uin,
            "tencent_files": str(self.tencent_files),
            "nt_qq": str(self.nt_qq),
            "db_dir": str(self.db_dir) if self.db_dir else None,
            "media_dir": str(self.media_dir) if self.media_dir else None,
            "has_message_db": self.has_message_db,
        }


def discover_accounts(extra_roots: list[str] | None = None) -> tuple[list[Account], list[dict]]:
    """发现所有 QQ 账号。

    返回 `(账号列表, 搜索轨迹)`；轨迹用于在 doctor 里如实说明"找过哪里"。
    """
    accounts: list[Account] = []
    trail: list[dict] = []
    for root in tencent_files_roots(extra_roots):
        if not root.is_dir():
            trail.append({"path": str(root), "exists": False})
            continue
        trail.append({"path": str(root), "exists": True})
        for child in sorted(root.iterdir()):
            if not child.is_dir() or child.name == "nt_qq":
                continue
            nt_qq = child / "nt_qq"
            if not nt_qq.is_dir():
                continue
            db_dir = nt_qq / "nt_db"
            media_dir = nt_qq / "nt_data"
            global_db = nt_qq / "global" / "nt_db"
            accounts.append(
                Account(
                    uin=child.name,
                    tencent_files=root,
                    nt_qq=nt_qq,
                    db_dir=db_dir if db_dir.is_dir() else None,
                    media_dir=media_dir if media_dir.is_dir() else None,
                    global_db_dir=global_db if global_db.is_dir() else None,
                )
            )
    return accounts, trail


def qq_is_running() -> list[dict]:
    """列出正在运行的 QQ 相关进程（只读枚举，用于判断能否取口令）。"""
    if os.name != "nt":
        return []
    out: list[dict] = []
    try:
        import subprocess  # noqa: PLC0415

        # 用 tasklist 而不是 psutil：零第三方依赖
        completed = subprocess.run(
            ["tasklist", "/FO", "CSV", "/NH"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
        )
    except Exception:
        return out
    for line in (completed.stdout or "").splitlines():
        parts = [p.strip('"') for p in line.split('","')]
        if not parts:
            continue
        image = parts[0].lstrip('"').strip('"').lower()
        if image.startswith("qq") or "napcat" in image:
            out.append({"image": parts[0].strip('"'), "pid": parts[1].strip('"') if len(parts) > 1 else None})
    return out


def media_dir_summary(account: Account) -> dict:
    """媒体目录概况（只统计，不读内容）。"""
    result: dict = {"path": str(account.media_dir) if account.media_dir else None, "entries": []}
    if not account.media_dir or not account.media_dir.is_dir():
        return result
    for child in sorted(account.media_dir.iterdir()):
        if child.is_dir():
            count = 0
            try:
                count = sum(len(files) for _, _, files in os.walk(child))
            except Exception:
                count = -1
            result["entries"].append({"name": child.name, "files": count})
    return result
