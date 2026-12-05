"""One flock per process (ADR-0014 item 6). A second flock in one process is refused, so internal steps take the
token instead of locking again."""
import fcntl
import os
import stat
from datetime import datetime

STATE_DIRECTORY_MODE = 0o700
LOCK_FILE_MODE = 0o600
GROUP_OTHER_BITS = 0o077
# A holder line is "<command> <pid> <UTC>", far below this.
HOLDER_LINE_MAX_BYTES = 256


class LockBusyError(Exception):
    def __init__(self, holder: str) -> None:
        super().__init__(f"another operation holds the lock ({holder})")
        self.holder = holder


class StateDirectoryError(Exception):
    def __init__(self, path: str, rule: str) -> None:
        super().__init__(f"state directory {path} {rule}")


class LockHeld:
    """Proof that this process holds the lock; only acquire_lock() creates one."""

    _token = object()

    def __init__(self, token: object, fd: int) -> None:
        if token is not LockHeld._token:
            raise TypeError("LockHeld is created by acquire_lock() only")
        self.fd = fd

    def release(self) -> None:
        os.close(self.fd)


def _state_directory(root: str) -> str:
    path = os.path.join(root, "state")
    if not os.path.lexists(path):
        os.mkdir(path, STATE_DIRECTORY_MODE)
    info = os.lstat(path)
    if not stat.S_ISDIR(info.st_mode):
        raise StateDirectoryError(path, "is not a directory")
    if info.st_uid != os.geteuid():
        raise StateDirectoryError(path, "is not owned by the current user")
    if info.st_mode & GROUP_OTHER_BITS:
        raise StateDirectoryError(path, "is open to group or others (mode must be 700)")
    return path


def acquire_lock(root: str, command: str, now: datetime) -> LockHeld:
    path = os.path.join(_state_directory(root), "lock")
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC, LOCK_FILE_MODE)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        holder = os.pread(fd, HOLDER_LINE_MAX_BYTES, 0).decode("utf-8", errors="replace").strip()
        os.close(fd)
        raise LockBusyError(holder or "holder unknown") from None
    except BaseException:
        os.close(fd)
        raise
    os.ftruncate(fd, 0)
    os.pwrite(fd, f"{command} {os.getpid()} {now:%Y-%m-%dT%H:%M:%SZ}\n".encode(), 0)
    return LockHeld(LockHeld._token, fd)
