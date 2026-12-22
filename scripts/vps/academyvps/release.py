"""Which commit a deploy may run, and its worktree (ADR-0014 item 4).

Only refs/remotes/origin/main or a commit it contains is deployed. The full ref name is used everywhere, because a
short origin/main is shadowed by a tag or a local branch of that name; the clone is fetched without tags, and a tag
that is there anyway refuses the command.
"""
import json
import os
import re
import shlex
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from academyvps.run import Result

SHA40 = re.compile(r"[0-9a-f]{40}")
MAIN = "main"
REMOTE_MAIN = "refs/remotes/origin/main"
OVERLAY = "compose.vps.yaml"
JOURNAL = "packages/db/drizzle/meta/_journal.json"
# merge-base --is-ancestor: 1 means "not an ancestor"; any other non-zero exit is an error of the call itself.
NOT_ANCESTOR_EXIT = 1

Git = Callable[[Sequence[str]], Result]


class ReleaseRefusedError(Exception):
    pass


@dataclass(frozen=True)
class Release:
    sha: str
    directory: str
    journal: frozenset[int]
    worktree_exists: bool

    @property
    def tag(self) -> str:
        """The image tag of the release: a name, never printed as something to type."""
        return self.sha[:12]


def parse_ref(ref: str) -> None:
    if ref != MAIN and SHA40.fullmatch(ref) is None:
        raise ReleaseRefusedError(f"{ref!r} is neither main nor a full 40-character commit id")


def _git(git: Git, repo: str, *args: str) -> Result:
    return git(["git", "-C", repo, *args])


def _output(result: Result, what: str) -> str:
    if result.exit_code != 0:
        raise ReleaseRefusedError(f"{what} failed: exit {result.exit_code}: {result.first_stderr_line()}")
    return result.stdout.removesuffix("\n")


def fetch(git: Git, repo: str) -> None:
    result = _git(git, repo, "fetch", "--prune", "--no-tags", "origin", f"+refs/heads/{MAIN}:{REMOTE_MAIN}")
    if result.exit_code != 0:
        raise ReleaseRefusedError(f"fetch failed: {result.first_stderr_line()}; rollback works without the network")


def resolve(git: Git, repo: str, ref: str) -> str:
    name = REMOTE_MAIN if ref == MAIN else ref
    sha = _output(_git(git, repo, "rev-parse", "--verify", "--end-of-options", f"{name}^{{commit}}"), f"resolving {ref}")
    if SHA40.fullmatch(sha) is None or (ref != MAIN and sha != ref):
        raise ReleaseRefusedError(f"{ref} is not a commit of the tool clone")
    return sha


def journal_of(git: Git, repo: str, sha: str) -> frozenset[int]:
    result = _git(git, repo, "show", f"{sha}:{JOURNAL}")
    try:
        entries = json.loads(result.stdout)["entries"] if result.exit_code == 0 else None
        if not isinstance(entries, list):
            raise TypeError
        whens = [entry["when"] for entry in entries]
    except (ValueError, TypeError, KeyError):
        whens = None
    if whens is None or not all(type(when) is int for when in whens):
        raise ReleaseRefusedError(f"{sha} has no readable migration journal")
    return frozenset(whens)


def check(git: Git, repo: str, root: str, sha: str) -> Release:
    """The checks of a release in their one order: gate, overlay, tags, journal, then its worktree if present."""
    gate = _git(git, repo, "merge-base", "--is-ancestor", sha, REMOTE_MAIN)
    if gate.exit_code == NOT_ANCESTOR_EXIT:
        raise ReleaseRefusedError(f"{sha} is not on {REMOTE_MAIN}")
    _output(gate, "the ancestry check")
    if _git(git, repo, "cat-file", "-e", f"{sha}:{OVERLAY}").exit_code != 0:
        raise ReleaseRefusedError(f"{sha} predates the VPS overlay")
    tags = _output(_git(git, repo, "for-each-ref", "--format=%(refname:strip=2)", "refs/tags"), "listing tags")
    if tags:
        names = " ".join(shlex.quote(name) for name in tags.splitlines())
        raise ReleaseRefusedError(f"the tool clone holds tags; remove them with: git -C {shlex.quote(repo)} tag -d -- {names}")
    journal = journal_of(git, repo, sha)
    directory = os.path.join(root, "releases", sha)
    exists = os.path.lexists(directory)
    if exists:
        head = _output(_git(git, directory, "rev-parse", "--verify", "HEAD"), f"reading {directory}")
        status = _output(_git(git, directory, "status", "--porcelain", "--untracked-files=all"), f"status of {directory}")
        if head != sha or status:
            raise ReleaseRefusedError(f"{directory} is not a clean worktree of {sha}")
    return Release(sha=sha, directory=directory, journal=journal, worktree_exists=exists)


def add_worktree(git: Git, repo: str, release: Release) -> None:
    _output(_git(git, repo, "worktree", "add", "--detach", release.directory, release.sha), "git worktree add")
