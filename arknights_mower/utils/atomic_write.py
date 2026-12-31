import os
import tempfile
import threading
import time
from pathlib import Path
from weakref import WeakValueDictionary

# 写入者和等待者持有锁的强引用。最后一次写入结束后，回收一次性备份路径。
_ATOMIC_WRITE_LOCKS = WeakValueDictionary()
_ATOMIC_WRITE_LOCKS_GUARD = threading.Lock()


def _path_write_lock(path):
    key = os.path.normcase(str(path))
    with _ATOMIC_WRITE_LOCKS_GUARD:
        lock = _ATOMIC_WRITE_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _ATOMIC_WRITE_LOCKS[key] = lock
        return lock


def atomic_write(path, writer, replace_retries=3):
    """writer(f) 写入 path：先写同目录临时文件再 os.replace，读方永远看不到半截文件。

    目标路径为符号链接时跟随至真身路径写入，避免 os.replace 把符号链接替换为普通文件。
    web/调度线程可能并发写同一文件（如 cultivate.json）——每路径锁串行化写方；
    Windows 上读方持句柄时 os.replace 会瞬时 PermissionError，重试顶过去。
    """
    path = Path(path)
    target = path.resolve() if path.is_symlink() else path
    target.parent.mkdir(parents=True, exist_ok=True)
    with _path_write_lock(target):
        temporary = tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            prefix=f".{target.name}.",
            suffix=".tmp",
            dir=target.parent,
            delete=False,
        )
        try:
            with temporary as f:
                writer(f)
            for attempt in range(replace_retries):
                try:
                    os.replace(temporary.name, target)
                    break
                except PermissionError:
                    if attempt == replace_retries - 1:
                        raise
                    time.sleep(0.02 * (attempt + 1))
        finally:
            try:
                os.unlink(temporary.name)
            except FileNotFoundError:
                pass
