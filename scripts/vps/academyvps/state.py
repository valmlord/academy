"""state/releases.json: the current and the previous release, written only after a deploy's smoke check passed
(ADR-0014 item 4). Its shas reach argv and paths, so a load accepts one exact shape and refuses anything else."""
import json
import os
import re
import stat
from dataclasses import dataclass
from datetime import UTC, datetime

from academyvps.lock import LockHeld
from academyvps.release import SHA40

VERSION = 1
TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")
STATE_FILE_MODE = 0o600
# A valid file holds two records, far below this.
MAX_STATE_BYTES = 4096


class StateFileError(Exception):
    def __init__(self, path: str, field: str, rule: str) -> None:
        super().__init__(f"state file {path} invalid: {field}: {rule}")


@dataclass(frozen=True)
class Record:
    sha: str
    deployed_at: str


@dataclass(frozen=True)
class State:
    current: Record | None = None
    previous: Record | None = None


def state_path(root: str) -> str:
    return os.path.join(root, "state", "releases.json")


def _record(path: str, field: str, value: object) -> Record | None:
    if value is None:
        return None
    if not isinstance(value, dict) or set(value) != {"sha", "deployed_at"}:
        raise StateFileError(path, field, "must be null or an object with exactly sha and deployed_at")
    sha, deployed_at = value["sha"], value["deployed_at"]
    if not isinstance(sha, str) or SHA40.fullmatch(sha) is None:
        raise StateFileError(path, f"{field}.sha", f"must match ^{SHA40.pattern}$")
    if not isinstance(deployed_at, str) or TIME.fullmatch(deployed_at) is None:
        raise StateFileError(path, f"{field}.deployed_at", f"must match ^{TIME.pattern}$")
    return Record(sha, deployed_at)


def load(root: str) -> State:
    path = state_path(root)
    try:
        # O_NONBLOCK: opening a FIFO put in its place returns at once instead of waiting for a writer.
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK)
    except FileNotFoundError:
        return State()
    except OSError as error:
        raise StateFileError(path, "file", f"cannot be opened ({error.strerror})") from None
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise StateFileError(path, "file", "must be a regular file")
    with os.fdopen(fd, "rb") as file:
        raw = file.read(MAX_STATE_BYTES + 1)
    try:
        data = json.loads(raw.decode("utf-8"))
    except ValueError:
        raise StateFileError(path, "file", "must be UTF-8 JSON") from None
    if not isinstance(data, dict) or set(data) != {"version", "current", "previous"}:
        raise StateFileError(path, "file", "must be an object with exactly version, current and previous")
    if data["version"] != VERSION or type(data["version"]) is not int:
        raise StateFileError(path, "version", f"must be {VERSION}")
    return State(_record(path, "current", data["current"]), _record(path, "previous", data["previous"]))


def advanced(state: State, sha: str, now: datetime) -> State:
    """A converge (deploying current again) keeps previous: otherwise a rerun would lose the way back."""
    previous = state.current if state.current is not None and state.current.sha != sha else state.previous
    return State(Record(sha, f"{now.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}"), previous)


def write(held: LockHeld, root: str, state: State) -> None:
    """held: every writer holds the lock, so no two writes race."""
    path = state_path(root)
    temporary = f"{path}.{os.getpid()}.tmp"
    body = {
        "version": VERSION,
        **{name: None if record is None else {"sha": record.sha, "deployed_at": record.deployed_at}
           for name, record in (("current", state.current), ("previous", state.previous))},
    }
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, STATE_FILE_MODE)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(body, file)
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, path)
    except BaseException:
        if os.path.lexists(temporary):
            os.unlink(temporary)
        raise
    directory = os.open(os.path.dirname(path), os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)
