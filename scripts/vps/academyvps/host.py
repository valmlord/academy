"""Checks of the host: free-space floors (ADR-0014 item 8), the Docker runtime and the proxy (items 1 and 2)."""
import re
from collections.abc import Callable
from typing import Protocol

from academyvps import dbread
from academyvps.dbread import RunRead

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


def require_free_under_docker_root(run: RunRead, statvfs: Statvfs, floor: int, say: Callable[[str], None]) -> None:
    """A data root this host does not have is reported, not refused: Docker Desktop keeps it inside its VM."""
    root = dbread.docker_root(run)
    try:
        require_free(statvfs, root, floor)
    except FileNotFoundError:
        say(f"academy-vps: free space under {root} not measured (not on this filesystem)")


DOCKER_SERVER_MIN_MAJOR = 28
SERVER_VERSION = re.compile(r"([0-9]{1,4})\.[0-9]{1,4}\.[0-9]{1,4}[0-9A-Za-z.+~-]*")
SECURITY_OPTIONS = re.compile(r"\[[^\n]*\]")
NETWORK_MODE = re.compile(r"[A-Za-z0-9:_.-]{1,80}")
REFUSED_DAEMON_MODES = ("userns", "rootless")


class HostCheckError(Exception):
    pass


def check_docker(run: RunRead) -> None:
    """B1, ADR-0014 item 2: Engine 28 or later (its loopback publish is safe from L2 neighbours), compose with
    up --wait, buildx, and a rootful daemon without userns-remap. Every call only reads."""
    version = dbread.docker_read(run, "R-version", ["docker", "version", "--format", "{{.Server.Version}}"], SERVER_VERSION)
    if int(version.split(".")[0]) < DOCKER_SERVER_MIN_MAJOR:
        raise HostCheckError(f"Docker server {version} is older than {DOCKER_SERVER_MIN_MAJOR}")
    up_help = run(["docker", "compose", "up", "--help"])
    if up_help.exit_code != 0 or "--wait" not in up_help.stdout:
        raise HostCheckError("docker compose up lists no --wait (compose v2 with --wait is required)")
    buildx = run(["docker", "buildx", "version"])
    if buildx.exit_code != 0:
        raise HostCheckError(f"docker buildx version exited {buildx.exit_code}: {buildx.first_stderr_line()}")
    argv = ["docker", "info", "--format", "{{json .SecurityOptions}}"]
    options = dbread.docker_read(run, "R-security", argv, SECURITY_OPTIONS)
    for mode in REFUSED_DAEMON_MODES:
        if mode in options:
            raise HostCheckError(f"the Docker daemon runs {mode} (ADR-0014 item 2 needs it rootful, without userns-remap)")


def check_proxy(run: RunRead, container: str) -> None:
    """B2, ADR-0014 item 1: web's upstream 127.0.0.1:<WEB_PORT> is this host's loopback only for a host-networked
    Caddy; any other mode would put it in another network namespace."""
    result = run(["docker", "inspect", "--type", "container", "-f", "{{.HostConfig.NetworkMode}}", container])
    if "No such container" in result.stderr:
        raise HostCheckError(f"proxy container {container} not found")
    if result.exit_code != 0:
        raise HostCheckError(f"cannot inspect proxy container {container}: {result.first_stderr_line()}")
    mode = result.stdout.removesuffix("\n")
    if mode != "host":
        shown = mode if NETWORK_MODE.fullmatch(mode) else "(unexpected output)"
        raise HostCheckError(
            f"proxy container {container} uses network mode {shown}, not host; academy needs a host-networked"
            " internal Caddy (ADR-0014 item 1, runbook K6)"
        )
