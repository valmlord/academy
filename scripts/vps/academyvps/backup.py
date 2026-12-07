"""Dumps, rotation and the restore swap (ADR-0014 item 8).

No function here wraps or replaces an exception. Two swallow one: dump's cleanup ignores a failed unlink of its
partial file, because the original error is the one raised and the failure line reads the disk itself;
replace_database reports a failed drop of <db>__old after the swap as a kept database. Everything else raises what
failed, KeyboardInterrupt included, and the caller's Progress says how far it got, so the caller's failure line claims
only what was reached.
"""
import contextlib
import os
import re
import stat
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from academyvps import dbread, host
from academyvps.config import OLD_SUFFIX, RESTORE_SUFFIX
from academyvps.lock import LockHeld
from academyvps.run import Result, Runner

DUMP_PATTERN = re.compile(r"(daily|pre-deploy|pre-restore)-([0-9]{8}T[0-9]{6}Z)-m[0-9]{1,15}\.dump")
KEEP_PER_KIND = {"daily": 14, "pre-deploy": 10, "pre-restore": 5}
DUMP_FILE_MODE = 0o600
# psql's exit when the server rejected a statement of -c (measured in the #332 and #345 T-pg runs); docker exec exits 1
# for its own errors too, which is why the swap also requires psql's ERROR: prefix.
PSQL_REJECTED_EXIT = 1
PSQL_SERVER_ERROR_PREFIX = "ERROR:"

UNCHANGED = "unchanged"
UNKNOWN = "unknown"
RESTORED = "the restored one"

CheckRestored = Callable[[str], None]


class CommandFailedError(Exception):
    def __init__(self, command: str, result: Result) -> None:
        detail = result.failure_detail()
        super().__init__(f"{command} exited {result.exit_code}" + (f": {detail}" if detail else ""))
        self.result = result


class DatabaseMissingError(Exception):
    def __init__(self, database: str) -> None:
        super().__init__(f"database {database} does not exist")


class DumpExistsError(Exception):
    def __init__(self, path: str) -> None:
        super().__init__(f"{path} already exists")


class DumpUnverifiedError(Exception):
    def __init__(self, path: str) -> None:
        super().__init__(f"pg_restore --list of {path} lists no table")


class DumpNameError(Exception):
    def __init__(self, name: str) -> None:
        super().__init__(f"dump name {name} does not match {DUMP_PATTERN.pattern}")


class SessionsConnectedError(Exception):
    def __init__(self, database: str, sessions: int) -> None:
        super().__init__(f"{sessions} other sessions are connected to database {database}; rerun in a minute")


@dataclass(frozen=True)
class Context:
    runner: Runner
    db_id: str
    user: str
    database: str
    backup_dir: str
    say: Callable[[str], None]
    now: Callable[[], datetime]
    # The absolute path of the dump a restore reads, None otherwise; no default, so every caller decides.
    restoring: str | None

    def exec(self, *argv: str) -> list[str]:
        return ["docker", "exec", self.db_id, *argv]

    def exec_with_stdin(self, *argv: str) -> list[str]:
        return exec_with_stdin(self.db_id, *argv)


def exec_with_stdin(db_id: str, *argv: str) -> list[str]:
    return ["docker", "exec", "-i", db_id, *argv]


@dataclass
class Progress:
    """Created by the caller; the steps record where they are, and the failure line reads it."""

    step: str = "start"
    dump_path: str | None = None
    dump_skipped: bool = False
    web_ids: list[str] | None = None
    web_stopped: list[str] = field(default_factory=list)
    database_existed: bool | None = None
    database: str = UNCHANGED


def check_dump_and_room(
    runner: Runner, db_id: str, user: str, dump: tuple[str, int], statvfs: host.Statvfs, say: Callable[[str], None]
) -> None:
    """Every restore's phase B check: the file is a dump with tables, and Docker's data root has room for
    <db>__restore beside <db> (ADR-0014 item 8)."""
    verify_dump(runner, db_id, user, *dump)
    host.require_free_under_docker_root(runner.run, statvfs, host.DOCKER_ROOT_FLOOR_BYTES, say)


def verify_dump(runner: Runner, db_id: str, user: str, path: str, fd: int) -> None:
    listing = runner.run(exec_with_stdin(db_id, "pg_restore", "-U", user, "--list"), stdin_fd=fd)
    require_success(listing, "pg_restore --list")
    if " TABLE " not in listing.stdout:
        raise DumpUnverifiedError(path)


def stop_web(runner: Runner, project: str, progress: Progress) -> None:
    """Stops every web container of the project; progress records each stop for the failure line."""
    progress.step = "R-web-ids"
    progress.web_ids = dbread.container_ids(runner.run, project, "web")
    for web_id in progress.web_ids:
        progress.step = f"docker stop {web_id}"
        require_success(runner.run(["docker", "stop", web_id]), f"docker stop {web_id}")
        progress.web_stopped.append(web_id)


def require_quiet(ctx: Context) -> None:
    sessions = dbread.client_sessions(ctx.runner.run, ctx.db_id, ctx.user, ctx.database)
    if sessions != 0:
        raise SessionsConnectedError(ctx.database, sessions)


def first_line(error: BaseException) -> str:
    if isinstance(error, KeyboardInterrupt):
        return "interrupted"
    lines = str(error).splitlines()
    return lines[0] if lines else type(error).__name__


def partial_path(final_path: str) -> str:
    return os.path.join(os.path.dirname(final_path), f".{os.path.basename(final_path)}.partial")


def dump_name(kind: str, now: datetime, marker: int) -> str:
    name = f"{kind}-{now.astimezone(UTC):%Y%m%dT%H%M%SZ}-m{marker}.dump"
    if DUMP_PATTERN.fullmatch(name) is None:
        raise DumpNameError(name)
    return name


def swap_statement(database: str, exists: bool) -> str:
    restored = f'alter database "{database}{RESTORE_SUFFIX}" rename to "{database}"'
    if not exists:
        return restored
    return f'alter database "{database}" rename to "{database}{OLD_SUFFIX}"; {restored}'


def rotate(backup_dir: str, kind: str, keep: str | None = None) -> None:
    dumps: list[tuple[str, str]] = []
    for name in os.listdir(backup_dir):
        match = DUMP_PATTERN.fullmatch(name)
        if match is None or match.group(1) != kind:
            continue
        if stat.S_ISREG(os.lstat(os.path.join(backup_dir, name)).st_mode):
            dumps.append((match.group(2), name))
    for _, name in sorted(dumps, reverse=True)[KEEP_PER_KIND[kind] :]:
        path = os.path.join(backup_dir, name)
        if path == keep:
            # The dump being restored is kept past the count: if this restore fails, the operator reruns it from the
            # same file.
            continue
        os.unlink(path)


def require_success(result: Result, command: str) -> None:
    if result.exit_code != 0:
        raise CommandFailedError(command, result)


def _fsync_directory(path: str) -> None:
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def dump(held: LockHeld, kind: str, ctx: Context, progress: Progress) -> str | None:
    """Write one verified dump of kind; None when the database has no table. held is the caller's lock: a second
    flock in one process is refused, so dump never locks."""
    run = ctx.runner.run

    def reach(step: str) -> None:
        progress.step = f"{kind} dump ({step})"

    reach("R-exists")
    if not dbread.database_exists(run, ctx.db_id, ctx.user, ctx.database):
        raise DatabaseMissingError(ctx.database)
    reach("R-tables")
    if dbread.table_count(run, ctx.db_id, ctx.user, ctx.database) == 0:
        ctx.say(f"academy-vps: {kind} dump skipped: the database has no table")
        return None
    reach("R-applied")
    marker = max(dbread.applied_migrations(run, ctx.db_id, ctx.user, ctx.database), default=0)
    final_path = os.path.join(ctx.backup_dir, dump_name(kind, ctx.now(), marker))
    if os.path.lexists(final_path):
        raise DumpExistsError(final_path)
    progress.dump_path = final_path
    partial = partial_path(final_path)
    reach("open")
    # Read and written: pg_dump fills it, then the same fd is pg_restore --list's stdin.
    fd = os.open(partial, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, DUMP_FILE_MODE)
    try:
        try:
            reach("pg_dump")
            dumped = run(ctx.exec("pg_dump", "-U", ctx.user, "-d", ctx.database, "--format=custom"), stdout_fd=fd)
            require_success(dumped, "pg_dump")
            os.fsync(fd)
            reach("pg_restore --list")
            verify_dump(ctx.runner, ctx.db_id, ctx.user, partial, fd)
            reach("rename")
            os.replace(partial, final_path)
        except BaseException:
            # The original error is the one reported; the failure line reads what is left on disk itself.
            with contextlib.suppress(OSError):
                os.unlink(partial)
            raise
    finally:
        os.close(fd)
    reach("fsync")
    _fsync_directory(ctx.backup_dir)
    reach("rotate")
    rotate(ctx.backup_dir, kind, keep=ctx.restoring)
    return final_path


def restore_into(
    held: LockHeld, fd: int, ctx: Context, progress: Progress, check_restored: CheckRestored | None = None
) -> None:
    run = ctx.runner.run
    progress.step = "R-quiet"
    require_quiet(ctx)
    progress.step = "R-exists"
    exists = dbread.database_exists(run, ctx.db_id, ctx.user, ctx.database)
    progress.database_existed = exists
    if not exists:
        ctx.say(f"academy-vps: pre-restore dump skipped: database {ctx.database} does not exist")
        progress.dump_skipped = True
    else:
        progress.step = "R-tables"
        if dbread.table_count(run, ctx.db_id, ctx.user, ctx.database) == 0:
            ctx.say(f"academy-vps: pre-restore dump skipped: database {ctx.database} has no table")
            progress.dump_skipped = True
        elif dump(held, "pre-restore", ctx, progress) is None:
            progress.dump_skipped = True
    replace_database(held, fd, ctx, exists, progress, check_restored)


def replace_database(
    held: LockHeld,
    fd: int,
    ctx: Context,
    exists: bool,
    progress: Progress,
    check_restored: CheckRestored | None = None,
) -> None:
    """Restore fd into <db>__restore and swap it in with one psql call, one transaction that first renames an existing
    <db> to <db>__old, so an existing <db> is never absent or partial. Starts nothing."""
    run = ctx.runner.run
    restore_name = ctx.database + RESTORE_SUFFIX
    old_name = ctx.database + OLD_SUFFIX
    progress.step = "dropdb leftovers"
    for name in (restore_name, old_name):
        require_success(run(ctx.exec("dropdb", "-U", ctx.user, "--if-exists", "--force", name)), f"dropdb {name}")
    progress.step = "createdb"
    require_success(run(ctx.exec("createdb", "-U", ctx.user, "-O", ctx.user, restore_name)), "createdb")
    progress.step = "pg_restore"
    restore_argv = ctx.exec_with_stdin(
        "pg_restore", "-U", ctx.user, "-d", restore_name, "--no-owner", "--exit-on-error"
    )
    require_success(run(restore_argv, stdin_fd=fd), "pg_restore")
    if check_restored is not None:
        progress.step = "check"
        check_restored(restore_name)
    progress.step = "swap"
    # From here a killed or lost client says nothing about the psql in the container, which may still commit.
    progress.database = UNKNOWN
    swap = ctx.exec(
        "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", ctx.user, "-d", "postgres",
        "-c", swap_statement(ctx.database, exists),
    )  # fmt: skip
    swapped = run(swap)
    if swapped.exit_code == 0:
        progress.database = RESTORED
    else:
        rejected = swapped.first_stderr_line().startswith(PSQL_SERVER_ERROR_PREFIX)
        if swapped.exit_code == PSQL_REJECTED_EXIT and rejected:
            progress.database = UNCHANGED
        raise CommandFailedError("swap", swapped)
    if not exists:
        return
    progress.step = "dropdb __old"
    try:
        dropped = run(ctx.exec("dropdb", "-U", ctx.user, "--force", old_name))
        kept_reason = None if dropped.exit_code == 0 else str(CommandFailedError("dropdb", dropped))
    except Exception as error:
        kept_reason = first_line(error)
    if kept_reason is not None:
        ctx.say(f"academy-vps: kept database {old_name} ({kept_reason}); the next restore drops it")
