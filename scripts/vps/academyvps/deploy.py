"""deploy and rollback, phases B and C (ADR-0014 items 3 to 5).

Phase B only reads. Phase C changes the stack in one order: stop workspaces, build, stop every web, stop workspaces
again, start db alone, require no other session, guard, dump or restore, retag :dev, compose up, smoke, record,
prune. No step after the web stop starts web except compose up, so up is web's first start on the database the
guard read. A failure undoes nothing and records nothing; the caller prints what to do. Every step prints its name;
builds and compose calls write their output to <root>/state/<command>.log.
"""
import os
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime

from academyvps import backup, dbread, guard, host, prune, release, smoke, state
from academyvps.backup import Context, Progress
from academyvps.config import Config
from academyvps.lock import LockHeld
from academyvps.run import Result, Runner, new_log

# Before any image build: the workspace image with its build cache takes several GiB, and a build that fills the
# disk fails partway on a host other services share.
BUILD_FLOOR_BYTES = 10 * host.GIB
DB_START_WAIT_SECONDS = 120
STACK_START_WAIT_SECONDS = 300
DEV_IMAGE = "academy-workspace:dev"
KEEP, RETAG, BUILD = "keep", "retag", "build"


class DeployRefusedError(Exception):
    def __init__(self, reason: str, advice: Sequence[str] = ()) -> None:
        super().__init__(reason)
        self.advice = list(advice)


class StepFailedError(Exception):
    pass


@dataclass(frozen=True)
class Deploy:
    command: str
    config: Config
    release: release.Release
    state: state.State
    restore_path: str | None
    restore_fd: int
    # Prints a tool command as the operator types it (run.printed_command for this run's config).
    printed: Callable[[Sequence[str]], str]

    @property
    def workspace_image(self) -> str:
        return f"academy-workspace:r-{self.release.tag}"

    def restore_command(self, path: str) -> str:
        return self.printed([*guard.same_command(self.command, self.release.sha), "--restore-db", path])


@dataclass
class Plan:
    db_running: bool
    build_web: bool
    build_service: bool
    workspace: str
    tree: str
    progress: Progress = field(default_factory=Progress)
    advice: list[str] = field(default_factory=list)
    context: Context | None = None


def _log(d: Deploy) -> str:
    return os.path.join(d.config.root, "state", f"{d.command}.log")


def _compose(d: Deploy, runner: Runner, *command: str) -> Result:
    directory = d.release.directory
    argv = [
        "docker", "compose", "--project-name", d.config.project, "--project-directory", directory,
        "--env-file", d.config.path, "-f", os.path.join(directory, "docker-compose.yml"),
        "-f", os.path.join(directory, "compose.vps.yaml"), *command,
    ]  # fmt: skip
    tags = {"WEB_IMAGE_TAG": d.release.tag, "WORKSPACE_SERVICE_IMAGE_TAG": d.release.tag}
    return runner.run_logged(argv, _log(d), extra_env=tags)


def _guard_refusal(d: Deploy, error: Exception) -> DeployRefusedError:
    return DeployRefusedError(str(error), guard.advice(d.config.backup_dir, d.release.journal, d.restore_command))


def phase_b(d: Deploy, runner: Runner, statvfs: host.Statvfs, say: Callable[[str], None]) -> Plan:
    run, user, database = runner.run, d.config.postgres_user, d.config.postgres_db
    host.check_docker(run)
    host.check_proxy(run, d.config.proxy_container)
    ids = dbread.container_ids(run, d.config.project, "db")
    if len(ids) > 1:
        raise DeployRefusedError(f"{len(ids)} db containers for project {d.config.project}")
    running = len(ids) == 1 and dbread.is_running(run, ids[0])
    if not running:
        say("academy-vps: db is not running; the schema guard runs after db starts")
    elif d.restore_path is None:
        # Only saves a build: the deciding read comes after every web is stopped.
        try:
            guard.guard(run, ids[0], user, database, d.release.journal, d.release.sha)
        except (guard.DatabaseAbsentError, guard.SchemaAheadError) as error:
            raise _guard_refusal(d, error) from None
    tag = d.release.tag
    tree_read = runner.run(["git", "-C", _repo(d), "rev-parse", "--verify", "-q", f"{d.release.sha}:images/workspace"])
    tree = tree_read.stdout.strip()
    # resolve accepted a 40-character id, so this is a SHA-1 clone: a tree id it prints is 40 hex characters too.
    if tree_read.exit_code != 0:
        raise DeployRefusedError(f"{d.release.sha} has no images/workspace tree")
    workspace = BUILD
    if dbread.image_present(run, d.workspace_image) and dbread.label_of(run, d.workspace_image) == tree:
        workspace = KEEP
    elif dbread.image_present(run, DEV_IMAGE) and dbread.label_of(run, DEV_IMAGE) == tree:
        workspace = RETAG
    plan = Plan(
        db_running=running,
        build_web=not dbread.image_present(run, f"academy-web:{tag}"),
        build_service=not dbread.image_present(run, f"academy-workspace-service:{tag}"),
        workspace=workspace,
        tree=tree,
    )
    if plan.build_web or plan.build_service or workspace == BUILD:
        host.require_free_under_docker_root(run, statvfs, BUILD_FLOOR_BYTES, say)
    if d.restore_path is not None and running:
        dump = (d.restore_path, d.restore_fd)
        backup.check_dump_and_room(runner, ids[0], d.config.postgres_user, dump, statvfs, say)
    return plan


def _repo(d: Deploy) -> str:
    return os.path.join(d.config.root, "repo")


def _stop_workspaces(d: Deploy, runner: Runner) -> None:
    argv = [
        "docker", "ps", "-q", "--filter", "label=academy.workspace.managed=true",
        "--filter", f"label=academy.workspace.instance={d.config.instance}",
    ]  # fmt: skip
    ids = dbread.docker_read(runner.run, "R-workspace-ids", argv, dbread.CONTAINER_IDS).splitlines()
    if ids:
        backup.require_success(runner.run(["docker", "stop", *ids]), "docker stop of the workspaces")


def phase_c(
    held: LockHeld, d: Deploy, plan: Plan, runner: Runner, fetch: smoke.Fetch, statvfs: host.Statvfs,
    say: Callable[[str], None], now: Callable[[], datetime],
) -> None:  # fmt: skip
    """Raises what failed; plan.progress.step names the step and plan.advice holds a guard's lines."""
    run, progress, config = runner.run, plan.progress, d.config

    def step(name: str) -> None:
        progress.step = name
        say(f"academy-vps: {name}")

    say(f"academy-vps: build and compose output goes to {new_log(_log(d))}")
    if not d.release.worktree_exists:
        step("C1 worktree")
        release.add_worktree(run, _repo(d), d.release)
    step("C2 stop workspaces")
    _stop_workspaces(d, runner)
    for service, needed in (("web", plan.build_web), ("workspace", plan.build_service)):
        if needed:
            step(f"C3 build {service}")
            backup.require_success(_compose(d, runner, "build", service), f"compose build {service}")
    if plan.workspace != KEEP:
        step("C3 workspace image")
        if plan.workspace == RETAG:
            backup.require_success(run(["docker", "tag", DEV_IMAGE, d.workspace_image]), "docker tag")
        else:
            script = os.path.join(d.release.directory, "scripts", "build-workspace-image.sh")
            built = runner.run_logged(["bash", script, d.workspace_image], _log(d), cwd=d.release.directory)
            backup.require_success(built, "build-workspace-image.sh")
        if dbread.label_of(run, d.workspace_image) != plan.tree:
            raise StepFailedError(f"{d.workspace_image} is not labelled with the release's images/workspace tree")
    step("C4 stop web")
    backup.stop_web(runner, config.project, progress)
    step("C5 stop workspaces")
    _stop_workspaces(d, runner)
    step("C6 start db")
    up_db = ("up", "-d", "--wait", "--wait-timeout", str(DB_START_WAIT_SECONDS), "--no-deps", "db")
    backup.require_success(_compose(d, runner, *up_db), "compose up db")
    step("C7 db reads")
    ids = dbread.container_ids(run, config.project, "db")
    if len(ids) != 1:
        raise StepFailedError(f"expected one db container after compose up db, found {len(ids)}")
    if not dbread.is_running(run, ids[0]):
        raise StepFailedError(f"db container {ids[0]} is not running after compose up db")
    ctx = Context(runner, ids[0], config.postgres_user, config.postgres_db, config.backup_dir, say, now, d.restore_path)
    plan.context = ctx
    if d.restore_path is None:
        # A restore reads the same before its pre-restore dump (restore_into).
        backup.require_quiet(ctx)
    step("C8 schema guard")
    try:
        if d.restore_path is None:
            guard.guard(run, ids[0], config.postgres_user, config.postgres_db, d.release.journal, d.release.sha)
            step("C8 pre-deploy dump")
            backup.dump(held, "pre-deploy", ctx, progress)
        else:
            if not plan.db_running:
                dump = (d.restore_path, d.restore_fd)
                backup.check_dump_and_room(runner, ids[0], config.postgres_user, dump, statvfs, say)
            check = guard.restored_check(run, ids[0], config.postgres_user, d.release.journal, d.release.sha)
            backup.restore_into(held, d.restore_fd, ctx, progress, check)
    except (guard.DatabaseAbsentError, guard.SchemaAheadError) as error:
        plan.advice = _guard_refusal(d, error).advice
        raise
    step("C9 retag :dev")
    backup.require_success(run(["docker", "tag", d.workspace_image, DEV_IMAGE]), "docker tag :dev")
    step("C10 compose up")
    up = ("up", "-d", "--wait", "--wait-timeout", str(STACK_START_WAIT_SECONDS), "--remove-orphans")
    backup.require_success(_compose(d, runner, *up), "compose up")
    step("C11 smoke")
    smoke.check(run, fetch, config, d.release.tag)
    step("C12 state")
    recorded = state.advanced(d.state, d.release.sha, now())
    state.write(held, config.root, recorded)
    prune.prune(runner, _repo(d), config.root, recorded, say)
