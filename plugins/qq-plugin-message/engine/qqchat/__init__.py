"""qqchat —— 只读 QQ 聊天记录获取引擎（仅 Python 标准库）。

设计立场与 atuowexin 一致：不发消息、不注入 QQ 进程、不 hook、不改 QQ 安装包、
不碰网络协议、不调用云端模型。所有读取都在**拷贝出来的快照**上进行，原库零写入。
"""

__version__ = "0.1.0"
ENGINE_NAME = "qqchat"
