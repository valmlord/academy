"""status: what the stack, the state file and the backup directory hold now. Takes no lock and changes nothing; each
section prints its own error line, so one failed read hides no other section. Prints no secret of the config."""
import fcntl
import os
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from academyvps import backup, host, keep, state
from academyvps.config import Config
from academyvps.lock import HOLDER_LINE_MAX_BYTES
from academyvps.run import Runner

# The daily timer runs once a day; two hours of slack for a slow run or a late boot.
DAILY_DUMP_MAX_AGE = timedelta(hours=26)


def _section(say: Callable[[str], None], name: str, body: Callable[[], None]) -> None:
    try:
        body()
    except Exception as error:
        say(f"academy-vps: status: {name}: {backup.first_line(error)}")


def _dumps(config: Config, say: Callable[[str], None], now: datetime) -> None:
    by_kind: dict[str, list[tuple[str, str]]] = {kind: [] for kind in backup.KEEP_PER_KIND}
    partials = []
    for name in sorted(os.listdir(config.backup_dir)):
        match = backup.DUMP_PATTERN.fullmatch(name)
        if match is not None:
            by_kind[match.group(1)].append((match.group(2), os.path.join(config.backup_dir, name)))
        elif name.startswith(".") and name.endswith(".partial"):
            partials.append(os.path.join(config.backup_dir, name))
    for kind, dumps in by_kind.items():
        for stamp, path in sorted(dumps, reverse=True):
            age = now - datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
            say(f"academy-vps: dump {kind} {path} ({age.days} d {age.seconds // 3600} h old)")
    newest = max((stamp for stamp, _ in by_kind["daily"]), default=None)
    if newest is None or now - datetime.strptime(newest, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC) > DAILY_DUMP_MAX_AGE:
        say("academy-vps: WARNING: no daily dump in the last 26 h; check the timer: journalctl -u academy-backup")
    for path in partials:
        say(f"academy-vps: leftover partial dump {path} (a killed backup; delete it by hand)")


def _lock(config: Config, say: Callable[[str], None]) -> None:
    path = os.path.join(config.root, "state", "lock")
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
    except FileNotFoundError:
        say("academy-vps: lock free")
        return
    try:
        # Shared and non-blocking: it fails only while a command holds the exclusive lock, and never makes one wait.
        fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
        say("academy-vps: lock free")
    except BlockingIOError:
        holder = os.pread(fd, HOLDER_LINE_MAX_BYTES, 0).decode("utf-8", errors="replace").strip()
        say(f"academy-vps: lock held by {holder or 'holder unknown'}")
    finally:
        os.close(fd)


def show(config: Config, runner: Runner, statvfs: host.Statvfs, say: Callable[[str], None], now: datetime) -> int:
    run = runner.run
    current: state.State | None = None

    def releases() -> None:
        nonlocal current
        current = state.load(config.root)
        for name, record in (("current", current.current), ("previous", current.previous)):
            say(f"academy-vps: {name} " + ("none" if record is None else f"{record.sha} deployed {record.deployed_at}"))

    def containers() -> None:
        argv = ["docker", "ps", "-a", "--filter", f"label=com.docker.compose.project={config.project}",
                "--format", "{{.Names}} {{.State}} ({{.Status}}) {{.Ports}}"]
        result = run(argv)
        if result.exit_code != 0:
            raise backup.CommandFailedError("docker ps", result)
        for line in result.stdout.splitlines() or ["(none)"]:
            say(f"academy-vps: container {line}")

    def proxy() -> None:
        host.check_proxy(run, config.proxy_container)
        say(f"academy-vps: proxy container {config.proxy_container} uses network mode host")

    def space() -> None:
        result = statvfs(config.backup_dir)
        say(f"academy-vps: free under {config.backup_dir}: {result.f_bavail * result.f_frsize // host.GIB} GiB")

    def leftovers() -> None:
        if current is None:
            raise state.StateFileError(state.state_path(config.root), "file", "unreadable, so no release is known kept")
        for item in [*keep.releases_outside(config.root, current), *keep.tags_outside(run, current)]:
            say(f"academy-vps: outside current and previous: {item}")

    _section(say, "state", releases)
    _section(say, "containers", containers)
    _section(say, "proxy", proxy)
    _section(say, "dumps", lambda: _dumps(config, say, now))
    _section(say, "space", space)
    _section(say, "lock", lambda: _lock(config, say))
    _section(say, "leftovers", leftovers)
    return 0
