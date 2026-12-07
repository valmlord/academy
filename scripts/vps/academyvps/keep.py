"""What lies outside the kept releases {current, previous}: release worktrees and academy image tags. status lists
them; prune removes them."""
import os
import re

from academyvps import dbread
from academyvps.dbread import RunRead
from academyvps.release import SHA40
from academyvps.state import State

# The tags the tool builds per release; any other tag of these repositories (:local, :dev) is not the tool's to touch.
RELEASE_TAGS = {
    "academy-web": re.compile(r"[0-9a-f]{12}"),
    "academy-workspace-service": re.compile(r"[0-9a-f]{12}"),
    "academy-workspace": re.compile(r"r-[0-9a-f]{12}"),
}
TAG_LINES = re.compile(r"(?:[a-z0-9._/-]+:[A-Za-z0-9._-]+(?:\n[a-z0-9._/-]+:[A-Za-z0-9._-]+)*)?")


def kept(state: State) -> set[str]:
    return {record.sha for record in (state.current, state.previous) if record is not None}


def releases_outside(root: str, state: State) -> list[str]:
    directory = os.path.join(root, "releases")
    names = sorted(os.listdir(directory)) if os.path.isdir(directory) else []
    return [os.path.join(directory, name) for name in names if SHA40.fullmatch(name) and name not in kept(state)]


def tags_outside(run: RunRead, state: State) -> list[str]:
    kept_tags = {sha[:12] for sha in kept(state)}
    outside = []
    for repository, pattern in RELEASE_TAGS.items():
        argv = ["docker", "image", "ls", "--format", "{{.Repository}}:{{.Tag}}", repository]
        for name in dbread.docker_read(run, "R-tags", argv, TAG_LINES).splitlines():
            found, _, tag = name.rpartition(":")
            if found == repository and pattern.fullmatch(tag) and tag.removeprefix("r-") not in kept_tags:
                outside.append(name)
    return outside
