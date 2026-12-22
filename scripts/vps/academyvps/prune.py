"""prune, after a deploy recorded its success (ADR-0014 item 3): removes release worktrees and image tags outside
{current, previous}. A tag a stopped workspace still uses cannot be removed without force; it is kept and reported,
and the deploy still exits 0, since what it changed is already recorded."""
from collections.abc import Callable

from academyvps import backup, keep
from academyvps.run import Runner
from academyvps.state import State


def prune(runner: Runner, repo: str, root: str, kept: State, say: Callable[[str], None]) -> None:
    def remove(item: str, argv: list[str]) -> None:
        try:
            result = runner.run(argv)
            reason = None if result.exit_code == 0 else result.first_stderr_line() or f"exit {result.exit_code}"
        except Exception as error:
            reason = backup.first_line(error)
        if reason is not None:
            say(f"academy-vps: kept {item} ({reason})")

    try:
        for path in keep.releases_outside(root, kept):
            remove(path, ["git", "-C", repo, "worktree", "remove", path])
        for tag in keep.tags_outside(runner.run, kept):
            remove(tag, ["docker", "image", "rm", tag])
    except Exception as error:
        say(f"academy-vps: kept the rest of the old releases ({backup.first_line(error)})")
