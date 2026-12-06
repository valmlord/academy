"""Commands check-config, backup, restore, deploy, rollback, seed and status (ADR-0014 items 4 to 8).

Phase A reads argv, the config, free space, the dump path and the confirmation, and takes the lock; phase B only
reads (Docker, and free space under its data root); phase C changes something. check-config reads the config, then
the Docker runtime and the proxy container (phase B), and takes no lock. A refusal (A, B) leaves the database, the
containers and the backup directory unchanged; a phase C failure line claims only what Progress and a read of the
files at print time show.
"""
import argparse
import functools
import getpass
import os
import stat
from collections.abc import Callable, Mapping, Sequence
from contextlib import ExitStack
from datetime import UTC, datetime
from typing import NoReturn, TextIO

from academyvps import backup, dbread, deploy, host, release, seed, smoke, state, status
from academyvps.backup import Context, Progress
from academyvps.config import DEFAULT_CONFIG_PATH, RESTORE_SUFFIX, Config, ConfigError, load_config
from academyvps.lock import LockBusyError, LockHeld, StateDirectoryError, acquire_lock
from academyvps.run import Runner, printed_command

# Twice the ~5 s a rename waits for other sessions on the database before it commits or fails (measured).
SWAP_CHECK_WAIT_SECONDS = 10
CONFIRMATION_WORD = "restore"
DEPLOYS = ("deploy", "rollback")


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
    release.ReleaseRefusedError,
    state.StateFileError,
    seed.SeedInputError,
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
    deploy_parser = commands.add_parser("deploy")
    deploy_parser.add_argument("ref")
    for parser_of_move in (deploy_parser, commands.add_parser("rollback")):
        parser_of_move.add_argument("--restore-db", dest="restore_db")
        parser_of_move.add_argument("--yes", action="store_true")
    commands.add_parser("status")
    commands.add_parser("seed")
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


def _db_container(runner: Runner, project: str, timer: bool, missing_hint: str = "") -> str:
    ids = dbread.container_ids(runner.run, project, "db")
    if len(ids) > 1:
        raise DbContainerError(f"{len(ids)} db containers for project {project}")
    if not ids:
        if timer:
            raise _Skip(f"academy-vps: daily backup skipped: no db container for project {project}")
        raise DbContainerError(f"no db container for project {project}{missing_hint}")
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


def _next_deploy(current: state.State) -> list[str]:
    """The deploy that starts web again: the current release, or main before the first deploy."""
    return ["deploy", current.current.sha if current.current is not None else "main"]


def _restore(
    held: LockHeld, ctx: Context, project: str, dump_path: str, fd: int, stderr: TextIO, next_deploy: str
) -> int:
    progress = Progress()
    try:
        backup.stop_web(ctx.runner, project, progress)
        backup.restore_into(held, fd, ctx, progress)
    except (Exception, KeyboardInterrupt) as error:
        print(
            f"academy-vps: restore FAILED at {progress.step}: {backup.first_line(error)}; {_web_part(progress)};"
            f" {_database_part(progress, ctx)}; pre-restore dump: {_dump_part(progress)}",
            file=stderr,
        )
        print(f"academy-vps: web starts with the next deploy: {next_deploy}", file=stderr)
        return 1
    web = "web is stopped (restore never starts it)" if progress.web_ids else "there is no web container"
    ctx.say(f"academy-vps: restored {dump_path}; {web}; pre-restore dump: {_dump_part(progress)}")
    ctx.say(f"academy-vps: web starts with the next deploy: {next_deploy}")
    return 0


def _deploy_target(
    args: argparse.Namespace, config: Config, current: state.State, runner: Runner, dump: tuple[str, int]
) -> deploy.Deploy:
    printed = functools.partial(printed_command, args.config)
    repo = os.path.join(config.root, "repo")
    if args.command == "rollback":
        if current.previous is None:
            instead = printed(["deploy", "main"])
            raise deploy.DeployRefusedError(f"no previous release; deploy a commit instead: {instead}")
        # No fetch: a rollback works while the network or GitHub is down.
        sha = release.resolve(runner.run, repo, current.previous.sha)
    else:
        release.fetch(runner.run, repo)
        sha = release.resolve(runner.run, repo, args.ref)
    target = release.check(runner.run, repo, config.root, sha)
    path, fd = dump
    return deploy.Deploy(args.command, config, target, current, path or None, fd, printed)


def _deploy(
    held: LockHeld, d: deploy.Deploy, plan: deploy.Plan, runner: Runner, fetch: smoke.Fetch,
    statvfs: host.Statvfs, say: Callable[[str], None], stderr: TextIO,
) -> int:  # fmt: skip
    try:
        deploy.phase_c(held, d, plan, runner, fetch, statvfs, say, lambda: datetime.now(UTC))
    except (Exception, KeyboardInterrupt) as error:
        progress = plan.progress
        lines = [f"academy-vps: {d.command} {d.release.sha} FAILED at {progress.step}: {backup.first_line(error)}"]
        lines += plan.advice
        if plan.context is not None and progress.database != backup.UNCHANGED:
            lines.append(f"academy-vps: {_database_part(progress, plan.context)}")
        last = d.printed(_next_deploy(d.state))
        lines += [
            "academy-vps: nothing was undone; the stack is as that step left it and web may be stopped"
            f" (see: {d.printed(['status'])})",
            f"academy-vps: recover by deploying a commit you choose, e.g. the current release (main before the first"
            f" deploy): {last};"
            " if the database is newer than that commit, its guard refuses and lists the dumps that commit can run on",
        ]
        print("\n".join(lines), file=stderr, flush=True)
        return 1
    say(f"academy-vps: deployed {d.release.sha}")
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
    fetch: smoke.Fetch = smoke.fetch,
    read_secret: Callable[[str], str] = getpass.getpass,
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
            if command == "status":
                return status.show(config, Runner(environ), statvfs, say, datetime.now(UTC))
            if command == "deploy":
                release.parse_ref(args.ref)
            if command == "check-config":
                runner = Runner(environ)
                host.check_docker(runner.run)
                host.check_proxy(runner.run, config.proxy_container)
                say("academy-vps: config OK")
                return 0
            printed = functools.partial(printed_command, args.config)
            seed_input = seed.ask(stdin, stdout, read_secret) if command == "seed" else None
            seed_release = ""
            if command != "seed":
                host.require_free(statvfs, config.backup_dir, host.BACKUP_DIR_FLOOR_BYTES)
            dump_path, dump_fd = "", -1
            dump_file = args.file if command == "restore" else getattr(args, "restore_db", None)
            if dump_file is not None:
                dump_path, dump_fd = _open_dump(dump_file, config.backup_dir)
                cleanup.callback(os.close, dump_fd)
                if not args.yes:
                    replaces = f"replaces database {config.postgres_db} with {dump_path}"
                    does = f"{replaces} and stops web"
                    if command in DEPLOYS:
                        does = f"stops web, {replaces}, then starts the release"
                    stdout.write(f"academy-vps: {command} {does}; type {CONFIRMATION_WORD} to go on: ")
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
            if command in DEPLOYS:
                target = _deploy_target(args, config, state.load(config.root), runner, (dump_path, dump_fd))
                plan = deploy.phase_b(target, runner, statvfs, say)
                return _deploy(held, target, plan, runner, fetch, statvfs, say, stderr)
            current = state.load(config.root) if command in ("restore", "seed") else state.State()
            if command == "seed":
                if current.current is None:
                    first = printed(["deploy", "main"])
                    raise deploy.DeployRefusedError(f"no current release; deploy first: {first}")
                seed_release = current.current.sha
                host.check_docker(runner.run)
            hint = ""
            if command == "restore":
                instead = printed([*_next_deploy(current), "--restore-db", dump_path])
                hint = f"; restore through a deploy instead: {instead}"
            db_id = _db_container(runner, config.project, timer, hint)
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
            if command in ("backup", "seed") and not dbread.database_exists(runner.run, db_id, ctx.user, ctx.database):
                if timer:
                    raise _Skip(f"academy-vps: daily backup skipped: database {ctx.database} does not exist")
                raise backup.DatabaseMissingError(ctx.database)
            if command == "restore":
                backup.check_dump_and_room(ctx.runner, db_id, ctx.user, (dump_path, dump_fd), statvfs, say)
        except ConfigError as error:
            for message in error.messages:
                refuse(message)
            return 1
        except deploy.DeployRefusedError as refused:
            refuse(str(refused))
            for line in refused.advice:
                print(line, file=stderr, flush=True)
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
        if seed_input is not None:
            try:
                seed.run_seed(runner, config, seed_release, seed_input, say)
            except (Exception, KeyboardInterrupt) as error:
                print(f"academy-vps: seed FAILED: {backup.first_line(error)}", file=stderr, flush=True)
                return 1
            return 0
        return _restore(held, ctx, config.project, dump_path, dump_fd, stderr, printed(_next_deploy(current)))
    # ExitStack could suppress an exception as far as the type checker knows; none of its callbacks does.
    raise AssertionError("every branch of the with block returns")
