"""Free-space floors of the host (ADR-0014 item 8)."""
from collections.abc import Callable
from typing import Protocol

MIB = 1024**2
GIB = 1024**3
# A dump that hits a full disk fails partway; this floor refuses first and leaves room for the host's other services.
BACKUP_DIR_FLOOR_BYTES = 1 * GIB
# A restore holds a second copy of the database (<db>__restore beside <db>) under Docker's data root.
DOCKER_ROOT_FLOOR_BYTES = 2 * GIB


class StatvfsResult(Protocol):
    @property
    def f_bavail(self) -> int: ...
    @property
    def f_frsize(self) -> int: ...


Statvfs = Callable[[str], StatvfsResult]


class InsufficientSpaceError(Exception):
    def __init__(self, path: str, free: int, floor: int) -> None:
        super().__init__(f"free space under {path} is {free // MIB} MiB, below the floor of {floor // MIB} MiB")


def require_free(statvfs: Statvfs, path: str, floor: int) -> None:
    result = statvfs(path)
    free = result.f_bavail * result.f_frsize
    if free < floor:
        raise InsufficientSpaceError(path, free, floor)


def require_free_if_present(statvfs: Statvfs, path: str, floor: int) -> bool:
    """False when the path does not exist here: Docker Desktop keeps its data root inside its VM."""
    try:
        require_free(statvfs, path, floor)
    except FileNotFoundError:
        return False
    return True
