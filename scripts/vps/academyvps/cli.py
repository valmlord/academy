"""Commands check-config, backup and restore (ADR-0014 items 6 and 8).

Phase A reads argv, the config, free space, the dump path and the confirmation, and takes the lock; phase B only
reads (Docker, and free space under its data root); phase C changes something. check-config reads the config, then
the Docker runtime and the proxy container (phase B), and takes no lock. A refusal (A, B) leaves the database, the
containers and the backup directory unchanged; a phase C failure line claims only what Progress and a read of the
files at print time show.
"""
import argparse
import os
import stat
from collections.abc import Mapping, Sequence
from contextlib import ExitStack
from datetime import UTC, datetime
from typing import NoReturn, TextIO

from academyvps import backup, dbread, host
from academyvps.backup import Context, Progress
from academyvps.config import DEFAULT_CONFIG_PATH, RESTORE_SUFFIX, ConfigError, load_config
from academyvps.lock import LockBusyError, LockHeld, StateDirectoryError, acquire_lock
from academyvps.run import Runner

# Twice the ~5 s a rename waits for other sessions on the database before it commits or fails (measured).
SWAP_CHECK_WAIT_SECONDS = 10
CONFIRMATION_WORD = "restore"


class _ParserExit(Exception):
    def __init__(self, status: int, message: str | None) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


class _Parser(argparse.ArgumentParser):
    """Reports through main's stderr and return code instead of exiting the process."""

    def exit(self, status: int = 0, message: str | None = None) -> NoReturn:
        raise _ParserExit(status, message)

    def error(self, message: str) -> NoReturn:
        raise _ParserExit(2, f"{self.format_usage()}{self.prog}: error: {message}\n")


class DumpPathError(Exception):
    def __init__(self, path: str, rule: str) -> None:
        super().__init__(f"{path} {rule}")


class DbContainerError(Exception):
    pass


class NotConfirmedError(Exception):
    def __init__(self) -> None:
        super().__init__(f"not confirmed (type {CONFIRMATION_WORD}, or pass --yes)")


class _Skip(Exception):
    """A --timer run that skips (lock held, no db container, no database): exit 0 with this line."""


REFUSALS = (
    DumpPathError,
    DbContainerError,
    NotConfirmedError,
    StateDirectoryError,
    LockBusyError,
    host.InsufficientSpaceError,
    host.HostCheckError,
    backup.DatabaseMissingError,
    backup.CommandFailedError,
    backup.DumpUnverifiedError,
    dbread.DockerReadError,
    dbread.DatabaseReadError,
    OSError,
)


def _parser() -> _Parser:
    parser = _Parser(prog="academy-vps")
    parser.add_argument("--config", default=DEFAULT_CONFIG_PATH)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check-config")
    backup_parser = commands.add_parser("backup")
    backup_parser.add_argument("--timer", action="store_true")
    restore_parser = commands.add_parser("restore")
    restore_parser.add_argument("file")
    restore_parser.add_argument("--yes", action="store_true")
    return parser


def _open_dump(file: str, backup_dir: str) -> tuple[str, int]:
    path = os.path.abspath(file)
    if os.path.dirname(path) != backup_dir:
        raise DumpPathError(path, f"is not in the backup directory {backup_dir}")
    if backup.DUMP_PATTERN.fullmatch(os.path.basename(path)) is None:
        raise DumpPathError(path, "is not named like a dump of this tool")
    info = os.lstat(path)
    if not stat.S_ISREG(info.st_mode):
        raise DumpPathError(path, "is a symlink or not a regular file")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
    opened = os.fstat(fd)
    if (opened.st_ino, opened.st_dev) != (info.st_ino, info.st_dev):
        os.close(fd)
        raise DumpPathError(path, "changed while it was opened")
    return path, fd


def _db_container(runner: Runner, project: str, timer: bool) -> str:
    ids = dbread.container_ids(runner.run, project, "db")
    if len(ids) > 1:
        raise DbContainerError(f"{len(ids)} db containers for project {project}")
    if not ids:
        if timer:
            raise _Skip(f"academy-vps: daily backup skipped: no db container for project {project}")
        raise DbContainerError(f"no db container for project {project}")
    if not dbread.is_running(runner.run, ids[0]):
        raise DbContainerError(f"db container {ids[0]} is not running; start it with: docker start {ids[0]}")
    return ids[0]


def _file_part(progress: Progress) -> str:
    if progress.dump_path is None:
        return "no file written"
    if os.path.lexists(progress.dump_path):
        return f"dump {progress.dump_path} written and verified"
    if os.path.lexists(backup.partial_path(progress.dump_path)):
        return f"partial {backup.partial_path(progress.dump_path)} left"
    return "no file written"


def _dump_part(progress: Progress) -> str:
    if progress.dump_path is None:
        return "none (skipped)" if progress.dump_skipped else "none"
    if os.path.lexists(progress.dump_path):
        return progress.dump_path
    if os.path.lexists(backup.partial_path(progress.dump_path)):
        return f"none (partial {backup.partial_path(progress.dump_path)} left)"
    return "none"


def _web_part(progress: Progress) -> str:
    if progress.web_ids is None:
        return "no web container was stopped"
    if len(progress.web_stopped) < len(progress.web_ids):
        stopping = progress.web_ids[len(progress.web_stopped)]
        before = ", ".join(progress.web_stopped) or "none"
        return f"web state unknown (stop of {stopping} has not exited 0; stopped before it: {before})"
    return "web is stopped" if progress.web_ids else "there is no web container"


def _database_part(progress: Progress, ctx: Context) -> str:
    database = ctx.database
    if progress.database == backup.UNKNOWN:
        check = (
            f'docker exec {ctx.db_id} psql -X -U {ctx.user} -d postgres -tA'
            f' -c "select count(*) from pg_stat_activity where query like \'alter database%\'"'
            f' -c "select datname from pg_database where datname like \'{database}%\'"'
        )
        return (
            f"database {database} is unknown; wait {SWAP_CHECK_WAIT_SECONDS} s, then run: {check}; first line 0 and"
            f" {database}{RESTORE_SUFFIX} listed: unchanged; first line 0 and not listed: the restored one;"
            f" first line above 0: wait and run it again; if the check fails, start db with docker start"
            f" {ctx.db_id} and run it again"
        )
    if progress.database == backup.UNCHANGED and progress.database_existed is False:
        return f"database {database} still does not exist"
    return f"database {database} is {progress.database}"


def _check_dump_and_room(ctx: Context, dump_path: str, dump_fd: int, statvfs: host.Statvfs) -> None:
    listing = ctx.runner.run(ctx.exec_with_stdin("pg_restore", "-U", ctx.user, "--list"), stdin_fd=dump_fd)
    if listing.exit_code != 0:
        raise backup.CommandFailedError("pg_restore --list", listing)
    if " TABLE " not in listing.stdout:
        raise backup.DumpUnverifiedError(dump_path)
    root = dbread.docker_root(ctx.runner.run)
    if not host.require_free_if_present(statvfs, root, host.DOCKER_ROOT_FLOOR_BYTES):
        ctx.say(f"academy-vps: free space under {root} not measured (not on this filesystem)")


def _restore(held: LockHeld, ctx: Context, project: str, dump_path: str, fd: int, stderr: TextIO) -> int:
    progress = Progress()
    try:
        progress.step = "R-web-ids"
        progress.web_ids = dbread.container_ids(ctx.runner.run, project, "web")
        for web_id in progress.web_ids:
            progress.step = f"docker stop {web_id}"
            stopped = ctx.runner.run(["docker", "stop", web_id])
            if stopped.exit_code != 0:
                raise backup.CommandFailedError(f"docker stop {web_id}", stopped)
            progress.web_stopped.append(web_id)
        backup.restore_into(held, fd, ctx, progress)
    except (Exception, KeyboardInterrupt) as error:
        print(
            f"academy-vps: restore FAILED at {progress.step}: {backup.first_line(error)}; {_web_part(progress)};"
            f" {_database_part(progress, ctx)}; pre-restore dump: {_dump_part(progress)}",
            file=stderr,
        )
        return 1
    web = "web is stopped (restore never starts it)" if progress.web_ids else "there is no web container"
    ctx.say(f"academy-vps: restored {dump_path}; {web}; pre-restore dump: {_dump_part(progress)}")
    return 0


def _backup(held: LockHeld, ctx: Context, stderr: TextIO) -> int:
    progress = Progress()
    try:
        written = backup.dump(held, "daily", ctx, progress)
    except (Exception, KeyboardInterrupt) as error:
        print(
            f"academy-vps: backup FAILED at {progress.step}: {backup.first_line(error)}; {_file_part(progress)}",
            file=stderr,
        )
        return 1
    if written is not None:
        ctx.say(f"academy-vps: wrote {written}")
    return 0


def main(
    argv: Sequence[str],
    environ: Mapping[str, str],
    stdin: TextIO,
    stdout: TextIO,
    stderr: TextIO,
    statvfs: host.Statvfs = os.statvfs,
) -> int:
    """environ is the operator's environment; a command that starts a child passes it to run.Runner, which keeps
    only the keys of run.CHILD_ENVIRONMENT_KEYS."""
    try:
        args = _parser().parse_args(argv)
    except _ParserExit as stop:
        if stop.message:
            stderr.write(stop.message)
        return stop.status
    command: str = args.command
    timer = command == "backup" and bool(args.timer)

    def say(line: str) -> None:
        print(line, file=stdout, flush=True)

    def refuse(reason: str) -> int:
        print(f"academy-vps: {command} refused: {reason}", file=stderr, flush=True)
        return 1

    with ExitStack() as cleanup:
        try:
            config = load_config(args.config)
            if command == "check-config":
                runner = Runner(environ)
                host.check_docker(runner.run)
                host.check_proxy(runner.run, config.proxy_container)
                say("academy-vps: config OK")
                return 0
            host.require_free(statvfs, config.backup_dir, host.BACKUP_DIR_FLOOR_BYTES)
            dump_path, dump_fd = "", -1
            if command == "restore":
                dump_path, dump_fd = _open_dump(args.file, config.backup_dir)
                cleanup.callback(os.close, dump_fd)
                if not args.yes:
                    stdout.write(
                        f"academy-vps: restore replaces database {config.postgres_db} with {dump_path} and stops"
                        f" web; type {CONFIRMATION_WORD} to go on: "
                    )
                    stdout.flush()
                    if stdin.readline().strip() != CONFIRMATION_WORD:
                        raise NotConfirmedError()
            try:
                held = acquire_lock(config.root, command, datetime.now(UTC))
            except LockBusyError as busy:
                if timer:
                    raise _Skip(f"academy-vps: daily backup skipped: {busy}") from None
                raise
            cleanup.callback(held.release)
            runner = Runner(environ)
            db_id = _db_container(runner, config.project, timer)
            ctx = Context(
                runner=runner,
                db_id=db_id,
                user=config.postgres_user,
                database=config.postgres_db,
                backup_dir=config.backup_dir,
                say=say,
                now=lambda: datetime.now(UTC),
                restoring=dump_path if command == "restore" else None,
            )
            if command == "backup" and not dbread.database_exists(runner.run, db_id, ctx.user, ctx.database):
                if timer:
                    raise _Skip(f"academy-vps: daily backup skipped: database {ctx.database} does not exist")
                raise backup.DatabaseMissingError(ctx.database)
            if command == "restore":
                _check_dump_and_room(ctx, dump_path, dump_fd, statvfs)
        except ConfigError as error:
            for message in error.messages:
                refuse(message)
            return 1
        except _Skip as skip:
            say(str(skip))
            return 0
        except KeyboardInterrupt:
            return refuse("interrupted")
        except REFUSALS as error:
            return refuse(backup.first_line(error))
        if command == "backup":
            return _backup(held, ctx, stderr)
        return _restore(held, ctx, config.project, dump_path, dump_fd, stderr)
    # ExitStack could suppress an exception as far as the type checker knows; none of its callbacks does.
    raise AssertionError("every branch of the with block returns")
